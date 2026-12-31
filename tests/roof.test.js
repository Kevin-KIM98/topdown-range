// 9단계: 옥상 저격(design/plan-stage9.md) — 저격 건물 오르내리기, 옥상 저격, 소음기 저격총, 좀비의 계단 이동
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createField, computeField, PATH_FAR } from '../js/sim/pathfield.js';
import { startMission } from '../js/sim/game.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { setAlert } from '../js/sim/stealth.js';
import { edgeDist } from '../js/sim/roof.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const R = CONFIG.roof;
const gapTo = (s, x, z) => Math.hypot(x - Math.max(s.minX, Math.min(x, s.maxX)), z - Math.max(s.minZ, Math.min(z, s.maxZ)));
const place = (world, x, z) => { const p = world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; };
const live = (world) => world.zombies.list.filter((q) => q.live && !q.dying);

// 미리 선 좀비가 없는 임무(맵의 물체는 그대로, 증원은 끈다). 좀비를 직접 세워 규칙을 본다.
function mission(id = 'alley', keepZombies = false) {
  const base = configForMap(CONFIG, id);
  const world = createWorld(keepZombies ? base : { ...base, mission: { ...base.mission, zombies: [] } }, createRng(9));
  world.reinforce.enabled = false;
  startMission(world);
  world.events.clear();
  return world;
}
function run(world, seconds, patch = {}, log = [], keepHp = true) {
  const input = { ...createInput(), ...patch };
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    if (keepHp) world.player.hp = world.config.player.maxHp;
    stepWorld(world, input, STEP);
    input.climb = false; input.scopeToggle = false; input.takedown = false; input.grenadeThrow = false;
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ t: world.time, type: e.type, index: e.index, material: e.material, x: e.x, y: e.y, z: e.z, hit: e.hit, radius: e.radius });
    }
  }
  return log;
}
// 사수를 옥상(계단실 앞)에 올려 둔다.
function onRoof(world, x, z) {
  const p = world.player, r = world.roof;
  p.level = 1; p.y = r.height;
  place(world, x ?? r.stair.x, z ?? r.stair.z);
}
// 옥상 남쪽 난간 앞의 자리(계단실을 피해서). 가장자리에서 0.5m 안쪽.
function southEdge(world) {
  const r = world.roof, h = r.hut;
  const x = h.maxX + 1.2 <= r.maxX - 0.5 ? h.maxX + 1.2 : h.minX - 1.2;
  return [x, r.maxZ - 0.5];
}
// (cx, cz)에서 dist쯤 떨어진, 물체에 걸리지 않는 땅의 자리(좀비를 세울 곳).
function freeSpot(world, cx, cz, dist, from = 0) {
  const A = world.config.arena, r = world.roof;
  for (let k = 0; k < 24; k++) {
    const a = from + (k * Math.PI) / 12;
    const x = cx + Math.cos(a) * dist, z = cz + Math.sin(a) * dist;
    if (Math.abs(x) > A.halfWidth - 1 || z < A.back + 1 || z > A.front - 1) continue;
    if (world.targets.solids.some((s) => s.active && gapTo(s, x, z) < 0.9)) continue;
    if (r && gapTo(r.solid, x, z) < 0.9) continue;
    return [x, z];
  }
  throw new Error('빈 자리가 없다');
}
const gun = (world, id) => { const ar = world.arsenal, i = ar.slots.findIndex((s) => s.id === id); ar.current = i; ar.switchLeft = 0; world.weapon = ar.slots[i]; };
const guard = (world, type, x, z, face) => spawnZombie(world, type, x, z, { face });
// 조준경으로 (tx, ty, tz)를 겨누고 한 발 쏜다. 그 탄의 사건을 돌려준다.
function snipe(world, tx, ty, tz) {
  const p = world.player;
  if (!p.scoped) run(world, STEP, { scopeToggle: true });
  const eye = world.config.scope.eyeHeight + p.y;
  const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
  const log = run(world, STEP, { fire: true, aiming: true, aimX: dx / d, aimZ: dz / d, aimPitch: Math.atan2(ty - eye, d) });
  run(world, 1.6, { aiming: true, aimX: dx / d, aimZ: dz / d, aimPitch: Math.atan2(ty - eye, d) }); // 다음 발까지
  return log.find((e) => e.type === 'shot');
}

