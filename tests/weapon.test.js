import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWeapon, stepWeapon, shotInterval, reloadProgress, consumeSpread } from '../js/sim/weapon.js';

const STEP = CONFIG.sim.step;
const W = CONFIG.weapon;

// seconds 동안 진행하며 나간 탄 수를 센다. 쏠 때마다 실제 게임처럼 퍼짐도 키운다.
function run(w, seconds, trigger, reload = false) {
  let shots = 0;
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    const s = stepWeapon(w, STEP, trigger, reload);
    for (let k = 0; k < s; k++) consumeSpread(w);
    shots += s;
  }
  return shots;
}

// 탄창이 빌 때까지 당긴다(빈 탄창에서 계속 당기면 자동으로 재장전하므로, 비는 순간 멈춘다). 나간 탄 수를 돌려준다.
function drain(w) {
  let shots = 0;
  for (let i = 0; i < 6000 && w.ammo > 0; i++) {
    const s = stepWeapon(w, STEP, true, false);
    for (let k = 0; k < s; k++) consumeSpread(w);
    shots += s;
  }
  return shots;
}

test('분당 600발 = 1초에 10발', () => {
  assert.ok(Math.abs(shotInterval(W) - 0.1) < 1e-12);
  const w = createWeapon(W);
  assert.equal(run(w, 1, true), 10);
  assert.equal(w.ammo, 20);
});

test('방아쇠를 당기는 순간 첫 발이 바로 나간다', () => {
  const w = createWeapon(W);
  assert.equal(stepWeapon(w, STEP, true, false), 1);
});

test('30발을 쏘면 사격이 멈추고, 빈 탄창에서 방아쇠를 당기면 자동으로 재장전한다(4단계 15번)', () => {
  const w = createWeapon(W);
  assert.equal(drain(w), 30);
  assert.equal(w.ammo, 0);
  assert.equal(w.reloading, false, '비는 순간에는 아직 재장전하지 않는다');
  // 방아쇠를 놓고 있으면 그대로다.
  assert.equal(run(w, 1, false), 0);
  assert.equal(w.reloading, false);
  // 당기면 재장전이 시작된다(그 스텝에는 탄이 나가지 않는다).
  assert.equal(stepWeapon(w, STEP, true, false), 0);
  assert.equal(w.reloading, true);
  assert.equal(w.reloadStarted, true);
  // 계속 당기고 있으면 1.6초 뒤 재장전이 끝나고 바로 다시 나간다.
  assert.equal(run(w, 1.5, true), 0, '재장전 중에는 나가지 않는다');
  assert.ok(run(w, 0.3, true) >= 1, '재장전이 끝나면 다시 나간다');
  assert.equal(w.reloading, false);
});

test('30발을 다 쏘는 데 약 3초 걸린다', () => {
  const w = createWeapon(W);
  let t = 0;
  while (w.ammo > 0 && t < 10) { stepWeapon(w, STEP, true, false); t += STEP; }
  assert.ok(Math.abs(t - 2.9) < 0.05, `걸린 시간 ${t.toFixed(3)}초`);
});

test('재장전은 1.6초 걸리고 끝나면 다시 30발', () => {
  const w = createWeapon(W);
  drain(w);
  assert.equal(w.ammo, 0);
  stepWeapon(w, STEP, false, true);
  assert.equal(w.reloading, true);
  assert.equal(w.reloadStarted, true);
  run(w, 1.5 - STEP, false);
  assert.equal(w.reloading, true, '1.5초 시점에는 아직 재장전 중');
  assert.equal(w.ammo, 0);
  assert.ok(reloadProgress(w) > 0.9 && reloadProgress(w) < 1);
  run(w, 0.1 + STEP, false);
  assert.equal(w.reloading, false, '1.6초가 지나면 끝');
  assert.equal(w.ammo, 30);
  assert.equal(drain(w), 30, '재장전 후 다시 30발');
});

test('재장전 중에는 쏠 수 없다', () => {
  const w = createWeapon(W);
  run(w, 1, true);
  stepWeapon(w, STEP, false, true);
  assert.equal(run(w, 1, true), 0);
  assert.equal(w.reloading, true);
});

test('탄창이 가득하면 재장전 입력을 무시한다', () => {
  const w = createWeapon(W);
  stepWeapon(w, STEP, false, true);
  assert.equal(w.reloading, false);
});

test('쏘다 만 탄창도 재장전하면 30발이 된다', () => {
  const w = createWeapon(W);
  run(w, 0.5, true);
  assert.equal(w.ammo, 25);
  run(w, 1.7, false, true);
  assert.equal(w.ammo, 30);
});

test('멈췄다 다시 쏴도 몰아서 나가지 않는다', () => {
  const w = createWeapon(W);
  run(w, 0.2, true);
  run(w, 3, false);
  assert.equal(stepWeapon(w, STEP, true, false), 1, '한 스텝에 1발만');
});

test('연사할수록 퍼짐이 커지고 상한에서 멈춘다', () => {
  const w = createWeapon(W);
  assert.equal(w.spread, W.spreadMin);
  run(w, 0.3, true);
  const after3 = w.spread;
  assert.ok(after3 > W.spreadMin);
  run(w, 2, true);
  assert.ok(w.spread > after3);
  assert.ok(w.spread <= W.spreadMax + 1e-12);
  assert.ok(Math.abs(w.spread - W.spreadMax) < 1e-9, '충분히 쏘면 최대 퍼짐');
});

test('멈추면 퍼짐이 회복된다', () => {
  const w = createWeapon(W);
  run(w, 2, true);
  const hot = w.spread;
  run(w, 0.3, false);
  assert.ok(w.spread < hot, '0.3초 쉬면 줄어들기 시작');
  run(w, 2, false);
  assert.equal(w.spread, W.spreadMin, '충분히 쉬면 처음 값으로');
});
