// 4단계: 잠입 임무 규칙과 넓어진 거리 (design/plan-stage4.md 2·3·6번)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createField, computeField, clearLine, PATH_FAR } from '../js/sim/pathfield.js';
import { startMission } from '../js/sim/game.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { inCone, sightClear } from '../js/sim/stealth.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const CITY = configForMap(CONFIG, 'street');
const M = CONFIG.maps.street;
const S = CONFIG.stealth;
const V = S.vision;
const RAD = Math.PI / 180;

// 좀비 배치가 없는 빈 임무 세계(표적도 치울 수 있다): 좀비를 직접 세워 규칙 하나씩 본다.
function emptyMission(clear = true) {
  const config = { ...CITY, mission: { exit: M.mission.exit, zombies: [] } };
  const world = createWorld(config, createRng(4));
  if (clear) for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
  world.reinforce.enabled = false; // 8단계 증원은 tests/reinforce.test.js에서 따로 본다(여기서는 규칙 하나씩)
  startMission(world);
  world.events.clear();
  return world;
}
function place(world, x, z) { const p = world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; }
function run(world, seconds, patch = {}, log = []) {
  const input = { ...createInput(), ...patch };
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, input, STEP);
    input.takedown = false; input.grenadeThrow = false; input.restart = false; input.scopeToggle = false;
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      log.push({ t: world.time, type: e.type, index: e.index, material: e.material, x: e.x, z: e.z, radius: e.radius });
    }
  }
  return log;
}
const guard = (world, type, x, z, face, extra = {}) => spawnZombie(world, type, x, z, { face, ...extra });
const overlap = (a, b) => a.minX < b.maxX - 1e-9 && a.maxX > b.minX + 1e-9 && a.minZ < b.maxZ - 1e-9 && a.maxZ > b.minZ + 1e-9;

test('거리: 54m × 90m, 교차로 6개, 놓인 것들이 겹치지 않고 모두 맵 안에 있다', () => {
  const A = CITY.arena;
  assert.equal(A.halfWidth * 2, 54);
  assert.equal(A.front - A.back, 90);
  assert.equal(M.roadsX.length * M.roadsZ.length, 6);
  const world = createWorld(CITY);
  const inner = world.targets.solids.filter((s) => s.kind !== 'wall');
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    assert.ok(a.minX >= -A.halfWidth - 1e-9 && a.maxX <= A.halfWidth + 1e-9 && a.minZ >= A.back - 1e-9 && a.maxZ <= A.front + 1e-9, `${a.kind} ${a.index} 맵 안`);
    for (let j = i + 1; j < inner.length; j++) assert.ok(!overlap(a, inner[j]), `${a.kind} ${a.index} ↔ ${inner[j].kind} ${inner[j].index}`);
  }
  // 건물·마당은 블록 터 안에만 있다(차도·보도를 막지 않는다)
  for (const b of M.buildings) {
    for (const rx of M.roadsX) assert.ok(Math.abs(b.x - rx) - b.w / 2 >= M.road + M.sidewalk - 1e-9, `건물 (${b.x}, ${b.z}) ↔ 세로 길 ${rx}`);
    for (const rz of M.roadsZ) assert.ok(Math.abs(b.z - rz) - b.d / 2 >= M.road + M.sidewalk - 1e-9, `건물 (${b.x}, ${b.z}) ↔ 가로 길 ${rz}`);
  }
  assert.deepEqual([world.player.x, world.player.z], [M.start.x, M.start.z]);
  assert.equal(world.targets.destruction !== null, true, '3-D 파괴가 켜져 있다');
});

test('거리: 출발 지점에서 탈출 지점까지 걸어갈 길이 있다(좀비가 서는 자리도 모두 길과 이어져 있다)', () => {
  const world = createWorld(CITY);
  const E = M.mission.exit;
  for (const radius of [0.35, 0.55]) {
    const f = createField(CITY, radius);
    computeField(f, world.targets.solids, CITY.arena, E.x, E.z);
    const at = (x, z) => f.dist[Math.floor((z - f.minZ) / f.cell) * f.cols + Math.floor((x - f.minX) / f.cell)];
    assert.ok(at(M.start.x, M.start.z) < PATH_FAR, `반지름 ${radius}: 출발 지점 → 탈출 지점`);
    for (const z of M.mission.zombies) {
      if (radius > 0.35 && z.type !== 'brute') continue;
      assert.ok(at(z.x, z.z) < PATH_FAR, `${z.type} (${z.x}, ${z.z}) 자리가 길과 이어져 있다`);
      for (const p of z.route || []) assert.ok(at(p[0], p[1]) < PATH_FAR, `${z.type} 순찰 지점 (${p[0]}, ${p[1]})`);
    }
  }
  assert.ok(Math.hypot(E.x - M.start.x, E.z - M.start.z) > 80, '출발과 탈출은 맵의 반대쪽 끝');
});

test('임무를 시작하면 좀비 36마리가 정해진 자리에 평소 상태로 서 있다(문에서 나오지 않는다)', () => {
  const world = createWorld(CITY, createRng(1));
  const log = run(world, STEP, { startMission: true });
  assert.equal(world.game.mode, 'mission');
  assert.equal(world.zombies.alive, 36);
  assert.equal(log.filter((e) => e.type === 'zombieSpawn').length, 36);
  const count = (t) => M.mission.zombies.filter((z) => z.type === t).length;
  assert.deepEqual([count('walker'), count('runner'), count('brute')], [23, 9, 4]);
  const live = world.zombies.list.filter((q) => q.live);
  assert.ok(live.every((q) => q.state === 'idle'));
  M.mission.zombies.forEach((z, i) => {
    assert.ok(Math.hypot(live[i].x - z.x, live[i].z - z.z) < 0.05, `${i}번 좀비 자리`);
    assert.ok(Math.abs(live[i].facing - z.face * RAD) < 0.06, `${i}번 좀비가 보는 방향`);
  });
  // 좀비가 선 자리와 순찰 길은 비어 있고, 순찰 지점 사이는 곧게 걸어갈 수 있다.
  const solids = world.targets.solids;
  for (const z of M.mission.zombies) {
    const r = CONFIG.zombie.types[z.type].radius;
    for (const s of solids) {
      if (s.kind === 'wall') continue;
      const cx = Math.max(s.minX, Math.min(z.x, s.maxX)), cz = Math.max(s.minZ, Math.min(z.z, s.maxZ));
      assert.ok(Math.hypot(z.x - cx, z.z - cz) >= r, `${z.type} (${z.x}, ${z.z})가 ${s.kind}에 끼어 있다`);
    }
    if (z.route) for (let k = 0; k + 1 < z.route.length; k++) assert.ok(clearLine(solids, z.route[k][0], z.route[k][1], z.route[k + 1][0], z.route[k + 1][1], r + 0.05), `${z.type} (${z.x}, ${z.z}) 순찰 길이 막혀 있다`);
  }
  // 30초 동안 가만히 있어도 아무도 알아채지 못한다(출발 지점은 누구의 시야에도 없다).
  const more = run(world, 30);
  assert.equal(world.stealth.alerts, 0);
  assert.equal(world.stealth.suspects, 0);
  assert.equal(more.some((e) => e.type === 'zombieAlert' || e.type === 'zombieSuspect' || e.type === 'playerHit'), false);
  assert.equal(world.player.hp, CONFIG.player.maxHp);
});