test('9단계: 스테이지 10곳 모두 저격 건물이 1채 있고, 문 앞·사다리 아래가 비어 있으며 출발 자리에서 길이 이어진다', () => {
  for (const id of CONFIG.stages) {
    const config = configForMap(CONFIG, id);
    const world = createWorld(config);
    const r = world.roof, A = config.arena, solids = world.targets.solids;
    assert.ok(r, `${id}: 저격 건물`);
    assert.ok(r.height >= 2.6, `${id}: 사람 키보다 높다(${r.height})`);
    const f = createField(config, 0.55);
    computeField(f, solids, A, config.player.startX, config.player.startZ);
    for (const [name, c] of [['문 앞', r.door], ['사다리 아래', r.ladderBase]]) {
      assert.ok(Math.abs(c.x) < A.halfWidth - 0.6 && c.z > A.back + 0.6 && c.z < A.front - 0.6, `${id} ${name}: 맵 안`);
      for (const s of solids) if (s !== r.solid && s.active) assert.ok(gapTo(s, c.x, c.z) >= 0.6, `${id} ${name}: 다른 물체에 막히지 않는다`);
      assert.ok(Math.abs(gapTo(r.solid, c.x, c.z) - R.wallGap) < 1e-6, `${id} ${name}: 저격 건물 벽 앞`);
      const col = Math.floor((c.x - f.minX) / f.cell), row = Math.floor((c.z - f.minZ) / f.cell);
      assert.ok(f.dist[row * f.cols + col] < PATH_FAR, `${id} ${name}: 출발 자리에서 길이 있다`);
      for (const q of config.mission.zombies) assert.ok(Math.hypot(q.x - c.x, q.z - c.z) >= 1.5, `${id} ${name}: 좀비가 서 있는 자리가 아니다`);
    }
    // 옥상의 자리들: 난간 안쪽, 계단실 밖, 서로 떨어져 있다.
    const pr = config.player.radius;
    for (const [name, c] of [['계단실 앞', r.stair], ['사다리 위', r.ladderTop]]) {
      assert.ok(c.x >= r.minX + pr - 1e-6 && c.x <= r.maxX - pr + 1e-6 && c.z >= r.minZ + pr - 1e-6 && c.z <= r.maxZ - pr + 1e-6, `${id} ${name}: 옥상 안`);
      assert.ok(gapTo(r.hut, c.x, c.z) >= pr, `${id} ${name}: 계단실과 겹치지 않는다`);
    }
    assert.ok(Math.hypot(r.stair.x - r.ladderTop.x, r.stair.z - r.ladderTop.z) > R.useRange, `${id}: 계단실 앞과 사다리 위는 떨어져 있다`);
    assert.ok(r.hut.minX >= r.solid.minX && r.hut.maxX <= r.solid.maxX && r.hut.minZ >= r.solid.minZ && r.hut.maxZ <= r.solid.maxZ, `${id}: 계단실은 옥상 위`);
    // 옥상에 좀비가 서 있지 않다.
    for (const q of config.mission.zombies) assert.ok(gapTo(r.solid, q.x, q.z) > 0.2, `${id}: 건물 속에 선 좀비가 없다`);
  }
  assert.equal(createWorld(CONFIG).roof, null, '사격장에는 없다');
});

