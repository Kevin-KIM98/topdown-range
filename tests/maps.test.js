// 3-C: 맵(거리) 규칙 (design/plan-stage3.md C1·C3)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createField, computeField, PATH_FAR } from '../js/sim/pathfield.js';
import { startMission, resetWorld } from '../js/sim/game.js';
import { damageZombie, spawnZombie } from '../js/sim/zombies.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const NEON = configForMap(CONFIG, 'crossing');
const M = CONFIG.maps.crossing;

function run(world, seconds, hold = {}, once = {}) {
  const log = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, { ...createInput(), ...hold, ...(i === 0 ? once : {}) }, STEP);
    for (let k = 0; k < world.events.count; k++) log.push({ ...world.events.items[k], step: i });
  }
  return log;
}
const ENDS = [{ x: 0, z: -14.3 }, { x: 0, z: 14.3 }, { x: -14.3, z: 0 }, { x: 14.3, z: 0 }]; // 길의 네 끝
const overlap = (a, b) => a.minX < b.maxX - 1e-9 && a.maxX > b.minX + 1e-9 && a.minZ < b.maxZ - 1e-9 && a.maxZ > b.minZ + 1e-9;

test('사격장은 맵 수치를 바꿔 끼우지 않는다(지금까지와 완전히 같다)', () => {
  assert.equal(configForMap(CONFIG, 'range'), CONFIG);
  assert.equal(CONFIG.mapId, 'range');
  assert.deepEqual(CONFIG.maps.order, ['range', 'street']);
  assert.throws(() => configForMap(CONFIG, 'moon'));
});

test('교차로(점검용 맵): 크기 30m × 30m, 놓이는 것의 수가 기획서와 같다', () => {
  const A = NEON.arena;
  assert.equal(A.halfWidth * 2, 30);
  assert.equal(A.front - A.back, 30);
  const world = createWorld(NEON);
  const t = world.targets;
  assert.equal(t.crates.length, 6, '나무 상자 6개');
  assert.equal(t.canisters.length, 6, '가스통 6개');
  assert.equal(t.barriers.length, 4, '방벽 4개');
  assert.equal(t.boards.length, 0);
  assert.equal(t.blocks.filter((b) => b.kind === 'building').length, 4, '모서리 건물 4채');
  assert.equal(t.blocks.filter((b) => b.kind === 'car').length, 3, '세워 둔 차 3대');
  assert.equal(M.signs.length, 2, '표지판 2개');
  assert.equal(M.lamps.length, 4, '가로등 4개');
  assert.equal(M.lights, undefined, '색 조명(네온)은 없다');
  assert.equal(M.flashlight, undefined, '손전등은 없다');
  // 3-F: 아래쪽(카메라 쪽) 두 블록은 길을 가리지 않게 낮고, 아래 왼쪽은 마당이다
  const low = t.blocks.filter((b) => b.kind === 'building' && b.z > 0);
  assert.ok(low.every((b) => b.height <= 1.5));
  assert.ok(low.some((b) => b.style === 'yard' && b.solid.material === 'wood'));
  // 카메라: 사격장보다 비스듬하고 넓게
  assert.ok(NEON.camera.tiltDeg > CONFIG.camera.tiltDeg);
  assert.ok(NEON.camera.minHalfWidth * 2 >= 13);
  assert.equal(CONFIG.camera.tiltDeg, 28, '사격장 카메라는 그대로');
  assert.equal(NEON.mission, null, '점검용 맵에는 임무(좀비 배치)가 없다');
  assert.equal(CONFIG.maps.order.includes('crossing'), false, '메뉴에는 나오지 않는다');
  // 가스통은 2개씩 세 무리(무리 안에서는 1m 이내, 무리끼리는 5m 이상)
  const cans = t.canisters;
  for (let g = 0; g < 3; g++) {
    assert.ok(Math.hypot(cans[g * 2].x - cans[g * 2 + 1].x, cans[g * 2].z - cans[g * 2 + 1].z) < 1);
    for (let h = g + 1; h < 3; h++) assert.ok(Math.hypot(cans[g * 2].x - cans[h * 2].x, cans[g * 2].z - cans[h * 2].z) > 5);
  }
  // 무기·수류탄 수치는 사격장과 같다
  assert.equal(NEON.weapons, CONFIG.weapons);
  assert.equal(NEON.grenade, CONFIG.grenade);
});

