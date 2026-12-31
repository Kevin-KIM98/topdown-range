// 8단계: 들키면 숨어 있던 좀비가 계속 나온다(design/plan-stage8.md)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createField, computeField, PATH_FAR } from '../js/sim/pathfield.js';
import { startMission } from '../js/sim/game.js';
import { spawnZombie, damageZombie } from '../js/sim/zombies.js';
import { sightClear, setSuspect } from '../js/sim/stealth.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const R = CONFIG.reinforce;
const gapTo = (s, x, z) => Math.hypot(x - Math.max(s.minX, Math.min(x, s.maxX)), z - Math.max(s.minZ, Math.min(z, s.maxZ)));
const live = (world) => world.zombies.list.filter((q) => q.live && !q.dying);
const place = (world, x, z) => { const p = world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; };

// 미리 선 좀비가 없는 임무(맵의 물체는 그대로). 좀비를 직접 세워 규칙을 본다.
function mission(id, zombies = []) {
  const base = configForMap(CONFIG, id);
  const world = createWorld({ ...base, mission: { ...base.mission, zombies } }, createRng(8));
  startMission(world);
  world.events.clear();
  return world;
}
// 사수가 죽지 않게 체력을 채워 가며 돌린다. each(world)는 스텝마다 불린다. 사건 기록을 돌려준다.
function run(world, seconds, each = null, log = []) {
  const input = createInput();
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    world.player.hp = world.config.player.maxHp;
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ t: world.time, type: e.type, index: e.index, material: e.material, x: e.x, z: e.z, count: e.count, total: e.total });
    }
    if (each) each(world);
  }
  return log;
}
// 사수를 계속 보고 있는 좀비 하나(제자리에 붙잡아 둔다): "발견됨!"이 이어진다.
function watcher(world, dist = 6) {
  const p = world.player;
  // 사수 둘레에서 가려지지 않은 자리를 찾는다.
  for (let a = 0; a < 16; a++) {
    const x = p.x + Math.cos((a * Math.PI) / 8) * dist, z = p.z + Math.sin((a * Math.PI) / 8) * dist;
    if (!sightClear(world.targets.solids, x, z, p.x, p.z)) continue;
    if (world.targets.solids.some((s) => s.active && gapTo(s, x, z) < 0.7)) continue;
    const q = spawnZombie(world, 'brute', x, z);
    q.hold = { x, z };
    return q;
  }
  throw new Error('보이는 자리가 없다');
}
const hold = (world) => { for (const q of world.zombies.list) if (q.live && q.hold) { q.x = q.hold.x; q.z = q.hold.z; q.windup = -1; q.nextAttackAt = Infinity; } };

test('8단계: 나오는 자리 — 스테이지 10곳 모두 큰 물체의 벽 옆이고, 물체 속·맵 밖이 아니며, 사수에게 올 길이 있다', () => {
  for (const id of CONFIG.stages) {
    const config = configForMap(CONFIG, id);
    const world = createWorld(config);
    const { points } = world.reinforce;
    const A = config.arena;
    const solids = world.targets.solids;
    assert.ok(points.length >= 30, `${id}: 자리가 넉넉하다(${points.length})`);
    const field = createField(config, 0.55);
    computeField(field, solids, A, config.player.startX, config.player.startZ);
    for (const p of points) {
      assert.ok(Math.abs(p.x) < A.halfWidth && p.z > A.back && p.z < A.front, `${id}: 맵 안`);
      let nearest = Infinity;
      for (const s of solids) nearest = Math.min(nearest, gapTo(s, p.x, p.z));
      assert.ok(nearest >= R.wallGap - 0.06, `${id}: 물체와 겹치지 않는다(${nearest.toFixed(2)})`);
      const big = (s) => {
        const w = s.maxX - s.minX, d = s.maxZ - s.minZ;
        return s.kind === 'building' && ((s.height >= R.minHeight && Math.min(w, d) >= R.minSize) || (s.height >= R.bushHeight && Math.min(w, d) >= R.bushSize));
      };
      assert.ok(solids.some((s) => big(s) && gapTo(s, p.x, p.z) <= R.wallGap + 0.01), `${id}: 숨을 만큼 큰 물체의 벽 바로 옆`);
      const c = Math.floor((p.x - field.minX) / field.cell), r = Math.floor((p.z - field.minZ) / field.cell);
      assert.ok(field.dist[r * field.cols + c] < PATH_FAR, `${id}: 사수 출발 자리까지 길이 있다`);
    }
  }
  // 사격장(임무가 없는 맵)에는 자리가 없다.
  assert.equal(createWorld(CONFIG).reinforce.points.length, 0);
});

