import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { explode, blastDamage } from '../js/sim/explosions.js';
import { createRng } from '../js/sim/rng.js';
import { BodyPool, MOVING, RESTING } from '../js/sim/bodies.js';

const STEP = CONFIG.sim.step;
const G = CONFIG.grenade;
const K = CONFIG.canister;

const newWorld = () => createWorld(CONFIG, createRng(11));
// seconds 동안 진행하며 사건을 { step, type, ... }로 모은다.
function run(world, seconds, patch = {}, log = []) {
  const input = { ...createInput(), ...patch };
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ step: Math.round(world.time / STEP), type: e.type, index: e.index, material: e.material, x: e.x, z: e.z, damage: e.damage, hp: e.hp, radius: e.radius });
    }
  }
  return log;
}
// 가스통을 모두 치워서 수류탄 폭발만 따로 본다.
function noCanisters(world) {
  for (const c of world.targets.canisters) { c.alive = false; c.solid.active = false; }
  return world;
}

test('피해는 중심 120에서 반경 끝 0까지 거리에 비례해 줄어든다', () => {
  assert.equal(blastDamage(120, 3.5, 0), 120);
  assert.equal(blastDamage(120, 3.5, 1.75), 60);
  assert.equal(blastDamage(120, 3.5, 3.5), 0);
  assert.equal(blastDamage(120, 3.5, 5), 0);
  assert.equal(blastDamage(100, 3.0, 1.5), 50);
});

test('수류탄: 1.75m 안의 상자는 한 번에 부서지고, 그보다 멀면 내구도만 깎인다', () => {
  for (const [d, alive, hp] of [[1.0, false, 0], [1.75, false, 0], [2.0, true, 60 - blastDamage(120, 3.5, 2.0)], [3.4, true, 60 - blastDamage(120, 3.5, 3.4)]]) {
    const world = noCanisters(newWorld());
    const crate = world.targets.crates[3]; // 15m 선 상자(주변에 다른 표적이 멀다)
    world.events.clear();
    explode(world, crate.x - d, 0.1, crate.z, 'grenade');
    assert.equal(crate.alive, alive, `거리 ${d}m`);
    assert.equal(crate.hp, hp, `거리 ${d}m 내구도`);
  }
});

test('수류탄: 반경(3.5m) 밖의 표적은 영향이 없다', () => {
  const world = noCanisters(newWorld());
  const crate = world.targets.crates[3];
  const board = world.targets.boards[2];
  world.events.clear();
  explode(world, crate.x - 3.6, 0.1, crate.z, 'grenade'); // 15m 상자에서 3.6m(반경 바로 밖), 다른 표적은 더 멀다
  assert.equal(crate.hp, 60);
  assert.equal(board.hp, 30);
  assert.equal(world.events.count, 1, '폭발 사건만 있다');
  assert.equal(world.events.items[0].type, 'explosion');
  assert.equal(world.events.items[0].radius, 3.5);
});

test('수류탄: 2.6m 안의 표적판은 쓰러지고, 3초 뒤 복귀한다', () => {
  const world = noCanisters(newWorld());
  const board = world.targets.boards[2];
  world.events.clear();
  explode(world, board.x + 2.6, 0.1, board.z, 'grenade');
  assert.equal(board.down, true);
  const far = noCanisters(newWorld());
  far.events.clear();
  explode(far, far.targets.boards[2].x + 2.8, 0.1, far.targets.boards[2].z, 'grenade');
  assert.equal(far.targets.boards[2].down, false);
  assert.equal(far.targets.boards[2].hp, 30 - blastDamage(120, 3.5, 2.8));
  const log = run(world, 3.1);
  assert.ok(log.some((e) => e.type === 'boardUp'));
  assert.equal(board.down, false);
});

test('방벽과 벽은 폭발에도 파괴되지 않는다', () => {
  const world = noCanisters(newWorld());
  const barrier = world.targets.barriers[0];
  world.events.clear();
  explode(world, barrier.x, 0.1, barrier.z + 0.5, 'grenade');
  explode(world, CONFIG.arena.halfWidth - 0.3, 0.1, -3, 'grenade');
  assert.equal(barrier.solid.active, true);
  assert.ok(world.targets.walls.every((w) => w.solid.active));
});

test('가스통은 총알 3발에 폭발한다 (완료 기준)', () => {
  const world = newWorld();
  const can = world.targets.canisters[0]; // 5m
  world.player.x = can.x; // 정면
  const log = run(world, 0.5, { fire: true });
  const hits = log.filter((e) => e.type === 'canisterHit' && e.index === 0);
  assert.deepEqual(hits.map((e) => e.hp), [20, 10, 0]);
  const boom = log.find((e) => e.type === 'explosion');
  assert.ok(boom, '폭발했다');
  assert.equal(boom.material, 'canister');
  assert.equal(boom.step, hits[2].step, '3발째와 같은 스텝에 즉시 폭발');
  assert.deepEqual([boom.x, boom.z], [can.x, can.z]);
  assert.equal(boom.radius, 3.0);
  assert.equal(can.alive, false);
  assert.equal(can.solid.active, false, '터진 자리는 탄이 통과한다');
});

