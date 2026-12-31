// 수류탄 규칙(2단계): 소지 개수와 충전, 포물선 투척, 바닥·벽 튕김, 신관(던진 뒤 2초에 폭발).
// 화면과 무관하다. 미리보기(포물선 점선)도 여기의 planThrow로 같은 계산을 쓴다.

import { explode } from './explosions.js';

export function createGrenades(config) {
  const G = config.grenade;
  return {
    count: G.max, // 지금 가진 개수
    rechargeLeft: 0, // 다음 1개가 찰 때까지 남은 시간(가득 차 있으면 0)
    cooldown: 0, // 다음 투척까지 남은 시간
    // 날아가는 수류탄(상한만큼 미리 만들어 돌려 쓴다)
    active: Array.from({ length: config.limits.grenades }, () => ({
      live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, explodeAt: 0, bounces: 0,
    })),
    thrown: 0,
  };
}

export function resetGrenades(g, config) {
  g.count = config.grenade.max;
  g.rechargeLeft = 0;
  g.cooldown = 0;
  for (const s of g.active) s.live = false;
}

// 다음 충전까지의 진행률 0~1 (가득 차 있으면 1)
export function rechargeProgress(g, cfg) {
  if (g.count >= cfg.max) return 1;
  return 1 - g.rechargeLeft / cfg.rechargeTime;
}

// 사수 위치 (px,pz)에서 목표 (tx,tz)로 던질 때의 출발점·속도를 계산한다.
// 목표는 투척 거리(2~12m)와 사격장 안쪽으로 맞춰진다. 결과는 out에 적는다.
//   out = { sx, sy, sz, vx, vy, vz, tx, tz, dist, steps, time }
// 고정 타임스텝으로 적분했을 때 정확히 steps번째 스텝에 목표 지점 바닥에 닿도록 속도를 정한다.
export function planThrow(config, px, pz, tx, tz, aim, out) {
  const G = config.grenade;
  const A = config.arena;
  const dt = config.sim.step;
  const g = config.physics.gravity;

  let dx = tx - px;
  let dz = tz - pz;
  let d = Math.hypot(dx, dz);
  if (d < 1e-6) { dx = Math.cos(aim); dz = Math.sin(aim); d = 1; }
  const ux = dx / d;
  const uz = dz / d;
  d = Math.max(G.minRange, Math.min(G.maxRange, d));
  // 목표 지점을 사격장 안쪽으로
  const m = G.arenaMargin;
  const fx = Math.max(-A.halfWidth + m, Math.min(A.halfWidth - m, px + ux * d));
  const fz = Math.max(A.back + m, Math.min(A.front - m, pz + uz * d));

  const sx = px + ux * G.throwForward;
  const sz = pz + uz * G.throwForward;
  const sy = G.throwHeight;
  const landY = G.bodyRadius;

  const k = (d - G.minRange) / (G.maxRange - G.minRange);
  const time = G.flightTimeMin + (G.flightTimeMax - G.flightTimeMin) * k;
  const steps = Math.max(1, Math.round(time / dt));
  const T = steps * dt;

  out.sx = sx; out.sy = sy; out.sz = sz;
  out.vx = (fx - sx) / T;
  out.vz = (fz - sz) / T;
  // 스텝마다 "속도에 중력을 먼저 빼고 위치를 옮기는" 계산과 정확히 맞는 처음 속도
  out.vy = (landY - sy + (g * dt * dt * steps * (steps + 1)) / 2) / T;
  out.tx = fx; out.tz = fz;
  out.dist = Math.hypot(fx - px, fz - pz);
  out.steps = steps;
  out.time = T;
  return out;
}

// planThrow 결과에서 k번째 스텝의 위치(미리보기용). out = { x, y, z }
export function trajectoryPoint(config, plan, k, out) {
  const dt = config.sim.step;
  const g = config.physics.gravity;
  out.x = plan.sx + plan.vx * k * dt;
  out.z = plan.sz + plan.vz * k * dt;
  out.y = plan.sy + plan.vy * k * dt - (g * dt * dt * k * (k + 1)) / 2;
  return out;
}

const plan = { sx: 0, sy: 0, sz: 0, vx: 0, vy: 0, vz: 0, tx: 0, tz: 0, dist: 0, steps: 0, time: 0 };

