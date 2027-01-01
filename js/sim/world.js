// 게임 전체 상태와 한 스텝 진행. three.js와 화면에 의존하지 않는다(Node에서 테스트).
// 화면 쪽은 world.events를 읽어 효과를 낸다.

import { CONFIG } from '../config.js';
import { createRng } from './rng.js';
import { EventQueue } from './events.js';
import { createPlayer, stepPlayer } from './player.js';
import { stepWeapon, consumeSpread } from './weapon.js';
import { createTargets, hitSolid, stepTargets } from './targets.js';
import { castRay, castRay3, applySpread, hitHeight } from './ballistics.js';
import { createGrenades, stepGrenades } from './grenades.js';
import { createCraters, stepExplosions } from './explosions.js';
import { createZombies, stepZombies, rayZombies, damageZombie } from './zombies.js';
import { createGame, stepGame, startMission, resetWorld } from './game.js';
import { createStealth, emitNoise, tryTakedown } from './stealth.js';
import { createArsenal, stepArsenal } from './arsenal.js';
import { createAutoAim, stepAutoAim } from './autoaim.js';
import { createReinforce, stepReinforce } from './reinforce.js';
import { createRoof, stepRoofPlayer, moveOnRoof, ownRoofHit } from './roof.js';

export function createInput() {
  return {
    moveX: 0, moveZ: 0, // 이동 방향(-1~1). 화면 위쪽이 -z
    aiming: false, // 이번 스텝에 조준 입력이 있는가
    aimX: 0, aimZ: -1, // 조준 방향
    aimPitch: 0, // 조준경으로 위아래를 보는 각도(라디안, 위가 +)
    manualAim: false, // 손으로 조준하는 중(발사 단추를 끌거나 마우스) — 자동 조준보다 우선한다
    autoAim: false, // 자동 조준을 쓴다(설정의 "자동조준". 6단계)
    fire: false,
    reload: false,
    grenadeAiming: false, // 수류탄 조준 중(미리보기 표시용 — 규칙에는 영향 없음)
    grenadeThrow: false, // 이번 스텝에 수류탄을 던진다
    grenadeX: 0, grenadeZ: 0, // 던질 목표 지점
    startMission: false, // 잠입 임무 시작(시작 화면의 "잠입 임무")
    takedown: false, // 이번 스텝에 "제거"를 눌렀다(은밀 제거)
    climb: false, // 이번 스텝에 "올라가기·내려가기·사다리"를 눌렀다(9단계)
    scopeToggle: false, // 이번 스텝에 "조준경"을 눌렀다(저격총: 1인칭 저격 모드 켜기/끄기)
    restart: false, // 결과 화면의 "다시 하기" 버튼
    weaponSelect: -1, // 3-B: 이 번호의 무기로 바꾼다(-1 = 안 바꿈)
    weaponNext: 0, // 1 = 다음 무기, -1 = 이전 무기
    attachToggle: -1, // 휠의 이 칸 부착물을 달거나 뗀다(-1 = 없음)
  };
}

export function createWorld(config = CONFIG, rng = createRng(20261128)) {
  const arsenal = createArsenal(config);
  const targets = createTargets(config);
  return {
    config,
    rng,
    time: 0,
    player: createPlayer(config.player),
    arsenal, // 3-B: 무기 3종
    weapon: arsenal.slots[0], // 지금 든 무기(교체하면 바뀐다)
    targets,
    grenades: createGrenades(config),
    craters: createCraters(config.limits.craters),
    zombies: createZombies(config),
    game: createGame(config),
    stealth: createStealth(), // 4단계: 들킴 게이지·제거 대상·기록
    autoAim: createAutoAim(), // 6단계: 자동 조준 표적
    reinforce: createReinforce(config, targets.solids), // 8단계: 들키면 나오는 증원
    roof: createRoof(config, targets.solids), // 9단계: 저격 건물(없는 맵은 null)
    events: new EventQueue(192),
    stats: { shots: 0, hits: 0, explosions: 0 },
  };
}

const ray = { hit: false, t: 0, solid: null, nx: 0, nz: 0, top: false, ground: false };
const spreadOut = { yaw: 0, pitch: 0, vertical: 0 };
const zray = { zombie: null, t: 0, zone: '', side: 0 };

