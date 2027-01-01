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
// roofPatch: 옥상 설정을 바꿔서 본다(예: { zombieClimbs: true } = 고침 9-2 전의 옛 규칙).
function mission(id = 'alley', keepZombies = false, roofPatch = null) {
  let base = configForMap(CONFIG, id);
  if (roofPatch) base = { ...base, roof: { ...base.roof, ...roofPatch } };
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
    // 고침 9-1: 출발 자리에서 가깝다(문 앞까지 20m 안).
    const far = Math.hypot(r.door.x - config.player.startX, r.door.z - config.player.startZ);
    assert.ok(far <= 20, `${id}: 출발 자리에서 문까지 ${far.toFixed(1)}m`);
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
  // 계단실·사다리에서 먼 옥상 구석에서는 아무 단추도 뜨지 않는다.
  onRoof(world, r.minX + 1, r.minZ + 1);
  assert.ok(Math.hypot(r.stair.x - p.x, r.stair.z - p.z) > R.useRange && Math.hypot(r.ladderTop.x - p.x, r.ladderTop.z - p.z) > R.useRange);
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

test('고침 9-1: 옥상에 서 있으면 가장자리에서도 바로 아래 좀비가 못 본다. 사다리를 타는 동안은 보인다(옛 가장자리 규칙은 safe를 끄면 그대로)', () => {
  const world = mission();
  const r = world.roof;
  assert.equal(R.safe, true);
  // 건물 남쪽 3m·5m 앞에서 건물을 올려다보는 좀비.
  const [ex, ez] = southEdge(world);
  const q = guard(world, 'walker', ex, r.solid.maxZ + 5, -90), near = guard(world, 'walker', ex + 0.9, r.solid.maxZ + 3, -90);
  onRoof(world, ex, ez); // 남쪽 난간 앞(가장자리)
  assert.ok(edgeDist(r, world.player.x, world.player.z) <= R.edge);
  run(world, 6);
  for (const z of [q, near]) { assert.equal(z.state, 'idle', '가장자리에 서 있어도 안 보인다'); assert.equal(z.gauge, 0); assert.equal(z.sees, false); }
  assert.equal(world.stealth.spotted, 0);
  // 사다리를 타고 내려오는 동안은 건물 바깥이라 보인다(사다리 아래 4m 앞에서 사다리를 보는 좀비).
  const w2 = mission();
  const r2 = w2.roof, b = r2.ladderBase;
  const watcher = guard(w2, 'walker', b.x + b.nx * 4, b.z + b.nz * 4, (Math.atan2(-b.nz, -b.nx) * 180) / Math.PI);
  onRoof(w2, r2.ladderTop.x, r2.ladderTop.z);
  run(w2, 2);
  assert.equal(watcher.gauge, 0, '사다리 위(옥상)에 서 있는 동안은 안 보인다');
  run(w2, STEP, { climb: true });
  run(w2, R.ladderTime * 0.8);
  assert.ok(watcher.gauge > 0 || watcher.state !== 'idle', '사다리를 타는 동안은 보인다');
  // safe를 끄면 9단계 처음의 규칙: 안쪽은 못 보고 가장자리 1.5m 안은 9m 안의 좀비가 본다.
  const w3 = mission();
  w3.roof.cfg = { ...w3.roof.cfg, safe: false };
  const old = guard(w3, 'walker', ex, w3.roof.solid.maxZ + 5, -90);
  onRoof(w3, ex, w3.roof.solid.z - 1);
  run(w3, 4);
  assert.equal(old.state, 'idle', '안쪽은 안 보인다');
  place(w3, ex, ez);
  run(w3, 3);
  assert.equal(old.state, 'alert', 'safe를 끄면 가장자리에서 들킨다');
});

test('고침 9-1: 옥상에서 쏜 저격총 소리는 바로 아래 좀비도 못 듣는다. 맞고 살아남은 좀비는 쫓아오지 않고 제자리에서 둘러본다', () => {
  const world = mission();
  const r = world.roof;
  const [ex, ez] = southEdge(world);
  onRoof(world, ex, ez);
  gun(world, 'sniper');
  // 건물 남쪽 3m 앞(옥상에서 3.5m 떨어진 곳)에 등을 돌린 좀비, 6m 앞에 맞힐 좀비와 그 옆 2m의 좀비.
  const close = guard(world, 'walker', ex + 1.5, r.solid.maxZ + 3, 90);
  const target = guard(world, 'walker', ex, r.solid.maxZ + 6, 90), buddy = guard(world, 'walker', ex + 2, r.solid.maxZ + 6, 90);
  const log = [];
  // 다리를 맞힌다(죽지 않는다).
  if (!world.player.scoped) run(world, STEP, { scopeToggle: true });
  const eye = world.config.scope.eyeHeight + world.player.y;
  const aimAt = (tx, ty, tz) => { const dx = tx - world.player.x, dz = tz - world.player.z, d = Math.hypot(dx, dz); return { aiming: true, aimX: dx / d, aimZ: dz / d, aimPitch: Math.atan2(ty - eye, d) }; };
  run(world, STEP, { fire: true, ...aimAt(target.x, 0.3, target.z) }, log);
  const shot = log.find((e) => e.type === 'shot');
  assert.equal(shot.material, 'flesh', '다리에 맞았다');
  assert.ok(target.hp > 0 && target.hp < 80, `살아남았다(체력 ${target.hp})`);
  assert.equal(log.filter((e) => e.type === 'noise').length, 0, '옥상에서 쏜 저격총은 소리가 퍼지지 않는다');
  assert.equal(log.filter((e) => e.type === 'zombieAlert').length, 0, '아무도 쫓아오지 않는다');
  assert.equal(target.state, 'suspect', '맞은 좀비는 둘러본다');
  assert.equal(target.task, 'look');
  assert.equal(close.state, 'idle', '3m 옆의 좀비도 못 듣는다');
  assert.equal(buddy.state, 'idle', '소리쳐 부르지 않는다');
  const [hx, hz] = [target.x, target.z];
  run(world, 12, aimAt(target.x, 0.3, target.z), log);
  assert.equal(log.filter((e) => e.type === 'zombieAlert' || e.type === 'zombieStairs').length, 0, '둘러본 뒤에도 올라오지 않는다');
  assert.ok(Math.hypot(target.x - hx, target.z - hz) < 1.5, '제자리 근처에 있다');
  assert.equal(world.stealth.spotted, 0, '들킨 횟수 0');
  // 몸통을 맞히면 옆 좀비는 모르는 채로 쓰러진다.
  const kill = snipe(world, buddy.x, 1.0, buddy.z);
  assert.equal(kill.material, 'flesh');
  assert.equal(buddy.dying, true);
  // (쓰러진 좀비를 본 좀비는 그 자리를 살피러 간다. 쫓아오지는 않는다.)
  assert.notEqual(close.state, 'alert');
  assert.notEqual(target.state, 'alert');
  // 땅에서 쏘면 지금처럼 8m 안의 좀비가 듣는다(위의 "저격총" 테스트). 옥상에서 다른 무기를 쏘면 소리는 나지만 쫓아오지 않고 문 앞을 살피러 온다.
  const w2 = mission();
  const r2 = w2.roof;
  onRoof(w2, ex, ez);
  gun(w2, 'smg');
  const hear = guard(w2, 'walker', ex, r2.solid.maxZ + 5, 90);
  const up = spawnZombie(w2, 'walker', r2.minX + 1, r2.minZ + 1); // 옥상에 올라온 좀비(싸움 중)
  up.level = 1;
  setAlert(w2, up, false);
  const log2 = run(w2, 0.3, { fire: true, aiming: true, aimX: 0, aimZ: 1 });
  assert.equal(log2.find((e) => e.type === 'noise').radius, CONFIG.stealth.noise.smg);
  assert.equal(hear.state, 'suspect', '싸움 중의 총소리여도 살피러만 온다');
  assert.ok(Math.abs(hear.tx - r2.door.x) < 1e-6 && Math.abs(hear.tz - r2.door.z) < 1e-6, '문 앞을 살핀다');
  const log3 = run(w2, 25);
  assert.equal(hear.level, 0, '올라오지 않는다');
  assert.equal(log3.filter((e) => e.type === 'zombieStairs' && e.index === hear.index).length, 0);
});

test('옛 규칙(zombieClimbs 켬): 올라가는 것을 본 좀비는 문으로 몰려가 3초 뒤 옥상 계단실에서 나와 공격한다(한 마리씩). 좀비는 사다리를 쓰지 않는다', () => {
  const world = mission('alley', false, { zombieClimbs: true });
  const r = world.roof, p = world.player;
  // 땅(사다리 아래)에서 쫓기다가 사다리로 올라갔다: 쫓던 좀비는 옥상으로 간 것을 안다(startClimb이 적는 것과 같다).
  place(world, r.ladderBase.x, r.ladderBase.z);
  const zs = [guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 4, Math.PI / 2), 180), guard(world, 'runner', ...freeSpot(world, r.door.x, r.door.z, 5.5, 1.9), 180), guard(world, 'walker', ...freeSpot(world, r.ladderBase.x, r.ladderBase.z, 1.5, -Math.PI / 2), 90)];
  for (const q of zs) setAlert(world, q, false);
  onRoof(world, r.ladderTop.x, r.ladderTop.z);
  for (const q of zs) { q.lastSeenX = r.ladderTop.x; q.lastSeenZ = r.ladderTop.z; q.lastSeenLevel = 1; }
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

test('옛 규칙(zombieClimbs 켬): 올라가는 것을 보고 따라온 좀비는 옥상에 사수가 없으면 마지막으로 본 자리를 살피고, 내려가 제자리로 돌아간다', () => {
  const world = mission('alley', false, { zombieClimbs: true });
  const r = world.roof;
  place(world, r.door.x, r.door.z);
  const q = guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 4, Math.PI / 2), -90);
  const home = [q.x, q.z];
  setAlert(world, q, false);
  // 사수가 문으로 올라가는 것을 봤다. 하지만 사수는 사다리로 내려가 멀리(출발 자리 반대쪽 구석) 빠졌다(좀비는 못 봤다).
  q.lastSeenX = r.stair.x; q.lastSeenZ = r.stair.z; q.lastSeenLevel = 1; q.sees = false;
  const A = world.config.arena;
  place(world, A.halfWidth - 2, A.back + 2);
  const log = run(world, 45);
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

test('옛 규칙(zombieClimbs 켬): 땅에서 쫓기다 문으로 들어가면 보던 좀비는 따라 올라온다. 못 본 좀비는 문 앞까지만 와서 포기한다', () => {
  // 보고 있던 좀비
  let world = mission('alley', false, { zombieClimbs: true });
  let r = world.roof;
  place(world, r.door.x, r.door.z);
  let q = spawnZombie(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 4, Math.PI / 2));
  run(world, 0.3);
  assert.ok(q.sees);
  run(world, STEP, { climb: true });
  assert.equal(q.lastSeenLevel, 1, '문으로 들어가는 것을 봤다');
  let log = run(world, 12);
  assert.ok(log.some((e) => e.type === 'zombieStairs'), '따라 올라온다');
  assert.equal(q.level, 1);
  // 못 본 좀비(건물 반대편에서 소리만 듣고 쫓던 좀비)
  world = mission('alley', false, { zombieClimbs: true });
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

// ── 고침 9-2: 좀비는 옥상에 올라오지 못한다. 사수가 옥상에 선 지 giveUpTime(6초)이 지나면 쫓던 좀비가 돌아간다 ──
const noneUp = (world, msg) => { for (const q of world.zombies.list) if (q.live) assert.ok(q.level === 0 && q.inside === 0, msg); };

test('고침 9-2: 쫓기다 문으로 올라가면 본 좀비는 문 앞에 몰려 기다릴 뿐 올라오지 못하고, 옥상에 선 지 6초 뒤 모두 그만두고 제자리로 돌아간다', () => {
  assert.equal(R.zombieClimbs, false);
  const world = mission();
  const r = world.roof, p = world.player, st = world.stealth;
  place(world, r.door.x, r.door.z);
  const out = Math.atan2(r.door.nz, r.door.nx); // 문 바깥쪽
  const zs = [guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 3.5, out), -90), guard(world, 'runner', ...freeSpot(world, r.door.x, r.door.z, 4.5, out + 0.5), -90), guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 5.5, out - 0.5), -90)];
  const homes = zs.map((q) => [q.x, q.z]);
  for (const q of zs) setAlert(world, q, false);
  run(world, 0.3);
  assert.ok(zs.every((q) => q.sees), '문 앞의 사수를 보고 쫓는다');
  run(world, STEP, { climb: true });
  assert.ok(zs.every((q) => q.lastSeenLevel === 1), '문으로 들어가는 것을 봤다');
  // 계단을 오르는 2초 + 옥상에서 5.5초: 좀비는 문 앞에 몰려 있다(쫓는 상태 그대로, 올라오지 않는다).
  const input = createInput();
  let hurt = false;
  const until = world.time + R.climbTime + R.giveUpTime - 0.5;
  while (world.time < until) {
    if (p.hp < world.config.player.maxHp) hurt = true;
    stepWorld(world, input, STEP);
    noneUp(world, '좀비는 계단에 들어서지도 옥상에 서지도 않는다');
    for (const q of zs) assert.ok(gapTo(r.solid, q.x, q.z) > 0.05, '건물 속으로 들어가지 않는다');
  }
  assert.equal(p.level, 1);
  assert.ok(Math.abs(r.upFor - (R.giveUpTime - 0.5)) < 0.05, `옥상에 선 시간을 센다(${r.upFor.toFixed(2)}초)`);
  assert.ok(zs.every((q) => q.state === 'alert'), '6초가 지나기 전에는 문 앞에서 기다린다');
  for (const q of zs) assert.ok(Math.hypot(q.x - r.door.x, q.z - r.door.z) <= R.crowd + 1.2, `문 앞에 모여 있다(${Math.hypot(q.x - r.door.x, q.z - r.door.z).toFixed(1)}m)`);
  assert.equal(st.alerts, 3);
  assert.equal(st.chasers, 0, '아무도 사수를 보지 못한다("놓침")');
  assert.equal(hurt, false, '옥상의 사수는 맞지 않는다');
  // 6초가 지났다: 모두 그만두고 둘러본다.
  const log = run(world, 0.6);
  assert.equal(log.filter((e) => e.type === 'zombieCalm').length, 3, '세 마리 모두 그만둔다');
  assert.ok(zs.every((q) => q.state === 'suspect' && q.task === 'look'));
  assert.equal(st.alerts, 0);
  // 둘러본 뒤 제자리로 돌아간다. 옥상의 사수는 그 뒤로도 들키지 않는다.
  run(world, 40);
  noneUp(world, '돌아가는 동안에도 올라오지 않는다');
  zs.forEach((q, i) => {
    assert.equal(q.state, 'idle');
    assert.ok(Math.hypot(q.x - homes[i][0], q.z - homes[i][1]) < 0.6, '제자리로 돌아간다');
  });
  assert.equal(st.spotted, 1, '들킨 것은 처음 한 번뿐이다');
});