// 던질 수 있으면 던지고 true. (개수·간격·동시 상한을 확인한다.)
export function throwGrenade(world, tx, tz) {
  const { config, grenades: g, player, events } = world;
  const G = config.grenade;
  if (g.count <= 0 || g.cooldown > 1e-9) return false;
  // 9단계: 옥상에서는(오르내리는 중에도) 던지지 못한다.
  if (player.level === 1 || player.climb > 0) { events.push('grenadeBlocked'); return false; }
  const slot = g.active.find((s) => !s.live);
  if (!slot) return false;

  planThrow(config, player.x, player.z, tx, tz, player.aim, plan);
  slot.live = true;
  slot.x = plan.sx; slot.y = plan.sy; slot.z = plan.sz;
  slot.vx = plan.vx; slot.vy = plan.vy; slot.vz = plan.vz;
  slot.explodeAt = world.time + G.fuse;
  slot.bounces = 0;

  if (g.count === G.max) g.rechargeLeft = G.rechargeTime; // 가득 찬 상태에서 처음 쓰면 충전 시작
  g.count -= 1;
  g.cooldown = G.throwInterval;
  g.thrown += 1;

  const e = events.push('grenadeThrow');
  e.index = g.active.indexOf(slot);
  e.ox = plan.sx; e.oy = plan.sy; e.oz = plan.sz;
  e.x = plan.tx; e.y = G.bodyRadius; e.z = plan.tz;
  return true;
}

// 수류탄 하나를 한 스텝 움직인다: 중력, 바닥 튕김·구르기, 벽·표적 옆면 튕김.
function moveGrenade(s, dt, config, solids) {
  const G = config.grenade;
  const A = config.arena;
  const r = G.bodyRadius;

  s.vy -= config.physics.gravity * dt;
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  s.z += s.vz * dt;

  if (s.y <= r) {
    s.y = r;
    if (s.vy < 0) {
      const up = -s.vy * G.restitution;
      if (up > G.stopBounce) {
        s.vy = up;
        s.vx *= G.bounceKeep;
        s.vz *= G.bounceKeep;
        s.bounces += 1;
      } else {
        s.vy = 0;
        // 구르면서 감속
        const k = Math.exp(-G.rollDrag * dt);
        s.vx *= k;
        s.vz *= k;
      }
    }
  }

  // 벽·표적: 옆면에 닿으면 튕긴다. 벽·건물은 높이와 상관없이 막고, 낮은 표적은 그보다 높이 날면 넘어간다.
  for (let i = 0; i < solids.length; i++) {
    const o = solids[i];
    if (!o.active) continue;
    if (!o.tall && s.y - r >= o.height) continue;
    const cx = Math.max(o.minX, Math.min(s.x, o.maxX));
    const cz = Math.max(o.minZ, Math.min(s.z, o.maxZ));
    let nx = s.x - cx;
    let nz = s.z - cz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      nx /= d; nz /= d;
      s.x = cx + nx * r;
      s.z = cz + nz * r;
    } else {
      // 중심이 안쪽에 들어감: 가장 가까운 변 밖으로
      const left = s.x - o.minX, right = o.maxX - s.x, top = s.z - o.minZ, bottom = o.maxZ - s.z;
      const m = Math.min(left, right, top, bottom);
      nx = 0; nz = 0;
      if (m === left) { nx = -1; s.x = o.minX - r; }
      else if (m === right) { nx = 1; s.x = o.maxX + r; }
      else if (m === top) { nz = -1; s.z = o.minZ - r; }
      else { nz = 1; s.z = o.maxZ + r; }
    }
    const vn = s.vx * nx + s.vz * nz;
    if (vn < 0) {
      s.vx -= (1 + G.wallRestitution) * vn * nx;
      s.vz -= (1 + G.wallRestitution) * vn * nz;
    }
  }

  // 안전장치: 어떤 경우에도 사격장 밖으로 나가지 않는다.
  if (s.x < -A.halfWidth + r) { s.x = -A.halfWidth + r; s.vx = Math.abs(s.vx) * G.wallRestitution; }
  else if (s.x > A.halfWidth - r) { s.x = A.halfWidth - r; s.vx = -Math.abs(s.vx) * G.wallRestitution; }
  if (s.z < A.back + r) { s.z = A.back + r; s.vz = Math.abs(s.vz) * G.wallRestitution; }
  else if (s.z > A.front - r) { s.z = A.front - r; s.vz = -Math.abs(s.vz) * G.wallRestitution; }
}

// input: { grenadeThrow, grenadeX, grenadeZ }
export function stepGrenades(world, input, dt) {
  const { config, grenades: g, targets } = world;
  const G = config.grenade;

  if (g.cooldown > 0) g.cooldown = Math.max(0, g.cooldown - dt);
  // 충전: 가득 차지 않은 동안 정해진 시간마다 1개
  if (g.count < G.max) {
    g.rechargeLeft -= dt;
    if (g.rechargeLeft <= 1e-9) {
      g.count += 1;
      g.rechargeLeft = g.count < G.max ? G.rechargeTime : 0;
      world.events.push('grenadeRecharge');
    }
  }

  if (input.grenadeThrow) throwGrenade(world, input.grenadeX, input.grenadeZ);

  for (let i = 0; i < g.active.length; i++) {
    const s = g.active[i];
    if (!s.live) continue;
    moveGrenade(s, dt, config, targets.solids);
    if (world.time >= s.explodeAt - 1e-9) {
      s.live = false;
      explode(world, s.x, s.y, s.z, 'grenade');
    }
  }
}
