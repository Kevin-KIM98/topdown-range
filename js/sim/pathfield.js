// 길 찾기(3-A): 사격장을 작은 칸으로 나누고, 사수가 있는 칸에서부터 각 칸까지의 걸음 수를 적어 둔다.
// 좀비는 걸음 수가 줄어드는 쪽으로 걷기만 하면 표적·벽을 돌아 사수에게 닿는다.
// 몸집이 다르면 지나갈 수 있는 틈도 달라서, 몸 반지름별로 따로 만든다. 화면과 무관하다.

const BLOCKED = 65535;
const FAR = 65534;

export function createField(config, radius) {
  const A = config.arena;
  const cell = config.zombie.pathCell;
  const cols = Math.ceil((A.halfWidth * 2) / cell);
  const rows = Math.ceil((A.front - A.back) / cell);
  return {
    radius,
    cell,
    cols,
    rows,
    minX: -A.halfWidth,
    minZ: A.back,
    dist: new Uint16Array(cols * rows), // 사수까지의 걸음 수(BLOCKED = 지나갈 수 없는 칸, FAR = 닿지 못함)
    blocked: new Uint8Array(cols * rows), // 지나갈 수 없는 칸(표적이 부서지거나 돌아올 때만 다시 계산한다)
    blockedSig: -1,
    queue: new Int32Array(cols * rows),
    inQueue: new Uint8Array(cols * rows),
    margin: config.zombie.pathMargin,
    builtAt: -1,
  };
}

const colOf = (f, x) => Math.max(0, Math.min(f.cols - 1, Math.floor((x - f.minX) / f.cell)));
const rowOf = (f, z) => Math.max(0, Math.min(f.rows - 1, Math.floor((z - f.minZ) / f.cell)));

// 목표 위치 (px,pz)를 기준으로 걸음 수를 다시 계산한다(쫓을 때는 사수, 살피러 갈 때는 소리가 난 자리).
export function computeField(f, solids, arena, px, pz) {
  const { cols, rows, cell, dist, queue } = f;
  const keep = f.radius + f.margin; // 표적에서 이만큼은 떨어져야 그 칸에 설 수 있다
  // 1) 지나갈 수 없는 칸 표시. 맵이 넓으면 칸 × 표적 수가 커서, 표적의 있고 없음이 바뀌었을 때만 다시 계산한다.
  let sig = solids.length;
  for (let k = 0; k < solids.length; k++) sig = (sig * 31 + (solids[k].active ? k + 1 : 0)) | 0;
  if (sig !== f.blockedSig) {
    f.blockedSig = sig;
    for (let r = 0; r < rows; r++) {
      const z = f.minZ + (r + 0.5) * cell;
      for (let c = 0; c < cols; c++) {
        const x = f.minX + (c + 0.5) * cell;
        let blocked = x < -arena.halfWidth + f.radius || x > arena.halfWidth - f.radius || z < arena.back + f.radius || z > arena.front - f.radius;
        for (let k = 0; k < solids.length && !blocked; k++) {
          const s = solids[k];
          if (!s.active || s.kind === 'wall') continue; // 벽은 위의 경계 조건으로 처리
          const cx = Math.max(s.minX, Math.min(x, s.maxX));
          const cz = Math.max(s.minZ, Math.min(z, s.maxZ));
          const dx = x - cx, dz = z - cz;
          if (dx * dx + dz * dz < keep * keep) blocked = true;
        }
        f.blocked[r * cols + c] = blocked ? 1 : 0;
      }
    }
  }
  const blockedMask = f.blocked;
  for (let i = 0; i < dist.length; i++) dist[i] = blockedMask[i] ? BLOCKED : FAR;
  // 2) 사수 칸에서부터 넓혀 가며 걸음 수를 적는다(가로·세로는 10, 대각선은 14).
  //    더 짧은 길이 나오면 그 칸을 다시 살핀다. 같은 칸을 줄에 두 번 넣지 않으므로 줄이 넘치지 않는다.
  const { inQueue } = f;
  inQueue.fill(0);
  const cap = queue.length;
  const start = rowOf(f, pz) * cols + colOf(f, px);
  let head = 0, count = 0;
  dist[start] = 0; // 사수가 선 칸은 막혀 있어도 출발점으로 쓴다
  queue[0] = start; count = 1; inQueue[start] = 1;
  while (count > 0) {
    const i = queue[head];
    head = (head + 1) % cap;
    count -= 1;
    inQueue[i] = 0;
    const r = (i / cols) | 0;
    const c = i - r * cols;
    const d = dist[i];
    for (let dr = -1; dr <= 1; dr++) {
      const nr = r + dr;
      if (nr < 0 || nr >= rows) continue;
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nc = c + dc;
        if (nc < 0 || nc >= cols) continue;
        const j = nr * cols + nc;
        if (dist[j] === BLOCKED) continue;
        // 대각선은 양옆 칸이 모두 비어 있을 때만(모서리를 깎고 지나가지 않게)
        if (dr !== 0 && dc !== 0 && (dist[r * cols + nc] === BLOCKED || dist[nr * cols + c] === BLOCKED)) continue;
        const nd = d + (dr !== 0 && dc !== 0 ? 14 : 10);
        if (nd < dist[j]) {
          dist[j] = nd;
          if (!inQueue[j]) {
            queue[(head + count) % cap] = j;
            count += 1;
            inQueue[j] = 1;
          }
        }
      }
    }
  }
}