test('9단계: 문 앞에서만 "올라가기"가 되고, 2초 뒤 옥상 계단실 앞에 선다. 올라가는 동안은 움직이지도 쏘지도 못한다', () => {
  const world = mission();
  const r = world.roof, p = world.player;
  // 문에서 먼 곳: 눌러도 아무 일도 없다.
  run(world, 0.2, { climb: true });
  assert.deepEqual([p.level, p.climb, r.action], [0, 0, '']);
  place(world, r.door.x + 0.5, r.door.z + 0.4);
  run(world, STEP);
  assert.equal(r.action, 'up');
  const log = run(world, STEP, { climb: true });
  assert.ok(log.some((e) => e.type === 'climb' && e.material === 'up'));
  assert.ok(p.climb > 0 && p.inside > 0, '건물 안');
  const at = [p.x, p.z], shots = world.stats.shots;
  run(world, 1.0, { moveX: 1, fire: true, aiming: true, aimX: 1, aimZ: 0 });
  assert.deepEqual([p.x, p.z], at, '움직이지 못한다');
  assert.equal(world.stats.shots, shots, '쏘지 못한다');
  assert.equal(p.level, 0);
  const end = run(world, R.climbTime - 1.0);
  assert.equal(p.level, 1);
  assert.equal(p.climb, 0);
  assert.ok(Math.abs(p.x - r.stair.x) < 1e-9 && Math.abs(p.z - r.stair.z) < 1e-9, '계단실 앞');
  assert.equal(p.y, r.height);
  assert.ok(end.some((e) => e.type === 'climbEnd'));
  // 옥상에서는 난간 밖으로 나가지 못하고 계단실도 뚫지 못한다.
  for (const [mx, mz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
    run(world, 6, { moveX: mx, moveZ: mz });
    assert.ok(p.x >= r.minX + p.radius - 1e-6 && p.x <= r.maxX - p.radius + 1e-6 && p.z >= r.minZ + p.radius - 1e-6 && p.z <= r.maxZ - p.radius + 1e-6, '난간 안쪽');
    assert.ok(gapTo(r.hut, p.x, p.z) >= p.radius - 1e-6, '계단실 밖');
    assert.equal(p.level, 1);
  }
  // 옥상에 있는 동안에는 탈출 판정이 나지 않는다(탈출 지점은 땅에 있다).
  assert.equal(world.game.mode, 'mission');
});

test('9단계: 계단실 앞 "내려가기"(2초)는 문 앞으로, 사다리(1.2초)는 건물 바깥 사다리 아래로 내려온다. 사다리로 올라갈 수도 있다', () => {
  const world = mission();
  const r = world.roof, p = world.player;
  onRoof(world);
  run(world, STEP);
  assert.equal(r.action, 'down');
  run(world, STEP, { climb: true });
  assert.ok(p.inside > 0);
  run(world, R.climbTime);
  assert.equal(p.level, 0);
  assert.ok(Math.abs(p.x - r.door.x) < 1e-9 && Math.abs(p.z - r.door.z) < 1e-9, '문 앞');
  assert.equal(p.y, 0);
  // 사다리로 올라간다.
  place(world, r.ladderBase.x, r.ladderBase.z);
  run(world, STEP);
  assert.equal(r.action, 'ladderUp');
  run(world, STEP, { climb: true });
  assert.ok(p.climb > 0 && p.inside === 0, '사다리는 밖에서 보인다');
  run(world, R.ladderTime / 2);
  assert.ok(p.y > 0.5 && p.y < r.height - 0.5, `오르는 중의 높이 ${p.y}`);
  run(world, R.ladderTime / 2 + 0.05);
  assert.equal(p.level, 1);
  assert.ok(Math.abs(p.x - r.ladderTop.x) < 1e-9 && Math.abs(p.z - r.ladderTop.z) < 1e-9, '사다리 위');
  // 사다리로 내려간다.
  run(world, STEP);
  assert.equal(r.action, 'ladderDown');
  const t0 = world.time;
  const log = run(world, R.ladderTime + 0.1, { climb: true });
  const end = log.find((e) => e.type === 'climbEnd');
  assert.ok(Math.abs(end.t - t0 - R.ladderTime) < 0.05, `사다리 ${R.ladderTime}초`);
  assert.equal(p.level, 0);
  assert.ok(Math.abs(p.x - r.ladderBase.x) < 1e-9 && Math.abs(p.z - r.ladderBase.z) < 1e-9, '사다리 아래');
  assert.ok(gapTo(r.solid, p.x, p.z) > 0.5, '건물 바깥');
  // 옥상 가운데에서는 아무 단추도 뜨지 않는다.
  onRoof(world, r.solid.x, r.solid.z + 2);
  run(world, STEP);
  assert.equal(r.action, '');
});

test('9단계: 옥상에서 조준경으로 내려다보고 쏘면 낮은 엄폐물 너머의 좀비가 맞는다. 높은 건물 뒤는 맞지 않고, 가파르게 내려다보면 자기 옥상에 맞는다', () => {
  // 차(높이 1.4m) 뒤에 선 좀비: 땅에서는 차에 가려 맞지 않고, 옥상에서는 차를 넘겨 맞는다.
  const setup = () => {
    const world = mission('street');
    const r = world.roof, solids = world.targets.solids;
    gun(world, 'sniper');
    const car = solids.find((s) => s.kind === 'car' && s.active && s.minX > r.solid.maxX && s.minX < r.solid.maxX + 4 && s.z > r.solid.minZ && s.z < r.solid.maxZ);
    assert.ok(car, '저격 건물 동쪽 옆의 차');
    const q = guard(world, 'walker', car.maxX + 0.8, car.z, 0);
    return { world, r, solids, car, q };
  };
  // 땅에서: 건물과 차 사이에 서서 쏘면 차에 맞는다.
  let { world, r, solids, car, q } = setup();
  place(world, (r.solid.maxX + car.minX) / 2, car.z);
  let shot = snipe(world, q.x, 0.9, q.z);
  assert.equal(shot.material, 'metal', '땅에서는 차에 가린다');
  assert.equal(q.hp, 80);
  // 옥상 동쪽 가장자리에서 내려다보고 쏜다.
  ({ world, r, solids, car, q } = setup());
  onRoof(world, r.maxX - 0.4, car.z);
  shot = snipe(world, q.x, 1.1, q.z);
  assert.equal(shot.material, 'flesh', '옥상에서는 차를 넘겨 맞힌다');
  assert.ok(shot.y > 0.6 && shot.y < 1.4, `맞은 높이 ${shot.y}`);
  assert.equal(q.dying, true);
  // 다른 높은 건물 뒤의 좀비는 맞지 않는다.
  const other = solids.find((s) => s.kind === 'building' && s !== r.solid && s.height >= r.height && Math.abs(s.x - r.solid.x) < 1 && s.z < r.solid.z);
  assert.ok(other, '북쪽의 높은 건물');
  q = guard(world, 'walker', other.x, other.minZ - 1.2, -90);
  place(world, other.x, r.minZ + 0.4);
  shot = snipe(world, q.x, 0.9, q.z);
  assert.notEqual(shot.material, 'flesh');
  assert.equal(q.hp, 80);
  // 발밑을 내려다보고 쏘면 자기 옥상 바닥(윗면)에 맞는다.
  place(world, r.solid.x, r.solid.z + 2);
  shot = snipe(world, r.solid.x + 1.5, r.height, r.solid.z + 2);
  assert.equal(shot.hit, true);
  assert.ok(Math.abs(shot.y - r.height) < 1e-6, `옥상 높이에 맞는다(${shot.y})`);
  assert.notEqual(shot.material, 'ground');
});

test('9단계: 저격총 — 사거리 120m(맵 끝에서 끝까지), 줌 ×2·×4·×8, 소음기(소리 8m)', () => {
  const W = CONFIG.weapons.types.sniper;
  assert.equal(W.range, 120);
  for (const id of CONFIG.stages) {
    const A = configForMap(CONFIG, id).arena;
    assert.ok(W.range > Math.hypot(A.halfWidth * 2, A.front - A.back), `${id}: 대각선보다 길다`);
  }
  assert.deepEqual(CONFIG.scope.zooms, [2, 4, 8]);
  assert.equal(CONFIG.stealth.noise.sniper, 8);
  assert.ok(W.silenced && W.flash < 1);
  // 거리(54 × 90m)의 남쪽 끝에서 북쪽 끝의 좀비를 맞힌다(87m).
  const base = configForMap(CONFIG, 'street');
  const world = createWorld({ ...base, mission: { ...base.mission, zombies: [] } }, createRng(9));
  for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
  world.reinforce.enabled = false;
  startMission(world);
  gun(world, 'sniper');
  place(world, -9, 43.5);
  const far = guard(world, 'walker', -9, -43.5, -90);
  const shot = snipe(world, far.x, 1.0, far.z);
  assert.equal(shot.material, 'flesh');
  assert.equal(far.dying, true);
  // 소리: 7m의 좀비는 듣고 10m의 좀비는 모른다.
  const near = guard(world, 'walker', -9, 36.5, -90), away = guard(world, 'walker', -9, 33.5, -90);
  const log = run(world, STEP, { fire: true, aiming: true, aimX: 1, aimZ: 0 });
  assert.equal(log.find((e) => e.type === 'noise').radius, 8);
  assert.equal(near.state, 'suspect');
  assert.equal(away.state, 'idle');
});

test('9단계: 옥상 안쪽에 있으면 아래 좀비가 못 보고, 가장자리 1.5m 안에 서면 9m 안의 좀비가 본다', () => {
  const world = mission();
  const r = world.roof;
  // 건물 남쪽 5m 앞에서 건물을 올려다보는 좀비.
  const [ex, ez] = southEdge(world);
  const q = guard(world, 'walker', ex, r.solid.maxZ + 5, -90);
  onRoof(world, ex, r.solid.z - 1); // 옥상 안쪽(가장자리에서 4m 넘게)
  assert.ok(edgeDist(r, world.player.x, world.player.z) > R.edge);
  run(world, 4);
  assert.equal(q.state, 'idle', '안쪽은 안 보인다');
  assert.equal(q.gauge, 0);
  place(world, ex, ez); // 남쪽 난간 앞
  assert.ok(edgeDist(r, world.player.x, world.player.z) <= R.edge);
  run(world, 3);
  assert.equal(q.state, 'alert', '가장자리에 서면 들킨다');
  // 9m 밖의 좀비는 가장자리에 서 있어도 못 본다.
  const w2 = mission();
  const far = guard(w2, 'walker', ex, ez + 9.6, -90);
  onRoof(w2, ex, ez);
  run(w2, 4);
  assert.equal(far.state, 'idle');
  // 등을 돌린 좀비도 못 본다.
  const w3 = mission();
  const back = guard(w3, 'walker', ex, w3.roof.solid.maxZ + 5, 90);
  onRoof(w3, ex, ez);
  run(w3, 4);
  assert.equal(back.state, 'idle');
});

test('9단계: 들키면 좀비가 문으로 몰려가 3초 뒤 옥상 계단실에서 나와 공격한다(한 마리씩). 좀비는 사다리를 쓰지 않는다', () => {
  const world = mission();
  const r = world.roof, p = world.player;
  onRoof(world, r.ladderTop.x, r.ladderTop.z);
  const zs = [guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 6, 0.5), 180), guard(world, 'runner', ...freeSpot(world, r.door.x, r.door.z, 8, 1.2), 180), guard(world, 'walker', ...freeSpot(world, r.ladderBase.x, r.ladderBase.z, 1.5, -Math.PI / 2), 90)];
  for (const q of zs) setAlert(world, q, false);
  const log = [];
  let hurt = false;
  const input = createInput();
  let firstUp = -1;
  for (let i = 0; i < Math.round(30 / STEP); i++) {
    if (p.hp < 100) hurt = true;
    p.hp = 100;
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) { const e = world.events.items[k]; if (e.type === 'zombieStairs') log.push({ t: world.time, index: e.index, x: e.x, z: e.z }); }
    for (const q of zs) {
      if (q.level === 1 && firstUp < 0) firstUp = world.time;
      // 옥상에 나타나는 곳은 계단실 앞뿐이다(사다리 위로는 올라오지 못한다).
      if (q.level === 1) assert.ok(q.x >= r.minX - 1e-6 && q.x <= r.maxX + 1e-6 && q.z >= r.minZ - 1e-6 && q.z <= r.maxZ + 1e-6, '옥상 위에서는 난간 안쪽');
      else if (q.inside === 0) assert.ok(gapTo(r.solid, q.x, q.z) > 0.05, '땅의 좀비는 건물 속으로 들어가지 않는다');
    }
  }
  assert.equal(zs.filter((q) => q.level === 1).length, 3, '세 마리 모두 올라온다(사다리 아래에 있던 좀비도 문으로 돌아간다)');
  assert.equal(log.length, 3);
  for (const e of log) assert.ok(Math.abs(e.x - r.stair.x) < 1e-6 && Math.abs(e.z - r.stair.z) < 1e-6, '계단실 앞으로 나온다');
  log.sort((a, b) => a.t - b.t);
  for (let i = 1; i < log.length; i++) assert.ok(log[i].t - log[i - 1].t >= R.doorGap - 0.02, '문은 한 마리씩');
  assert.ok(log[0].t >= R.zombieClimb, `계단을 오르는 데 ${R.zombieClimb}초`);
  assert.ok(hurt, '옥상까지 올라와 공격한다');
});

