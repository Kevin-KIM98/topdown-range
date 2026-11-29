import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWorld, createInput, stepWorld, aimLine } from '../js/sim/world.js';
import { spawnZombie, damageZombie } from '../js/sim/zombies.js';
import { zombiesLeft } from '../js/sim/game.js';
import { explode, blastDamage } from '../js/sim/explosions.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const Z = CONFIG.zombie;
const T = Z.types;
const P = CONFIG.player;

const newWorld = (seed = 3) => createWorld(CONFIG, createRng(seed));
function run(world, seconds, patch = {}, log = []) {
  const input = { ...createInput(), ...patch };
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, input, STEP);
    input.startWaves = false; // 버튼은 한 번만 눌린다
    input.restart = false;
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ step: Math.round(world.time / STEP), type: e.type, index: e.index, material: e.material, damage: e.damage, hp: e.hp, x: e.x, z: e.z });
    }
  }
  return log;
}
// 웨이브를 시작한 세계(좀비가 나오기 직전). 표적을 치워서 좀비 움직임만 볼 수도 있다.
function waveWorld(seed = 3, clear = false) {
  const world = newWorld(seed);
  if (clear) for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
  stepWorld(world, { ...createInput(), startWaves: true }, STEP);
  return world;
}
const living = (world) => world.zombies.list.filter((q) => q.live && !q.dying);
// 웨이브 진행을 멈추고(더 안 나오게) 좀비 한 마리만 놓는다.
function lone(type, x, z, clear = true) {
  const world = waveWorld(3, clear);
  world.game.queue = [];
  for (const q of world.zombies.list) { q.live = false; q.dying = false; }
  world.zombies.alive = 0;
  world.events.clear();
  const zb = spawnZombie(world, type, x, z);
  world.game.queue = ['walker']; // 웨이브가 끝난 것으로 치지 않게 한 마리 남겨 둔다
  world.game.spawnLeft = 1e9;
  return { world, zb };
}

test('"웨이브 시작"을 누르기 전에는 좀비가 없고 사수는 다치지 않는다 (완료 기준)', () => {
  const world = newWorld();
  const log = run(world, 30, { fire: true });
  assert.equal(world.game.mode, 'practice');
  assert.equal(world.zombies.alive, 0);
  assert.equal(log.some((e) => e.type === 'zombieSpawn'), false);
  // 연습 상태에서는 자기 폭발에도 다치지 않는다.
  world.events.clear();
  explode(world, world.player.x, 0.1, world.player.z, 'grenade');
  assert.equal(world.player.hp, P.maxHp);
});

test('누르면 출입구에서 0.6초마다 한 마리씩 나와 사수 쪽으로 온다 (완료 기준)', () => {
  const world = newWorld();
  const log = run(world, 6, { startWaves: true });
  assert.equal(world.game.mode, 'wave');
  assert.equal(world.game.wave, 1);
  const spawns = log.filter((e) => e.type === 'zombieSpawn');
  assert.equal(spawns.length, 8, '1웨이브는 8마리');
  assert.ok(spawns.every((e) => e.material === 'walker'));
  for (let i = 1; i < spawns.length; i++) assert.equal(spawns[i].step - spawns[i - 1].step, 36, '0.6초(36스텝) 간격');
  const doors = CONFIG.waves.doors;
  assert.ok(spawns.every((e) => doors.some((d) => d.x === e.x && d.z === e.z)), '출입구 3곳에서만 나온다');
  assert.ok(new Set(spawns.map((e) => e.x)).size >= 2, '여러 출입구를 쓴다');
  // 사수(0,0) 쪽으로 다가온다.
  const d0 = living(world).map((q) => Math.hypot(q.x, q.z));
  run(world, 2);
  const d1 = living(world).map((q) => Math.hypot(q.x, q.z));
  assert.ok(d1.every((d, i) => d < d0[i] - 1), '2초 뒤 모두 더 가까워졌다');
});

