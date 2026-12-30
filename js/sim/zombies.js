// 좀비 규칙(3-A): 사수를 향해 오고, 막히면 돌아오고, 닿으면 뜸을 들였다 때린다.
// 4단계: 배치된 좀비는 평소·의심 상태에서는 순찰·경계만 하고(stealth.js), 발견 상태가 되면 위 규칙대로 쫓아온다.
// 총알·폭발에 다치고 밀리며, 체력이 0이 되면 쓰러졌다가 사라진다. 화면과 무관하다.

import { pushOutCircle } from './player.js';
import { hurtPlayer } from './game.js';
import { createField, computeField, fieldDirection, clearLine } from './pathfield.js';
import { addStealthFields, clearStealth, initPost, stepAwareness, stepCalm, setAlert } from './stealth.js';

export function createZombies(config) {
  const Z = config.zombie;
  const zs = {
    cfg: Z,
    // 상한만큼 미리 만들어 두고 돌려 쓴다.
    list: Array.from({ length: config.limits.zombies }, (_, i) => ({
      index: i,
      live: false, // 칸을 쓰는 중인가(쓰러져 누워 있는 동안도 true)
      dying: false, // 쓰러지는 중·누워 있는 중(맞지 않고 길도 막지 않는다)
      type: 'walker',
      x: 0, z: 0, prevX: 0, prevZ: 0,
      radius: 0.35,
      hp: 0,
      facing: 0, // 바라보는 방향(각도)
      kx: 0, kz: 0, // 밀려나는 속도
      stagger: 0, // 멈칫 남은 시간
      windup: -1, // 때리기 전 뜸 남은 시간(-1 = 뜸 들이는 중 아님)
      nextAttackAt: 0, // 다음 공격을 시작할 수 있는 시각
      deadFor: 0, // 쓰러진 뒤 지난 시간
      hitAt: -1, // 마지막으로 맞은 시각(화면에서 번쩍임 표시용)
    })),
    alive: 0, // 살아서 움직이는 수(쓰러진 것 제외)
    spawned: 0,
    killed: 0,
    // 길 찾기 표: 몸집이 작은 좀비(걷는·뛰는)용과 큰 좀비(덩치)용
    fields: { small: createField(config, 0.35), large: createField(config, 0.55) },
    // 살피러 가거나 제자리로 돌아갈 때 쓰는 표(목표가 좀비마다 달라 그때그때 만든다)
    aux: { small: createField(config, 0.35), large: createField(config, 0.55) },
    fieldAge: Infinity, // 길을 마지막으로 계산한 뒤 지난 시간
  };
  for (const q of zs.list) addStealthFields(q);
  return zs;
}

export function resetZombies(zs) {
  for (const z of zs.list) { z.live = false; z.dying = false; }
  zs.alive = 0;
  zs.spawned = 0;
  zs.killed = 0;
  zs.fieldAge = Infinity;
}

// (x,z)에 좀비를 내보낸다. 빈 칸이 없으면 null.
// post(배치: 바라보는 방향·순찰 지점)가 있으면 평소 상태로 서고, 없으면 바로 사수를 쫓는다.
export function spawnZombie(world, type, x, z, post = null) {
  const zs = world.zombies;
  const T = zs.cfg.types[type];
  const slot = zs.list.find((q) => !q.live);
  if (!slot) return null;
  slot.live = true;
  slot.dying = false;
  slot.type = type;
  slot.x = x; slot.z = z; slot.prevX = x; slot.prevZ = z;
  slot.radius = T.radius;
  slot.hp = T.hp;
  slot.facing = Math.atan2(world.player.z - z, world.player.x - x);
  slot.kx = 0; slot.kz = 0;
  slot.stagger = 0;
  slot.windup = -1;
  slot.nextAttackAt = 0;
  slot.deadFor = 0;
  slot.hitAt = -1;
  clearStealth(slot, world.time);
  if (post) initPost(slot, post);
  zs.alive += 1;
  zs.spawned += 1;
  const e = world.events.push('zombieSpawn');
  e.index = slot.index; e.material = type; e.x = x; e.z = z;
  return slot;
}

