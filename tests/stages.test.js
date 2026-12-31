// 5단계: 스테이지 10개와 스테이지 진행 (design/plan-stage5.md 완료 기준 4~12·16)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createField, computeField, clearLine, PATH_FAR } from '../js/sim/pathfield.js';
import { startMission } from '../js/sim/game.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { createRng } from '../js/sim/rng.js';
import {
  stageList, stageIndex, nextStage, createProgress, isOpen, recordClear, allCleared, totalBest, serializeProgress, parseProgress,
} from '../js/sim/progress.js';

const STEP = CONFIG.sim.step;
const RAD = Math.PI / 180;

// 기획서 2번 표: [맵 이름, 장소, 시간대, 가로, 세로, 걷는, 뛰는, 덩치, 좀비 시야(m)]
// 좀비 수는 7단계(design/plan-stage7.md 2-2)에서 약 1.5배로 늘렸다: 12 · 16 · 20 · 24 · 27 · 36 · 32 · 36 · 40 · 40
const TABLE = [
  ['alley', '뒷골목', '낮', 30, 50, 11, 1, 0, 9],
  ['market', '시장 골목', '낮', 34, 60, 12, 4, 0, 9],
  ['park', '공원', '흐린 낮', 44, 64, 15, 4, 1, 9],
  ['school', '학교', '늦은 오후', 48, 70, 17, 5, 2, 9],
  ['garage', '주차장·정비소', '노을', 50, 70, 18, 7, 2, 9],
  ['street', '주택가 거리', '낮', 54, 90, 23, 9, 4, 9],
  ['site', '공사장', '안개', 50, 80, 19, 8, 5, 7],
  ['hospital', '병원 앞', '밤', 50, 80, 24, 9, 3, 7],
  ['factory', '공장 지대', '밤', 54, 86, 25, 11, 4, 7],
  ['harbor', '항구 컨테이너 야적장', '새벽', 54, 90, 24, 10, 6, 9],
];
// 7단계 전의 좀비 수(무리를 더하기 전)
const BEFORE = { alley: 8, market: 11, park: 13, school: 16, garage: 18, street: 26, site: 22, hospital: 24, factory: 28, harbor: 32 };
const READY = TABLE.filter(([id]) => CONFIG.maps[id] && CONFIG.maps[id].mission);

function run(world, seconds, hold = {}, once = {}) {
  const log = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, { ...createInput(), ...hold, ...(i === 0 ? once : {}) }, STEP);
    for (let k = 0; k < world.events.count; k++) log.push({ ...world.events.items[k] });
  }
  return log;
}
const gapTo = (s, x, z) => Math.hypot(x - Math.max(s.minX, Math.min(x, s.maxX)), z - Math.max(s.minZ, Math.min(z, s.maxZ)));
const overlap = (a, b) => a.minX < b.maxX - 1e-6 && a.maxX > b.minX + 1e-6 && a.minZ < b.maxZ - 1e-6 && a.maxZ > b.minZ + 1e-6;

test('스테이지 순서는 10개이고, 6번은 지금의 거리 맵이다', () => {
  assert.deepEqual(CONFIG.stages, TABLE.map((t) => t[0]));
  assert.equal(CONFIG.stages[5], 'street');
  assert.ok(READY.length >= 4, '만들어진 스테이지가 있다');
  const list = stageList(CONFIG);
  assert.equal(list.length, 10);
  for (const s of list) assert.equal(s.ready, READY.some((t) => t[0] === s.id), `${s.id} 준비 여부`);
  // 아직 없는 스테이지도 기획서의 이름·시간대로 나온다
  assert.deepEqual(list.map((s) => [s.name, s.time]), TABLE.map((t) => [t[1], t[2]]));
  // 메뉴의 맵 목록(사격장·거리)은 그대로다
  assert.deepEqual(CONFIG.maps.order, ['range', 'street']);
});

