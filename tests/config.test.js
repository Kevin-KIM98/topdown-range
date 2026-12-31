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
    zombies: 40,
    stains: 60,
  });
});

test('3-A 수치가 기획서와 같다(걷는·뛰는 좀비의 체력·쫓는 속도는 7단계 2-5에서 올렸다)', () => {
  const T = CONFIG.zombie.types;
  assert.deepEqual([T.walker.hp, T.walker.speed, T.walker.damage, T.walker.attackInterval, T.walker.radius], [80, 2.2, 10, 1.0, 0.35]);
  assert.deepEqual([T.runner.hp, T.runner.speed, T.runner.damage, T.runner.attackInterval, T.runner.radius], [60, 4.2, 8, 0.8, 0.30]);
  assert.deepEqual([T.brute.hp, T.brute.speed, T.brute.damage, T.brute.attackInterval, T.brute.radius], [250, 1.0, 25, 1.5, 0.55]);
  assert.deepEqual([CONFIG.zombie.attackReach, CONFIG.zombie.attackWindup, CONFIG.zombie.staggerTime, CONFIG.zombie.corpseTime], [0.25, 0.35, 0.12, 2.0]);
  assert.equal(CONFIG.waves, undefined, '웨이브는 4단계에서 잠입 임무로 바뀌었다');
  const P = CONFIG.player;
  assert.deepEqual([P.maxHp, P.regenDelay, P.regenRate, P.selfBlastRatio], [100, 5, 10, 0.5]);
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
