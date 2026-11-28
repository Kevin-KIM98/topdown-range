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
  };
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
export function stepPlayer(p, input, dt, cfg, arena, solids) {
  p.prevX = p.x;
  p.prevZ = p.z;

  let mx = input.moveX;
  let mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; } // 대각선이 더 빠르지 않게
  p.x += mx * cfg.moveSpeed * dt;
  p.z += mz * cfg.moveSpeed * dt;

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

  if (input.aiming && (input.aimX !== 0 || input.aimZ !== 0)) {
    p.aim = Math.atan2(input.aimZ, input.aimX);
  }
}