for (const [id, name, time, W, D, walkers, runners, brutes, sight] of READY) {
  const cfg = configForMap(CONFIG, id);
  const M = CONFIG.maps[id];
  const label = `${CONFIG.stages.indexOf(id) + 1}. ${name}`;

  test(`${label}: 이름·시간대·크기·좀비 수가 기획서 표와 같다`, () => {
    assert.equal(M.name, name);
    assert.equal(M.place.time, time);
    assert.equal(cfg.arena.halfWidth * 2, W);
    assert.equal(cfg.arena.front - cfg.arena.back, D);
    assert.ok(W <= 54 && D <= 90, '가장 큰 맵(54 × 90)보다 크지 않다');
    const count = (t) => M.mission.zombies.filter((z) => z.type === t).length;
    assert.deepEqual([count('walker'), count('runner'), count('brute')], [walkers, runners, brutes]);
    assert.ok(M.mission.zombies.length <= CONFIG.limits.zombies);
    assert.equal(cfg.stealth.vision.range, sight, '좀비 시야');
    assert.ok(cfg.canister.positions.length <= 16 && cfg.targets.layout.crates.length <= 40, '물체 수가 지나치지 않다');
  });

  test(`${label}: 7단계 — 더한 좀비는 3~5마리씩 무리 지어 서 있고, 출발 지점 12m·탈출 지점 10m 안에는 없다`, () => {
    const Z = M.mission.zombies;
    const still = Z.filter((z) => !z.route && !z.sweep);
    // 무리: 서 있는 좀비 가운데 2.6m 안에 다른 서 있는 좀비가 있는 것들을 이어 묶는다.
    const groups = [];
    const seen = new Set();
    for (const z of still) {
      if (seen.has(z)) continue;
      const g = [z]; seen.add(z);
      for (let k = 0; k < g.length; k++) for (const o of still) if (!seen.has(o) && Math.hypot(o.x - g[k].x, o.z - g[k].z) <= 2.6) { g.push(o); seen.add(o); }
      if (g.length >= 3) groups.push(g);
    }
    const inGroups = groups.reduce((n, g) => n + g.length, 0);
    assert.equal(inGroups, Z.length - BEFORE[id], `무리로 선 좀비 ${inGroups}마리 = 더한 수`);
    for (const g of groups) {
      assert.ok(g.length >= 3 && g.length <= 5, `무리 크기 ${g.length}`);
      assert.ok(g.some((z) => z.type === 'runner'), '무리마다 뛰는 좀비가 있다');
      for (const z of g) {
        assert.ok(Math.hypot(z.x - M.start.x, z.z - M.start.z) >= 12, `(${z.x}, ${z.z})가 출발 지점에서 12m 안`);
        assert.ok(Math.hypot(z.x - M.mission.exit.x, z.z - M.mission.exit.z) >= 10, `(${z.x}, ${z.z})가 탈출 지점에서 10m 안`);
      }
      // 서로 겹치지 않는다(서 있는 자리에서 밀려나지 않게).
      for (const a of g) for (const o of g) if (a !== o) assert.ok(Math.hypot(a.x - o.x, a.z - o.z) >= 1.0, '무리 안 좀비 사이가 1m 이상');
    }
  });

  test(`${label}: 물체가 서로 겹치거나 맵 밖으로 나가지 않는다`, () => {
    const world = createWorld(cfg);
    const solids = world.targets.solids.filter((s) => s.kind !== 'wall');
    const A = cfg.arena;
    for (const s of solids) {
      assert.ok(s.minX >= -A.halfWidth - 1e-6 && s.maxX <= A.halfWidth + 1e-6 && s.minZ >= A.back - 1e-6 && s.maxZ <= A.front + 1e-6,
        `${s.kind} (${s.x}, ${s.z})가 맵 밖으로 나갔다`);
    }
    // 건물끼리는 붙어 있어도 되지만(담이 건물에 닿는다), 상자·가스통·방벽·차는 다른 것과 겹치면 안 된다.
    const small = solids.filter((s) => s.kind !== 'building');
    for (const a of small) for (const b of solids) if (a !== b) assert.ok(!overlap(a, b), `${a.kind} (${a.x}, ${a.z}) ↔ ${b.kind} (${b.x}, ${b.z}) 겹침`);
  });

  test(`${label}: 출발·탈출 지점이 비어 있고 걸어서 갈 길이 있다(좀비 자리·순찰 길도)`, () => {
    const world = createWorld(cfg);
    const solids = world.targets.solids;
    const E = M.mission.exit, S = M.start;
    const A = cfg.arena;
    for (const [what, p, r] of [['출발 지점', S, 0.6], ['탈출 지점', E, 0.6]]) {
      assert.ok(Math.abs(p.x) <= A.halfWidth - r && p.z >= A.back + r && p.z <= A.front - r, `${what}이 맵 안에 있다`);
      for (const s of solids) if (s.kind !== 'wall') assert.ok(gapTo(s, p.x, p.z) >= r, `${what} (${p.x}, ${p.z})이 ${s.kind} (${s.x}, ${s.z})에 막혀 있다`);
    }
    assert.ok(Math.hypot(E.x - S.x, E.z - S.z) > D * 0.75, '출발과 탈출은 맵의 반대쪽 끝');
    for (const radius of [0.35, 0.55]) {
      const f = createField(cfg, radius);
      computeField(f, solids, A, E.x, E.z);
      const at = (x, z) => f.dist[Math.floor((z - f.minZ) / f.cell) * f.cols + Math.floor((x - f.minX) / f.cell)];
      assert.ok(at(S.x, S.z) < PATH_FAR, `반지름 ${radius}: 출발 지점 → 탈출 지점`);
      for (const z of M.mission.zombies) {
        if ((radius > 0.35) !== (z.type === 'brute')) continue;
        assert.ok(at(z.x, z.z) < PATH_FAR, `${z.type} (${z.x}, ${z.z}) 자리가 길과 이어져 있다`);
        for (const p of z.route || []) assert.ok(at(p[0], p[1]) < PATH_FAR, `${z.type} 순찰 지점 (${p[0]}, ${p[1]})`);
      }
    }
    for (const z of M.mission.zombies) {
      const r = CONFIG.zombie.types[z.type].radius;
      const spots = [[z.x, z.z], ...(z.route || [])];
      for (const [x, y] of spots) {
        for (const s of solids) if (s.kind !== 'wall') assert.ok(gapTo(s, x, y) >= r + 0.05, `${z.type} (${x}, ${y})가 ${s.kind} (${s.x}, ${s.z})에 끼어 있다`);
        assert.ok(Math.abs(x) <= A.halfWidth - r && y >= A.back + r && y <= A.front - r, `${z.type} (${x}, ${y})가 맵 밖이다`);
      }
      if (z.route) {
        // 선 자리 → 둘째 지점, 그리고 지점끼리(되돌아오는 것까지) 곧게 걸어갈 수 있다.
        assert.ok(clearLine(solids, z.x, z.z, z.route[1][0], z.route[1][1], r + 0.05), `${z.type} (${z.x}, ${z.z}) → 첫 순찰 지점이 막혀 있다`);
        for (let k = 0; k < z.route.length; k++) {
          const a = z.route[k], b = z.route[(k + 1) % z.route.length];
          assert.ok(clearLine(solids, a[0], a[1], b[0], b[1], r + 0.05), `${z.type} 순찰 길 (${a}) → (${b})이 막혀 있다`);
        }
      }
    }
  });

  test(`${label}: 임무가 처음 상태로 시작되고, 30초 동안 가만히 있어도 들키지 않는다`, () => {
    const world = createWorld(cfg, createRng(1));
    const log = run(world, STEP, { startMission: true });
    assert.equal(world.game.mode, 'mission');
    assert.equal(world.zombies.alive, M.mission.zombies.length);
    assert.equal(log.filter((e) => e.type === 'zombieSpawn').length, M.mission.zombies.length);
    assert.deepEqual([world.player.x, world.player.z], [M.start.x, M.start.z]);
    assert.equal(world.player.hp, CONFIG.player.maxHp);
    const live = world.zombies.list.filter((q) => q.live);
    M.mission.zombies.forEach((z, i) => {
      assert.ok(Math.hypot(live[i].x - z.x, live[i].z - z.z) < 0.05, `${i}번 좀비 자리`);
      assert.ok(Math.abs(live[i].facing - z.face * RAD) < 0.06, `${i}번 좀비가 보는 방향`);
    });
    const more = run(world, 30);
    assert.equal(world.stealth.alerts, 0);
    assert.equal(world.stealth.suspects, 0);
    assert.equal(more.some((e) => e.type === 'zombieAlert' || e.type === 'zombieSuspect' || e.type === 'playerHit'), false);
    assert.equal(world.player.hp, CONFIG.player.maxHp);
    // 순찰하는 좀비는 30초 동안 길을 벗어나지 않는다(벽에 걸려 멈추지 않는다)
    live.forEach((q, i) => {
      const z = M.mission.zombies[i];
      if (!z.route) return;
      const near = Math.min(...z.route.map((p, k) => {
        const a = p, b = z.route[(k + 1) % z.route.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((q.x - a[0]) * dx + (q.z - a[1]) * dz) / L2));
        return Math.hypot(q.x - (a[0] + dx * t), q.z - (a[1] + dz * t));
      }));
      assert.ok(near < 0.6, `${i}번 좀비가 순찰 길에서 ${near.toFixed(2)}m 벗어났다`);
    });
  });

  test(`${label}: 탈출 지점에 닿으면 성공이고, 다시 시작하면 처음 상태다`, () => {
    const world = createWorld(cfg, createRng(2));
    run(world, STEP, { startMission: true });
    const p = world.player, E = M.mission.exit;
    p.hp = 40;
    p.x = E.x; p.z = E.z; p.prevX = E.x; p.prevZ = E.z;
    const log = run(world, STEP * 3);
    assert.equal(world.game.mode, 'won');
    assert.equal(log.filter((e) => e.type === 'gameWon').length, 1);
    run(world, STEP, {}, { restart: true }); // 결과 화면의 "다시 하기"(처음 상태로 되돌린 뒤 임무를 다시 시작한다)
    run(world, STEP, { startMission: true });
    assert.equal(world.game.mode, 'mission');
    assert.equal(p.hp, CONFIG.player.maxHp);
    assert.deepEqual([p.x, p.z], [M.start.x, M.start.z]);
    assert.equal(world.zombies.alive, M.mission.zombies.length);
  });
}