test('평소에는 순찰하거나 서서 한쪽을 본다', () => {
  const world = emptyMission();
  place(world, 20, 40);
  const walker = spawnZombie(world, 'walker', -10, 0, { face: 0, route: [[-10, 0], [-4, 0]] });
  const stand = guard(world, 'walker', 0, -20, 90);
  const sweep = guard(world, 'walker', 10, -20, 90, { sweep: true });
  run(world, 5);
  assert.ok(Math.abs(walker.x - (-10 + 0.8 * 5)) < 0.1 && Math.abs(walker.z) < 1e-6, `순찰 초속 0.8m: x = ${walker.x.toFixed(2)}`);
  run(world, 2.5 + 1); // 끝 지점 도착(7.5초) 뒤 멈춰 서 있다
  assert.ok(Math.abs(walker.x + 4) < 0.13);
  run(world, 3); // 2초 쉬고 돌아선다
  assert.ok(walker.x < -4.5 && Math.abs(Math.abs(walker.facing) - Math.PI) < 0.2, '돌아서 되돌아간다');
  assert.ok(Math.abs(stand.x) < 1e-6 && Math.abs(stand.facing - 90 * RAD) < 1e-6, '경계 좀비는 제자리에서 한쪽을 본다');
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 60 * 8; i++) { stepWorld(world, createInput(), STEP); lo = Math.min(lo, sweep.facing); hi = Math.max(hi, sweep.facing); }
  assert.ok(hi - lo > 60 * RAD && hi - lo <= 2 * S.sweepAngle * RAD + 0.02, `둘러보는 좀비는 좌우로 ${((hi - lo) / RAD).toFixed(0)}도 본다`);
  assert.equal(world.stealth.alerts + world.stealth.suspects, 0);
});

test('시야: 앞쪽 부채꼴(9m, 좌우 50도)만 본다. 등 뒤와 옆, 엄폐물 뒤는 못 본다', () => {
  const world = emptyMission();
  const q = guard(world, 'walker', 0, 0, -90); // 북쪽(-z)을 본다
  assert.equal(inCone(world, q, 0, -8.9, V.range), true, '정면 8.9m');
  assert.equal(inCone(world, q, 0, -9.2, V.range), false, '9m 밖');
  assert.equal(inCone(world, q, 0, 3, V.range), false, '등 뒤');
  assert.equal(inCone(world, q, 5, 0, V.range), false, '바로 옆');
  const edge = (deg) => [Math.sin(deg * RAD) * 5, -Math.cos(deg * RAD) * 5];
  assert.equal(inCone(world, q, ...edge(48), V.range), true, '48도');
  assert.equal(inCone(world, q, ...edge(52), V.range), false, '52도');
  // 엄폐물: 상자 하나를 사이에 둔다.
  const crate = world.targets.crates[0];
  crate.solid.active = true;
  const cx = (crate.solid.minX + crate.solid.maxX) / 2, cz = (crate.solid.minZ + crate.solid.maxZ) / 2;
  assert.equal(sightClear(world.targets.solids, cx, cz + 3, cx, cz - 3), false, '상자 뒤는 보이지 않는다');
  assert.equal(sightClear(world.targets.solids, cx + 2, cz + 3, cx + 2, cz - 3), true);
});

test('시야 안에 머물면 게이지가 차서 발견된다: 가까우면 0.4초, 시야 끝에서는 1.5초쯤', () => {
  for (const [dist, want] of [[2.5, V.nearTime], [8.8, V.farTime * 0.97]]) {
    const world = emptyMission();
    const q = guard(world, 'walker', 0, 0, -90);
    place(world, 0, -dist);
    const log = run(world, 3);
    const alert = log.find((e) => e.type === 'zombieAlert');
    assert.ok(alert, `${dist}m에서 발견된다`);
    // 시야 확인이 0.1초마다라 그만큼 늦을 수 있다. 발견된 뒤에는 다가오므로 시간은 처음 값 기준.
    assert.ok(alert.t >= want - 0.03 && alert.t - world.time + 3 <= want + V.interval + 0.25, `${dist}m: ${(alert.t - (world.time - 3)).toFixed(2)}초`);
    assert.equal(q.state, 'alert');
    assert.equal(world.stealth.spotted, 1);
  }
});

test('등 뒤로 지나가면 들키지 않고, 엄폐물 뒤에서는 게이지가 차지 않는다', () => {
  const world = emptyMission();
  const q = guard(world, 'walker', 0, 0, -90);
  place(world, -6, 2);
  run(world, 3, { moveX: 1 }); // 등 뒤 2m를 가로질러 지나간다(12m)
  assert.ok(world.player.x > 5);
  assert.equal(q.state, 'idle');
  assert.equal(q.gauge, 0);
  // 정면 5m에 서되 방벽 뒤에 숨는다.
  const b = world.targets.barriers[0];
  b.solid.active = true; b.alive = true;
  const bx = (b.solid.minX + b.solid.maxX) / 2, bz = (b.solid.minZ + b.solid.maxZ) / 2;
  const q2 = guard(world, 'walker', bx, bz + 4, -90);
  place(world, bx, bz - 0.8);
  run(world, 4);
  assert.equal(q2.state, 'idle', '방벽 뒤에서는 들키지 않는다');
  assert.equal(q2.gauge, 0);
  // 방벽 옆으로 나오면 들킨다.
  place(world, bx + 1.6, bz - 0.8);
  run(world, 3);
  assert.equal(q2.state, 'alert');
});

test('잠깐 보였다가 숨으면 의심 상태로 그 자리를 살피러 왔다가, 아무것도 없으면 제자리로 돌아간다', () => {
  const world = emptyMission();
  const q = guard(world, 'walker', 0, 0, -90);
  place(world, 0, -8);
  run(world, 1.0); // 게이지가 절반을 넘는다(8m에서 약 1.4초에 발견)
  assert.ok(q.gauge > V.suspectAt && q.gauge < 1, `게이지 ${q.gauge.toFixed(2)}`);
  place(world, 20, 30); // 사라진다
  const log = run(world, 0.3);
  assert.ok(log.some((e) => e.type === 'zombieSuspect'));
  assert.equal(q.state, 'suspect');
  assert.equal(world.stealth.suspects, 1);
  run(world, 8 / 1.2 + 0.5); // 살피러 가는 속도 초속 1.2m
  assert.ok(Math.hypot(q.x, q.z + 8) < 0.9, `마지막으로 본 자리로 온다 (${q.x.toFixed(2)}, ${q.z.toFixed(2)})`);
  run(world, S.lookTime + 0.5);
  assert.equal(q.state, 'idle');
  run(world, 8 / 0.8 + 2);
  assert.ok(Math.hypot(q.x, q.z) < 0.2, '제자리로 돌아온다');
  run(world, 2);
  assert.ok(Math.abs(q.facing + 90 * RAD) < 0.05, '원래 보던 쪽을 다시 본다');
  assert.equal(world.stealth.spotted, 0, '들킨 횟수에는 세지 않는다');
});

