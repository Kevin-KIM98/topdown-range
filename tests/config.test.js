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
    craters: 12,
    grenades: 4,
  });
});

test('2단계 수치가 기획서와 같다', () => {
  const G = CONFIG.grenade;
  assert.deepEqual([G.max, G.rechargeTime, G.fuse, G.minRange, G.maxRange, G.throwInterval], [4, 5, 2.0, 2, 12, 0.6]);
  assert.deepEqual([G.radius, G.damage], [3.5, 120]);
  assert.deepEqual([G.flightTimeMin, G.flightTimeMax, G.tapRange], [0.7, 1.2, 8]);
  const K = CONFIG.canister;
  assert.deepEqual([K.hp, K.radius, K.damage, K.chainDelay, K.respawn], [30, 3.0, 100, 0.15, 8]);
  assert.deepEqual(K.lines, [5, 7.5, 10, 12.5, 15, 17]);
  assert.equal(K.x, -1.6);
  assert.ok(Math.abs(CONFIG.explosion.shake / CONFIG.camera.shakePerShot - 3) < 0.01, '폭발 흔들림은 사격의 3배');
});