test('교차로(점검용 맵): 놓인 것들이 서로 겹치지 않고, 모두 맵 안에 있다', () => {
  const world = createWorld(NEON);
  const A = NEON.arena;
  const inner = world.targets.solids.filter((s) => s.kind !== 'wall');
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i];
    assert.ok(a.minX >= -A.halfWidth - 1e-9 && a.maxX <= A.halfWidth + 1e-9 && a.minZ >= A.back - 1e-9 && a.maxZ <= A.front + 1e-9, `${a.kind} ${a.index} 맵 안`);
    for (let j = i + 1; j < inner.length; j++) assert.ok(!overlap(a, inner[j]), `${a.kind} ${a.index} ↔ ${inner[j].kind} ${inner[j].index}`);
  }
  // 사수 시작 자리와 길의 네 끝은 비어 있다(덩치 좀비 몸집 기준)
  const free = (x, z, r) => inner.every((s) => {
    const cx = Math.max(s.minX, Math.min(x, s.maxX)), cz = Math.max(s.minZ, Math.min(z, s.maxZ));
    return Math.hypot(x - cx, z - cz) >= r;
  });
  assert.ok(free(M.start.x, M.start.z, 0.6), '사수 시작 자리');
  for (const d of ENDS) {
    assert.ok(free(d.x, d.z, 0.6), `길 끝 (${d.x}, ${d.z})`);
    assert.ok(Math.abs(d.x) <= A.halfWidth - 0.55 && d.z >= A.back + 0.55 && d.z <= A.front - 0.55, '출입구는 맵 안쪽');
  }
  assert.deepEqual([world.player.x, world.player.z], [M.start.x, M.start.z]);
});

test('교차로(점검용 맵): 길의 네 끝 어디서든 사수에게 가는 길이 있다(덩치 좀비도)', () => {
  const world = createWorld(NEON);
  for (const radius of [0.35, 0.55]) {
    const f = createField(NEON, radius);
    computeField(f, world.targets.solids, NEON.arena, world.player.x, world.player.z);
    for (const d of ENDS) {
      const c = Math.floor((d.x - f.minX) / f.cell), r = Math.floor((d.z - f.minZ) / f.cell);
      const dist = f.dist[r * f.cols + c];
      assert.ok(dist < PATH_FAR, `반지름 ${radius} 출입구 (${d.x}, ${d.z})`);
      // 걸음 수(가로·세로 10, 대각선 14)가 직선 거리와 크게 다르지 않다: 멀리 돌아가는 길이 아니다
      assert.ok((dist / 10) * f.cell < Math.hypot(d.x, d.z) * 1.6, `돌아가는 길이 너무 길지 않다 (${d.x}, ${d.z})`);
    }
  }
});

test('교차로(점검용 맵): 길 찾기 계산이 충분히 빠르다(0.2초마다 도는 계산)', () => {
  const world = createWorld(NEON);
  const f = createField(NEON, 0.55);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) computeField(f, world.targets.solids, NEON.arena, (i % 5) - 2, (i % 3) - 1);
  const each = (performance.now() - t0) / 20;
  assert.ok(each < 12, `한 번에 ${each.toFixed(2)}ms`);
});