test('은밀 제거: 평소 상태 좀비의 등 뒤 1.2m 안에서 누르면 0.6초 뒤 소리 없이 쓰러지고, 가까운 좀비도 모른다', () => {
  const world = emptyMission();
  const q = guard(world, 'walker', 0, 0, -90);
  const other = guard(world, 'walker', 6, 0, 0); // 6m 옆(8m 안), 다른 쪽을 본다
  place(world, 0, 3);
  run(world, 0.2);
  assert.equal(world.stealth.target, -1, '멀면 제거할 수 없다');
  run(world, 0.2, { takedown: true });
  assert.equal(q.takedown, -1);
  place(world, 0, 1.1);
  run(world, 0.2);
  assert.equal(world.stealth.target, q.index, '등 뒤 1.1m: 제거할 수 있다');
  const log = run(world, 0.5, { takedown: true });
  assert.ok(log.some((e) => e.type === 'takedownStart'));
  assert.equal(q.dying, false, '0.6초가 지나기 전');
  run(world, 0.2, {}, log);
  assert.equal(q.dying, true);
  assert.ok(log.some((e) => e.type === 'takedown') && log.some((e) => e.type === 'zombieDie'));
  assert.equal(log.some((e) => e.type === 'noise'), false, '소리가 나지 않는다');
  assert.equal(world.stealth.takedowns, 1);
  run(world, 5);
  assert.equal(other.state, 'idle', '8m 안의 다른 좀비가 알아채지 못한다(시야 밖)');
  assert.equal(world.stealth.spotted, 0);
});

test('정면에서는 제거할 수 없고, 덩치 좀비와 발견 상태 좀비는 한 번에 제거되지 않는다', () => {
  let world = emptyMission();
  const front = guard(world, 'walker', 0, 0, -90);
  front.gauge = 0; front.visionAt = 1e9; // 시야 확인을 잠시 멈춰 두고 위치 조건만 본다
  place(world, 0, -1.1);
  run(world, 0.1);
  assert.equal(world.stealth.target, -1, '정면 1.1m');
  // 덩치: 체력 절반만 깎이고 발견된다.
  world = emptyMission();
  const brute = guard(world, 'brute', 0, 0, -90);
  place(world, 0, 1.15);
  run(world, 0.1);
  assert.equal(world.stealth.target, brute.index);
  const log = run(world, 0.1, { takedown: true });
  assert.ok(log.some((e) => e.type === 'takedownFail'));
  assert.equal(brute.hp, 125);
  assert.equal(brute.state, 'alert');
  assert.equal(brute.dying, false);
  // 발견 상태 좀비는 대상이 되지 않는다.
  run(world, 0.5, { takedown: true });
  assert.equal(world.stealth.target, -1);
  assert.equal(brute.hp, 125);
});

test('총소리: 무기별 반경(14·18·22m) 안의 좀비만 의심 상태로 그 자리에 온다', () => {
  for (const [slot, id] of [[0, 'smg'], [1, 'rifle'], [2, 'shotgun']]) {
    const world = emptyMission();
    place(world, 0, 30);
    const r = S.noise[id];
    const near = guard(world, 'walker', 0, 30 - (r - 1), -90); // 사수를 등지고 있다
    const far = guard(world, 'walker', 0, 30 - (r + 1), -90);
    run(world, 1, { weaponSelect: slot });
    assert.equal(world.weapon.id, id);
    const log = run(world, 0.3, { fire: true, aiming: true, aimX: 1, aimZ: 0 });
    const noise = log.find((e) => e.type === 'noise');
    assert.ok(noise && Math.abs(noise.x) < 0.5, '총을 쏜 자리에서 소리가 난다');
    assert.equal(near.state, 'suspect', `${id}: ${r - 1}m의 좀비는 듣는다`);
    assert.equal(far.state, 'idle', `${id}: ${r + 1}m의 좀비는 못 듣는다`);
    assert.ok(Math.hypot(near.tx, near.tz - 30) < 0.5, '소리가 난 자리로 온다');
  }
});

test('수류탄 폭발 소리(30m)로 좀비를 다른 곳으로 유인할 수 있다', () => {
  const world = emptyMission();
  place(world, 0, 20);
  const a = guard(world, 'walker', 0, 0, 90); // 사수 쪽(남쪽)을 보고 길을 막고 있다(20m 떨어져 안 보인다)
  const far = guard(world, 'walker', 0, -40, 90);
  const log = run(world, 3, { grenadeThrow: true, grenadeX: 10, grenadeZ: 10 });
  const boom = log.find((e) => e.type === 'explosion');
  assert.ok(boom);
  assert.equal(a.state, 'suspect');
  assert.ok(Math.hypot(a.tx - boom.x, a.tz - boom.z) < 0.01, '터진 자리를 살피러 간다');
  assert.equal(far.state, 'idle', '30m 밖은 못 듣는다');
  run(world, 13);
  assert.ok(Math.hypot(a.x - boom.x, a.z - boom.z) < 1.2, `터진 자리에 와 있다 (${a.x.toFixed(1)}, ${a.z.toFixed(1)})`);
  assert.ok(Math.abs(a.x) > 5, '길목을 비웠다');
  assert.equal(world.stealth.spotted, 0);
});

test('7단계: 발견한 좀비는 소리쳐 18m 안의 좀비를 부르고, 그 좀비들이 한 번 더 소리쳐 번진다(2번까지). 쫓아와 때린다', () => {
  assert.deepEqual([S.noise.scream, S.screamChain, S.fightNoise], [18, 2, true]);
  const world = emptyMission();
  const q = guard(world, 'walker', 0, -40, -90);
  const friend = guard(world, 'walker', 6, -38, 90); // 발견한 좀비에게서 6m, 등지고 있다
  const second = guard(world, 'walker', 0, -24, 90); // 16m: 첫 소리침에 깬다
  const third = guard(world, 'walker', 0, -10, 90); // 30m: 첫 소리침 밖, 둘째 소리침(16m 좀비에게서 14m) 안
  const fourth = guard(world, 'walker', 0, 4, 90); // 44m: 셋째로 번져야 닿는다 → 모른다
  const stranger = guard(world, 'walker', 25, -40, 90); // 누구에게서도 18m 밖
  place(world, 0, -42.5);
  const log = run(world, 1);
  assert.equal(q.state, 'alert');
  assert.equal(friend.state, 'alert', '소리를 듣고 함께 쫓는다');
  assert.equal(second.state, 'alert', '18m 안');
  assert.equal(third.state, 'alert', '소리에 깬 좀비가 한 번 더 소리쳐 번진다');
  assert.equal(fourth.state, 'idle', '번지는 것은 2번까지');
  assert.equal(stranger.state, 'idle');
  assert.equal(log.filter((e) => e.type === 'zombieAlert').length, 4);
  assert.equal(world.stealth.alerts, 4);
  assert.ok(Math.abs(third.lastSeenX - world.player.x) < 0.01, '몰려오는 좀비도 발견 순간의 사수 자리를 안다');
  run(world, 4, {}, log);
  assert.ok(log.some((e) => e.type === 'playerHit'), '쫓아와 때린다');
  assert.equal(world.stealth.spotted, 1, '함께 들켜도 한 번으로 센다');
});