test('걷는 속도는 종류별로 표와 같다', () => {
  for (const type of ['walker', 'runner', 'brute']) {
    const { world, zb } = lone(type, 0, -15);
    run(world, 2);
    const moved = -15 - zb.z;
    assert.ok(Math.abs(Math.abs(moved) - T[type].speed * 2) < 0.02, `${type}: 2초에 ${Math.abs(moved).toFixed(2)}m`);
  }
});

test('닿으면 0.35초 뜸을 들인 뒤 때리고, 그 뒤 정해진 간격으로 때린다 (완료 기준)', () => {
  const { world, zb } = lone('walker', 0, -3);
  const log = run(world, 6);
  const hits = log.filter((e) => e.type === 'playerHit');
  const attacks = log.filter((e) => e.type === 'zombieAttack');
  assert.ok(hits.length >= 3);
  assert.ok(hits.every((e) => e.damage === 10));
  assert.equal(hits[0].step - attacks[0].step, Math.round(Z.attackWindup / STEP), '뜸 0.35초 뒤 첫 타격');
  for (let i = 1; i < hits.length; i++) assert.equal(hits[i].step - hits[i - 1].step, 60, '1.0초마다');
  assert.equal(world.player.hp, P.maxHp - hits.length * 10);
  // 닿을 거리에서 멈춘다(사수와 겹치지 않는다).
  const d = Math.hypot(zb.x - world.player.x, zb.z - world.player.z);
  assert.ok(d >= zb.radius + world.player.radius - 1e-6 && d <= zb.radius + world.player.radius + Z.attackReach + 1e-6, `거리 ${d.toFixed(2)}`);
});

test('뜸 들이는 사이 사수가 빠지면 빗나간다', () => {
  const { world, zb } = lone('walker', 0, -1.2);
  const log = [];
  let attacked = false;
  for (let i = 0; i < 200 && !attacked; i++) { run(world, STEP, {}, log); attacked = log.some((e) => e.type === 'zombieAttack'); }
  assert.ok(attacked);
  run(world, 0.34, { moveZ: 1 }, log); // 뒤로 물러난다(초속 4m > 좀비 1.5m)
  run(world, 0.2, { moveZ: 1 }, log);
  assert.equal(log.some((e) => e.type === 'playerHit'), false);
  assert.equal(world.player.hp, P.maxHp);
  assert.ok(zb.live);
});

test('총알에 맞으면 체력이 줄고, 걷는 좀비는 6발에 쓰러져 사라진다 (완료 기준)', () => {
  const { world, zb } = lone('walker', 0, -6);
  const log = run(world, 1.2, { fire: true });
  const hits = log.filter((e) => e.type === 'zombieHit');
  assert.deepEqual(hits.map((e) => e.hp), [50, 40, 30, 20, 10, 0]);
  const die = log.find((e) => e.type === 'zombieDie');
  assert.ok(die);
  assert.equal(zb.dying, true);
  assert.equal(world.zombies.alive, 0);
  assert.equal(log.filter((e) => e.type === 'shot').length > 6, true);
  // 쓰러진 뒤에는 맞지 않는다(총알이 통과한다).
  assert.equal(hits.length, 6);
  // 쓰러진 순간부터 2.4초(쓰러지는 0.4초 + 누워 있는 2초) 뒤 사라진다.
  const since = () => (Math.round(world.time / STEP) - die.step) * STEP;
  run(world, Z.fallTime + Z.corpseTime - 0.1 - since());
  assert.equal(zb.live, true, '2.3초에는 아직 누워 있다');
  run(world, 0.2);
  assert.equal(zb.live, false, '2.4초가 지나면 사라진다');
});