test('8단계: 들키지 않으면 60초가 지나도 한 마리도 더 나오지 않는다(의심만 받아도 안 나온다)', () => {
  for (const id of ['alley', 'harbor']) {
    const config = configForMap(CONFIG, id);
    const world = createWorld(config, createRng(8));
    startMission(world);
    const before = world.zombies.spawned;
    const input = createInput();
    for (let i = 0; i < Math.round(30 / STEP); i++) stepWorld(world, input, STEP);
    // 좀비 몇 마리가 소리를 듣고 살피러 온다(의심).
    let n = 0;
    for (const q of world.zombies.list) if (q.live && n < 3) { setSuspect(world, q, q.x + 2, q.z); n += 1; }
    for (let i = 0; i < Math.round(30 / STEP); i++) stepWorld(world, input, STEP);
    assert.equal(world.stealth.spotted, 0, `${id}: 들키지 않았다`);
    assert.equal(world.zombies.spawned, before, `${id}: 더 나오지 않는다`);
    assert.equal(world.reinforce.spawned, 0);
    assert.equal(world.reinforce.active, false);
  }
});

test('8단계: 발견되면 2초 뒤 첫 무리, 그 뒤로 스테이지 구간마다 정해진 간격·크기로 계속 나온다', () => {
  for (const [id, interval, size] of [['alley', 5, 3], ['market', 5, 3], ['school', 4, 4], ['street', 4, 4], ['hospital', 3, 5], ['harbor', 3, 5]]) {
    const world = mission(id);
    assert.deepEqual(world.reinforce.tier, { interval, size }, id);
    watcher(world);
    const t0 = world.time;
    // 나온 좀비는 바로 치운다(자리가 모자라 덜 나오는 일이 없게).
    const log = run(world, 2 + interval * 3 + 0.5, (w) => { hold(w); for (const q of w.zombies.list) if (q.live && q.reinforced) { q.live = false; w.zombies.alive -= 1; } });
    const groups = log.filter((e) => e.type === 'reinforce');
    assert.equal(groups.length, 4, `${id}: 무리 4번`);
    groups.forEach((g, i) => {
      assert.ok(Math.abs(g.t - t0 - (2 + interval * i)) < 0.05, `${id}: ${i + 1}번째 무리 시각 ${(g.t - t0).toFixed(2)}`);
      assert.equal(g.count, size, `${id}: 한 무리 ${size}마리`);
      assert.equal(g.total, size * (i + 1));
    });
    assert.equal(world.reinforce.active, true, '"증원 중"');
  }
});

test('8단계: 사수 10m 안에서는 나오지 않고, 가려진 자리가 있으면 그 자리에서 나온다. 나오는 0.5초 동안은 서 있기만 한다', () => {
  for (const id of ['alley', 'school', 'harbor']) {
    const world = mission(id);
    watcher(world);
    const p = world.player;
    const solids = world.targets.solids;
    const hidden = world.reinforce.points.filter((q) => {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      return d >= R.minDist && d <= R.maxDist && !sightClear(solids, q.x, q.z, p.x, p.z);
    }).length;
    assert.ok(hidden >= world.reinforce.tier.size, `${id}: 가려진 자리가 넉넉하다(${hidden})`);
    const log = run(world, 2.02, hold);
    const born = log.filter((e) => e.type === 'zombieSpawn');
    assert.equal(born.length, world.reinforce.tier.size);
    for (const e of born) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      assert.ok(d >= R.minDist - 1e-6 && d <= R.maxDist + 1e-6, `${id}: 10~28m (${d.toFixed(1)})`);
      assert.ok(!sightClear(solids, e.x, e.z, p.x, p.z), `${id}: 사수에게 안 보이는 자리`);
      assert.ok(world.reinforce.points.some((q) => q.x === e.x && q.z === e.z), '미리 뽑아 둔 자리');
    }
    const fresh = live(world).filter((q) => q.reinforced);
    assert.ok(fresh.every((q) => q.state === 'alert' && q.known && q.emerge > 0));
    const at = fresh.map((q) => [q.x, q.z]);
    run(world, R.emergeTime - 0.1, hold);
    fresh.forEach((q, i) => assert.deepEqual([q.x, q.z], at[i], '나오는 중에는 움직이지 않는다'));
    run(world, 1.5, hold);
    assert.ok(fresh.every((q) => q.emerge === 0));
    assert.ok(fresh.some((q, i) => Math.hypot(q.x - at[i][0], q.z - at[i][1]) > 1), '나온 뒤에는 달려온다');
  }
});