test('7단계: 쫓기는 중에 쏜 총소리를 들은 좀비는 바로 쫓아온다. 들키지 않았을 때의 총소리는 살피러만 온다', () => {
  // 들키지 않았을 때: 기관단총 소리(14m)를 들은 좀비는 의심(살피러 옴).
  let world = emptyMission();
  run(world, STEP, { weaponSelect: 0 });
  run(world, world.arsenal.cfg.switchTime + 0.1);
  assert.equal(world.weapon.id, 'smg');
  place(world, 0, 0);
  let near = guard(world, 'walker', 0, 10, 90); // 10m 뒤, 등지고 있다
  let far = guard(world, 'walker', 0, 20, 90); // 20m: 기관단총 소리 밖
  run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 }); // 북쪽 허공에 쏜다
  assert.equal(near.state, 'suspect', '살피러 온다');
  assert.equal(far.state, 'idle');
  assert.equal(world.stealth.alerts, 0);
  // 쫓기는 중: 같은 총소리에 바로 쫓아온다(소리치지는 않는다 → 20m 좀비는 그대로).
  world = emptyMission();
  run(world, STEP, { weaponSelect: 0 });
  run(world, world.arsenal.cfg.switchTime + 0.1);
  place(world, 0, 0);
  const chaser = spawnZombie(world, 'brute', -30, 0); // 배치 없이 세우면 바로 쫓는 좀비(멀리 있다)
  assert.equal(chaser.state, 'alert');
  near = guard(world, 'walker', 0, 10, 90);
  far = guard(world, 'walker', 0, 31, 90); // 기관단총 소리 밖, 소리침 밖(가까운 좀비에게서 21m)
  const log = run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(near.state, 'alert', '싸움 중의 총소리 → 바로 쫓아온다');
  assert.equal(far.state, 'idle', '소리가 닿지 않은 좀비는 모른다');
  assert.ok(log.some((e) => e.type === 'zombieAlert' && e.index === near.index));
  // 소음 권총은 싸움 중에도 4m 안만 부른다.
  world = emptyMission();
  assert.equal(world.weapon.id, 'pistol');
  place(world, 0, 0);
  spawnZombie(world, 'brute', -30, 0);
  const close = guard(world, 'walker', 0, 3.5, 90);
  const mid = guard(world, 'walker', 22, 22, 90); // 누구에게서도 18m 밖, 권총 소리 밖
  run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(close.state, 'alert');
  assert.equal(mid.state, 'idle', '조용한 무기는 멀리 있는 좀비를 부르지 않는다');
});

// ── 6단계(design/plan-stage6.md 3번): 쫓기다가 숨으면 놓친다 ──
// 은폐물로 쓸 건물 하나만 켠다(x -5~5, z -45~-31.5).
function withBuilding(world) {
  const b = world.targets.solids.find((s) => s.kind === 'building' && s.minX === -5 && s.maxZ === -31.5);
  b.active = true;
  return b;
}
const HIDE = [-8, -40]; // 건물 서쪽 옆: 건물 남쪽에 있는 좀비에게는 안 보인다

test('6단계: 쫓기다가 은폐물 뒤로 시야를 끊으면, 좀비는 마지막으로 본 자리로 간다(숨은 자리로 곧장 오지 않는다)', () => {
  const world = emptyMission();
  withBuilding(world);
  const q = guard(world, 'walker', 0, -22, -90);
  place(world, 0, -29);
  run(world, 2);
  assert.equal(q.state, 'alert');
  assert.equal(world.stealth.chasers, 1, '보면서 쫓는 중');
  const seenX = world.player.x, seenZ = world.player.z;
  place(world, ...HIDE);
  assert.ok(!sightClear(world.targets.solids, q.x, q.z, ...HIDE), '건물에 가려진다');
  const z0 = q.z;
  const log = run(world, 1); // 걷는 좀비는 초당 2.2m로 온다(7단계): 1초면 아직 가는 중
  assert.equal(q.state, 'alert', '아직 찾는 중');
  assert.ok(q.search && !q.sees);
  assert.ok(Math.abs(q.lastSeenX - seenX) < 0.01 && Math.abs(q.lastSeenZ - seenZ) < 0.01, '마지막으로 본 자리를 기억한다');
  assert.ok(q.z < z0 - 1.5 && Math.abs(q.x) < 0.3, `마지막으로 본 자리 쪽(북쪽)으로만 간다: (${q.x.toFixed(2)}, ${q.z.toFixed(2)})`);
  assert.equal(world.stealth.alerts, 1);
  assert.equal(world.stealth.chasers, 0, '"놓침": 발견 상태지만 보고 있는 좀비가 없다');
  // 그 자리에 가도 없으면 둘러본 뒤 돌아간다(8초를 기다리지 않는다).
  const t0 = world.time;
  while (q.state === 'alert' && world.time - t0 < 10) run(world, 0.1, {}, log);
  assert.equal(q.state, 'suspect');
  assert.equal(q.task, 'look');
  assert.ok(world.time - t0 + 1 < S.loseTime, `8초보다 일찍 그만둔다: ${(world.time - t0 + 1).toFixed(1)}초`);
  assert.ok(Math.hypot(q.x - seenX, q.z - seenZ) <= 1.0, '마지막으로 본 자리에 와 있다');
  assert.ok(log.some((e) => e.type === 'zombieCalm'));
  assert.equal(world.stealth.alerts, 0, '"발견됨!"이 풀린다');
  run(world, S.lookTime + 0.2);
  assert.equal(q.state, 'idle');
  assert.equal(q.task, 'return');
  const d0 = Math.hypot(q.x, q.z + 22);
  run(world, 3);
  assert.ok(Math.hypot(q.x, q.z + 22) < d0 - 1.5, '제자리로 돌아가는 중');
});

test('6단계: 마지막으로 본 자리로 가는 중이나 둘러보는 중에 다시 보이면 다시 쫓는다', () => {
  const world = emptyMission();
  withBuilding(world);
  const q = guard(world, 'walker', 0, -22, -90);
  place(world, 0, -29);
  run(world, 2);
  place(world, ...HIDE);
  run(world, 1);
  assert.ok(q.search && !q.sees);
  // 가는 중에 다시 보인다(옆이라도 14m 안이면 본다).
  place(world, 4, -27);
  run(world, 0.3);
  assert.ok(q.sees && !q.search, '다시 보고 쫓는다');
  assert.equal(q.state, 'alert');
  const d0 = Math.hypot(q.x - 4, q.z + 27);
  run(world, 1);
  assert.ok(Math.hypot(q.x - 4, q.z + 27) < d0 - 1, '사수 쪽으로 온다');
  // 다시 숨어서 둘러보게 만든 뒤, 둘러보는 좀비 앞에 나선다.
  place(world, ...HIDE);
  const t0 = world.time;
  while (q.state === 'alert' && world.time - t0 < 10) run(world, 0.1);
  assert.equal(q.task, 'look');
  place(world, q.x + Math.cos(q.facing) * 2, q.z + Math.sin(q.facing) * 2);
  run(world, 0.5);
  assert.equal(q.state, 'alert', '둘러보다가 코앞의 사수를 보면 다시 발견');
});

