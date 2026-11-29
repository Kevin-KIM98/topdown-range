// 게임 전체 상태와 한 스텝 진행. three.js와 화면에 의존하지 않는다(Node에서 테스트).
// 화면 쪽은 world.events를 읽어 효과를 낸다.

import { CONFIG } from '../config.js';
import { createRng } from './rng.js';
import { EventQueue } from './events.js';
import { createPlayer, stepPlayer } from './player.js';
import { createWeapon, stepWeapon, consumeSpread } from './weapon.js';
import { createTargets, hitSolid, stepTargets } from './targets.js';
import { castRay, applySpread, hitHeight } from './ballistics.js';
import { createGrenades, stepGrenades } from './grenades.js';
import { createCraters, stepExplosions } from './explosions.js';

export function createInput() {
  return {
    moveX: 0, moveZ: 0, // 이동 방향(-1~1). 화면 위쪽이 -z
    aiming: false, // 이번 스텝에 조준 입력이 있는가
    aimX: 0, aimZ: -1, // 조준 방향
    fire: false,
    reload: false,
    grenadeAiming: false, // 수류탄 조준 중(미리보기 표시용 — 규칙에는 영향 없음)
    grenadeThrow: false, // 이번 스텝에 수류탄을 던진다
    grenadeX: 0, grenadeZ: 0, // 던질 목표 지점
  };
}

export function createWorld(config = CONFIG, rng = createRng(20261128)) {
  return {
    config,
    rng,
    time: 0,
    player: createPlayer(config.player),
    weapon: createWeapon(config.weapon),
    targets: createTargets(config),
    grenades: createGrenades(config),
    craters: createCraters(config.limits.craters),
    events: new EventQueue(64),
    stats: { shots: 0, hits: 0, explosions: 0 },
  };
}

const ray = { hit: false, t: 0, solid: null, nx: 0, nz: 0 };
const spreadOut = { yaw: 0, pitch: 0, vertical: 0 };

function fireShot(world) {
  const { config, player, weapon, targets, events } = world;
  const P = config.player;
  const W = config.weapon;

  // 궤적이 시작되는 총구 위치(퍼짐 없는 조준 방향 기준)
  const ax = Math.cos(player.aim);
  const az = Math.sin(player.aim);
  const muzzleX = player.x + ax * P.muzzleForward;
  const muzzleZ = player.z + az * P.muzzleForward;

  const spread = consumeSpread(weapon);
  applySpread(player.aim, spread, W.pitchSpreadRatio, world.rng, spreadOut);
  const dx = Math.cos(spreadOut.yaw);
  const dz = Math.sin(spreadOut.yaw);

  // 판정은 몸 중심에서 시작한다(총구가 벽 속에 들어가도 벽 너머를 맞히지 않게).
  // 사거리는 총구부터 잰다.
  const maxT = P.muzzleForward + W.range;
  castRay(targets.solids, player.x, player.z, dx, dz, maxT, ray);

  const e = events.push('shot');
  e.dx = dx; e.dz = dz;
  e.ox = muzzleX; e.oy = P.muzzleHeight; e.oz = muzzleZ;
  e.x = player.x + dx * ray.t;
  e.z = player.z + dz * ray.t;
  const rise = Math.tan(spreadOut.pitch) * ray.t;
  world.stats.shots += 1;

  if (ray.hit) {
    const s = ray.solid;
    e.hit = true;
    e.material = s.material;
    e.index = s.id;
    e.nx = ray.nx; e.nz = ray.nz;
    // 명중 높이는 표적 높이 전체에 퍼진다(예전에는 총구 높이 근처에만 맞아 표적 아래쪽이 비었다).
    e.y = Math.max(0.05, Math.min(s.height - 0.05, hitHeight(s.height, spread, W, spreadOut.vertical)));
    if (ray.t < P.muzzleForward) { e.ox = e.x; e.oz = e.z; } // 코앞의 표적: 궤적 길이 0
    world.stats.hits += 1;
    hitSolid(targets, s, W.damage, events, e.x, e.y, e.z, ray.nx, ray.nz);
  } else {
    e.hit = false;
    e.y = Math.max(0.05, P.muzzleHeight + rise);
  }
}

// input은 createInput() 모양. dt는 고정 타임스텝.
export function stepWorld(world, input, dt) {
  const { config, player, weapon, targets, events } = world;
  events.clear();
  world.time += dt;

  stepPlayer(player, input, dt, config.player, config.arena, targets.solids);
  stepTargets(targets, dt, events);

  const shots = stepWeapon(weapon, dt, input.fire, input.reload);
  if (weapon.reloadStarted) events.push('reloadStart');
  if (weapon.reloadDone) events.push('reloadDone');
  for (let i = 0; i < shots; i++) fireShot(world);

  // 2단계: 수류탄(투척·비행·폭발) → 터질 시각이 된 가스통 폭발(연쇄)
  stepGrenades(world, input, dt);
  stepExplosions(world);
}

// 레이저 조준선·조준점용: 퍼짐 없는 조준선이 어디까지 가는지 구한다.
// out = { x, z, dist(총구부터), hit }
export function aimLine(world, out) {
  const { config, player, targets } = world;
  const P = config.player;
  const dx = Math.cos(player.aim);
  const dz = Math.sin(player.aim);
  const maxT = P.muzzleForward + config.weapon.range;
  castRay(targets.solids, player.x, player.z, dx, dz, maxT, ray);
  const t = Math.max(ray.t, P.muzzleForward);
  out.x = player.x + dx * t;
  out.z = player.z + dz * t;
  out.dist = t - P.muzzleForward;
  out.hit = ray.hit;
  return out;
}