test('5m 가스통을 터뜨리면 나머지 5개가 0.15초 간격으로 연달아 터진다 (완료 기준)', () => {
  const world = newWorld();
  world.player.x = K.x;
  const log = run(world, 0.3, { fire: true });
  run(world, 1.2, {}, log);
  const booms = log.filter((e) => e.type === 'explosion');
  assert.equal(booms.length, 6);
  assert.deepEqual(booms.map((e) => -e.z), [5, 7.5, 10, 12.5, 15, 17], '가까운 것부터 차례로');
  for (let i = 1; i < booms.length; i++) {
    assert.equal(booms[i].step - booms[i - 1].step, 9, `${i + 1}번째는 앞 폭발 0.15초(9스텝) 뒤`);
  }
  assert.ok(world.targets.canisters.every((c) => !c.alive));
  assert.equal(world.stats.explosions, 6);
  // 총알이 닿지 않는 17m 가스통까지 터졌다.
  assert.ok(17 > CONFIG.weapon.range);
});

test('연쇄 폭발이 옆의 상자·표적판도 함께 부수고 쓰러뜨린다', () => {
  const world = newWorld();
  world.player.x = K.x;
  run(world, 1.5, { fire: true });
  const t = world.targets;
  assert.equal(t.crates[1].alive, false, '5m 오른쪽 상자(가스통에서 0.7m)');
  assert.equal(t.boards[0].down || t.boards[0].hp === 30, true); // 쓰러졌거나, 이미 3초가 지나 복귀
  assert.equal(t.crates[0].alive, true, '5m 왼쪽 상자(2.5m)는 깎이기만 한다');
  assert.ok(t.crates[0].hp < 60);
  assert.ok(t.barriers.every((b) => b.solid.active));
});

test('가스통이 전부 터지면 8초 뒤 다시 채워진다 (완료 기준)', () => {
  const world = newWorld();
  world.player.x = K.x;
  const log = run(world, 0.3, { fire: true });
  run(world, 1.0, {}, log);
  const last = log.filter((e) => e.type === 'explosion').pop();
  run(world, 9, {}, log);
  const back = log.find((e) => e.type === 'canistersRespawn');
  assert.ok(back);
  assert.equal(back.step - last.step, Math.round(8 / STEP), '마지막 폭발에서 정확히 8초 뒤');
  assert.ok(world.targets.canisters.every((c) => c.alive && c.hp === 30 && c.solid.active && c.explodeAt === -1));
});

test('수류탄 폭발도 반경 안의 가스통을 터뜨려 연쇄가 시작된다', () => {
  const world = newWorld();
  world.events.clear();
  world.time = 1;
  explode(world, K.x + 2.9, 0.1, -10, 'grenade'); // 10m 가스통에서 2.9m (피해는 20뿐이지만 반경 안)
  const log = run(world, 1.5);
  const booms = log.filter((e) => e.type === 'explosion');
  assert.equal(booms.length, 6, '10m에서 시작해 양쪽으로 번진다');
  assert.equal(-booms[0].z, 10);
});

test('반경 밖의 가스통은 터지지 않는다', () => {
  const world = newWorld();
  world.events.clear();
  explode(world, K.x + 3.6, 0.1, -10, 'grenade'); // 수류탄 반경 3.5m 바로 밖
  const log = run(world, 1);
  assert.equal(log.filter((e) => e.type === 'explosion').length, 0);
  assert.ok(world.targets.canisters.every((c) => c.alive));
});

test('폭발 자리마다 크레이터가 기록되고, 12개를 넘으면 오래된 것부터 사라진다 (완료 기준)', () => {
  const world = noCanisters(newWorld());
  for (let i = 0; i < 12; i++) { world.events.clear(); explode(world, i * 0.5 - 3, 0.1, 2, 'grenade'); }
  const used = () => world.craters.list.filter((c) => c.used);
  assert.equal(used().length, 12);
  assert.deepEqual(used().map((c) => c.x), Array.from({ length: 12 }, (_, i) => i * 0.5 - 3));
  assert.ok(used().every((c) => c.r === G.craterRadius && c.z === 2));
  world.events.clear();
  explode(world, 4.5, 0.1, 3, 'grenade'); // 13번째
  assert.equal(used().length, 12, '상한 12개');
  assert.equal(used().some((c) => c.x === -3), false, '가장 오래된 것이 사라졌다');
  assert.equal(used().some((c) => c.x === 4.5 && c.z === 3), true);
  assert.equal(world.events.items[0].index, 0, '가장 오래된 칸(0번)을 다시 썼다');
});