// (x,z)에 선 좀비가 걸어갈 방향을 out={x,z}(단위 벡터)에 적는다. 길이 없으면 false.
export function fieldDirection(f, x, z, out) {
  const { cols, rows, cell, dist } = f;
  const c = colOf(f, x);
  const r = rowOf(f, z);
  let best = -1;
  let bestD = dist[r * cols + c];
  if (bestD >= FAR) bestD = FAR + 2; // 지금 칸이 막혀 있거나 닿지 못하는 칸이면, 갈 수 있는 이웃 아무 데나
  for (let dr = -1; dr <= 1; dr++) {
    const nr = r + dr;
    if (nr < 0 || nr >= rows) continue;
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nc = c + dc;
      if (nc < 0 || nc >= cols) continue;
      const j = nr * cols + nc;
      const d = dist[j];
      if (d >= FAR) continue;
      if (dr !== 0 && dc !== 0 && (dist[r * cols + nc] === BLOCKED || dist[nr * cols + c] === BLOCKED)) continue;
      if (d < bestD) { bestD = d; best = j; }
    }
  }
  if (best < 0) return false;
  const br = (best / cols) | 0;
  const bc = best - br * cols;
  const tx = f.minX + (bc + 0.5) * cell;
  const tz = f.minZ + (br + 0.5) * cell;
  const dx = tx - x, dz = tz - z;
  const d = Math.hypot(dx, dz) || 1;
  out.x = dx / d;
  out.z = dz / d;
  return true;
}

// 계산해 둔 표(f)를 따라 (sx,sz)에서 목표까지 가는 길을 out(x,z 쌍의 Float32Array)에 적는다. 돌려주는 값 = 지점 수.
// 길이 없으면 0. out이 모자라면 거기까지만 적는다(따라가다 다시 계산하면 된다).
export function tracePath(f, sx, sz, out) {
  const { cols, rows, cell, dist } = f;
  const max = out.length >> 1;
  let c = colOf(f, sx), r = rowOf(f, sz);
  let n = 0;
  let cur = dist[r * cols + c];
  if (cur >= FAR) cur = FAR + 2;
  while (n < max) {
    let best = -1, bestD = cur;
    for (let dr = -1; dr <= 1; dr++) {
      const nr = r + dr;
      if (nr < 0 || nr >= rows) continue;
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nc = c + dc;
        if (nc < 0 || nc >= cols) continue;
        const d = dist[nr * cols + nc];
        if (d >= FAR) continue;
        if (dr !== 0 && dc !== 0 && (dist[r * cols + nc] === BLOCKED || dist[nr * cols + c] === BLOCKED)) continue;
        if (d < bestD) { bestD = d; best = nr * cols + nc; }
      }
    }
    if (best < 0) break;
    r = (best / cols) | 0;
    c = best - r * cols;
    cur = bestD;
    out[n * 2] = f.minX + (c + 0.5) * cell;
    out[n * 2 + 1] = f.minZ + (r + 0.5) * cell;
    n += 1;
    if (bestD === 0) break;
  }
  return n;
}

// (x0,z0)에서 (x1,z1)까지 반지름 radius인 몸이 표적에 걸리지 않고 곧장 갈 수 있는가.
export function clearLine(solids, x0, z0, x1, z1, radius) {
  const dx = x1 - x0, dz = z1 - z0;
  for (let k = 0; k < solids.length; k++) {
    const s = solids[k];
    if (!s.active || s.kind === 'wall') continue;
    // 표적을 몸 반지름만큼 부풀린 사각형과 선분의 교차
    const minX = s.minX - radius, maxX = s.maxX + radius, minZ = s.minZ - radius, maxZ = s.maxZ + radius;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (x0 < minX || x0 > maxX) continue; }
    else {
      let a = (minX - x0) / dx, b = (maxX - x0) / dx;
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) { if (z0 < minZ || z0 > maxZ) continue; }
    else {
      let a = (minZ - z0) / dz, b = (maxZ - z0) / dz;
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) continue;
    }
    return false;
  }
  return true;
}

export const PATH_BLOCKED = BLOCKED;
export const PATH_FAR = FAR;
