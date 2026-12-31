// 3-D: 거리 파괴 규칙 (design/plan-stage3.md 3-D)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { blastDamage, explode } from '../js/sim/explosions.js';
import { startMission, resetWorld } from '../js/sim/game.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const NEON = configForMap(CONFIG, 'crossing');
const C = CONFIG.destruction.car;
const B = CONFIG.destruction.barrier;

function run(world, seconds, hold = {}, once = {}) {
  const log = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, { ...createInput(), ...hold, ...(i === 0 ? once : {}) }, STEP);
    for (let k = 0; k < world.events.count; k++) log.push({ ...world.events.items[k], step: i });
  }
  return log;
}
const put = (world, x, z) => { const p = world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; };
const cars = (world) => world.targets.blocks.filter((b) => b.kind === 'car');
// 퍼짐 없이 정확히 쏘게 한다(발 수를 세는 테스트용)
const steady = (world) => { world.weapon.cfg = { ...world.weapon.cfg, spreadMin: 0, spreadMax: 0, spreadPerShot: 0 }; world.weapon.spread = 0; };
// 위쪽 차(중심 -2.9, -9) 옆 2m 지점에서 차를 본다
function atCar(seed = 1) {
  const world = createWorld(NEON, createRng(seed));
  put(world, 0, -9);
  steady(world);
  return { world, car: cars(world)[0], aim: { aiming: true, aimX: -1, aimZ: 0 } };
}

test('수치가 기획서와 같다', () => {
  assert.deepEqual([C.hp, C.smokeAt, C.burnAt, C.burnRate, C.radius, C.damage, C.respawn], [200, 0.5, 0.25, 12, 4.5, 160, 15]);
  assert.deepEqual([B.hp, B.respawn], [150, 10]);
  assert.ok(C.radius > CONFIG.grenade.radius && C.damage > CONFIG.grenade.damage, '차 폭발은 수류탄·가스통보다 크다');
});