test('6단계: 마지막으로 본 자리가 멀어 8초 안에 못 가면, 8초 뒤에 추격을 그만둔다', () => {
  const world = emptyMission();
  withBuilding(world);
  const q = guard(world, 'brute', 0, -10, -90); // 덩치: 초속 1m
  place(world, 0, -17);
  run(world, 2.5);
  assert.equal(q.state, 'alert');
  place(world, 0, -24); // 쫓는 중에는 14m 안이면 본다 → 마지막으로 본 자리가 12m쯤 앞이 된다
  run(world, 0.3);
  assert.ok(q.sees);
  place(world, ...HIDE);
  const log = run(world, S.loseTime - 0.5);
  assert.equal(q.state, 'alert', '8초가 되기 전에는 계속 찾는다');
  assert.ok(Math.hypot(q.x, q.z + 24) > 2, '아직 그 자리에 못 갔다');
  run(world, 1, {}, log);
  assert.equal(q.state, 'suspect');
  assert.ok(log.some((e) => e.type === 'zombieCalm'));
  assert.equal(world.stealth.alerts, 0);
});

test('6단계: 은폐물 뒤에 숨어 있으면 "숨음"이고 30초를 있어도 들키지 않는다. 옆으로 나오면 보인다', () => {
  const world = emptyMission();
  const c = world.targets.solids.find((s) => s.kind === 'crate');
  c.active = true;
  const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
  const q = guard(world, 'walker', cx - 3, cz, 0); // 상자 서쪽 3m에서 동쪽(상자 쪽)을 본다
  place(world, cx + 3, cz); // 상자 동쪽 3m: 6m 거리, 시야 한가운데지만 상자에 가려진다
  run(world, 0.3);
  assert.equal(world.stealth.hidden, true);
  run(world, 30);
  assert.equal(q.state, 'idle', '30초 동안 들키지 않는다');
  assert.equal(q.gauge, 0);
  assert.equal(world.stealth.hidden, true);
  place(world, cx + 3, cz + 3); // 옆으로 나온다
  run(world, 0.3);
  assert.equal(world.stealth.hidden, false);
  assert.ok(q.sees && q.gauge > 0, '이제 보인다');
  // 좀비가 멀면(시야 거리 밖) 숨음이 아니다.
  const w2 = emptyMission();
  guard(w2, 'walker', 0, 0, 0);
  place(w2, 0, 30);
  run(w2, 0.3);
  assert.equal(w2.stealth.hidden, false);
});