test('고침 9-2: 6초가 지나기 전에 사다리로 내려오면 사다리를 타는 동안 본 좀비가 다시 쫓는다. 옥상에 선 시간은 내려오면 다시 센다', () => {
  const world = mission();
  const r = world.roof, p = world.player;
  onRoof(world, r.ladderTop.x, r.ladderTop.z);
  run(world, 3);
  assert.ok(Math.abs(r.upFor - 3) < 0.05);
  // 사다리 아래 가까이에 쫓던 좀비가 있다(옥상으로 간 것을 안다).
  const q = spawnZombie(world, 'walker', ...freeSpot(world, r.ladderBase.x, r.ladderBase.z, 3, Math.atan2(r.ladderBase.nz, r.ladderBase.nx)));
  q.lastSeenX = r.ladderTop.x; q.lastSeenZ = r.ladderTop.z; q.lastSeenLevel = 1;
  run(world, 0.2);
  assert.equal(q.state, 'alert');
  assert.equal(q.sees, false, '옥상의 사수는 보이지 않는다');
  run(world, STEP, { climb: true });
  assert.ok(p.climb > 0 && p.inside === 0, '사다리를 타는 중(건물 바깥)');
  assert.equal(r.upFor, 0, '옥상을 떠나면 시간을 다시 센다');
  let saw = false;
  const input = createInput();
  while (p.climb > 0) { p.hp = world.config.player.maxHp; stepWorld(world, input, STEP); if (q.sees) saw = true; }
  assert.ok(saw, '사다리를 타는 동안은 보인다');
  run(world, 0.3);
  assert.equal(p.level, 0);
  assert.equal(q.state, 'alert');
  assert.ok(q.sees && world.stealth.chasers === 1, '내려온 사수를 다시 쫓는다');
  assert.equal(q.level, 0);
});

