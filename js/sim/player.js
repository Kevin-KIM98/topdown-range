// 사수 규칙: 이동, 조준 방향, 벽·표적과 부딪힘.
// 조준 각도 a는 방향 (cos a, sin a) 를 뜻한다(x-z 평면). 화면 위쪽(-z)은 -90도.

export function createPlayer(cfg) {
  return {
    x: cfg.startX,
    z: cfg.startZ,
    prevX: cfg.startX, // 화면을 부드럽게 그리기 위한 직전 위치
    prevZ: cfg.startZ,
    aim: -Math.PI / 2,
    radius: cfg.radius,
    hp: cfg.maxHp, // 체력(웨이브 중에만 닳는다)
    lastHitAt: -Infinity, // 마지막으로 맞은 시각
    scoped: false, // 조준경(1인칭 저격 모드)을 보는 중인가
    pitch: 0, // 조준경으로 위아래를 보는 각도(라디안, 위가 +). 조준경을 안 볼 때는 0
    // 9단계: 옥상
    level: 0, // 0 = 땅, 1 = 저격 건물의 옥상
    y: 0, // 발 높이(m). 화면과 조준경 눈높이에 쓴다
    climb: 0, climbTime: 0, climbTo: 0, // 오르내리는 중인 남은 시간, 전체 시간, 도착할 층
    climbX: 0, climbZ: 0, climbFromX: 0, climbFromZ: 0,
    inside: 0, // 계단(건물 안)에 있는 남은 시간: 보이지도 맞지도 않는다
  };
}

export function resetPlayer(p, cfg) {
  p.x = cfg.startX; p.z = cfg.startZ;
  p.prevX = p.x; p.prevZ = p.z;
  p.aim = -Math.PI / 2;
  p.hp = cfg.maxHp;
  p.lastHitAt = -Infinity;
  p.scoped = false;
  p.pitch = 0;
  p.level = 0; p.y = 0; p.climb = 0; p.inside = 0; p.climbTo = 0;
}

// 반지름 radius인 원(obj.x, obj.z)이 사각형 s에 겹치면 가장 가까운 바깥으로 밀어낸다.
// out이 있으면 밀렸는지(hit)와 밀린 방향(nx,nz)을 적는다. 사수·좀비가 함께 쓴다.
export function pushOutCircle(obj, radius, s, out) {
  if (out) out.hit = false;
  const cx = Math.max(s.minX, Math.min(obj.x, s.maxX));
  const cz = Math.max(s.minZ, Math.min(obj.z, s.maxZ));
  const dx = obj.x - cx;
  const dz = obj.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= radius * radius) return;
  let nx = 0, nz = 0;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    nx = dx / d; nz = dz / d;
    obj.x = cx + nx * radius;
    obj.z = cz + nz * radius;
  } else {
    // 중심이 사각형 안에 있음 → 가장 가까운 변 밖으로
    const left = obj.x - s.minX, right = s.maxX - obj.x, top = obj.z - s.minZ, bottom = s.maxZ - obj.z;
    const m = Math.min(left, right, top, bottom);
    if (m === left) { nx = -1; obj.x = s.minX - radius; }
    else if (m === right) { nx = 1; obj.x = s.maxX + radius; }
    else if (m === top) { nz = -1; obj.z = s.minZ - radius; }
    else { nz = 1; obj.z = s.maxZ + radius; }
  }
  if (out) { out.hit = true; out.nx = nx; out.nz = nz; }
}

// 원(사수)이 사각형에 겹치면 가장 가까운 바깥으로 밀어낸다.
function pushOut(p, s) {
  const r = p.radius;
  const cx = Math.max(s.minX, Math.min(p.x, s.maxX));
  const cz = Math.max(s.minZ, Math.min(p.z, s.maxZ));
  let dx = p.x - cx;
  let dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    p.x = cx + (dx / d) * r;
    p.z = cz + (dz / d) * r;
    return;
  }
  // 중심이 사각형 안에 있음(예: 상자가 사수 자리에 다시 생김) → 가장 가까운 변 밖으로
  const left = p.x - s.minX;
  const right = s.maxX - p.x;
  const top = p.z - s.minZ;
  const bottom = s.maxZ - p.z;
  const m = Math.min(left, right, top, bottom);
  if (m === left) p.x = s.minX - r;
  else if (m === right) p.x = s.maxX + r;
  else if (m === top) p.z = s.minZ - r;
  else p.z = s.maxZ + r;
}

// input: { moveX, moveZ, aiming, aimX, aimZ }
// zombies(선택): 살아 있는 좀비는 사수의 길을 막는다.
export function stepPlayer(p, input, dt, cfg, arena, solids, zombies) {
  p.prevX = p.x;
  p.prevZ = p.z;

  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; } // 대각선이 더 빠르지 않게
  p.x += mx * cfg.moveSpeed * dt;
  p.z += mz * cfg.moveSpeed * dt;

  // 좀비는 뚫고 지나갈 수 없다(사수가 밀려난다).
  if (zombies) {
    for (let i = 0; i < zombies.length; i++) {
      const q = zombies[i];
      if (!q.live || q.dying || q.level === 1 || q.inside > 0) continue; // 옥상·계단의 좀비는 땅의 사수를 막지 않는다
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const min = p.radius + q.radius;
      const d = Math.hypot(dx, dz);
      if (d < min && d > 1e-6) { p.x = q.x + (dx / d) * min; p.z = q.z + (dz / d) * min; }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (s.active && s.blocksPlayer) pushOut(p, s);
    }
  }
  // 안전장치: 어떤 경우에도 사격장 밖으로 나가지 않는다.
  const r = p.radius;
  p.x = Math.max(-arena.halfWidth + r, Math.min(arena.halfWidth - r, p.x));
  p.z = Math.max(arena.back + r, Math.min(arena.front - r, p.z));

  // 바라보는 방향: 조준 입력이 있으면 그 방향, 없으면 이동하는 방향(이동도 없으면 그대로).
  // (예전에는 조준 입력이 없으면 마지막 방향을 유지했다. 사람 모델에서 뒷걸음·옆걸음으로 미끄러져 보여서 바꿨다 — 기획서 3-E의 E4)
  if (input.aiming && (input.aimX !== 0 || input.aimZ !== 0)) {
    p.aim = Math.atan2(input.aimZ, input.aimX);
  } else if (len > cfg.faceMoveMin) {
    p.aim = Math.atan2(mz, mx);
  }
}
