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
export function castRay(solids, ox, oz, dx, dz, maxT, out) {
  out.hit = false;
  out.t = maxT;
  out.solid = null;
  out.nx = 0;
  out.nz = 0;
  for (let i = 0; i < solids.length; i++) {
    const s = solids[i];
    if (!s.active) continue;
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
export function applySpread(aimAngle, spread, pitchRatio, rng, out) {
  out.yaw = aimAngle + (rng() + rng() - 1) * spread;
  out.pitch = (rng() + rng() - 1) * spread * pitchRatio;
  return out;
}