test('총에 맞고 살아남은 좀비는 바로 발견 상태가 된다. 쓰러진 좀비를 본 좀비는 그 자리를 살피러 온다', () => {
  const world = emptyMission();
  place(world, 0, 10);
  const q = guard(world, 'brute', 0, 0, -90); // 등지고 있다
  run(world, 0.2, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(q.state, 'alert');
  // 쓰러진 좀비: 5m 앞에서 그쪽을 보던 좀비가 알아챈다.
  const w2 = emptyMission();
  place(w2, 0, 1.1);
  const victim = guard(w2, 'walker', 0, 0, -90);
  const watcher = guard(w2, 'walker', 0, -30, 90); // 멀리서 이쪽을 본다(30m: 사수도 쓰러진 좀비도 안 보인다)
  const seer = guard(w2, 'walker', 5, -3, 149); // 5.8m, 쓰러질 자리를 정면으로 본다 — 사수(등 뒤 1.1m)도 시야 안이지만 0.6초로는 들키지 않는다
  seer.visionAt = 1e9; // 제거가 끝날 때까지는 보지 않게 해 두고
  run(w2, 0.2);
  run(w2, 0.7, { takedown: true });
  assert.equal(victim.dying, true);
  place(w2, 20, 40);
  seer.visionAt = 0;
  run(w2, 0.3);
  assert.equal(seer.state, 'suspect');
  assert.ok(Math.hypot(seer.tx - victim.x, seer.tz - victim.z) < 0.01, '쓰러진 자리를 살피러 간다');
  assert.equal(watcher.state, 'idle');
});

test('탈출 지점에 도착하면 성공(걸린 시간·제거 수·들킨 횟수가 남는다), 체력 0이면 실패, "다시 하기"로 처음 배치', () => {
  const world = createWorld(CITY, createRng(2));
  run(world, STEP, { startMission: true });
  const E = M.mission.exit;
  run(world, 5);
  place(world, E.x, E.z + E.radius + 0.5);
  assert.equal(world.game.mode, 'mission');
  const log = run(world, 1, { moveZ: -1 });
  assert.equal(world.game.mode, 'won');
  assert.ok(log.some((e) => e.type === 'gameWon'));
  assert.ok(world.game.time > 5 && world.game.time < 6.2, `걸린 시간 ${world.game.time.toFixed(2)}초`);
  const t = world.game.time;
  run(world, 2, { moveX: 1, fire: true });
  assert.equal(world.game.time, t, '성공한 뒤에는 시간이 멈춘다');
  // 다시 하기 → 연습 상태(처음 배치는 임무를 다시 시작하면 놓인다)
  run(world, STEP, { restart: true });
  assert.equal(world.game.mode, 'practice');
  assert.equal(world.zombies.alive, 0);
  assert.deepEqual([world.player.x, world.player.z], [M.start.x, M.start.z]);
  run(world, STEP, { startMission: true });
  assert.equal(world.zombies.alive, 36);
  assert.equal(world.game.time < 0.1, true);
  assert.deepEqual([world.stealth.takedowns, world.stealth.spotted], [0, 0]);
  // 실패: 덩치에게 맞아 쓰러진다.
  const w2 = emptyMission();
  spawnZombie(w2, 'brute', 0, 40);
  place(w2, 0, 41.5);
  const lost = run(w2, 12);
  assert.equal(w2.game.mode, 'lost');
  assert.ok(lost.some((e) => e.type === 'gameLost'));
});

test('성능: 36마리 임무 한 스텝과 넓은 맵의 길 찾기가 충분히 빠르다', () => {
  const world = createWorld(CITY, createRng(3));
  run(world, STEP, { startMission: true });
  // 모두 쫓게 만든 최악의 경우(길 찾기 표를 0.2초마다 다시 만든다)
  for (const q of world.zombies.list) if (q.live) { q.state = 'alert'; q.task = 'chase'; }
  const t0 = performance.now();
  for (let i = 0; i < 300; i++) { world.player.hp = 100; stepWorld(world, createInput(), STEP); }
  const each = (performance.now() - t0) / 300;
  assert.ok(each < 3, `한 스텝 ${each.toFixed(3)}ms`);
  const f = createField(CITY, 0.55);
  computeField(f, world.targets.solids, CITY.arena, 0, 0);
  const t1 = performance.now();
  for (let i = 0; i < 20; i++) computeField(f, world.targets.solids, CITY.arena, (i % 5) - 2, (i % 3) - 1);
  const ms = (performance.now() - t1) / 20;
  assert.ok(ms < 6, `길 찾기 한 번 ${ms.toFixed(2)}ms (칸 ${f.cols}×${f.rows})`);
});

test('소음 권총: 네 번째 무기, 잠입 임무는 소음 권총으로 시작한다. 소리는 4m까지만 퍼진다', () => {
  assert.deepEqual(CONFIG.weapons.order.slice(0, 4), ['smg', 'rifle', 'shotgun', 'pistol']);
  const P = CONFIG.weapons.types.pistol;
  assert.deepEqual([P.magazine, P.roundsPerMinute, P.damage, P.range, P.reloadTime, P.sneakDamage, S.noise.pistol], [12, 300, 20, 14, 1.3, 3, 4]);
  const world = emptyMission();
  assert.equal(world.weapon.id, 'pistol');
  place(world, 0, 30);
  const near = guard(world, 'walker', 0, 30 - 3.5, -90); // 3.5m, 등지고 있다
  const far = guard(world, 'walker', 3, 30 - 4, -90); // 5m
  const log = run(world, 0.1, { fire: true, aiming: true, aimX: 1, aimZ: 0 }); // 아무도 없는 쪽으로 쏜다
  const noise = log.find((e) => e.type === 'noise');
  assert.ok(noise && noise.radius === 4);
  assert.equal(near.state, 'suspect', '3.5m의 좀비는 듣는다');
  assert.equal(far.state, 'idle', '5m의 좀비는 못 듣는다');
  // 누르고 있으면 연사: 1초에 5발(분당 300발)
  const w2 = emptyMission();
  place(w2, 0, 30);
  const shots = run(w2, 1, { fire: true, aiming: true, aimX: 1, aimZ: 0 }).filter((e) => e.type === 'shot').length;
  assert.equal(shots, 5);
  // 연습(사격장)은 지금처럼 기관단총으로 시작한다.
  assert.equal(createWorld(CONFIG).weapon.id, 'smg');
});

test('소음 권총(7단계): 들키지 않은 뛰는 좀비는 한 발에 쓰러진다(피해 3배 = 60). 걷는 좀비는 한 발에 죽지 않고 깨어난다. 덩치와 발견 상태 좀비도 아니다', () => {
  {
    const world = emptyMission();
    place(world, 0, 10);
    const q = guard(world, 'runner', 0, 4, -90); // 6m 앞, 등지고 있다
    const other = guard(world, 'walker', 0, -2, -90); // 쏘는 자리에서 12m, 쓰러지는 자리에서 6m(등지고 있다)
    const log = run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
    assert.equal(log.filter((e) => e.type === 'shot').length, 1);
    assert.equal(q.dying, true, '뛰는 좀비(체력 60): 한 발에 쓰러진다');
    assert.equal(log.some((e) => e.type === 'zombieAlert'), false, '소리쳐 부르지 못한다');
    run(world, 3);
    assert.equal(other.state, 'idle', '6m 떨어져 등진 좀비는 모른다');
    assert.equal(world.stealth.spotted, 0);
  }
  {
    // 걷는 좀비(체력 80): 60만 깎이고 깨어나 소리친다 → 가까운 좀비도 온다.
    const world = emptyMission();
    place(world, 0, 10);
    const q = guard(world, 'walker', 0, 4, -90);
    const other = guard(world, 'walker', 0, -2, -90);
    run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
    assert.equal(q.dying, false);
    assert.equal(q.hp, 20);
    assert.equal(q.state, 'alert', '한 발에 안 죽고 깨어난다');
    assert.equal(other.state, 'alert', '깨어난 좀비가 소리쳐 부른다');
  }
  // 덩치: 60만 깎이고 발견된다.
  let world = emptyMission();
  place(world, 0, 10);
  const brute = guard(world, 'brute', 0, 4, -90);
  run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(brute.hp, 250 - 60);
  assert.equal(brute.state, 'alert');
  // 발견 상태 좀비: 20씩(걷는 좀비 4발).
  world = emptyMission();
  place(world, 0, 10);
  const awake = spawnZombie(world, 'walker', 0, 4); // 배치 없이 세우면 바로 쫓는 좀비
  run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(awake.hp, 60);
  // 다른 무기는 기습 배율이 없다(기관단총 10).
  world = emptyMission();
  place(world, 0, 10);
  const q2 = guard(world, 'walker', 0, 4, -90);
  run(world, 0.5, { weaponSelect: 0 });
  run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(q2.hp, 70);
  assert.equal(q2.state, 'alert');
});

test('저격총: 다섯 번째 무기. 조준경은 저격총을 들었을 때만 켜지고, 보는 동안에는 이동하지 못한다', () => {
  assert.equal(CONFIG.weapons.order[4], 'sniper');
  const W = CONFIG.weapons.types.sniper;
  assert.deepEqual([W.magazine, W.roundsPerMinute, W.damage, W.range, W.reloadTime, W.scopeSpread, S.noise.sniper], [5, 40, 150, 120, 2.6, 0.001, 8]); // 9단계: 사거리 120m, 소음기(8m)
  const world = emptyMission();
  place(world, 0, 30);
  // 소음 권총으로는 켜지지 않는다.
  run(world, 0.1, { scopeToggle: true });
  assert.equal(world.player.scoped, false);
  run(world, 0.6, { weaponSelect: 4 });
  assert.equal(world.weapon.id, 'sniper');
  const log = run(world, 0.1, { scopeToggle: true });
  assert.equal(world.player.scoped, true);
  assert.ok(log.some((e) => e.type === 'scope'));
  // 이동 입력을 줘도 제자리. 조준 방향은 바뀐다.
  run(world, 1, { moveX: 1, moveZ: -1, aiming: true, aimX: 1, aimZ: 0 });
  assert.deepEqual([world.player.x, world.player.z], [0, 30]);
  assert.ok(Math.abs(world.player.aim) < 1e-9);
  // 다시 누르면 나온다 → 움직인다.
  run(world, 0.1, { scopeToggle: true });
  assert.equal(world.player.scoped, false);
  run(world, 0.5, { moveX: 1 });
  assert.ok(world.player.x > 1.5);
  // 무기를 바꾸면 조준경에서 나온다.
  run(world, 0.1, { scopeToggle: true });
  assert.equal(world.player.scoped, true);
  run(world, 0.1, { weaponSelect: 0 });
  assert.equal(world.player.scoped, false);
});

test('저격총: 조준경으로 쏘면 40m 밖의 좀비도 한 발에 맞고, 낮은 엄폐물 위로 지나가며 건물은 막는다. 한 발 쏘고 1.5초', () => {
  const world = emptyMission(false); // 표적을 그대로 둔다
  // 왼쪽 세로 길(x = -11)을 따라 남쪽 끝에서 북쪽을 본다. 길 위에 방벽·상자 등 낮은 것이 있어도 지나간다.
  place(world, -9.4, 40);
  const far = guard(world, 'walker', -9.4, -4, -90); // 44m 앞(등지고 있다). 사이에 방벽(-9.4, -22보다 앞은 아님)…
  run(world, 0.6, { weaponSelect: 4 });
  run(world, 0.1, { scopeToggle: true });
  // 사이에 낮은 엄폐물을 하나 세워 둔다(상자를 길 위로 옮긴다).
  const crate = world.targets.crates[0].solid;
  const half = (crate.maxX - crate.minX) / 2;
  crate.minX = -9.4 - half; crate.maxX = -9.4 + half; crate.minZ = 20 - half; crate.maxZ = 20 + half;
  const chest = Math.atan2(1.0 - CITY.scope.eyeHeight, 44); // 44m 앞 좀비의 가슴을 겨눈다(20m 앞 상자 위 1.27m를 지난다)
  const log = run(world, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1, aimPitch: chest });
  const shot = log.filter((e) => e.type === 'shot');
  assert.equal(shot.length, 1);
  assert.equal(far.dying, true, '44m 앞의 좀비가 한 발에 쓰러진다(상자 위로 지나간다)');
  // 연사 간격: 1.5초 안에는 다시 나가지 않는다.
  const more = run(world, 1.4, { fire: true, aiming: true, aimX: 0, aimZ: -1 }).filter((e) => e.type === 'shot').length;
  assert.equal(more, 0);
  assert.equal(run(world, 0.2, { fire: true, aiming: true, aimX: 0, aimZ: -1 }).filter((e) => e.type === 'shot').length, 1);
  // 건물은 막는다: 건물(가운데 블록 x -5~5) 너머의 좀비는 맞지 않는다.
  const w2 = emptyMission(false);
  place(w2, -8, -12.75);
  const hidden = guard(w2, 'walker', 8, -12.75, 0); // 건물(0, -12.75) 너머
  run(w2, 0.6, { weaponSelect: 4 });
  run(w2, 0.1, { scopeToggle: true });
  const l2 = [];
  for (let i = 0; i < 3; i++) stepWorld(w2, { ...createInput(), fire: true, aiming: true, aimX: 1, aimZ: 0 }, STEP), l2.push(...Array.from({ length: w2.events.count }, (_, k) => ({ type: w2.events.items[k].type, material: w2.events.items[k].material })));
  assert.equal(hidden.dying, false);
  assert.ok(l2.some((e) => e.type === 'shot' && e.material === 'concrete'), '건물 벽에 맞는다');
  // 조준경 없이 쏘면 낮은 엄폐물에 막힌다.
  const w3 = emptyMission(false);
  place(w3, -9.4, 40);
  const c3 = w3.targets.crates[0].solid;
  c3.minX = -9.4 - half; c3.maxX = -9.4 + half; c3.minZ = 37 - half; c3.maxZ = 37 + half;
  const q3 = guard(w3, 'walker', -9.4, 30, -90);
  run(w3, 0.6, { weaponSelect: 4 });
  w3.weapon.spread = 0; // 퍼짐 없이 정면으로 한 발만 본다(조준경 없이는 원래 잘 안 맞는다)
  const l3 = run(w3, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(q3.hp, 80, '조준경 없이 쏜 탄은 3m 앞의 상자에 막힌다');
  assert.ok(l3.some((e) => e.type === 'crateBreak' || e.type === 'crateHit'), '상자가 대신 맞는다');
});

test('저격총: 조준경 사격은 조준점이 가리키는 곳에 맞는다(머리 위로 넘기면 빗나가고, 내려다보면 바닥·엄폐물에 맞는다)', () => {
  const eye = CITY.scope.eyeHeight;
  const setup = () => {
    const world = emptyMission(); // 표적을 치운 빈 거리
    place(world, -9.4, 40);
    const q = guard(world, 'walker', -9.4, 20, -90); // 20m 앞(등지고 있다)
    run(world, 0.6, { weaponSelect: 4 });
    run(world, 0.1, { scopeToggle: true });
    return { world, q };
  };
  const shoot = (world, pitch) => {
    const out = [];
    const input = { ...createInput(), fire: true, aiming: true, aimX: 0, aimZ: -1, aimPitch: pitch };
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) { const e = world.events.items[k]; if (e.type === 'shot') out.push({ hit: e.hit, material: e.material, x: e.x, y: e.y, z: e.z, ny: e.ny }); }
    return out[0];
  };
  // 가슴(1.1m)을 겨누면 그 높이에 맞는다.
  let { world, q } = setup();
  let shot = shoot(world, Math.atan2(1.1 - eye, 20));
  assert.equal(shot.material, 'flesh');
  assert.ok(Math.abs(shot.y - 1.1) < 0.06, `맞은 높이 ${shot.y}`);
  assert.equal(q.dying, true);
  // 머리 위(2.4m)를 겨누면 넘어간다(걷는 좀비의 키 1.47m).
  ({ world, q } = setup());
  shot = shoot(world, Math.atan2(2.4 - eye, 20));
  assert.equal(shot.hit, false);
  assert.equal(q.hp, 80);
  // 좀비보다 앞의 바닥(10m 앞)을 겨누면 바닥에 맞고 좀비는 멀쩡하다. 명중 수에는 넣지 않는다.
  ({ world, q } = setup());
  shot = shoot(world, Math.atan2(-eye, 10));
  assert.equal(shot.material, 'ground');
  assert.equal(shot.ny, 1);
  assert.ok(Math.abs(shot.z - 30) < 0.05 && shot.y === 0, `바닥에 닿은 곳 z ${shot.z}`);
  assert.equal(q.hp, 80);
  assert.equal(world.stats.hits, 0);
  // 덩치(키 2.28m)는 2.0m를 겨눠도 맞는다. 뛰는 좀비(키 1.29m)는 1.7m를 겨누면 넘어간다.
  ({ world, q } = setup());
  q.live = false; world.zombies.alive -= 1;
  const brute = guard(world, 'brute', -9.4, 20, -90);
  shot = shoot(world, Math.atan2(2.0 - eye, 20));
  assert.equal(shot.material, 'flesh');
  assert.ok(brute.hp < 250);
  ({ world, q } = setup());
  q.live = false; world.zombies.alive -= 1;
  const runner = guard(world, 'runner', -9.4, 20, -90);
  shot = shoot(world, Math.atan2(1.7 - eye, 20));
  assert.notEqual(shot.material, 'flesh'); // 머리 위로 넘어가 맵 끝의 벽에 맞는다(9단계: 사거리 120m)
  assert.equal(runner.hp, 60);
  // 낮은 엄폐물(상자 0.9m): 수평으로 쏘면 넘기고, 상자를 겨누면 상자가 맞는다(옆면), 상자 위를 내려다보면 윗면에 맞는다.
  const withCrate = () => {
    const w = emptyMission(false);
    place(w, -9.4, 40);
    const c = w.targets.crates[0].solid;
    const half = (c.maxX - c.minX) / 2;
    c.minX = -9.4 - half; c.maxX = -9.4 + half; c.minZ = 30 - half; c.maxZ = 30 + half; // 가운데가 10m 앞
    run(w, 0.6, { weaponSelect: 4 });
    run(w, 0.1, { scopeToggle: true });
    return { w, c, near: 10 - half };
  };
  let k = withCrate();
  shot = shoot(k.w, Math.atan2(0.5 - eye, k.near)); // 앞면의 0.5m 높이
  assert.equal(shot.material, 'wood');
  assert.equal(shot.ny, 0);
  assert.ok(Math.abs(shot.y - 0.5) < 0.05);
  k = withCrate();
  shot = shoot(k.w, Math.atan2(k.c.height - eye, 10)); // 윗면 한가운데
  assert.equal(shot.material, 'wood');
  assert.equal(shot.ny, 1);
  assert.ok(Math.abs(shot.y - k.c.height) < 1e-9 && Math.abs(shot.z - 30) < 0.25, `윗면에 닿은 곳 z ${shot.z}`); // 조준경 퍼짐(0.001)만큼은 흔들린다
  k = withCrate();
  shot = shoot(k.w, 0); // 수평: 넘긴다
  assert.notEqual(shot.material, 'wood');
});