test('8단계: 살아 있는 좀비는 40마리를 넘지 않는다. 찼으면 기다렸다가 쓰러뜨리면 다시 나오고, 총수는 100마리를 넘겨도 계속 나온다', () => {
  const config = configForMap(CONFIG, 'harbor');
  const world = createWorld(config, createRng(8));
  startMission(world);
  assert.equal(world.zombies.alive, 40);
  // 들킨다: 가장 가까운 좀비를 사수 앞에 붙잡아 둔다.
  const p = world.player;
  const first = live(world)[0];
  first.x = p.x + 3; first.z = p.z; first.state = 'alert'; first.task = 'chase'; first.hold = { x: p.x + 3, z: p.z };
  run(world, 6, hold);
  assert.equal(world.reinforce.active, true);
  assert.equal(world.reinforce.spawned, 0, '40마리가 차 있으면 나오지 않는다');
  // 쓰러뜨리는 만큼 나온다.
  let max = 0;
  const kill = (w) => {
    hold(w);
    max = Math.max(max, w.zombies.alive, w.zombies.list.filter((q) => q.live).length);
    if (Math.round(w.time / STEP) % 40 !== 0) return;
    const q = w.zombies.list.find((z) => z.live && !z.dying && !z.hold);
    if (q) damageZombie(w, q, 9999, 1, 0, 0, false, q.x, 1, q.z);
  };
  run(world, 90, kill);
  assert.ok(world.reinforce.spawned > 100, `총수에 한도가 없다(${world.reinforce.spawned}마리)`);
  assert.ok(max <= 40, `한 번에 40마리까지(${max})`);
  assert.ok(world.zombies.alive >= 30, '쓰러뜨려도 다시 찬다');
});

test('8단계: 숨어서 따돌리면 증원이 멈추고, 나온 좀비는 나온 자리로 돌아가 선다. 다시 들키면 2초 뒤부터 다시 나온다', () => {
  const world = mission('school');
  const w = watcher(world);
  run(world, 6.5, hold); // 2초, 6초에 한 무리씩
  assert.equal(world.reinforce.groups, 2);
  // 지켜보던 좀비가 없어지고, 사수는 좀비들 눈에 안 띄는 먼 곳으로 간다.
  w.live = false; world.zombies.alive -= 1;
  const A = world.config.arena;
  // 좀비들은 사수가 마지막으로 보인 자리(지금 선 곳)로 모인다 → 거기서도, 좀비들에게서도 멀고 안 보이는 자리.
  const from = [...live(world).map((z) => [z.x, z.z]), [world.player.x, world.player.z]];
  const hide = world.reinforce.points
    .map((q) => ({ x: q.x, z: q.z, d: Math.min(...from.map(([x, z]) => Math.hypot(x - q.x, z - q.z))) }))
    .filter((q) => from.every(([x, z]) => !sightClear(world.targets.solids, x, z, q.x, q.z)))
    .sort((a, b) => b.d - a.d)[0];
  assert.ok(hide && hide.d > 14 && Math.abs(hide.x) < A.halfWidth, '숨을 자리');
  place(world, hide.x, hide.z);
  const made = world.reinforce.spawned;
  run(world, R.stopAfter + 0.1);
  assert.equal(world.stealth.chasers, 0);
  assert.equal(world.reinforce.active, false, '아무도 못 본 채 8초 → 멈춘다');
  const after = world.reinforce.spawned;
  assert.ok(after - made <= 2 * world.reinforce.tier.size, '놓친 뒤 8초 동안에만 조금 더 나온다');
  run(world, 60);
  assert.equal(world.reinforce.spawned, after, '멈춘 뒤로는 더 나오지 않는다');
  assert.equal(world.stealth.alerts, 0, '추격이 모두 풀린다');
  const mine = live(world).filter((q) => q.reinforced);
  assert.equal(mine.length, after, '나온 좀비는 사라지지 않는다');
  assert.ok(mine.every((q) => q.state === 'idle'));
  assert.ok(mine.filter((q) => Math.hypot(q.x - q.homeX, q.z - q.homeZ) < 1.2).length >= mine.length - 1, '나온 자리로 돌아가 선다');
  // 다시 들킨다.
  watcher(world);
  const t0 = world.time;
  const log = run(world, 2.5, hold);
  const again = log.filter((e) => e.type === 'reinforce');
  assert.equal(again.length, 1);
  assert.ok(Math.abs(again[0].t - t0 - 2) < 0.1, '다시 들키면 2초 뒤');
});

