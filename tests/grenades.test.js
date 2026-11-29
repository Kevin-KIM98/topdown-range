import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { planThrow, trajectoryPoint, rechargeProgress } from '../js/sim/grenades.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const G = CONFIG.grenade;
const A = CONFIG.arena;

// 가스통을 치운 세계(수류탄 움직임만 본다)
function newWorld() {
  const world = createWorld(CONFIG, createRng(5));
  for (const c of world.targets.canisters) { c.alive = false; c.solid.active = false; }
  return world;
}
function step(world, patch = {}) {
  stepWorld(world, { ...createInput(), ...patch }, STEP);
  const out = [];
  for (let k = 0; k < world.events.count; k++) out.push({ ...world.events.items[k] });
  return out;
}
const live = (world) => world.grenades.active.filter((s) => s.live);
const throwAt = (world, x, z) => step(world, { grenadeThrow: true, grenadeX: x, grenadeZ: z });

test('던지면 포물선으로 날아가 목표 지점에 착지한다 (완료 기준)', () => {
  for (const [tx, tz] of [[1.6, -6], [1.6, -11], [4.6, 1], [-4.5, 2.5]]) {
    const world = newWorld();
    world.player.x = 1.6; world.player.z = 0;
    const plan = planThrow(CONFIG, 1.6, 0, tx, tz, world.player.aim, {});
    throwAt(world, tx, tz);
    const g = live(world)[0];
    let maxY = g.y;
    for (let i = 1; i < plan.steps; i++) { step(world); maxY = Math.max(maxY, g.y); }
    assert.ok(Math.abs(g.x - plan.tx) < 1e-6 && Math.abs(g.z - plan.tz) < 1e-6, `착지 (${g.x.toFixed(3)}, ${g.z.toFixed(3)}) vs 목표 (${plan.tx}, ${plan.tz})`);
    assert.ok(Math.abs(g.y - G.bodyRadius) < 1e-6, '바닥에 닿았다');
    assert.ok(maxY > G.throwHeight + 0.5, `위로 솟았다가 떨어진다: 최고 ${maxY.toFixed(2)}m`);
  }
});

test('미리보기 점들은 실제로 날아가는 길과 같다', () => {
  const world = newWorld();
  world.player.x = 1.6;
  const plan = planThrow(CONFIG, 1.6, 0, 1.6, -9, world.player.aim, {});
  throwAt(world, 1.6, -9);
  const g = live(world)[0];
  const p = {};
  for (let k = 1; k <= plan.steps; k++) {
    if (k > 1) step(world);
    trajectoryPoint(CONFIG, plan, k, p);
    assert.ok(Math.abs(p.x - g.x) < 1e-6 && Math.abs(p.y - Math.max(g.y, p.y)) < 1e-6 && Math.abs(p.z - g.z) < 1e-6, `k=${k}`);
  }
});

test('투척 거리는 2~12m로 맞춰지고, 멀수록 오래 난다(0.7~1.2초)', () => {
  const near = planThrow(CONFIG, 0, 0, 0.3, 0, 0, {});
  assert.ok(Math.abs(near.dist - 2) < 1e-9, '너무 가까운 목표는 2m로');
  assert.ok(Math.abs(near.time - 0.7) < 1e-9);
  const far = planThrow(CONFIG, 1.6, 2, 1.6, -30, 0, {});
  assert.ok(Math.abs(far.dist - 12) < 1e-9, '너무 먼 목표는 12m로');
  assert.ok(Math.abs(far.time - 1.2) < 1e-9);
  const mid = planThrow(CONFIG, 1.6, 2, 1.6, -5, 0, {});
  assert.ok(mid.time > 0.7 && mid.time < 1.2);
});

test('착지 지점은 사격장 안쪽으로 제한된다', () => {
  const p = planThrow(CONFIG, 3, 0, 30, 0, 0, {});
  assert.ok(p.tx <= A.halfWidth - G.arenaMargin + 1e-9);
  const q = planThrow(CONFIG, 0, -12, 0, -40, 0, {});
  assert.ok(q.tz >= A.back + G.arenaMargin - 1e-9);
});

