import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rayBox, castRay, applySpread, hitHeight } from '../js/sim/ballistics.js';
import { CONFIG } from '../js/config.js';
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

test('명중 높이: 퍼짐이 작으면 가운데 50%, 최대면 90% 범위에 고르게 퍼진다', () => {
  const W = CONFIG.weapon;
  const rng = createRng(21);
  const o = { yaw: 0, pitch: 0, vertical: 0 };
  for (const [spread, lo, hi] of [[W.spreadMin, 0.25, 0.75], [W.spreadMax, 0.05, 0.95]]) {
    const fr = [];
    for (let i = 0; i < 4000; i++) {
      applySpread(0, spread, W.pitchSpreadRatio, rng, o);
      fr.push(hitHeight(1.0, spread, W, o.vertical));
    }
    assert.ok(Math.min(...fr) >= lo - 1e-9 && Math.max(...fr) <= hi + 1e-9, `범위 ${Math.min(...fr).toFixed(3)}~${Math.max(...fr).toFixed(3)}`);
    assert.ok(Math.min(...fr) < lo + 0.02 && Math.max(...fr) > hi - 0.02, '범위 끝까지 쓴다');
    // 고르게: 범위를 4등분하면 각 구간에 25% 안팎
    for (let q = 0; q < 4; q++) {
      const a = lo + ((hi - lo) * q) / 4, b = lo + ((hi - lo) * (q + 1)) / 4;
      const share = fr.filter((f) => f >= a && f < b).length / fr.length;
      assert.ok(Math.abs(share - 0.25) < 0.04, `${q + 1}번째 구간 ${(share * 100).toFixed(1)}%`);
    }
  }
});

test('명중 높이: 높은 표적은 1.5m까지만 맞는 범위로 본다', () => {
  const W = CONFIG.weapon;
  assert.ok(Math.abs(hitHeight(2.0, W.spreadMax, W, 1) - 1.5 * 0.95) < 1e-9);
  assert.ok(Math.abs(hitHeight(2.0, W.spreadMax, W, -1) - 1.5 * 0.05) < 1e-9);
  assert.ok(Math.abs(hitHeight(0.9, W.spreadMin, W, 0) - 0.45) < 1e-9, '난수가 가운데면 표적 높이의 절반');
});