// 좀비에게 피해를 준다. (dirX,dirZ)=밀리는 방향(단위 벡터), push=밀리는 속도(m/s), stagger=멈칫 여부.
// (x,y,z)=맞은 자리(효과용). 죽으면 true.
export function damageZombie(world, zb, damage, dirX, dirZ, push, stagger, x, y, z) {
  if (!zb.live || zb.dying) return false;
  const zs = world.zombies;
  const T = zs.cfg.types[zb.type];
  zb.hp = Math.max(0, zb.hp - damage);
  zb.hitAt = world.time;
  zb.kx += dirX * push * T.pushScale;
  zb.kz += dirZ * push * T.pushScale;
  if (stagger && T.staggers) zb.stagger = zs.cfg.staggerTime;

  const e = world.events.push('zombieHit');
  e.index = zb.index; e.material = zb.type; e.damage = damage; e.hp = zb.hp;
  e.x = x; e.y = y; e.z = z; e.nx = -dirX; e.nz = -dirZ; e.dx = dirX; e.dz = dirZ;

  if (zb.hp <= 0) {
    zb.dying = true;
    zb.deadFor = 0;
    zb.windup = -1;
    zs.alive -= 1;
    zs.killed += 1;
    const d = world.events.push('zombieDie');
    d.index = zb.index; d.material = zb.type; d.x = zb.x; d.z = zb.z; d.dx = dirX; d.dz = dirZ;
    return true;
  }
  // 4단계: 맞고도 살아 있으면 바로 발견 상태가 되어 쫓아온다(소리쳐 가까운 좀비도 부른다).
  if (zb.state !== 'alert') setAlert(world, zb, true);
  return false;
}

// 직선 (ox,oz)+(dx,dz)*t 가 처음 닿는 좀비를 찾는다(쓰러진 것은 통과). out = { zombie, t }
export function rayZombies(zs, ox, oz, dx, dz, maxT, out) {
  out.zombie = null;
  out.t = maxT;
  if (zs.alive === 0) return false;
  for (let i = 0; i < zs.list.length; i++) {
    const q = zs.list[i];
    if (!q.live || q.dying) continue;
    // 원과 직선의 교차
    const fx = q.x - ox;
    const fz = q.z - oz;
    const along = fx * dx + fz * dz; // 원 중심까지의 진행 거리
    if (along < 0) continue;
    const d2 = fx * fx + fz * fz - along * along; // 직선에서 중심까지 거리의 제곱
    const r2 = q.radius * q.radius;
    if (d2 > r2) continue;
    const t = along - Math.sqrt(r2 - d2);
    if (t >= 0 && t < out.t) { out.t = t; out.zombie = q; }
  }
  return out.zombie !== null;
}

const push = { nx: 0, nz: 0, hit: false };
const way = { x: 0, z: 0 };