test('저격 부위별 피해: 머리는 3배(덩치도 한 발), 몸통 1배, 팔·다리 0.25배. 다리를 맞으면 느려지고 팔을 맞으면 약하게 때린다', () => {
  const eye = CITY.scope.eyeHeight;
  const HZ = CITY.hitZones;
  // 사수는 (-9.4, 40)에서 북쪽(-z)을 본다. 좀비는 dist m 앞에서 사수를 마주 본다.
  const setup = (type, dist, alert = true) => {
    const world = emptyMission();
    place(world, -9.4, 40);
    const q = guard(world, type, -9.4, 40 - dist, 90);
    if (alert) { q.state = 'alert'; q.task = 'chase'; }
    run(world, 0.6, { weaponSelect: 4 });
    run(world, 0.1, { scopeToggle: true });
    q.x = -9.4; q.z = 40 - dist; q.prevX = q.x; q.prevZ = q.z; // 그사이 걸어온 만큼 되돌린다
    return { world, q };
  };
  // (옆으로 side m, 높이 y)를 겨눠 한 발 쏜다.
  const shoot = (world, q, y, side = 0) => {
    const p = world.player;
    const dx = q.x + side - p.x, dz = q.z - p.z;
    const out = { hit: null, die: null };
    stepWorld(world, { ...createInput(), fire: true, aiming: true, aimX: dx, aimZ: dz, aimPitch: Math.atan2(y - eye, Math.hypot(dx, dz)) }, STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      if (e.type === 'zombieHit') out.hit = { zone: e.zone, damage: e.damage };
      if (e.type === 'zombieDie') out.die = { zone: e.zone };
    }
    return out;
  };
  // 머리: 덩치(250)도 한 발. 맞은 힘에 뒤로 날아간다(쓰러지면서도 밀린다).
  let { world, q } = setup('brute', 20);
  let r = shoot(world, q, 2.0);
  assert.deepEqual(r.hit, { zone: 'head', damage: 450 });
  assert.equal(q.dying, true);
  assert.equal(r.die.zone, 'head');
  const z0 = q.z;
  run(world, 0.3);
  assert.ok(q.z < z0 - 0.1, `쓰러지며 뒤로 밀린다: ${z0} → ${q.z}`);
  // 몸통: 덩치는 150만 닳고 뒤로 밀리며 멈칫한다.
  ({ world, q } = setup('brute', 20));
  r = shoot(world, q, 1.2);
  assert.deepEqual(r.hit, { zone: 'torso', damage: 150 });
  assert.equal(q.hp, 100);
  assert.ok(q.stagger >= HZ.torso.stagger - 2 * STEP && q.kz < 0, `멈칫 ${q.stagger}, 밀림 ${q.kz}`);
  // 들키지 않은 좀비: 몸통은 기습 2배(덩치도 한 발), 다리는 배율이 붙지 않는다.
  ({ world, q } = setup('brute', 20, false));
  r = shoot(world, q, 1.2);
  assert.equal(r.hit.damage, 300);
  assert.equal(q.dying, true);
  ({ world, q } = setup('walker', 20, false));
  r = shoot(world, q, 0.3);
  assert.deepEqual(r.hit, { zone: 'leg', damage: 37.5 });
  assert.equal(q.hp, 42.5);
  assert.equal(q.limp, true);
  assert.equal(q.state, 'alert', '맞고 살아남으면 쫓아온다');
  assert.ok(q.stagger >= HZ.leg.stagger - 2 * STEP, '고꾸라져 멈춘다');
  // 다리를 맞은 좀비는 0.4배로 느리다(걷는 좀비 2.2 → 0.88m/s).
  run(world, 1.0); // 멈칫이 끝나길 기다린다
  const d0 = Math.hypot(q.x - world.player.x, q.z - world.player.z);
  run(world, 2.0);
  const moved = d0 - Math.hypot(q.x - world.player.x, q.z - world.player.z);
  assert.ok(Math.abs(moved - 2.2 * HZ.leg.slow * 2) < 0.15, `2초 동안 ${moved}m`);
  // 뛰는 좀비도 다리를 맞으면 살아남아(60 → 22.5) 절뚝거린다.
  ({ world, q } = setup('runner', 20));
  r = shoot(world, q, 0.25);
  assert.equal(r.hit.zone, 'leg');
  assert.equal(q.hp, 22.5);
  assert.equal(q.limp, true);
  // 팔: 마주 보는 좀비의 앞으로 뻗은 팔(옆 0.24m, 높이 0.95m). 그 팔을 못 쓴다 → 때리는 피해 절반.
  ({ world, q } = setup('walker', 8));
  r = shoot(world, q, 0.95, 0.24);
  assert.deepEqual(r.hit, { zone: 'arm', damage: 37.5 });
  assert.equal(q.hp, 42.5);
  assert.equal((q.armL ? 1 : 0) + (q.armR ? 1 : 0), 1);
  assert.ok(Math.abs(q.spin) > 1, '맞은 쪽으로 몸이 돌아간다');
  run(world, 0.1, { scopeToggle: true }); // 조준경에서 나와 기다린다: 걸어와서 때린다
  let hurt = -1;
  for (let i = 0; i < 600 && hurt < 0; i++) {
    const before = world.player.hp;
    stepWorld(world, createInput(), STEP);
    for (let k = 0; k < world.events.count; k++) if (world.events.items[k].type === 'playerHit') hurt = before - world.player.hp;
  }
  assert.equal(hurt, 5, '걷는 좀비의 피해 10이 절반(5)으로 줄었다');
  assert.equal(q.spin, 0, '돌아간 몸은 제자리로 온다');
  // 같은 높이라도 몸 한가운데를 겨누면 몸통이다(팔은 옆에 있다). 머리 옆을 스치면 맞지 않는다.
  ({ world, q } = setup('walker', 8));
  assert.equal(shoot(world, q, 0.95, 0).hit.zone, 'torso');
  ({ world, q } = setup('walker', 8));
  assert.equal(shoot(world, q, 1.3, 0.3).hit, null);
  assert.equal(q.hp, 80);
  // 조준경 없이 쏘면 부위를 따지지 않는다(위에서 보는 화면의 규칙 그대로).
  const w2 = emptyMission();
  place(w2, -9.4, 40);
  const q2 = guard(w2, 'brute', -9.4, 34, 90);
  q2.state = 'alert'; q2.task = 'chase';
  run(w2, 0.6, { weaponSelect: 4 });
  w2.weapon.spread = 0;
  const log = run(w2, 0.05, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(q2.hp, 100);
  assert.equal(q2.zone, '');
  assert.equal(log.some((e) => e.type === 'zombieHit'), true);
});

test('저격총: 소음기를 달아 소리가 8m까지만 닿는다(9단계). 들은 좀비는 쏜 자리로 온다. 좀비에게 맞으면 조준경에서 나온다', () => {
  const world = emptyMission();
  place(world, 0, 30);
  const near = guard(world, 'walker', 0, 23, -90); // 7m
  const far = guard(world, 'walker', 0, 20, -90); // 10m
  run(world, 0.6, { weaponSelect: 4 });
  run(world, 0.1, { scopeToggle: true });
  const log = run(world, 0.1, { fire: true, aiming: true, aimX: 1, aimZ: 0 });
  assert.equal(log.find((e) => e.type === 'noise').radius, 8);
  assert.equal(near.state, 'suspect');
  assert.equal(far.state, 'idle');
  // 맞으면 나온다.
  spawnZombie(world, 'walker', 0.2, 30.9);
  run(world, 2);
  assert.ok(world.player.hp < 100);
  assert.equal(world.player.scoped, false);
});
