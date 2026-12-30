import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWorld, createInput, stepWorld, aimLine } from '../js/sim/world.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const P = CONFIG.player;
const W = CONFIG.weapon;

// 조준 방향을 정하고 seconds 동안 진행하며 발생한 사건을 모은다.
function run(world, seconds, patch, onEvent) {
  const input = { ...createInput(), ...patch };
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    stepWorld(world, input, STEP);
    if (onEvent) for (let k = 0; k < world.events.count; k++) onEvent(world.events.items[k]);
  }
}
const aimAt = (world, x, z) => ({ aiming: true, aimX: x - world.player.x, aimZ: z - world.player.z });

test('쏘면 발사 사건이 나오고 궤적은 총구에서 시작한다', () => {
  const world = createWorld(CONFIG, createRng(1));
  const shots = [];
  run(world, 0.5, { fire: true }, (e) => { if (e.type === 'shot') shots.push({ ...e }); });
  assert.equal(shots.length, 5);
  for (const s of shots) {
    assert.ok(Math.abs(s.ox - 0) < 1e-9 && Math.abs(s.oz + P.muzzleForward) < 1e-9, '총구는 몸 앞 0.62m');
    assert.equal(s.oy, P.muzzleHeight);
  }
});

test('정면 5m 표적판을 맞힌다', () => {
  const world = createWorld(CONFIG, createRng(1));
  const shots = [];
  run(world, STEP, { fire: true }, (e) => { if (e.type === 'shot') shots.push({ ...e }); });
  assert.equal(shots.length, 1);
  assert.equal(shots[0].hit, true);
  assert.equal(shots[0].material, 'board');
  assert.ok(Math.abs(shots[0].z - (-5 + CONFIG.targets.board.depth / 2)) < 1e-6, '표적판 앞면');
  assert.deepEqual([shots[0].nx, shots[0].nz], [0, 1]);
});

test('30발을 쏘면 멈추고, 재장전 후 다시 30발 (완료 기준 5)', () => {
  const world = createWorld(CONFIG, createRng(1));
  let shots = 0;
  const count = (e) => { if (e.type === 'shot') shots += 1; };
  // 탄창이 빌 때까지 쏜다(빈 탄창에서 계속 당기면 자동으로 재장전하므로 비는 순간 멈춘다).
  const drain = () => { for (let i = 0; i < 6000 && world.weapon.ammo > 0; i++) run(world, STEP, { fire: true }, count); };
  drain();
  assert.equal(shots, 30);
  assert.equal(world.weapon.ammo, 0);
  run(world, 1.7, { reload: true }, count);
  assert.equal(world.weapon.ammo, 30);
  shots = 0;
  drain();
  assert.equal(shots, 30);
  // 빈 탄창에서 발사를 누르고 있으면 자동으로 재장전하고(재장전 사건), 끝나면 다시 나간다(4단계 15번).
  shots = 0;
  let started = 0;
  run(world, 1.8, { fire: true }, (e) => { count(e); if (e.type === 'reloadStart') started += 1; });
  assert.equal(started, 1);
  assert.ok(shots >= 1 && world.weapon.ammo < 30 && world.weapon.ammo > 25);
});

test('12m 넘는 표적에는 닿지 않는다 (완료 기준 10)', () => {
  // 사격선(z=0)에서 15m 선 방벽의 왼쪽 끝을 비스듬히 조준한다(앞에 가리는 표적이 없는 길).
  // 총구에서 14m가 넘으므로 닿으면 안 된다.
  const world = createWorld(CONFIG, createRng(1));
  world.player.x = 1.0;
  const far = world.targets.barriers[2].solid.id;
  const shots = [];
  run(world, 3, { fire: true, ...aimAt(world, 2.5, -14.75) }, (e) => { if (e.type === 'shot') shots.push({ ...e }); });
  assert.equal(shots.length, 30);
  assert.ok(shots.every((s) => !(s.hit && s.index === far)), '15m 방벽은 맞지 않는다');
  const missed = shots.filter((s) => !s.hit);
  assert.ok(missed.length >= 10, `사거리 밖으로 나간 탄 ${missed.length}발`);
  for (const s of missed) {
    const flown = Math.hypot(s.x - world.player.x, s.z - world.player.z);
    assert.ok(Math.abs(flown - (P.muzzleForward + W.range)) < 1e-6, '궤적은 총구에서 12m 지점에서 끝난다');
  }
});

