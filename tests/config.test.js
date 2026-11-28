import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';

test('무기 수치가 기획서와 같다', () => {
  assert.equal(CONFIG.weapon.magazine, 30);
  assert.equal(CONFIG.weapon.roundsPerMinute, 600);
  assert.equal(CONFIG.weapon.reloadTime, 1.6);
  assert.equal(CONFIG.weapon.range, 12);
});

test('성능 상한이 기획서와 같다', () => {
  assert.deepEqual(CONFIG.limits, {
    debris: 200,
    decals: 150,
    casings: 120,
    particles: 600,
    drawCalls: 150,
  });
});
