// 폭발 규칙(2단계): 거리에 비례해 줄어드는 피해, 가스통 연쇄, 크레이터 기록.
// 화면과 무관하다. 폭발이 일어나면 events에 'explosion'을 남기고, 화면 쪽이 효과를 낸다.

import { Ring } from './pool.js';
import { hitSolid } from './targets.js';
import { damageZombie } from './zombies.js';
import { hurtPlayer } from './game.js';

export function createCraters(limit) {
  return {
    limit,
    ring: new Ring(limit),
    // 칸을 미리 만들어 두고 돌려 쓴다(상한을 넘으면 오래된 것부터 덮어쓴다).
    list: Array.from({ length: limit }, () => ({ x: 0, z: 0, r: 0, kind: '', used: false })),
  };
}

// 폭발 중심 (x,z)에서 대상 중심 (tx,tz)까지 거리가 d일 때의 피해(정수). 반경 밖이면 0.
export function blastDamage(damage, radius, d) {
  if (d >= radius) return 0;
  return Math.round(damage * (1 - d / radius));
}

// (x,y,z)에서 kind('grenade' | 'canister') 폭발을 일으킨다. source는 터진 가스통 번호(없으면 -1).
export function explode(world, x, y, z, kind, source = -1) {
  const { config, targets, events, craters } = world;
  const cfg = kind === 'grenade' ? config.grenade : config.canister;
  const R = cfg.radius;

  // 크레이터 자리 기록
  const slot = craters.ring.next();
  const c = craters.list[slot];
  c.x = x; c.z = z; c.r = cfg.craterRadius; c.kind = kind; c.used = true;

  const e = events.push('explosion');
  e.material = kind;
  e.index = slot; // 크레이터 칸 번호
  e.x = x; e.y = y; e.z = z;
  e.radius = R;
  e.damage = cfg.damage;
  world.stats.explosions += 1;

  // 피해: 폭발 지점에서 대상 중심까지, 위에서 본 거리로 잰다. 가림(엄폐)은 계산하지 않는다.
  const apply = (obj, hitY) => {
    const dx = x - obj.x;
    const dz = z - obj.z;
    const d = Math.hypot(dx, dz);
    const dmg = blastDamage(cfg.damage, R, d);
    if (dmg <= 0) return;
    // 맞은 면 방향 = 대상에서 폭발 쪽(부서진 조각이 폭발 반대쪽으로 날아가게)
    const nx = d > 1e-6 ? dx / d : 0;
    const nz = d > 1e-6 ? dz / d : 1;
    hitSolid(targets, obj.solid, dmg, events, obj.x, hitY, obj.z, nx, nz);
  };
  for (const crate of targets.crates) if (crate.alive) apply(crate, config.targets.crate.height / 2);
  for (const board of targets.boards) if (!board.down) apply(board, config.targets.board.height * 0.6);

  // 연쇄: 반경 안에 든 가스통은 남은 내구도와 상관없이 잠시 뒤 터진다.
  for (const k of targets.canisters) {
    if (!k.alive || k.index === source || k.explodeAt >= 0) continue;
    if (Math.hypot(x - k.x, z - k.z) < R) k.explodeAt = world.time + config.canister.chainDelay;
  }
  // 방벽·벽은 파괴되지 않는다.

  // 3-A: 좀비도 같은 규칙으로 다치고, 폭발 바깥쪽으로 밀려난다.
  const zs = world.zombies;
  if (zs && zs.alive > 0) {
    for (const q of zs.list) {
      if (!q.live || q.dying) continue;
      const dx = q.x - x;
      const dz = q.z - z;
      const d = Math.hypot(dx, dz);
      const dmg = blastDamage(cfg.damage, R, d);
      if (dmg <= 0) continue;
      const ux = d > 1e-6 ? dx / d : 0;
      const uz = d > 1e-6 ? dz / d : 1;
      damageZombie(world, q, dmg, ux, uz, zs.cfg.blastPush * (1 - d / R), false, q.x, zs.cfg.height * 0.5, q.z);
    }
  }
  // 웨이브 중에는 사수도 자기 폭발에 다친다(표적이 받는 피해의 일부).
  if (world.game && world.game.mode === 'wave') {
    const d = Math.hypot(world.player.x - x, world.player.z - z);
    const dmg = Math.round(blastDamage(cfg.damage, R, d) * config.player.selfBlastRatio);
    if (dmg > 0) hurtPlayer(world, dmg, x, z);
  }
}

// 터질 시각이 된 가스통을 터뜨린다. 매 스텝, 사격·수류탄 처리 뒤에 부른다.
export function stepExplosions(world) {
  const { targets, config } = world;
  const list = targets.canisters;
  for (let i = 0; i < list.length; i++) {
    const k = list[i];
    if (!k.alive || k.explodeAt < 0) continue;
    if (world.time < k.explodeAt - 1e-9) continue;
    k.alive = false;
    k.hp = 0;
    k.explodeAt = -1;
    k.leakCount = 0; // 터지면 새던 가스도 멎는다
    k.solid.active = false;
    explode(world, k.x, config.canister.height / 2, k.z, 'canister', k.index);
    if (list.every((o) => !o.alive)) targets.canisterRespawnLeft = config.canister.respawn;
  }
}