test('9단계: 사다리로 내려가면 옥상의 좀비는 계단으로 되돌아 내려와 다시 쫓는다(그동안 달아날 시간이 생긴다)', () => {
  const world = mission();
  const r = world.roof, p = world.player;
  onRoof(world, r.ladderTop.x, r.ladderTop.z);
  const q = spawnZombie(world, 'runner', r.stair.x, r.stair.z);
  q.level = 1;
  run(world, 0.3);
  assert.equal(q.state, 'alert');
  assert.ok(q.sees, '같은 옥상에서는 바로 본다');
  // 사다리로 내려간다.
  run(world, STEP, { climb: true });
  const t0 = world.time;
  const log = run(world, R.ladderTime + 0.05);
  assert.equal(p.level, 0);
  assert.equal(q.level, 1, '좀비는 사다리로 따라오지 못한다');
  // 좀비는 계단실로 가서 내려온다.
  const more = run(world, 8, {}, log);
  const down = more.find((e) => e.type === 'zombieStairs');
  assert.ok(down, '계단으로 내려온다');
  assert.equal(q.level, 0);
  assert.ok(Math.abs(down.x - r.door.x) < 1e-6 && Math.abs(down.z - r.door.z) < 1e-6, '문 앞으로 나온다');
  assert.ok(down.t - t0 >= R.zombieClimb, `사다리로 내려온 뒤 적어도 ${R.zombieClimb}초를 번다(${(down.t - t0).toFixed(1)}초)`);
  assert.equal(q.state, 'alert', '내려와서 계속 쫓는다');
});