test('종류별 체력: 뛰는 좀비 4발, 덩치 좀비 25발', () => {
  for (const [type, shots] of [['runner', 4], ['brute', 25]]) {
    const { world, zb } = lone(type, 0, -9);
    world.weapon.cfg = { ...CONFIG.weapon, spreadMax: 0.01, spreadPerShot: 0 }; // 빗나가지 않게
    let n = 0;
    for (let i = 0; i < 600 && !zb.dying; i++) {
      if (world.weapon.ammo === 0) world.weapon.ammo = 30;
      // 좀비를 제자리에 묶어 두고 쏜다.
      zb.x = 0; zb.z = -9; zb.kx = 0; zb.kz = 0;
      stepWorld(world, { ...createInput(), fire: true }, STEP);
      for (let k = 0; k < world.events.count; k++) if (world.events.items[k].type === 'zombieHit') n += 1;
    }
    assert.equal(n, shots, type);
  }
});

test('총알은 처음 닿은 좀비에서 멈춘다', () => {
  const { world, zb } = lone('walker', 0, -4);
  const back = spawnZombie(world, 'walker', 0, -6);
  run(world, STEP, { fire: true });
  assert.equal(zb.hp, 50);
  assert.equal(back.hp, 60, '뒤에 있는 좀비는 맞지 않는다');
  // 조준선(레이저)도 좀비에서 끊긴다.
  const o = {};
  aimLine(world, o);
  assert.equal(o.hit, true);
  assert.ok(o.dist < 4);
});

test('맞으면 멈칫하고 밀린다. 덩치는 멈칫하지 않는다', () => {
  const a = lone('walker', 0, -8);
  const z0 = a.zb.z;
  run(a.world, STEP, { fire: true });
  assert.ok(a.zb.stagger > 0);
  run(a.world, 0.1);
  assert.ok(a.zb.z < z0 + 0.02, `걷는 좀비는 0.1초 동안 다가오지 못하고 밀린다: ${z0} → ${a.zb.z.toFixed(3)}`);
  const b = lone('brute', 0, -8);
  run(b.world, STEP, { fire: true });
  assert.equal(b.zb.stagger, 0, '덩치는 멈칫하지 않는다');
  run(b.world, 0.5);
  assert.ok(b.zb.z > -8 + T.brute.speed * 0.5 * 0.7, '덩치는 맞으면서도 계속 걸어온다');
});

test('좀비는 벽·표적을 뚫지 않고 돌아서 사수에게 온다 (완료 기준)', () => {
  // 방벽(3.2, -5) 바로 뒤에서 출발 → 사수는 방벽 앞(3.2, -2)
  const { world, zb } = lone('walker', 3.2, -7, false);
  world.player.x = 3.2; world.player.z = -2;
  const solids = world.targets.solids.filter((s) => s.active);
  let reached = false;
  for (let i = 0; i < Math.round(12 / STEP) && !reached; i++) {
    stepWorld(world, createInput(), STEP);
    for (const s of solids) {
      const cx = Math.max(s.minX, Math.min(zb.x, s.maxX));
      const cz = Math.max(s.minZ, Math.min(zb.z, s.maxZ));
      assert.ok(Math.hypot(zb.x - cx, zb.z - cz) >= zb.radius - 1e-6, `${s.kind}에 파고듦 (${zb.x.toFixed(2)}, ${zb.z.toFixed(2)})`);
    }
    reached = Math.hypot(zb.x - world.player.x, zb.z - world.player.z) <= zb.radius + P.radius + Z.attackReach + 1e-6;
  }
  assert.ok(reached, `방벽을 돌아 사수에게 닿았다 (마지막 위치 ${zb.x.toFixed(2)}, ${zb.z.toFixed(2)})`);
});

