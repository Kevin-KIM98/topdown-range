// 탄도 판정(히트스캔). 위에서 본 평면(x-z)에서 직선과 사각형의 교차를 계산한다.
// 명중 높이는 따로 계산해서 탄흔이 위아래로 흩어지게 한다.

// 직선(ox,oz)+(dx,dz)*t 가 사각형 box{minX,maxX,minZ,maxZ}에 처음 닿는 t를 구한다.
// 닿지 않거나 maxT를 넘으면 -1. 닿으면 out.nx/out.nz에 맞은 면의 바깥 방향을 적는다.
export function rayBox(ox, oz, dx, dz, box, maxT, out) {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let nx = 0;
  let nz = 0;

  if (Math.abs(dx) < 1e-12) {
    if (ox < box.minX || ox > box.maxX) return -1;
  } else {
    let t1 = (box.minX - ox) / dx;
    let t2 = (box.maxX - ox) / dx;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tEnter) { tEnter = t1; nx = n; nz = 0; }
    if (t2 < tExit) tExit = t2;
  }

  if (Math.abs(dz) < 1e-12) {
    if (oz < box.minZ || oz > box.maxZ) return -1;
  } else {
    let t1 = (box.minZ - oz) / dz;
    let t2 = (box.maxZ - oz) / dz;
    let n = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; n = 1; }
    if (t1 > tEnter) { tEnter = t1; nx = 0; nz = n; }
    if (t2 < tExit) tExit = t2;
  }

  if (tEnter > tExit) return -1; // 빗나감
  if (tEnter < 0) return -1; // 출발점이 사각형 안이거나 뒤쪽
  if (tEnter > maxT) return -1; // 사거리 밖
  if (out) { out.nx = nx; out.nz = nz; }
  return tEnter;
}

const tmpNormal = { nx: 0, nz: 0 };

// solids 중 가장 먼저 닿는 것을 찾는다. active=false인 것은 건너뛴다.
// out = { hit, t, solid, nx, nz }. 못 맞히면 hit=false, t=maxT.
// minHeight를 주면 그보다 낮은 것은 건너뛴다(조준경 사격: 눈높이로 날아가 낮은 엄폐물 위를 지나간다).
export function castRay(solids, ox, oz, dx, dz, maxT, out, minHeight = 0) {
  out.hit = false;
  out.t = maxT;
  out.solid = null;
  out.nx = 0;
  out.nz = 0;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!s.active || s.height < minHeight) continue;
    const t = rayBox(ox, oz, dx, dz, s, out.t, tmpNormal);
    if (t >= 0 && t < out.t) {
      out.hit = true;
      out.t = t;
      out.solid = s;
      out.nx = tmpNormal.nx;
      out.nz = tmpNormal.nz;
    }
  }
  return out.hit;
}

// 조준 각도에 퍼짐을 더한다. 가운데로 몰리는 분포(난수 두 개의 합)를 쓴다.
// out.yaw = 실제 발사 각도, out.pitch = 위아래 각도.
// out.vertical = 위아래 난수(-1~1, 가운데로 몰림) — 명중 높이 계산에 쓴다.
export function applySpread(aimAngle, spread, pitchRatio, rng, out) {
  out.yaw = aimAngle + (rng() + rng() - 1) * spread;
  out.vertical = rng() + rng() - 1;
  out.pitch = out.vertical * spread * pitchRatio;
  return out;
}

// 탄이 표적의 어느 높이에 맞는지 정한다.
// 판정은 위에서 본 평면에서 하므로(탑다운), 높이는 따로 정해 준다: 표적 높이의 가운데를 중심으로
// 위아래로 고르게 퍼지고, 연사로 퍼짐이 커질수록 범위가 넓어져 바닥 근처부터 윗부분까지 맞는다.
//   targetHeight: 표적 높이(m), spread: 지금 퍼짐, W: CONFIG.weapon, vertical: applySpread의 out.vertical
export function hitHeight(targetHeight, spread, W, vertical) {
  // 가운데로 몰린 난수(-1~1)를 0~1에 고르게 펴기
  const u = vertical < 0 ? ((1 + vertical) * (1 + vertical)) / 2 : 1 - ((1 - vertical) * (1 - vertical)) / 2;
  const range = W.spreadMax - W.spreadMin;
  const k = range > 0 ? Math.max(0, Math.min(1, (spread - W.spreadMin) / range)) : 0;
  const span = W.hitSpanMin + (W.hitSpanMax - W.hitSpanMin) * k;
  const h = Math.min(targetHeight, W.hitHeightCap);
  return h * (0.5 + (u - 0.5) * span);
}