test('교차로(점검용 맵): 건물과 차는 총알을 막고 부서지지 않는다', () => {
  const world = createWorld(NEON, createRng(1));
  // 가운데에서 왼쪽 위 건물 모서리 쪽(대각선)으로 쏜다 → 건물(콘크리트)에 맞는다.
  let log = run(world, 0.3, { fire: true, aiming: true, aimX: -1, aimZ: -1.4 });
  let shots = log.filter((e) => e.type === 'shot');
  assert.ok(shots.length >= 3);
  assert.ok(shots.every((s) => s.hit && s.material === 'concrete'), '건물에 맞는다');
  for (const s of shots) assert.ok(s.x >= -6.01 && s.z >= -6.01 - 1e-6 || Math.abs(s.x + 6) < 1e-6 || Math.abs(s.z + 6) < 1e-6, '건물 겉면에서 멈춘다');
  // 차: 세로 거리 위쪽의 차 옆에 서서 차를 쏜다.
  world.player.x = 0; world.player.z = -9; world.player.prevX = 0; world.player.prevZ = -9;
  log = run(world, 0.3, { fire: true, aiming: true, aimX: -1, aimZ: 0 });
  shots = log.filter((e) => e.type === 'shot');
  assert.ok(shots.every((s) => s.hit && s.material === 'metal' && Math.abs(s.x + 2.0) < 1e-6), '차 옆면(x = -2.0)에서 멈춘다');
  assert.ok(world.targets.blocks.every((b) => b.solid.active), '건물·차는 그대로 있다');
});

test('교차로(점검용 맵): 사수는 건물·차를 뚫고 지나갈 수 없다', () => {
  const world = createWorld(NEON);
  // 왼쪽 위로 6초 걷는다 → 건물 모서리에 막힌다.
  run(world, 6, { moveX: -1, moveZ: -1 });
  const p = world.player;
  const r = NEON.player.radius;
  for (const s of world.targets.solids) {
    if (!s.active) continue;
    const cx = Math.max(s.minX, Math.min(p.x, s.maxX)), cz = Math.max(s.minZ, Math.min(p.z, s.maxZ));
    assert.ok(Math.hypot(p.x - cx, p.z - cz) >= r - 1e-6, `${s.kind}에 파고들지 않는다`);
  }
  // 차 쪽으로 걷는다
  p.x = 0; p.z = -9;
  run(world, 3, { moveX: -1, moveZ: 0 });
  assert.ok(Math.abs(p.x - (-2.0 + r)) < 1e-6, `차 옆에서 멈춘다 (x = ${p.x})`);
  // 맵 끝까지 걸어도 밖으로 나가지 않는다
  p.x = 0; p.z = 0;
  run(world, 6, { moveX: 1, moveZ: 0.02 });
  assert.ok(p.x <= NEON.arena.halfWidth - r + 1e-9);
});

test('교차로(점검용 맵): 수류탄은 건물을 넘지 못하고 튕겨 나온다', () => {
  const world = createWorld(NEON, createRng(1));
  // 가운데에서 왼쪽 위 건물 안쪽(-9, -9)을 향해 던진다.
  const log = run(world, 4, {}, { grenadeThrow: true, grenadeX: -9, grenadeZ: -9 });
  const boom = log.find((e) => e.type === 'explosion');
  assert.ok(boom, '폭발한다');
  const inside = boom.x < -6 && boom.z < -6; // 3-F: 블록은 보도(2m) 바깥, 6m부터
  assert.equal(inside, false, `건물 안에서 터지지 않는다 (${boom.x.toFixed(2)}, ${boom.z.toFixed(2)})`);
});