test('12m 안으로 다가가면 같은 표적에 닿는다', () => {
  const world = createWorld(CONFIG, createRng(1));
  world.player.x = 1.6;
  world.player.z = -4; // 같은 방벽까지 약 10m
  let hits = 0;
  const far = world.targets.barriers[2].solid.id;
  run(world, 0.5, { fire: true, ...aimAt(world, 2.5, -14.75) }, (e) => { if (e.type === 'shot' && e.hit && e.index === far) hits += 1; });
  assert.ok(hits >= 1, `명중 ${hits}발`);
});

test('사거리 경계: 총구에서 11.9m는 맞고 12.1m는 안 맞는다', () => {
  const backWallZ = CONFIG.arena.back; // 뒤쪽 벽 안쪽 면
  for (const [dist, expected] of [[11.9, true], [12.1, false]]) {
    const world = createWorld(CONFIG, createRng(5));
    world.player.x = 1.6; // 표적이 없는 줄
    world.player.z = backWallZ + dist + P.muzzleForward;
    world.weapon.cfg = { ...W, spreadMin: 0, spreadMax: 0, spreadPerShot: 0 }; // 퍼짐 없이 정확히
    world.weapon.spread = 0;
    const shots = [];
    run(world, STEP, { fire: true, aiming: true, aimX: 0, aimZ: -1 }, (e) => { if (e.type === 'shot') shots.push({ ...e }); });
    assert.equal(shots[0].hit, expected, `총구에서 ${dist}m`);
  }
});

// 표적 정면에서 연사하며 맞은 높이를 "표적 높이에 대한 비율(0=바닥, 1=꼭대기)"로 모은다.
function hitFractions(px, pz, ax, az, material, height, count) {
  const world = createWorld(CONFIG, createRng(7));
  world.player.x = px; world.player.z = pz;
  const input = { ...createInput(), fire: true, aiming: true, aimX: ax, aimZ: az };
  const out = [];
  for (let i = 0; i < 9000 && out.length < count; i++) {
    if (world.weapon.ammo === 0) world.weapon.ammo = 30; // 재장전 없이 계속
    for (const c of world.targets.crates) { c.hp = 60; c.alive = true; c.solid.active = true; }
    for (const b of world.targets.boards) { b.hp = 30; b.down = false; b.solid.active = true; }
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      if (e.type === 'shot' && e.hit && e.material === material) out.push(e.y / height);
    }
  }
  return out;
}
const TARGET_CASES = [
  ['방벽', 3.2, 0, 0, -1, 'plastic', CONFIG.targets.barrier.height, CONFIG.targets.barrier.height],
  ['상자', -4.1, 0, 0, -1, 'wood', CONFIG.targets.crate.height, CONFIG.targets.crate.height],
  ['표적판', 0, 0, 0, -1, 'board', CONFIG.targets.board.height, CONFIG.targets.board.height],
  // 벽은 높이 2m지만 맞는 범위는 1.5m까지로 본다.
  ['옆 벽', 2.2, 2, 1, 0, 'concrete', CONFIG.arena.wallHeight, W.hitHeightCap],
  ['뒤쪽 벽', 1.6, -8, 0, -1, 'concrete', CONFIG.arena.wallHeight, W.hitHeightCap],
  ['사수 뒤 벽', 1.6, 1, 0, 1, 'concrete', CONFIG.arena.frontWallHeight, CONFIG.arena.frontWallHeight],
];