test('9단계: 옥상에서 시야를 끊으면(안쪽으로 물러나면) 좀비는 올라와 마지막으로 본 자리를 살피고, 없으면 내려가 제자리로 돌아간다', () => {
  const world = mission();
  const r = world.roof;
  const [ex, ez] = southEdge(world);
  const q = guard(world, 'walker', ex, r.solid.maxZ + 5, -90);
  const home = [q.x, q.z];
  onRoof(world, ex, ez);
  run(world, 3);
  assert.equal(q.state, 'alert');
  assert.equal(q.lastSeenLevel, 1, '옥상에서 봤다');
  // 사수는 멀리(출발 자리, 20m 밖)로 빠진다(좀비는 못 봤다).
  const p = world.player;
  p.level = 0; p.y = 0;
  place(world, world.config.player.startX, world.config.player.startZ);
  const log = run(world, 40);
  const stairs = log.filter((e) => e.type === 'zombieStairs');
  assert.equal(stairs.length, 2, '올라갔다가 내려온다');
  assert.ok(log.some((e) => e.type === 'zombieCalm'), '옥상에서 둘러보고 포기한다');
  run(world, 30);
  assert.equal(q.level, 0);
  assert.equal(q.state, 'idle');
  assert.ok(Math.hypot(q.x - home[0], q.z - home[1]) < 0.6, '제자리로 돌아간다');
});