test('8단계: 무리는 걷는 2 : 뛰는 1. 스테이지 4부터 다섯 번째 무리마다 덩치 한 마리, 스테이지 1~3에는 덩치가 없다', () => {
  for (const [id, brutes] of [['alley', 0], ['park', 0], ['school', 2], ['harbor', 2]]) {
    const world = mission(id);
    watcher(world);
    const { interval, size } = world.reinforce.tier;
    const seen = [];
    const log = run(world, 2 + interval * 9 + 0.5, (w) => {
      hold(w);
      for (const q of w.zombies.list) if (q.live && q.reinforced) { q.live = false; w.zombies.alive -= 1; }
    });
    let group = -1;
    for (const e of log) {
      // 무리의 좀비가 먼저 나오고(zombieSpawn) 그 뒤에 reinforce 사건이 온다.
      if (e.type === 'zombieSpawn') { if (group < 0) { seen.push([]); group = seen.length - 1; } seen[group].push(e.material); }
      if (e.type === 'reinforce') group = -1;
    }
    assert.equal(seen.length, 10, id);
    seen.forEach((g, i) => {
      assert.equal(g.length, size);
      const hasBrute = g.includes('brute');
      assert.equal(hasBrute, brutes > 0 && (i + 1) % 5 === 0, `${id}: ${i + 1}번째 무리의 덩치`);
      assert.ok(g.includes('runner') && g.includes('walker'), `${id}: 걷는·뛰는 좀비가 섞인다`);
      assert.equal(g.filter((t) => t === 'runner').length, Math.floor((size + 1) / 3), `${id}: 뛰는 좀비 수`);
    });
    assert.equal(seen.flat().filter((t) => t === 'brute').length, brutes);
  }
});

test('8단계: 탈출하면 증원이 멈춘다. "다시 하기"를 누르면 증원 기록도 처음으로 돌아간다. 끄면(?reinforce=0) 나오지 않는다', () => {
  const world = mission('alley');
  watcher(world);
  run(world, 8, hold);
  assert.ok(world.reinforce.spawned >= 6);
  const M = world.config.mission;
  place(world, M.exit.x, M.exit.z);
  run(world, 0.1, hold);
  assert.equal(world.game.mode, 'won');
  const at = world.reinforce.spawned;
  run(world, 20, hold);
  assert.equal(world.reinforce.spawned, at, '탈출한 뒤에는 나오지 않는다');
  assert.equal(world.reinforce.active, false);
  // 다시 하기
  const input = { ...createInput(), restart: true };
  stepWorld(world, input, STEP);
  assert.equal(world.game.mode, 'practice');
  assert.deepEqual([world.reinforce.spawned, world.reinforce.groups, world.reinforce.active], [0, 0, false]);
  // 끈 채로
  const off = mission('alley');
  off.reinforce.enabled = false;
  watcher(off);
  run(off, 20, hold);
  assert.equal(off.reinforce.spawned, 0);
  assert.equal(off.zombies.spawned, 1);
});