function fireShot(world) {
  const { config, player, weapon } = world;
  const P = config.player;
  const W = weapon.cfg; // 지금 든 무기의 수치(부착물 반영)

  // 궤적이 시작되는 총구 위치(퍼짐 없는 조준 방향 기준)
  const ax = Math.cos(player.aim);
  const az = Math.sin(player.aim);
  const muzzleX = player.x + ax * P.muzzleForward;
  const muzzleZ = player.z + az * P.muzzleForward;

  // 산탄총은 한 번에 여러 알: 알마다 따로 흩어지고 따로 맞는다.
  // 조준경을 보고 쏘면 퍼짐이 거의 없고, 눈높이에서 조준점이 가리키는 곳으로 날아간다(낮은 엄폐물은 위로 넘긴다).
  const scoped = player.scoped && W.scope;
  const bloom = consumeSpread(weapon);
  const spread = scoped ? W.scopeSpread : bloom;
  const pellets = W.pellets || 1;
  for (let k = 0; k < pellets; k++) firePellet(world, W, spread, k, muzzleX, muzzleZ, scoped);
}

function firePellet(world, W, spread, pellet, muzzleX, muzzleZ, scoped) {
  const { config, player, targets, events } = world;
  const P = config.player;
  applySpread(player.aim, spread, W.pitchSpreadRatio, world.rng, spreadOut);
  const dx = Math.cos(spreadOut.yaw);
  const dz = Math.sin(spreadOut.yaw);

  // 판정은 몸 중심에서 시작한다(총구가 벽 속에 들어가도 벽 너머를 맞히지 않게).
  // 사거리는 총구부터 잰다.
  const maxT = P.muzzleForward + W.range;
  // 조준경 사격은 높이까지 본다: 눈높이에서 조준점이 가리키는 곳으로 날아가 처음 닿는 것에 맞는다.
  // 9단계: 옥상에 서 있으면 눈높이·총구가 그만큼 높다.
  const eye = config.scope.eyeHeight + player.y;
  const slope = scoped ? Math.tan(player.pitch + spreadOut.pitch) : 0;
  const hitZombie = castShot(world, dx, dz, slope, maxT, scoped, config.hitZones);
  const hitT = hitZombie ? zray.t : ray.t;
  const flyY = Math.max(0.02, eye + slope * hitT); // 조준경 사격에서 탄이 닿은 높이

  const e = events.push('shot');
  e.pellet = pellet;
  e.dx = dx; e.dz = dz;
  e.ox = muzzleX; e.oy = scoped ? eye - 0.12 : P.muzzleHeight + player.y; e.oz = muzzleZ;
  e.x = player.x + dx * hitT;
  e.z = player.z + dz * hitT;
  const rise = Math.tan(spreadOut.pitch) * hitT;
  world.stats.shots += 1;

  if (hitZombie) {
    const Z = config.zombie;
    e.hit = true;
    e.material = 'flesh';
    e.index = -1;
    e.nx = -dx; e.nz = -dz;
    e.y = scoped ? flyY : Math.max(0.05, hitHeight(Z.height, spread, W, spreadOut.vertical)) + (zray.zombie.level === 1 ? world.roof.height : 0);
    if (hitT < P.muzzleForward) { e.ox = e.x; e.oz = e.z; }
    world.stats.hits += 1;
    const x = e.x, y = e.y, z = e.z; // 아래에서 사건이 더 쌓여도 값이 섞이지 않게 따로 둔다
    // 4단계: 들키지 않은 좀비를 맞히면 무기의 기습 배율만큼 더 아프다(소음 권총 3배).
    const sneak = world.game.mode === 'mission' && zray.zombie.state !== 'alert' ? (W.sneakDamage || 1) : 1;
    if (scoped) {
      // 15번: 조준경 사격은 맞은 부위에 따라 피해와 효과가 다르다. 기습 배율은 급소(머리·몸통)에만 붙는다.
      const zc = config.hitZones[zray.zone];
      const vital = zray.zone === 'head' || zray.zone === 'torso';
      e.zone = zray.zone;
      damageZombie(world, zray.zombie, W.damage * zc.damage * (vital ? sneak : 1), dx, dz, Z.bulletPush * zc.push, true, x, y, z, zray.zone, zray.side);
    } else {
      damageZombie(world, zray.zombie, W.damage * sneak, dx, dz, Z.bulletPush * (W.push ?? 1), true, x, y, z);
    }
  } else if (ray.hit && ray.ground) {
    // 조준경으로 바닥을 쐈다: 흙먼지와 자국만 남는다(명중 수에는 넣지 않는다).
    e.hit = true;
    e.material = 'ground';
    e.index = -1;
    e.nx = 0; e.nz = 0; e.ny = 1;
    e.y = 0;
  } else if (ray.hit) {
    const s = ray.solid;
    e.hit = true;
    e.material = s.material;
    e.index = s.id;
    e.nx = ray.nx; e.nz = ray.nz; e.ny = ray.top ? 1 : 0;
    // 명중 높이는 표적 높이 전체에 퍼진다(예전에는 총구 높이 근처에만 맞아 표적 아래쪽이 비었다).
    // 조준경 사격은 조준점이 가리킨 바로 그 높이에 맞는다.
    e.y = ray.top ? s.height : scoped ? Math.min(s.height, flyY) : Math.max(0.05, Math.min(s.height - 0.05, hitHeight(s.height, spread, W, spreadOut.vertical)));
    if (ray.t < P.muzzleForward) { e.ox = e.x; e.oz = e.z; } // 코앞의 표적: 궤적 길이 0
    world.stats.hits += 1;
    // 윗면에 맞았을 때 조각이 튀는 방향은 탄이 온 쪽으로 준다.
    hitSolid(targets, s, W.damage, events, e.x, e.y, e.z, ray.top ? -dx : ray.nx, ray.top ? -dz : ray.nz);
  } else {
    e.hit = false;
    e.y = scoped ? Math.max(0.05, eye + slope * hitT) : Math.max(0.05, P.muzzleHeight + rise) + player.y;
  }
}