test('바닥에서 튕기고, 던진 지 2초에 폭발한다 (완료 기준)', () => {
  const world = newWorld();
  world.player.x = 1.6;
  throwAt(world, 1.6, -7);
  const g = live(world)[0];
  let explodedAt = -1;
  let landed = false;
  let bounced = false;
  let pos = null;
  for (let i = 1; i <= 150 && explodedAt < 0; i++) {
    const ev = step(world);
    if (g.live) {
      if (g.y <= G.bodyRadius + 1e-9) landed = true;
      else if (landed) bounced = true; // 바닥에 닿은 뒤 다시 떠올랐다
      pos = { x: g.x, z: g.z };
    }
    const boom = ev.find((e) => e.type === 'explosion');
    if (boom) { explodedAt = i; assert.equal(boom.material, 'grenade'); assert.equal(boom.radius, 3.5); assert.ok(Math.abs(boom.x - pos.x) < 0.2 && Math.abs(boom.z - pos.z) < 0.2); }
  }
  assert.ok(bounced, '바닥에서 튕겼다');
  assert.equal(explodedAt, Math.round(G.fuse / STEP), '던진 지 정확히 2초(120스텝)');
  assert.equal(live(world).length, 0);
  assert.ok(g.bounces >= 1);
});

test('멀리 굴러가지 않고 착지 지점 근처에서 터진다', () => {
  const world = newWorld();
  world.player.x = 1.6;
  const plan = planThrow(CONFIG, 1.6, 0, 1.6, -6, world.player.aim, {});
  throwAt(world, 1.6, -6);
  let boom = null;
  for (let i = 0; i < 130 && !boom; i++) boom = step(world).find((e) => e.type === 'explosion') || null;
  const rolled = Math.hypot(boom.x - plan.tx, boom.z - plan.tz);
  assert.ok(rolled > 0.3 && rolled < 4, `착지 후 ${rolled.toFixed(2)}m 굴렀다`);
});

test('수류탄 4개를 다 쓰면 던져지지 않는다 (완료 기준)', () => {
  const world = newWorld();
  world.player.x = 1.6;
  let thrown = 0;
  for (let i = 0; i < Math.round(2.6 / STEP); i++) {
    if (throwAt(world, 1.6, -8).some((e) => e.type === 'grenadeThrow')) thrown += 1;
  }
  assert.equal(thrown, 4, '계속 눌러도 4개만 나간다');
  assert.equal(world.grenades.count, 0);
});

test('연속 투척 간격은 0.6초', () => {
  const world = newWorld();
  world.player.x = 1.6;
  const at = [];
  for (let i = 0; i < 150; i++) {
    if (throwAt(world, 1.6, -8).some((e) => e.type === 'grenadeThrow')) at.push(i);
  }
  assert.deepEqual(at.slice(0, 4), [0, 36, 72, 108]);
});

test('5초마다 1개씩 다시 차고, 4개에서 멈춘다 (완료 기준)', () => {
  const world = newWorld();
  world.player.x = 1.6;
  throwAt(world, 1.6, -8);
  assert.equal(world.grenades.count, 3);
  for (let i = 0; i < Math.round(4.9 / STEP); i++) step(world);
  assert.equal(world.grenades.count, 3, '4.9초에는 아직');
  assert.ok(rechargeProgress(world.grenades, G) > 0.95);
  for (let i = 0; i < Math.round(0.2 / STEP); i++) step(world);
  assert.equal(world.grenades.count, 4, '5초에 1개 충전');
  assert.equal(rechargeProgress(world.grenades, G), 1);
  for (let i = 0; i < Math.round(20 / STEP); i++) step(world);
  assert.equal(world.grenades.count, 4, '4개를 넘지 않는다');

  // 다 쓴 뒤: 5초에 1개, 10초에 2개 …
  const w2 = newWorld();
  w2.player.x = 1.6;
  for (let i = 0; i < Math.round(2.0 / STEP); i++) throwAt(w2, 1.6, -8);
  assert.equal(w2.grenades.count, 0);
  const t0 = w2.time;
  const got = [];
  for (let i = 0; i < Math.round(21 / STEP); i++) {
    if (step(w2).some((e) => e.type === 'grenadeRecharge')) got.push(Math.round((w2.time - t0) * 10) / 10);
  }
  assert.equal(w2.grenades.count, 4);
  assert.equal(got.length, 4);
  for (let i = 1; i < got.length; i++) assert.ok(Math.abs(got[i] - got[i - 1] - 5) < 0.05, `충전 간격 ${got.join(', ')}`);
});