test('9단계: 옥상에서 다른 무기(와 조준경을 보지 않은 저격총)는 아래 좀비를 맞히지 못하고, 옥상에 올라온 좀비는 맞힌다. 수류탄은 던지지 못한다', () => {
  // 무기마다 새 판에서 본다(총소리에 좀비가 돌아보지 않게 한 탄창만 쏜다).
  const setup = () => {
    const world = mission();
    const [ex, ez] = southEdge(world);
    onRoof(world, ex, ez);
    const below = guard(world, 'walker', ex, world.roof.solid.maxZ + 4, 90); // 건물 남쪽 4m, 등지고 있다
    return { world, below, ex, ez };
  };
  for (const id of ['smg', 'rifle', 'shotgun', 'pistol', 'sniper']) {
    const { world, below } = setup();
    gun(world, id);
    const log = run(world, 0.2, { fire: true, aiming: true, aimX: 0, aimZ: 1 });
    assert.ok(log.some((e) => e.type === 'shot'), `${id}: 쏘기는 한다`);
    assert.ok(log.filter((e) => e.type === 'shot').every((e) => !e.hit), `${id}: 아래로는 맞지 않는다`);
    assert.equal(below.hp, 80, `${id}: 아래 좀비는 멀쩡하다`);
  }
  // 자동 조준도 아래 좀비는 겨누지 않는다.
  const { world, below, ex } = setup();
  const r = world.roof;
  gun(world, 'smg');
  run(world, 0.3, { autoAim: true });
  assert.equal(world.autoAim.index, -1);
  // 옥상에 올라온 좀비는 맞는다(자동 조준도 잡는다).
  const up = spawnZombie(world, 'walker', ex, r.minZ + 1);
  up.level = 1;
  world.weapon.ammo = world.weapon.cfg.magazine;
  const log = run(world, 1.5, { autoAim: true, fire: true });
  assert.equal(world.stats.hits > 0, true);
  assert.ok(log.some((e) => e.type === 'shot' && e.hit && e.material === 'flesh' && e.y > r.height), '맞은 높이는 옥상 위');
  assert.equal(up.dying || !up.live, true);
  // 수류탄
  const before = world.grenades.count;
  const g = run(world, 0.2, { grenadeThrow: true, grenadeX: below.x, grenadeZ: below.z });
  assert.equal(world.grenades.count, before);
  assert.ok(g.some((e) => e.type === 'grenadeBlocked'));
});