// 탄 한 알의 직선이 처음 닿는 것을 찾는다(ray·zray에 적는다). 좀비에 맞으면 true.
// 땅에서: 지금까지의 규칙(조준경은 높이까지 본다). 옥상에서(9단계): 조준경으로만 아래를 쏜다 — 눈높이가 옥상만큼 높아
// 낮은 것은 넘기고, 가파르게 내려다보면 자기 옥상 바닥에 맞는다. 조준경 없이 쏘면 탄은 옥상 높이로 날아가 옥상 위의 좀비만 맞힌다.
function castShot(world, dx, dz, slope, maxT, scoped, hitZones) {
  const { config, player, targets, roof } = world;
  const onRoof = !!roof && player.level === 1;
  const roofY = roof ? roof.height : 0;
  if (scoped) {
    const eye = config.scope.eyeHeight + player.y;
    castRay3(targets.solids, player.x, eye, player.z, dx, dz, slope, maxT, ray);
    if (onRoof) {
      const t = ownRoofHit(roof, player.x, eye, player.z, dx, dz, slope);
      if (t >= 0 && t < ray.t) { ray.hit = true; ray.t = t; ray.solid = roof.solid; ray.nx = 0; ray.nz = 0; ray.top = true; ray.ground = false; }
    }
    return rayZombies(world.zombies, player.x, player.z, dx, dz, ray.t, zray, eye, slope, hitZones, -1, roofY);
  }
  if (onRoof) {
    ray.hit = false; ray.t = maxT; ray.solid = null; ray.nx = 0; ray.nz = 0; ray.top = false; ray.ground = false;
    return rayZombies(world.zombies, player.x, player.z, dx, dz, maxT, zray, 0, null, null, 1);
  }
  castRay(targets.solids, player.x, player.z, dx, dz, maxT, ray);
  ray.top = false; ray.ground = false;
  // 좀비: 표적보다 앞에 있으면 총알은 처음 닿은 좀비에서 멈춘다.
  return rayZombies(world.zombies, player.x, player.z, dx, dz, ray.t, zray, 0, null, null, roof ? 0 : -1);
}

// input은 createInput() 모양. dt는 고정 타임스텝.
const frozenInput = createInput(); // 결과 화면에서는 조작을 받지 않는다
const scopedInput = createInput(); // 조준경을 보는 동안: 이동만 뺀 입력
const autoInput = createInput(); // 자동 조준 중: 조준 방향만 표적 쪽으로 바꾼 입력

// 조준경을 켜고 끈다(화면 쪽이 'scope' 사건을 보고 1인칭 화면으로 바꾼다).
export function setScoped(world, on) {
  if (world.player.scoped === on) return;
  world.player.scoped = on;
  if (!on) world.player.pitch = 0;
  const e = world.events.push('scope');
  e.hit = on;
}