test('사격장에서는 방벽이 부서지지 않는다(지금까지와 같다)', () => {
  const world = createWorld(CONFIG, createRng(1));
  assert.equal(world.targets.destruction, null);
  put(world, 3.2, 0);
  const log = run(world, 3, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.ok(log.filter((e) => e.type === 'shot' && e.hit && e.material === 'plastic').length >= 25);
  assert.equal(log.some((e) => e.type === 'barrierHit' || e.type === 'barrierBreak'), false);
  assert.ok(world.targets.barriers.every((b) => b.alive && b.solid.active && b.hp === Infinity));
  // 폭발에도 그대로다
  explode(world, 3.2, 0.5, -5, 'grenade');
  assert.ok(world.targets.barriers.every((b) => b.solid.active));
});

test('차: 쏘면 내구도가 줄고, 1/4 아래에서 불이 붙는다', () => {
  const { world, car, aim } = atCar();
  assert.equal(car.hp, 200);
  let log = run(world, 1, { ...aim, fire: true }); // 10발
  assert.equal(log.filter((e) => e.type === 'carHit').length, 10);
  assert.equal(car.hp, 100);
  assert.equal(car.burning, false);
  assert.equal(log.find((e) => e.type === 'carHit').damage, 10);
  log = run(world, 0.5, { ...aim, fire: true }); // 5발 더 → 50(15발째는 1.4초), 그 뒤 0.1초 동안 불에 1쯤 더 닳는다
  assert.ok(car.hp <= 50 && car.hp > 48.5, `내구도 ${car.hp}`);
  assert.equal(car.burning, true, '내구도 50(1/4)에서 불이 붙는다');
  assert.equal(log.filter((e) => e.type === 'carIgnite').length, 1);
  assert.equal(car.wrecked, false);
});

test('차: 불이 붙으면 더 쏘지 않아도 초당 12씩 닳아 4초쯤 뒤 폭발한다', () => {
  const { world, car, aim } = atCar();
  run(world, 1.5, { ...aim, fire: true }); // 15발 → 50, 불붙음
  assert.equal(car.burning, true);
  const before = car.hp;
  run(world, 1);
  assert.ok(Math.abs(before - car.hp - 12) < 0.3, `1초에 ${(before - car.hp).toFixed(2)} 닳는다`);
  put(world, 0, 0); // 멀리 물러난다
  const log = run(world, 4);
  const boom = log.find((e) => e.type === 'explosion');
  assert.ok(boom, '폭발한다');
  assert.equal(boom.material, 'car');
  assert.equal(boom.radius, 4.5);
  assert.equal(boom.damage, 160);
  assert.deepEqual([boom.x, boom.z], [car.x, car.z]);
  // 불붙은 순간(1.4초, 내구도 50)부터 50 / 12 = 4.17초 뒤: 앞에서 1.1초가 지났으므로 이번 구간의 3.07초 근처
  assert.ok(Math.abs(boom.step * STEP - (50 / 12 - 1.1)) < 0.05, `폭발 시각 ${(boom.step * STEP).toFixed(2)}초`);
  assert.equal(log.filter((e) => e.type === 'carWreck').length, 1);
});

test('차: 내구도 200을 다 깎으면 폭발하고(20발째), 잔해는 계속 길과 총알을 막는다', () => {
  const { world, car, aim } = atCar();
  const log = run(world, 2.5, { ...aim, fire: true });
  const boom = log.find((e) => e.type === 'explosion');
  assert.ok(boom);
  // 15발(1.4초)에 불이 붙고, 그 뒤로는 총알과 불이 함께 깎아 20발이 되기 전에 터진다
  const hitsBefore = log.filter((e) => e.type === 'carHit' && e.step <= boom.step).length;
  assert.ok(hitsBefore >= 18 && hitsBefore <= 20, `${hitsBefore}발`);
  assert.equal(car.wrecked, true);
  assert.equal(car.burning, false);
  assert.equal(car.hp, 0);
  assert.equal(car.solid.active, true, '잔해가 남는다');
  // 잔해: 총알은 여전히 막히지만 더 닳지 않는다
  world.weapon.ammo = 30;
  const after = run(world, 0.5, { ...aim, fire: true });
  const shots = after.filter((e) => e.type === 'shot');
  assert.ok(shots.length >= 4 && shots.every((s) => s.hit && s.material === 'metal' && Math.abs(s.x + 2.0) < 1e-6));
  assert.equal(after.some((e) => e.type === 'carHit' || e.type === 'explosion'), false);
  // 잔해를 뚫고 지나갈 수 없다
  run(world, 3, { moveX: -1, moveZ: 0 });
  assert.ok(Math.abs(world.player.x - (-2.0 + NEON.player.radius)) < 1e-6);
});

test('차 폭발: 주변 상자·좀비가 거리에 따라 다치고, 웨이브 중에는 사수도 다친다', () => {
  const world = createWorld(NEON, createRng(1));
  startMission(world);
  world.game.queue = [];
  const car = cars(world)[0]; // (-2.9, -9)
  put(world, 0, -9); // 2.9m
  const near = spawnZombie(world, 'brute', -2.9, -5.5); // 차 중심에서 3.5m(차 앞쪽 거리)
  const far = spawnZombie(world, 'walker', 3.0, -9); // 5.9m → 반경 밖
  near.nextAttackAt = 1e9; far.nextAttackAt = 1e9;
  car.hp = 1; car.explodeAt = 0; // 바로 터지게
  const hpBefore = world.player.hp;
  const log = run(world, STEP);
  assert.ok(log.some((e) => e.type === 'explosion' && e.material === 'car'));
  assert.equal(near.hp, 250 - blastDamage(160, 4.5, 3.5));
  assert.equal(far.hp, 80, '반경 4.5m 밖은 다치지 않는다');
  assert.equal(hpBefore - world.player.hp, Math.round(blastDamage(160, 4.5, 2.9) * CONFIG.player.selfBlastRatio), '사수는 절반만 다친다');
  // 연습 상태에서는 사수가 다치지 않는다
  const w2 = createWorld(NEON, createRng(1));
  put(w2, 0, -9);
  cars(w2)[0].explodeAt = 0;
  run(w2, STEP);
  assert.equal(w2.player.hp, 100);
});

test('차 폭발: 반경 안의 가스통이 연쇄로 터지고, 다른 차도 피해를 받는다', () => {
  const world = createWorld(NEON, createRng(1));
  put(world, 12, 12); // 멀리
  const [a] = cars(world);
  const cans = world.targets.canisters;
  // 위쪽 차(-2.9, -9)와 위쪽 가스통 무리(1.0, -11)는 4.38m: 차 폭발 반경(4.5m) 안이다.
  assert.ok(Math.hypot(cans[0].x - a.x, cans[0].z - a.z) < 4.5);
  a.explodeAt = 0;
  const log = run(world, 1);
  const booms = log.filter((e) => e.type === 'explosion');
  assert.deepEqual(booms.map((e) => e.material), ['car', 'canister', 'canister']);
  assert.equal(booms[1].step - booms[0].step, Math.round(CONFIG.canister.chainDelay / STEP));
  // 다른 차를 옆에 놓고 터뜨리면: 거리만큼 닳고, 내구도가 다하면 0.15초 뒤 따라 터진다
  const w2 = createWorld(NEON, createRng(1));
  put(w2, 12, 12);
  const [c0, c1] = cars(w2);
  c1.x = c0.x + 3; c1.z = c0.z; // 3m 옆(판정 위치만 옮긴다)
  c0.explodeAt = 0;
  run(w2, STEP);
  assert.equal(c1.hp, 200 - blastDamage(160, 4.5, 3));
  c1.hp = 20;
  const w2log = (() => { explode(w2, c1.x + 1, 0.5, c1.z, 'grenade'); return run(w2, 0.5); })();
  assert.equal(c1.wrecked, true, '수류탄에 내구도가 다한 차도 폭발한다');
  assert.ok(w2log.some((e) => e.type === 'explosion' && e.material === 'car'));
});

test('차 폭발: 반경 안의 상자와 방벽도 거리에 따라 닳는다', () => {
  const world = createWorld(NEON, createRng(1));
  put(world, 12, 12);
  const car = cars(world)[0];
  const crate = world.targets.crates[0];
  const bar = world.targets.barriers[0];
  // 판정 위치만 차 옆으로 옮긴다(상자 2m, 방벽 3m)
  crate.x = car.x + 2; crate.z = car.z;
  bar.x = car.x; bar.z = car.z + 3;
  car.explodeAt = 0;
  run(world, STEP);
  assert.equal(crate.alive, false, '2m 옆 상자(내구도 60)는 피해 89에 부서진다');
  assert.equal(bar.hp, 150 - blastDamage(160, 4.5, 3));
});

test('방벽: 내구도 150(15발)이 다하면 부서져 사라지고, 그 자리를 쏘고 지나갈 수 있다', () => {
  const world = createWorld(NEON, createRng(1));
  steady(world);
  const bar = world.targets.barriers[0]; // (0, -3) — 사수(0,0)의 정면
  assert.equal(bar.hp, 150);
  const aim = { aiming: true, aimX: 0, aimZ: -1 };
  let log = run(world, 1.4, { ...aim, fire: true }); // 14발
  assert.equal(log.filter((e) => e.type === 'barrierHit').length, 14);
  assert.equal(bar.hp, 10);
  assert.equal(bar.alive, true);
  log = run(world, 0.1, { ...aim, fire: true }); // 15발째
  assert.equal(log.filter((e) => e.type === 'barrierBreak').length, 1);
  assert.equal(bar.alive, false);
  assert.equal(bar.solid.active, false);
  // 이제 총알이 지나간다(방벽 자리 z = -2.75에서 멈추지 않는다)
  world.weapon.ammo = 30;
  log = run(world, 0.5, { ...aim, fire: true });
  const shots = log.filter((e) => e.type === 'shot');
  assert.ok(shots.length >= 4 && shots.every((s) => s.z < -3.5), '방벽이 있던 자리를 지나간다');
  // 사수도 지나간다
  run(world, 1.5, { moveX: 0, moveZ: -1 });
  assert.ok(world.player.z < -4, `z = ${world.player.z.toFixed(2)}`);
});

test('방벽: 폭발에도 닳고, 부서지면 좀비가 그 길로 곧장 온다', () => {
  const world = createWorld(NEON, createRng(1));
  const bar = world.targets.barriers[0];
  explode(world, 0, 0.5, -4.5, 'grenade'); // 방벽에서 1.5m
  assert.equal(bar.hp, 150 - blastDamage(120, 3.5, 1.5));
  // 방벽이 서 있을 때: 정면에서 오는 좀비는 방벽을 돌아서 온다(x가 벌어진다)
  const walk = (broken) => {
    const w = createWorld(NEON, createRng(1));
    startMission(w);
    w.game.queue = [];
    if (broken) { const b = w.targets.barriers[0]; b.alive = false; b.solid.active = false; }
    const zb = spawnZombie(w, 'walker', 0, -8);
    let widest = 0;
    for (let i = 0; i < 60 * 8; i++) { w.player.hp = 100; stepWorld(w, createInput(), STEP); widest = Math.max(widest, Math.abs(zb.x)); }
    return widest;
  };
  assert.ok(walk(false) > 0.8, '방벽이 있으면 옆으로 돌아온다');
  assert.ok(walk(true) < 0.05, '방벽이 부서지면 곧장 온다');
});

test('건물과 끝 벽은 부서지지 않는다', () => {
  const world = createWorld(NEON, createRng(1));
  const log = run(world, 3, { fire: true, aiming: true, aimX: -1, aimZ: -1.4 });
  assert.ok(log.filter((e) => e.type === 'shot' && e.hit && e.material === 'concrete').length >= 25);
  explode(world, -3.5, 0.5, -3.5, 'grenade');
  assert.ok(world.targets.blocks.filter((b) => b.kind === 'building').every((b) => b.solid.active));
  assert.ok(world.targets.walls.every((w) => w.solid.active));
});

test('다시 채워지기: 차 3대가 모두 잔해가 되면 15초 뒤, 방벽 4개가 모두 부서지면 10초 뒤 새것으로', () => {
  const world = createWorld(NEON, createRng(1));
  put(world, 12, 0.5);
  const list = cars(world);
  list[0].explodeAt = 0;
  list[1].explodeAt = 0;
  run(world, 1);
  assert.equal(world.targets.carRespawnLeft, -1, '2대만 부서졌을 때는 기다리지 않는다');
  put(world, -12, 0.5);
  list[2].explodeAt = 0;
  run(world, STEP);
  assert.ok(list.every((c) => c.wrecked));
  assert.ok(Math.abs(world.targets.carRespawnLeft - 15) < 0.02);
  run(world, 14.9);
  assert.ok(list.every((c) => c.wrecked), '14.9초에는 아직 잔해');
  const log = run(world, 0.2);
  assert.equal(log.filter((e) => e.type === 'carsRespawn').length, 1);
  assert.ok(list.every((c) => !c.wrecked && !c.burning && c.hp === 200 && c.solid.active));
  // 방벽
  for (const b of world.targets.barriers) { b.hp = 1; }
  put(world, 0, 0);
  explode(world, 0, 0.5, 0, 'grenade'); // 가운데에서 터뜨리면 네 방벽(3m) 모두 피해 17 이상
  assert.ok(world.targets.barriers.every((b) => !b.alive));
  assert.ok(Math.abs(world.targets.barrierRespawnLeft - 10) < 1e-9);
  const log2 = run(world, 10.1);
  assert.equal(log2.filter((e) => e.type === 'barriersRespawn').length, 1);
  assert.ok(world.targets.barriers.every((b) => b.alive && b.hp === 150 && b.solid.active));
});

test('"다시 하기"를 하면 차·방벽이 처음 상태가 된다', () => {
  const world = createWorld(NEON, createRng(1));
  put(world, 12, 0.5);
  const list = cars(world);
  list[0].explodeAt = 0;
  list[1].hp = 40; list[1].burning = true;
  world.targets.barriers[2].alive = false; world.targets.barriers[2].solid.active = false;
  run(world, 0.5);
  resetWorld(world);
  assert.ok(list.every((c) => !c.wrecked && !c.burning && c.hp === 200 && c.explodeAt === -1));
  assert.ok(world.targets.barriers.every((b) => b.alive && b.hp === 150 && b.solid.active));
  assert.equal(world.targets.carRespawnLeft, -1);
});