test('좀비 시야: 낮 스테이지는 9m, 안개·밤 스테이지는 7m(8m 앞에 서면 낮에만 들킨다)', () => {
  // 맵 자료의 vision만 바꿔 끼운 설정으로 같은 상황을 본다(빈 임무, 물체 없음).
  const seen = (range) => {
    const base = configForMap(CONFIG, 'street');
    const config = { ...base, stealth: { ...base.stealth, vision: { ...base.stealth.vision, range } }, mission: { exit: { x: 20, z: -40, radius: 1.5 }, zombies: [] } };
    const world = createWorld(config, createRng(3));
    for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
    startMission(world);
    const p = world.player;
    p.x = 0; p.z = 0; p.prevX = 0; p.prevZ = 0;
    spawnZombie(world, 'walker', -8, 0, { face: 0 }); // 8m 앞에서 나를 똑바로 본다
    const log = run(world, 6);
    return log.some((e) => e.type === 'zombieAlert' || e.type === 'zombieSuspect');
  };
  assert.equal(CONFIG.stealth.vision.range, 9);
  assert.equal(seen(9), true, '시야 9m: 8m 앞에 서 있으면 알아챈다');
  assert.equal(seen(7), false, '시야 7m: 8m 앞에 서 있어도 모른다');
  // 맵의 vision 설정이 그 맵의 규칙에만 들어간다
  const foggy = { ...CONFIG, maps: { ...CONFIG.maps, street: { ...CONFIG.maps.street, vision: { range: 7 } } } };
  assert.equal(configForMap(foggy, 'street').stealth.vision.range, 7);
  assert.equal(configForMap(CONFIG, 'street').stealth.vision.range, 9);
  assert.equal(configForMap(CONFIG, 'street').stealth, CONFIG.stealth, '설정이 없는 맵은 기본 규칙 그대로');
});