test('어디서 나오든 표적 사이를 지나 사격선의 사수에게 닿는다(끼어서 멈추지 않는다)', () => {
  for (const door of CONFIG.waves.doors) {
    for (const px of [-4.5, -1.6, 0, 1.6, 3.2]) {
      const { world, zb } = lone('walker', door.x, door.z, false);
      world.player.x = px; world.player.z = 1;
      let reached = false;
      for (let i = 0; i < Math.round(40 / STEP) && !reached; i++) {
        stepWorld(world, createInput(), STEP);
        reached = Math.hypot(zb.x - world.player.x, zb.z - world.player.z) <= zb.radius + P.radius + Z.attackReach + 1e-6;
      }
      assert.ok(reached, `출입구 x=${door.x} → 사수 x=${px}: 마지막 위치 (${zb.x.toFixed(2)}, ${zb.z.toFixed(2)})`);
    }
  }
});

test('덩치 좀비도 표적 사이를 지나온다', () => {
  for (const door of CONFIG.waves.doors) {
    const { world, zb } = lone('brute', door.x, door.z, false);
    world.player.x = 0; world.player.z = 1;
    let reached = false;
    for (let i = 0; i < Math.round(60 / STEP) && !reached; i++) {
      stepWorld(world, createInput(), STEP);
      reached = Math.hypot(zb.x - world.player.x, zb.z - world.player.z) <= zb.radius + P.radius + Z.attackReach + 1e-6;
    }
    assert.ok(reached, `출입구 x=${door.x}: 마지막 위치 (${zb.x.toFixed(2)}, ${zb.z.toFixed(2)})`);
  }
});

test('좀비끼리 겹치지 않는다 (완료 기준)', () => {
  const world = waveWorld(5, true);
  run(world, 12); // 1웨이브 8마리가 사수 주위로 몰려든다
  const zs = living(world);
  assert.equal(zs.length, 8);
  for (let i = 0; i < zs.length; i++) {
    for (let j = i + 1; j < zs.length; j++) {
      const d = Math.hypot(zs[i].x - zs[j].x, zs[i].z - zs[j].z);
      assert.ok(d >= zs[i].radius + zs[j].radius - 0.06, `좀비 ${i}·${j} 거리 ${d.toFixed(2)}`);
    }
    const dp = Math.hypot(zs[i].x - world.player.x, zs[i].z - world.player.z);
    assert.ok(dp >= zs[i].radius + P.radius - 1e-6, '사수와도 겹치지 않는다');
  }
});

test('사수는 살아 있는 좀비를 뚫고 지나갈 수 없다', () => {
  const { world, zb } = lone('brute', 0, -3);
  zb.x = 0; zb.z = -3;
  world.game.mode = 'practice'; // 좀비를 세워 두고(움직이지 않게) 사수만 걷는다
  for (let i = 0; i < 120; i++) stepWorld(world, { ...createInput(), moveZ: -1 }, STEP);
  const d = Math.hypot(world.player.x - zb.x, world.player.z - zb.z);
  assert.ok(d >= zb.radius + P.radius - 1e-6, `거리 ${d.toFixed(2)}`);
  assert.ok(world.player.z > -3);
});

test('폭발 반경 안의 좀비는 거리에 따라 다치고 바깥으로 밀려난다 (완료 기준)', () => {
  const { world, zb } = lone('brute', 2, -10); // 덩치(체력 250): 한 번에 죽지 않는다
  const far = spawnZombie(world, 'walker', 6.5, -10); // 폭발에서 4.5m: 반경 밖
  world.events.clear();
  explode(world, 0, 0.1, -10, 'grenade'); // 덩치에서 2m
  assert.equal(zb.hp, 250 - blastDamage(120, 3.5, 2));
  assert.equal(far.hp, 60, '반경 밖은 그대로');
  assert.ok(zb.kx > 0.5, '폭발 반대쪽(+x)으로 밀린다');
  const near = lone('walker', 1, -10);
  near.world.events.clear();
  explode(near.world, 0, 0.1, -10, 'grenade'); // 1m: 피해 86 ≥ 체력 60
  assert.equal(near.zb.dying, true, '가까운 좀비는 한 번에 쓰러진다');
  // 가스통 폭발도 같다.
  const c = lone('walker', -1.6, -3.6, false);
  c.world.events.clear();
  explode(c.world, -1.6, 0.45, -5, 'canister'); // 1.4m → 피해 53
  assert.equal(c.zb.hp, 60 - blastDamage(100, 3, 1.4));
});