test('교차로(점검용 맵): 가스통 폭발과 연쇄, 상자 파괴가 사격장과 똑같이 동작한다', () => {
  const world = createWorld(NEON, createRng(1));
  const cans = world.targets.canisters;
  // 위쪽 무리(1.0, -11) 앞에 서서 쏜다: 3발에 터지고, 옆 가스통이 0.15초 뒤 따라 터진다.
  world.player.x = 1.0; world.player.z = -8; world.player.prevX = 1.0; world.player.prevZ = -8;
  const log = run(world, 1.5, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
  const booms = log.filter((e) => e.type === 'explosion');
  assert.equal(booms.length, 2, '무리의 2개가 모두 터진다');
  assert.equal(booms[1].step - booms[0].step, Math.round(CONFIG.canister.chainDelay / STEP));
  assert.deepEqual(cans.map((c) => c.alive), [false, false, true, true, true, true], '5m 넘게 떨어진 다른 무리는 그대로');
  // 상자: 60 피해에 부서진다
  const w2 = createWorld(NEON, createRng(1));
  w2.player.x = 0.5; w2.player.z = -6.2; w2.player.prevX = 0.5; w2.player.prevZ = -6.2;
  const log2 = run(w2, 1, { fire: true, aiming: true, aimX: 1, aimZ: 0 });
  assert.equal(log2.filter((e) => e.type === 'crateBreak').length, 1);
  assert.equal(log2.filter((e) => e.type === 'crateHit').length, 6);
});

test('교차로(점검용 맵): 길 끝에 세운 좀비들이 사수에게 와서 때린다', () => {
  const world = createWorld(NEON, createRng(3));
  startMission(world);
  for (const d of ENDS) spawnZombie(world, 'walker', d.x, d.z);
  let hurt = false;
  for (let i = 0; i < 60 * 25 && !hurt; i++) {
    stepWorld(world, createInput(), STEP);
    for (let k = 0; k < world.events.count; k++) if (world.events.items[k].type === 'playerHit') hurt = true;
  }
  assert.ok(hurt, '25초 안에 좀비가 사수에게 닿는다');
});

test('교차로(점검용 맵): 좀비는 건물·차·방벽을 뚫지 않는다', () => {
  const world = createWorld(NEON, createRng(5));
  startMission(world);
  // 건물 모서리 뒤와 차 뒤에 좀비를 놓는다(직선으로는 사수에게 갈 수 없는 자리).
  const zs = [spawnZombie(world, 'walker', -6, -12), spawnZombie(world, 'brute', 12, -1), spawnZombie(world, 'runner', -3.2, -12), spawnZombie(world, 'walker', 3.6, 13)];
  let deepest = 0;
  let reached = 0;
  for (let i = 0; i < 60 * 30; i++) {
    world.player.hp = 100;
    stepWorld(world, createInput(), STEP);
    for (const q of zs) {
      for (const s of world.targets.solids) {
        if (!s.active) continue;
        const cx = Math.max(s.minX, Math.min(q.x, s.maxX)), cz = Math.max(s.minZ, Math.min(q.z, s.maxZ));
        deepest = Math.max(deepest, q.radius - Math.hypot(q.x - cx, q.z - cz));
      }
    }
  }
  for (const q of zs) if (Math.hypot(q.x - world.player.x, q.z - world.player.z) < q.radius + NEON.player.radius + 0.4) reached += 1;
  assert.ok(deepest < 0.02, `가장 깊이 파고든 정도 ${deepest.toFixed(3)}m`);
  assert.equal(reached, 4, '네 마리 모두 돌아서 사수에게 닿는다');
});

test('교차로(점검용 맵): "다시 하기"(처음 상태로)', () => {
  const world = createWorld(NEON, createRng(7));
  startMission(world);
  spawnZombie(world, 'walker', 0, -14);
  for (let i = 0; i < 120; i++) stepWorld(world, { ...createInput(), fire: true, moveX: 1 }, STEP);
  resetWorld(world);
  assert.equal(world.game.mode, 'practice');
  assert.equal(world.zombies.alive, 0);
  assert.deepEqual([world.player.x, world.player.z], [M.start.x, M.start.z]);
  assert.ok(world.targets.crates.every((c) => c.alive) && world.targets.canisters.every((c) => c.alive));
});

test('거리(3-G): 재질 그림 6종이 저장소에 있고 합쳐 2MB 이하, 폰 페이지에 올릴 수 있는 .jpg다', async () => {
  const { statSync } = await import('node:fs');
  const files = Object.values(M.surfaces.files);
  assert.equal(files.length, 6);
  let total = 0;
  for (const f of files) {
    assert.ok(f.endsWith('.jpg'), f);
    total += statSync(new URL(`../${f}`, import.meta.url)).size;
  }
  assert.ok(total <= 2 * 1024 * 1024, `${(total / 1024).toFixed(0)}KB`);
  for (const k of Object.keys(M.surfaces.files)) assert.ok(M.surfaces.tile[k] > 0, `${k} 한 장이 덮는 크기`);
});