test('스테이지 진행: 깬 것의 다음 스테이지까지 열리고, 가장 빠른 기록이 남는다', () => {
  const p = createProgress();
  assert.deepEqual([0, 1, 2].map((i) => isOpen(p, i)), [true, false, false], '처음에는 1번만');
  assert.equal(recordClear(p, 0, 80), true);
  assert.deepEqual([0, 1, 2].map((i) => isOpen(p, i)), [true, true, false]);
  assert.equal(recordClear(p, 0, 95), false, '더 느린 기록은 새 기록이 아니다');
  assert.equal(p.best[0], 80);
  assert.equal(recordClear(p, 0, 70), true);
  assert.equal(p.best[0], 70);
  assert.equal(p.cleared, 1, '같은 스테이지를 다시 깨도 더 열리지 않는다');
  recordClear(p, 1, 100);
  assert.equal(p.cleared, 2);
  assert.equal(totalBest(p), 170);
  assert.equal(allCleared(p, 10), false);
  for (let i = 2; i < 10; i++) recordClear(p, i, 60);
  assert.equal(allCleared(p, 10), true);
});

test('스테이지 진행: "전부 열기"는 모두 고를 수 있게만 하고, 건너뛰어 깬 것은 순서 진행으로 치지 않는다', () => {
  const p = createProgress();
  p.unlockAll = true;
  assert.ok([0, 5, 9].every((i) => isOpen(p, i)));
  recordClear(p, 5, 200);
  assert.equal(p.cleared, 0);
  assert.equal(p.best[5], 200);
  p.unlockAll = false;
  assert.deepEqual([0, 1, 5].map((i) => isOpen(p, i)), [true, false, false]);
});