test('웨이브 중에는 자기 폭발에도 다친다(표적이 받는 피해의 절반)', () => {
  const { world } = lone('walker', 0, -15);
  world.events.clear();
  explode(world, 1.75, 0.1, 0, 'grenade'); // 사수에서 1.75m → 표적이라면 60
  assert.equal(world.player.hp, P.maxHp - 30);
});

test('5초 동안 맞지 않으면 초당 10씩 회복한다 (완료 기준)', () => {
  const { world, zb } = lone('walker', 0, -15);
  world.events.clear();
  explode(world, 0.5, 0.1, 0, 'grenade'); // 사수 체력을 깎는다
  const hurt = world.player.hp;
  assert.ok(hurt < P.maxHp && hurt > 0);
  zb.live = false; world.zombies.alive = 0; // 좀비는 치운다
  run(world, 4.9);
  assert.equal(world.player.hp, hurt, '4.9초까지는 그대로');
  run(world, 1.1);
  assert.ok(Math.abs(world.player.hp - (hurt + 10)) < 0.4, `6초에 약 +10: ${world.player.hp.toFixed(1)}`);
  run(world, 20);
  assert.equal(world.player.hp, P.maxHp, '가득 차면 멈춘다');
});

test('체력이 0이 되면 패배하고, 조작이 멈춘다. "다시 하기"로 처음 상태가 된다 (완료 기준)', () => {
  const { world, zb } = lone('brute', 0, -1.5);
  const log = run(world, 12, { fire: false });
  assert.equal(world.player.hp, 0);
  assert.equal(world.game.mode, 'lost');
  assert.ok(log.some((e) => e.type === 'gameLost'));
  assert.equal(log.filter((e) => e.type === 'playerHit').length, 4, '덩치(25 피해) 4대');
  // 패배 뒤에는 움직이거나 쏠 수 없고, 좀비도 멈춘다.
  const px = world.player.x, zx = zb.x, zz = zb.z, ammo = world.weapon.ammo;
  run(world, 1, { moveX: 1, fire: true });
  assert.equal(world.player.x, px);
  assert.equal(world.weapon.ammo, ammo);
  assert.deepEqual([zb.x, zb.z], [zx, zz]);
  // 그사이 표적을 건드려 둔다 → 다시 하기로 모두 처음대로
  world.targets.crates[0].alive = false; world.targets.crates[0].solid.active = false;
  world.weapon.ammo = 3;
  world.grenades.count = 1;
  const again = run(world, STEP, { restart: true });
  assert.ok(again.some((e) => e.type === 'reset'));
  assert.equal(world.game.mode, 'practice');
  assert.equal(world.player.hp, P.maxHp);
  assert.deepEqual([world.player.x, world.player.z], [P.startX, P.startZ]);
  assert.equal(world.zombies.alive, 0);
  assert.equal(world.zombies.list.some((q) => q.live), false);
  assert.equal(world.weapon.ammo, CONFIG.weapon.magazine);
  assert.equal(world.grenades.count, CONFIG.grenade.max);
  assert.ok(world.targets.crates.every((c) => c.alive && c.hp === 60));
  assert.ok(world.targets.canisters.every((c) => c.alive && c.hp === 30));
  assert.equal(world.craters.list.some((c) => c.used), false);
});

test('"다시 하기"는 결과 화면에서만 듣는다', () => {
  const world = waveWorld();
  run(world, 3, { restart: true });
  assert.equal(world.game.mode, 'wave', '웨이브 중에는 무시');
});

