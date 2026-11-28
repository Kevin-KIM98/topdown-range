import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rayBox, castRay, applySpread } from '../js/sim/ballistics.js';
import { createRng } from '../js/sim/rng.js';

const box = (minX, maxX, minZ, maxZ, extra = {}) => ({ minX, maxX, minZ, maxZ, active: true, ...extra });
const out = { hit: false, t: 0, solid: null, nx: 0, nz: 0 };

test('정면의 사각형에 닿는 거리와 맞은 면을 구한다', () => {
  const n = { nx: 0, nz: 0 };
  const t = rayBox(0, 0, 0, -1, box(-1, 1, -6, -5), 100, n);
  assert.equal(t, 5);
  assert.deepEqual(n, { nx: 0, nz: 1 }, '사수 쪽(+z)을 향한 면');
});

test('옆에서 쏘면 옆면에 맞는다', () => {
  const n = { nx: 0, nz: 0 };
  const t = rayBox(-5, 0, 1, 0, box(-1, 1, -1, 1), 100, n);
  assert.equal(t, 4);
  assert.deepEqual(n, { nx: -1, nz: 0 });
});

test('빗나가면 -1', () => {
  assert.equal(rayBox(0, 0, 0, -1, box(2, 3, -6, -5), 100, null), -1);
  assert.equal(rayBox(0, 0, 0, 1, box(-1, 1, -6, -5), 100, null), -1, '반대 방향');
});

test('사거리를 넘으면 맞지 않는다', () => {
  const b = box(-1, 1, -13.5, -12.5);
  assert.equal(rayBox(0, 0, 0, -1, b, 12, null), -1);
  assert.equal(rayBox(0, 0, 0, -1, b, 13, null), 12.5);
});

test('여러 개 중 가장 가까운 것에 맞는다', () => {
  const near = box(-1, 1, -4, -3, { name: 'near' });
  const far = box(-1, 1, -9, -8, { name: 'far' });
  assert.equal(castRay([far, near], 0, 0, 0, -1, 12, out), true);
  assert.equal(out.solid.name, 'near');
  assert.equal(out.t, 3);
});

test('꺼진(active=false) 표적은 통과한다', () => {
  const near = box(-1, 1, -4, -3, { name: 'near', active: false });
  const far = box(-1, 1, -9, -8, { name: 'far' });
  castRay([near, far], 0, 0, 0, -1, 12, out);
  assert.equal(out.solid.name, 'far');
});

test('아무것도 못 맞히면 사거리 끝까지 간다', () => {
  assert.equal(castRay([], 0, 0, 1, 0, 12, out), false);
  assert.equal(out.t, 12);
  assert.equal(out.solid, null);
});

test('퍼짐은 정해진 각도를 넘지 않고 가운데로 몰린다', () => {
  const rng = createRng(1);
  const o = { yaw: 0, pitch: 0 };
  const spread = 0.09;
  let inner = 0;
  const N = 5000;
  for (let i = 0; i < N; i++) {
    applySpread(1.0, spread, 0.6, rng, o);
    assert.ok(Math.abs(o.yaw - 1.0) <= spread);
    assert.ok(Math.abs(o.pitch) <= spread * 0.6 + 1e-12);
    if (Math.abs(o.yaw - 1.0) < spread / 2) inner += 1;
  }
  assert.ok(inner / N > 0.7, `절반 각도 안에 ${(inner / N * 100).toFixed(0)}%`);
});

test('퍼짐이 0이면 조준한 방향 그대로', () => {
  const o = { yaw: 0, pitch: 0 };
  applySpread(-1.2, 0, 0.6, createRng(3), o);
  assert.equal(o.yaw, -1.2);
  assert.equal(Math.abs(o.pitch), 0);
});

test('같은 씨앗값이면 같은 난수 순서', () => {
  const a = createRng(42);
  const b = createRng(42);
  for (let i = 0; i < 10; i++) assert.equal(a(), b());
});