test('가스통 크레이터는 수류탄보다 조금 작다', () => {
  const world = newWorld();
  world.events.clear();
  explode(world, 2, 0.1, 2, 'canister');
  assert.equal(world.craters.list[0].r, K.craterRadius);
  assert.ok(K.craterRadius < G.craterRadius);
});

test('폭풍: 반경 안에 멈춰 있던 파편·탄피가 바깥으로 밀려난다', () => {
  const pool = new BodyPool(8, { ...CONFIG.physics });
  const near = pool.spawn(1, 0.02, 0, 0, 0, 0, 0.3, 0.04, 0.1, 0, 0, 0);
  const far = pool.spawn(6, 0.02, 0, 0, 0, 0, 0.3, 0.04, 0.1, 0, 0, 0);
  for (let s = 0; s < 120; s++) pool.step(STEP);
  assert.equal(pool.state[near], RESTING);
  assert.equal(pool.moving, 0);
  const pushed = pool.blast(0, 0, 3.5, CONFIG.explosion.blastSpeed, CONFIG.explosion.blastLift);
  assert.equal(pushed, 1);
  assert.equal(pool.state[near], MOVING);
  assert.equal(pool.state[far], RESTING, '반경 밖은 그대로');
  assert.ok(pool.vel[near * 3] > 3, '폭발 반대쪽(+x)으로 밀린다');
  assert.ok(pool.vel[near * 3 + 1] > 1, '위로 뜬다');
  for (let s = 0; s < 600; s++) pool.step(STEP);
  assert.equal(pool.state[near], RESTING, '날아간 뒤 다시 멈춘다');
  assert.ok(pool.pos[near * 3] > 2, `더 멀리 가 있다: x=${pool.pos[near * 3].toFixed(2)}`);
  assert.equal(pool.pos[far * 3], 6);
});

test('가스 누출: 총알에 맞고 버틴 가스통은 맞은 자리에서 가스가 샌다', () => {
  const world = newWorld();
  const can = world.targets.canisters[0];
  world.player.x = can.x;
  assert.equal(can.leakCount, 0, '처음에는 새지 않는다');
  const log = run(world, STEP, { fire: true }); // 1발
  const hit = log.find((e) => e.type === 'canisterHit');
  const leak = log.find((e) => e.type === 'canisterLeak');
  assert.ok(hit && leak);
  assert.equal(can.leakCount, 1);
  assert.deepEqual([can.leaks[0].x, can.leaks[0].z], [hit.x, hit.z], '새는 자리 = 맞은 자리');
  assert.ok(can.leaks[0].y > 0 && can.leaks[0].y < K.height, '가스통 높이 안');
  assert.deepEqual([can.leaks[0].nx, can.leaks[0].nz], [0, 1], '맞은 면의 바깥(사수 쪽)으로 뿜는다');
  assert.equal(can.alive, true);
  assert.equal(can.explodeAt, -1, '새기만 하고 터지지는 않는다');
  run(world, 20, {}); // 20초를 기다려도
  assert.equal(can.alive, true, '새는 가스통이 저절로 터지지는 않는다');
  assert.equal(can.leakCount, 1);
});

test('가스 누출: 두 번째 총알구멍까지 새고, 세 번째에 터지면 멎는다', () => {
  const world = newWorld();
  const can = world.targets.canisters[0];
  world.player.x = can.x;
  const log = run(world, 0.5, { fire: true });
  assert.equal(log.filter((e) => e.type === 'canisterLeak' && e.index === 0).length, 2, '1·2발째에만 구멍이 난다');
  assert.equal(can.alive, false);
  assert.equal(can.leakCount, 0, '터지면 새던 자리도 사라진다');
});

test('가스 누출: 다시 채워진 가스통은 새지 않는다', () => {
  const world = newWorld();
  const can = world.targets.canisters[5]; // 17m: 총알이 닿지 않으므로 5m를 한 발만 맞힌 뒤 연쇄로 터뜨린다
  world.player.x = K.x;
  run(world, STEP, { fire: true });
  assert.equal(world.targets.canisters[0].leakCount, 1);
  run(world, 0.5, { fire: true });
  run(world, 10, {});
  assert.ok(world.targets.canisters.every((c) => c.alive && c.leakCount === 0));
  assert.equal(can.leakCount, 0);
});

test('가스 누출: 폭발에 휘말려 터지는 가스통에는 구멍이 생기지 않는다', () => {
  const world = newWorld();
  world.events.clear();
  world.time = 1;
  explode(world, K.x + 1, 0.1, -10, 'grenade');
  const log = run(world, 1.5);
  assert.equal(log.filter((e) => e.type === 'canisterLeak').length, 0);
});