test('웨이브마다 표의 수만큼 나오고, 다 잡으면 5초 뒤 다음 웨이브. 5웨이브를 넘기면 승리 (완료 기준)', () => {
  const world = newWorld(8);
  for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
  const log = [];
  stepWorld(world, { ...createInput(), startWaves: true }, STEP);
  for (let k = 0; k < world.events.count; k++) log.push({ step: Math.round(world.time / STEP), type: world.events.items[k].type, index: world.events.items[k].index, material: world.events.items[k].material });
  const perWave = [];
  let guard = 0;
  while (world.game.mode === 'wave' && guard++ < 60 * 400) {
    stepWorld(world, createInput(), STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ step: Math.round(world.time / STEP), type: e.type, index: e.index, material: e.material });
    }
    // 나오는 족족 잡는다(사수는 다치지 않게).
    world.player.hp = P.maxHp;
    for (const q of living(world)) damageZombie(world, q, 9999, 0, 1, 0, false, q.x, 1, q.z);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      if (e.type === 'zombieDie') log.push({ step: Math.round(world.time / STEP), type: 'zombieDie', material: e.material });
    }
  }
  assert.equal(world.game.mode, 'won');
  const starts = log.filter((e) => e.type === 'waveStart');
  const clears = log.filter((e) => e.type === 'waveClear');
  assert.deepEqual(starts.map((e) => e.index), [1, 2, 3, 4, 5]);
  assert.equal(clears.length, 5);
  for (let w = 1; w <= 5; w++) {
    const from = starts[w - 1].step;
    const to = w < 5 ? starts[w].step : Infinity;
    const sp = log.filter((e) => e.type === 'zombieSpawn' && e.step >= from && e.step < to);
    const count = (t) => sp.filter((e) => e.material === t).length;
    perWave.push([count('walker'), count('runner'), count('brute')]);
  }
  assert.deepEqual(perWave, [[8, 0, 0], [10, 4, 0], [12, 6, 1], [14, 10, 2], [16, 12, 4]]);
  for (let w = 1; w < 5; w++) {
    const gap = starts[w].step - clears[w - 1].step;
    assert.ok(Math.abs(gap - 300) <= 1, `${w}웨이브를 다 잡고 5초 뒤 다음 웨이브: ${(gap / 60).toFixed(2)}초`);
  }
  assert.ok(log.some((e) => e.type === 'gameWon'));
  assert.equal(world.zombies.spawned, 99);
});

test('남은 좀비 수 = 아직 안 나온 것 + 살아 있는 것', () => {
  const world = waveWorld(2, true);
  assert.equal(zombiesLeft(world), 8);
  run(world, 2);
  assert.equal(zombiesLeft(world), 8);
  const q = living(world)[0];
  damageZombie(world, q, 9999, 0, 1, 0, false, q.x, 1, q.z);
  assert.equal(zombiesLeft(world), 7);
});

test('동시에 살아 있는 좀비는 40마리를 넘지 않는다 (완료 기준)', () => {
  const world = waveWorld(4, true);
  // 상한을 시험하려고 아주 긴 웨이브를 넣는다(아무도 잡지 않는다).
  world.game.queue = Array.from({ length: 200 }, () => 'walker');
  let most = 0;
  for (let i = 0; i < 60 * 60; i++) {
    world.player.hp = P.maxHp;
    stepWorld(world, createInput(), STEP);
    most = Math.max(most, world.zombies.alive);
    assert.ok(world.zombies.list.filter((q) => q.live).length <= 40);
  }
  assert.equal(most, 40);
});

test('같은 씨앗값이면 한 판이 똑같이 흘러간다', () => {
  const play = () => {
    const world = waveWorld(21);
    const log = run(world, 20, { fire: true, moveX: 0.2 });
    return log.map((e) => `${e.step}:${e.type}:${e.material}:${e.hp}`).join('|');
  };
  assert.equal(play(), play());
});