test('고침 9-2: 옥상에 선 지 6초가 지나 모두 그만두면 증원도 멈추고, 그 뒤로는 나오지 않는다. 증원으로 나온 좀비도 올라오지 못한다', () => {
  const world = mission();
  const r = world.roof, p = world.player, re = world.reinforce;
  re.enabled = true;
  place(world, r.door.x, r.door.z);
  const q = guard(world, 'walker', ...freeSpot(world, r.door.x, r.door.z, 5, Math.PI / 2), -90);
  setAlert(world, q, false);
  // 문 앞에서 4초 쫓긴다(첫 증원이 나온다) → 올라간다.
  const input = createInput();
  const step = (sec, patch) => { const n = Math.round(sec / STEP); for (let i = 0; i < n; i++) { p.hp = world.config.player.maxHp; place(world, p.level === 0 && !(p.climb > 0) ? r.door.x : p.x, p.level === 0 && !(p.climb > 0) ? r.door.z : p.z); stepWorld(world, { ...input, ...(i === 0 ? patch : null) }, STEP); noneUp(world, '증원으로 나온 좀비도 올라오지 못한다'); } };
  step(4);
  assert.ok(re.spawned > 0, `쫓기는 동안 증원이 나온다(${re.spawned}마리)`);
  step(R.climbTime + R.giveUpTime + 0.5, { climb: true });
  assert.equal(p.level, 1);
  assert.equal(world.stealth.alerts, 0, '모두 그만뒀다');
  assert.equal(re.active, false, '증원이 멈췄다');
  const before = re.spawned;
  step(30);
  assert.equal(re.spawned, before, '그 뒤로는 나오지 않는다');
  assert.equal(world.stealth.alerts, 0, '옥상에서는 다시 들키지 않는다');
});