export function stepWorld(world, input, dt) {
  const { config, player, targets, events, game } = world;
  events.clear();
  world.time += dt;

  // 3-A: 한 판의 흐름
  if (input.restart && (game.mode === 'won' || game.mode === 'lost')) resetWorld(world);
  if (input.startMission) startMission(world);
  const over = game.mode === 'won' || game.mode === 'lost';
  let inp = over ? frozenInput : input;
  // 9단계: 문·사다리로 오르내리는 동안에는 아무 조작도 받지 않는다.
  const climbing = !over && stepRoofPlayer(world, inp, dt);
  if (climbing) inp = frozenInput;

  // 4단계 13번: 조준경(1인칭 저격 모드). 저격총을 들었을 때만 켤 수 있고, 보는 동안에는 이동하지 못한다.
  if (inp.scopeToggle && !over) {
    if (player.scoped) setScoped(world, false);
    else if (world.weapon.cfg.scope && world.arsenal.switchLeft <= 0) setScoped(world, true);
  }
  player.pitch = player.scoped ? inp.aimPitch || 0 : 0;
  let pin = inp;
  if (player.scoped) {
    Object.assign(scopedInput, inp);
    scopedInput.moveX = 0; scopedInput.moveZ = 0;
    pin = scopedInput;
  }
  // 6단계: 자동 조준. 3인칭 화면에서, 손으로 조준하지 않을 때, 저격총이 아닌 무기로만.
  const AA = config.autoAim;
  const autoOn = !!AA && inp.autoAim && !inp.manualAim && !player.scoped && !over && !AA.exclude.includes(world.weapon.id);
  const locked = stepAutoAim(world, autoOn, dt);
  if (locked) {
    const want = Math.atan2(locked.z - player.z, locked.x - player.x);
    let aim = want;
    if (!inp.fire) { // 쏘지 않을 때는 부드럽게 돌고, 쏠 때는 바로 표적에 맞춘다
      let diff = want - player.aim;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const max = ((AA.turnRate * Math.PI) / 180) * dt;
      aim = player.aim + Math.max(-max, Math.min(max, diff));
    }
    Object.assign(autoInput, pin);
    autoInput.aiming = true;
    autoInput.aimX = Math.cos(aim); autoInput.aimZ = Math.sin(aim);
    pin = autoInput;
  }
  if (climbing) { /* 오르내리는 중: 자리는 roof.js가 옮긴다 */ }
  else if (player.level === 1 && world.roof) moveOnRoof(world, pin, dt);
  else stepPlayer(player, pin, dt, config.player, config.arena, targets.solids, world.zombies.alive > 0 ? world.zombies.list : null);
  stepTargets(targets, dt, events);

  // 3-B: 무기 교체·부착물. 교체하는 동안은 쏘거나 재장전할 수 없다.
  const ready = stepArsenal(world, inp, dt);
  const weapon = world.weapon;
  if (player.scoped && !weapon.cfg.scope) setScoped(world, false); // 무기를 바꾸면 조준경에서 나온다
  const shots = stepWeapon(weapon, dt, ready && inp.fire, ready && inp.reload);
  if (weapon.reloadStarted) events.push('reloadStart');
  if (weapon.reloadDone) events.push('reloadDone');
  for (let i = 0; i < shots; i++) fireShot(world);
  // 4단계: 총소리는 멀리 퍼진다(무기마다 반경이 다르다). 은밀 제거는 소리가 없다.
  const N = config.stealth.noise;
  // 고침 9-1: 옥상에서 쏜 저격총 소리는 땅에서 들리지 않는다(roof.sniperNoise).
  if (shots > 0) emitNoise(world, player.x, player.z, weapon.id === 'sniper' && player.level === 1 && world.roof ? world.roof.cfg.sniperNoise : N[weapon.id] || N.smg);
  if (inp.takedown) tryTakedown(world);

  // 2단계: 수류탄(투척·비행·폭발) → 터질 시각이 된 가스통 폭발(연쇄)
  stepGrenades(world, inp, dt);
  stepExplosions(world);
  // 폭발 소리(수류탄·가스통·차): 이번 스텝에 터진 것마다.
  for (let i = 0, n = events.count; i < n; i++) {
    const e = events.items[i];
    if (e.type === 'explosion') emitNoise(world, e.x, e.z, N.explosion);
  }

  // 좀비(실패한 뒤에는 멈춘다) → 임무 진행(탈출 판정)·체력 회복
  if (game.mode !== 'lost') stepZombies(world, dt);
  stepReinforce(world, dt); // 8단계: 쫓기는 동안 숨어 있던 좀비가 나온다
  stepGame(world, dt);
  // 좀비에게 맞거나 판이 끝나면 조준경에서 나온다.
  if (player.scoped) {
    let out = game.mode === 'won' || game.mode === 'lost';
    for (let i = 0; i < events.count && !out; i++) if (events.items[i].type === 'playerHit') out = true;
    if (out) setScoped(world, false);
  }
}

// 레이저 조준선·조준점용: 퍼짐 없는 조준선이 어디까지 가는지 구한다.
// out = { x, z, dist(총구부터), hit }
export function aimLine(world, out) {
  const { config, player, targets } = world;
  const P = config.player;
  const dx = Math.cos(player.aim);
  const dz = Math.sin(player.aim);
  const maxT = P.muzzleForward + world.weapon.cfg.range;
  const scoped = player.scoped && world.weapon.cfg.scope;
  const onZombie = castShot(world, dx, dz, scoped ? Math.tan(player.pitch) : 0, maxT, scoped, null);
  const t = Math.max(onZombie ? zray.t : ray.t, P.muzzleForward);
  out.x = player.x + dx * t;
  out.z = player.z + dz * t;
  out.dist = t - P.muzzleForward;
  out.hit = ray.hit || onZombie;
  return out;
}