test('스테이지 진행: 저장했다가 읽으면 그대로이고, 깨진 저장은 처음 상태가 된다', () => {
  const p = createProgress();
  recordClear(p, 0, 81.5); recordClear(p, 1, 120.25);
  p.unlockAll = true;
  const q = parseProgress(serializeProgress(p), 10);
  assert.deepEqual(q, p);
  for (const bad of ['', null, 'x{', '{"v":2,"cleared":9}', '[]', '{"v":1,"cleared":"3","best":{"0":-4,"99":10,"a":3}}']) {
    const r = parseProgress(bad, 10);
    assert.equal(r.cleared, 0, `읽은 값: ${bad}`);
    assert.deepEqual(r.best, {});
  }
  assert.equal(parseProgress('{"v":1,"cleared":99,"best":{}}', 10).cleared, 10, '스테이지 수보다 큰 값은 잘라 낸다');
});

test('다음 스테이지: 순서대로 넘어가고, 아직 없는 스테이지·마지막 뒤는 없다', () => {
  assert.equal(stageIndex(CONFIG, 'alley'), 0);
  assert.equal(stageIndex(CONFIG, 'range'), -1);
  assert.equal(nextStage(CONFIG, 'alley'), 'market');
  assert.equal(nextStage(CONFIG, 'market'), 'park');
  assert.equal(nextStage(CONFIG, 'harbor'), null);
  assert.equal(nextStage(CONFIG, 'range'), null);
  for (let i = 0; i + 1 < CONFIG.stages.length; i++) {
    const next = CONFIG.stages[i + 1];
    assert.equal(nextStage(CONFIG, CONFIG.stages[i]), CONFIG.maps[next] && CONFIG.maps[next].mission ? next : null);
  }
});