test('모든 표적: 연사하면 아래쪽·가운데·위쪽에 고르게 맞는다', () => {
  for (const [name, px, pz, ax, az, material, height, band] of TARGET_CASES) {
    const fr = hitFractions(px, pz, ax, az, material, band, 300);
    assert.equal(fr.length, 300, name);
    const share = (a, b) => fr.filter((f) => f >= a && f < b).length / fr.length;
    const low = share(0, 1 / 3), mid = share(1 / 3, 2 / 3), high = share(2 / 3, 1.01);
    const text = `${name}: 아래 ${(low * 100).toFixed(0)}% / 가운데 ${(mid * 100).toFixed(0)}% / 위 ${(high * 100).toFixed(0)}%`;
    assert.ok(low > 0.2, `아래쪽 1/3에도 맞아야 한다 — ${text}`);
    assert.ok(mid > 0.2, text);
    assert.ok(high > 0.2, `위쪽 1/3에도 맞아야 한다 — ${text}`);
    assert.ok(Math.min(...fr) < 0.12, `바닥 근처까지 맞는다 — ${name}: 가장 낮은 곳 ${(Math.min(...fr) * 100).toFixed(0)}%`);
    assert.ok(Math.max(...fr) > 0.88, `윗부분까지 맞는다 — ${name}: 가장 높은 곳 ${(Math.max(...fr) * 100).toFixed(0)}%`);
    // 표적 밖(바닥 아래·꼭대기 위)에 맞는 일은 없다.
    assert.ok(fr.every((f) => f * band > 0 && f * band < height), name);
  }
});

test('첫 발은 표적 높이의 가운데 절반 안에 맞는다(연사할수록 위아래로 퍼진다)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const world = createWorld(CONFIG, createRng(seed));
    world.player.x = 3.2; // 5m 방벽 정면
    let first = null;
    stepWorld(world, { ...createInput(), fire: true }, STEP);
    for (let k = 0; k < world.events.count; k++) if (world.events.items[k].type === 'shot') first = world.events.items[k];
    const f = first.y / CONFIG.targets.barrier.height;
    assert.ok(first.hit && f >= 0.25 - 1e-9 && f <= 0.75 + 1e-9, `씨앗 ${seed}: ${(f * 100).toFixed(0)}%`);
  }
});

test('벽에 붙어서 쏴도 벽 너머로 나가지 않는다', () => {
  const world = createWorld(CONFIG, createRng(2));
  world.player.x = CONFIG.arena.halfWidth - P.radius; // 오른쪽 벽에 밀착(총구는 벽 속)
  const shots = [];
  run(world, 0.3, { fire: true, aiming: true, aimX: 1, aimZ: 0 }, (e) => { if (e.type === 'shot') shots.push({ ...e }); });
  assert.ok(shots.length >= 3);
  for (const s of shots) {
    assert.equal(s.hit, true);
    assert.equal(s.material, 'concrete');
    assert.ok(s.x <= CONFIG.arena.halfWidth + 1e-6);
  }
});

test('조준선(레이저)은 표적에서 끊기고, 없으면 12m까지 간다', () => {
  const world = createWorld(CONFIG, createRng(1));
  const o = { x: 0, z: 0, dist: 0, hit: false };
  aimLine(world, o); // 정면 5m 표적판
  assert.equal(o.hit, true);
  assert.ok(Math.abs(o.dist - (5 - CONFIG.targets.board.depth / 2 - P.muzzleForward)) < 1e-6);
  world.player.x = 1.6; // 빈 줄: 뒤쪽 벽까지 18m
  aimLine(world, o);
  assert.equal(o.hit, false);
  assert.ok(Math.abs(o.dist - W.range) < 1e-6);
});

test('같은 씨앗값이면 결과가 똑같다(재현 가능)', () => {
  const a = createWorld(CONFIG, createRng(77));
  const b = createWorld(CONFIG, createRng(77));
  const ea = [];
  const eb = [];
  run(a, 2, { fire: true, moveX: 0.3 }, (e) => ea.push(`${e.type}:${e.x.toFixed(4)}:${e.z.toFixed(4)}`));
  run(b, 2, { fire: true, moveX: 0.3 }, (e) => eb.push(`${e.type}:${e.x.toFixed(4)}:${e.z.toFixed(4)}`));
  assert.deepEqual(ea, eb);
});
