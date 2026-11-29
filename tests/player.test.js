import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createPlayer, stepPlayer } from '../js/sim/player.js';
import { createTargets } from '../js/sim/targets.js';

const STEP = CONFIG.sim.step;
const idle = () => ({ moveX: 0, moveZ: 0, aiming: false, aimX: 0, aimZ: -1, fire: false, reload: false });

function run(player, input, seconds, solids = []) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) stepPlayer(player, input, STEP, CONFIG.player, CONFIG.arena, solids);
}

test('1초 동안 밀면 이동 속도만큼 움직인다', () => {
  const p = createPlayer(CONFIG.player);
  run(p, { ...idle(), moveX: 1 }, 1);
  assert.ok(Math.abs(p.x - CONFIG.player.moveSpeed) < 1e-6);
  assert.equal(p.z, 0);
});

test('대각선 이동이 더 빠르지 않다', () => {
  const p = createPlayer(CONFIG.player);
  run(p, { ...idle(), moveX: 1, moveZ: 1 }, 0.5);
  const dist = Math.hypot(p.x, p.z);
  assert.ok(Math.abs(dist - CONFIG.player.moveSpeed * 0.5) < 1e-6);
});

test('스틱을 반만 밀면 반 속도로 움직인다', () => {
  const p = createPlayer(CONFIG.player);
  run(p, { ...idle(), moveZ: -0.5 }, 1);
  assert.ok(Math.abs(p.z + CONFIG.player.moveSpeed * 0.5) < 1e-6);
});

test('조준 입력 방향을 바라본다', () => {
  const p = createPlayer(CONFIG.player);
  assert.ok(Math.abs(p.aim + Math.PI / 2) < 1e-9, '처음에는 화면 위쪽(-z)을 본다');
  run(p, { ...idle(), aiming: true, aimX: 1, aimZ: 0 }, STEP);
  assert.ok(Math.abs(p.aim) < 1e-9);
  run(p, { ...idle(), aiming: false, aimX: 0, aimZ: 1 }, STEP);
  assert.ok(Math.abs(p.aim) < 1e-9, '조준 입력도 이동도 없으면 마지막 방향을 유지한다');
  // 3-E: 조준하지 않고 이동하면 이동하는 쪽을 바라본다
  run(p, { ...idle(), moveX: 0, moveZ: 1 }, STEP);
  assert.ok(Math.abs(p.aim - Math.PI / 2) < 1e-9, '조준 없이 아래로 이동하면 아래를 본다');
  run(p, { ...idle(), moveX: -1, moveZ: -1 }, STEP);
  assert.ok(Math.abs(p.aim - Math.atan2(-1, -1)) < 1e-9, '대각선으로 이동하면 그쪽을 본다');
  // 조준하면서 다른 쪽으로 이동하면 조준 방향이 이긴다(뒷걸음·옆걸음)
  run(p, { ...idle(), moveX: 0, moveZ: 1, aiming: true, aimX: 0, aimZ: -1 }, STEP);
  assert.ok(Math.abs(p.aim + Math.PI / 2) < 1e-9, '조준하며 뒤로 물러나면 조준 방향을 본다');
  // 이동을 멈추면 그 방향 그대로 선다. 아주 약한 이동 입력에는 돌지 않는다.
  run(p, idle(), STEP);
  assert.ok(Math.abs(p.aim + Math.PI / 2) < 1e-9);
  run(p, { ...idle(), moveX: 0.05, moveZ: 0 }, STEP);
  assert.ok(Math.abs(p.aim + Math.PI / 2) < 1e-9, '아주 약한 이동 입력에는 돌지 않는다');
});

test('벽을 뚫고 나가지 못한다', () => {
  const t = createTargets(CONFIG);
  const A = CONFIG.arena;
  const r = CONFIG.player.radius;
  for (const [mx, mz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
    const p = createPlayer(CONFIG.player);
    p.x = mx * 4; // 표적을 피해 벽 가까이에서 출발
    p.z = 2;
    run(p, { ...idle(), moveX: mx, moveZ: mz }, 8, t.solids.filter((s) => s.kind === 'wall'));
    assert.ok(p.x <= A.halfWidth - r + 1e-6 && p.x >= -A.halfWidth + r - 1e-6, `x=${p.x}`);
    assert.ok(p.z <= A.front - r + 1e-6 && p.z >= A.back + r - 1e-6, `z=${p.z}`);
  }
});

test('상자를 뚫고 지나가지 못한다', () => {
  const t = createTargets(CONFIG);
  const crate = t.crates[2]; // 10m 선 상자
  const p = createPlayer(CONFIG.player);
  p.x = crate.x;
  p.z = crate.z + 2;
  run(p, { ...idle(), moveZ: -1 }, 3, t.solids);
  const edge = crate.solid.maxZ + CONFIG.player.radius;
  assert.ok(p.z >= edge - 1e-6, `상자 앞에서 멈춰야 한다: z=${p.z}, 한계=${edge}`);
});

test('부서진 상자 자리는 지나갈 수 있다', () => {
  const t = createTargets(CONFIG);
  const crate = t.crates[2];
  crate.alive = false;
  crate.solid.active = false;
  const p = createPlayer(CONFIG.player);
  p.x = crate.x;
  p.z = crate.z + 2;
  run(p, { ...idle(), moveZ: -1 }, 1, t.solids);
  assert.ok(p.z < crate.z, '상자가 없으면 통과');
});

test('상자가 사수 자리에 다시 생기면 밖으로 밀려난다', () => {
  const t = createTargets(CONFIG);
  const crate = t.crates[0];
  const p = createPlayer(CONFIG.player);
  p.x = crate.x + 0.1;
  p.z = crate.z;
  run(p, idle(), STEP, t.solids);
  const s = crate.solid;
  const inside = p.x > s.minX && p.x < s.maxX && p.z > s.minZ && p.z < s.maxZ;
  assert.equal(inside, false);
});