export function stepZombies(world, dt) {
  const zs = world.zombies;
  const Z = zs.cfg;
  const { player, targets, config } = world;
  const A = config.arena;
  const list = zs.list;
  const solids = targets.solids;
  const decay = Math.exp(-10 * dt);

  // 4단계: 시야·들킴 게이지·쫓기 그만두기
  stepAwareness(world, dt);

  // 길 찾기 표를 주기적으로 다시 만든다(사수가 움직이고, 상자가 부서지면 길이 바뀌므로). 쫓는 좀비가 있을 때만.
  zs.fieldAge += dt;
  if (zs.alive > 0 && zs.fieldAge >= Z.pathInterval - 1e-9) {
    zs.fieldAge = 0;
    let small = false, large = false;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (!q.live || q.dying || q.state !== 'alert') continue;
      if (q.radius > zs.fields.small.radius) large = true; else small = true;
    }
    if (small) computeField(zs.fields.small, solids, A, player.x, player.z);
    if (large) computeField(zs.fields.large, solids, A, player.x, player.z);
  }

  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q.live) continue;
    q.prevX = q.x;
    q.prevZ = q.z;

    if (q.dying) {
      // 쓰러졌다가 정해진 시간이 지나면 사라진다.
      q.deadFor += dt;
      if (q.deadFor >= Z.fallTime + Z.corpseTime) q.live = false;
      continue;
    }

    // 평소·의심 상태: 순찰·살피기만 한다(공격하지 않는다). 밀려남·겹침 처리는 아래에서 똑같이 받는다.
    if (q.state !== 'alert') {
      if (q.stagger > 0) q.stagger -= dt; else stepCalm(world, q, dt);
      q.x += q.kx * dt;
      q.z += q.kz * dt;
      q.kx *= decay;
      q.kz *= decay;
      for (let k = 0; k < solids.length; k++) {
        const s = solids[k];
        if (s.active) pushOutCircle(q, q.radius, s, push);
      }
      continue;
    }

    const T = Z.types[q.type];
    const toX = player.x - q.x;
    const toZ = player.z - q.z;
    const dist = Math.hypot(toX, toZ) || 1e-6;
    const dirX = toX / dist;
    const dirZ = toZ / dist;
    const reach = q.radius + player.radius + Z.attackReach;
    const inReach = dist <= reach;
    q.facing = Math.atan2(dirZ, dirX);

    // 공격: 닿을 거리에 오면 뜸을 들였다가 때린다. 그사이 사수가 빠지면 빗나간다.
    if (q.windup >= 0) {
      q.windup -= dt;
      if (q.windup <= 1e-9) {
        q.windup = -1;
        if (dist <= reach + Z.attackSlack) hurtPlayer(world, T.damage, q.x, q.z);
      }
    } else if (inReach && q.stagger <= 0 && world.time >= q.nextAttackAt - 1e-9) {
      q.windup = Z.attackWindup;
      q.nextAttackAt = world.time + T.attackInterval;
      const e = world.events.push('zombieAttack');
      e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
    }

    // 이동: 멈칫하는 중이거나 닿을 거리 안이면 걷지 않는다.
    // 사수까지 곧장 갈 수 있으면 곧장, 표적에 가로막혀 있으면 길 찾기 표를 따라 돌아간다.
    if (q.stagger > 0) {
      q.stagger -= dt;
    } else if (!inReach) {
      let mx = dirX, mz = dirZ;
      if (!clearLine(solids, q.x, q.z, player.x, player.z, q.radius + 0.02)) {
        const field = q.radius > zs.fields.small.radius ? zs.fields.large : zs.fields.small;
        if (fieldDirection(field, q.x, q.z, way)) { mx = way.x; mz = way.z; }
      }
      q.x += mx * T.speed * dt;
      q.z += mz * T.speed * dt;
    }
    // 밀려남(총알·폭발)
    q.x += q.kx * dt;
    q.z += q.kz * dt;
    q.kx *= decay;
    q.kz *= decay;

    // 벽·표적 안으로 들어가지 않게 밀어낸다.
    for (let k = 0; k < solids.length; k++) {
      const s = solids[k];
      if (s.active) pushOutCircle(q, q.radius, s, push);
    }
  }

  // 좀비끼리 겹치지 않게 서로 밀어낸다.
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.live || a.dying) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.live || b.dying) continue;
      let dx = b.x - a.x;
      let dz = b.z - a.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      let d = Math.sqrt(d2);
      if (d < 1e-6) { dx = Math.cos(i * 1.7 + j); dz = Math.sin(i * 1.7 + j); d = 1; }
      const overlap = (min - d) / 2;
      dx /= d; dz /= d;
      a.x -= dx * overlap; a.z -= dz * overlap;
      b.x += dx * overlap; b.z += dz * overlap;
    }
  }

  // 사수와 겹치지 않게(좀비가 물러난다), 서로 밀다가 표적 안으로 들어간 것은 다시 밀어낸다.
  const r = A.halfWidth;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q.live || q.dying) continue;
    const dx = q.x - player.x;
    const dz = q.z - player.z;
    const min = q.radius + player.radius;
    const d = Math.hypot(dx, dz);
    if (d < min && d > 1e-6) { q.x = player.x + (dx / d) * min; q.z = player.z + (dz / d) * min; }
    for (let k = 0; k < solids.length; k++) if (solids[k].active) pushOutCircle(q, q.radius, solids[k], push);
    q.x = Math.max(-r + q.radius, Math.min(r - q.radius, q.x));
    q.z = Math.max(A.back + q.radius, Math.min(A.front - q.radius, q.z));
  }
}