test('수류탄은 벽을 뚫고 나가지 않는다 (완료 기준)', () => {
  const rng = createRng(99);
  for (let n = 0; n < 60; n++) {
    const world = newWorld();
    // 벽 가까이 여기저기에서 벽 너머를 향해 던진다.
    world.player.x = (rng() * 2 - 1) * (A.halfWidth - 0.4);
    world.player.z = A.back + 0.5 + rng() * (A.front - A.back - 1);
    const ang = rng() * Math.PI * 2;
    throwAt(world, world.player.x + Math.cos(ang) * 40, world.player.z + Math.sin(ang) * 40);
    const g = live(world)[0];
    for (let i = 0; i < 125 && g.live; i++) {
      step(world);
      assert.ok(g.x > -A.halfWidth && g.x < A.halfWidth && g.z > A.back && g.z < A.front, `밖으로 나감: (${g.x.toFixed(2)}, ${g.z.toFixed(2)})`);
      assert.ok(g.y >= G.bodyRadius - 1e-9, '바닥 아래로 내려가지 않는다');
    }
  }
});

test('낮게 굴러가는 수류탄은 방벽 옆면에서 튕겨 나온다', () => {
  const world = newWorld();
  const barrier = world.targets.barriers[0]; // (3.2, -5)
  world.player.x = barrier.x;
  world.player.z = 0;
  throwAt(world, barrier.x, barrier.solid.maxZ + 0.6); // 방벽 바로 앞에 착지 → 앞으로 튀어 방벽에 부딪힘
  const g = live(world)[0];
  let touched = false;
  for (let i = 0; i < 125 && g.live; i++) {
    step(world);
    if (g.live) {
      assert.ok(g.z >= barrier.solid.maxZ + G.bodyRadius - 1e-6, `방벽을 뚫음: z=${g.z.toFixed(3)}`);
      if (g.vz > 0.05) touched = true; // 사수 쪽으로 되튐
    }
  }
  assert.ok(touched, '방벽에서 되튀었다');
});

test('높이 날아갈 때는 낮은 표적(상자) 위를 넘어간다', () => {
  const world = newWorld();
  const crate = world.targets.crates[0]; // (-4.1, -5), 높이 0.9
  world.player.x = crate.x;
  world.player.z = 0;
  const plan = planThrow(CONFIG, crate.x, 0, crate.x, -9, world.player.aim, {});
  throwAt(world, crate.x, -9);
  const g = live(world)[0];
  for (let i = 1; i < plan.steps; i++) step(world);
  assert.ok(Math.abs(g.z - plan.tz) < 1e-6 && Math.abs(g.x - plan.tx) < 1e-6, `상자 너머 목표에 착지: z=${g.z.toFixed(2)}`);
});

test('폭발이 반경 안의 상자를 부순다(던져서 확인)', () => {
  const world = newWorld();
  const crate = world.targets.crates[2]; // (-3.2, -10)
  world.player.x = crate.x;
  world.player.z = -3;
  throwAt(world, crate.x, crate.z + 1.2);
  let boom = null;
  for (let i = 0; i < 130 && !boom; i++) boom = step(world).find((e) => e.type === 'explosion') || null;
  assert.ok(boom);
  assert.equal(crate.alive, false, `폭발 지점 (${boom.x.toFixed(2)}, ${boom.z.toFixed(2)})`);
  assert.equal(world.targets.barriers[1].solid.active, true);
});

test('동시에 날아가는 수류탄은 4개를 넘지 않는다', () => {
  const world = newWorld();
  world.player.x = 1.6;
  let most = 0;
  for (let i = 0; i < 600; i++) {
    world.grenades.count = 4; // 개수 제한을 풀어도
    world.grenades.cooldown = 0;
    throwAt(world, 1.6, -8);
    most = Math.max(most, live(world).length);
  }
  assert.equal(most, CONFIG.limits.grenades);
});