test('9단계: 땅에서 쫓기다 문으로 들어가면 보던 좀비는 따라 올라온다. 못 본 좀비는 문 앞까지만 와서 포기한다', () => {
  // 보고 있던 좀비
  let world = mission();
  let r = world.roof;
  place(world, r.door.x, r.door.z);
  let q = spawnZombie(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 5, 0.6));
  run(world, 0.3);
  assert.ok(q.sees);
  run(world, STEP, { climb: true });
  assert.equal(q.lastSeenLevel, 1, '문으로 들어가는 것을 봤다');
  let log = run(world, 12);
  assert.ok(log.some((e) => e.type === 'zombieStairs'), '따라 올라온다');
  assert.equal(q.level, 1);
  // 못 본 좀비(건물 반대편에서 소리만 듣고 쫓던 좀비)
  world = mission();
  r = world.roof;
  place(world, r.door.x, r.door.z);
  q = guard(world, 'walker', ...freeSpot(world, r.solid.x - r.door.nx * 8, r.solid.z - r.door.nz * 8.5, 0.3), 90); // 건물 반대편
  setAlert(world, q, false); // 사수가 문 앞에 있다는 것만 안다
  run(world, 0.3);
  assert.equal(q.sees, false, '건물에 가려 보지는 못한다');
  run(world, STEP, { climb: true });
  assert.equal(q.lastSeenLevel, 0);
  onRoof(world, r.solid.x, r.solid.z); // 올라가서 옥상 안쪽에 숨는다
  world.player.climb = 0; world.player.inside = 0;
  log = run(world, 40);
  assert.equal(log.filter((e) => e.type === 'zombieStairs').length, 0, '올라오지 않는다');
  assert.ok(log.some((e) => e.type === 'zombieCalm'), '문 앞에서 둘러보고 포기한다');
  assert.equal(q.level, 0);
});
