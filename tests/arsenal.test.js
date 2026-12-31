// 3-B: 무기 3종·교체·부착물 규칙 (design/plan-stage3.md B1~B4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createWorld, createInput, stepWorld, aimLine } from '../js/sim/world.js';
import { computeStats, toggleAttachment, switchWeapon } from '../js/sim/arsenal.js';
import { reloadProgress } from '../js/sim/weapon.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { resetWorld, startMission } from '../js/sim/game.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const WS = CONFIG.weapons;
const SMG = 0, RIFLE = 1, SHOTGUN = 2;
const none = { mag: false, grip: false, barrel: false, laser: false };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

// seconds 동안 진행하며 사건을 모은다. patch는 첫 스텝에만 주는 입력(once)과 계속 주는 입력(hold)으로 나눈다.
function run(world, seconds, hold = {}, once = {}) {
  const log = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    const input = { ...createInput(), ...hold, ...(i === 0 ? once : {}) };
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) log.push({ ...world.events.items[k], step: i });
  }
  return log;
}
const shotsOf = (log) => log.filter((e) => e.type === 'shot');
// 탄창이 빌 때까지 쏜다(빈 탄창에서 계속 당기면 자동으로 재장전하므로, 비는 순간 멈춘다).
function drain(world) {
  const log = [];
  for (let i = 0; i < 6000 && world.weapon.ammo > 0; i++) {
    stepWorld(world, { ...createInput(), fire: true }, STEP);
    for (let k = 0; k < world.events.count; k++) log.push({ ...world.events.items[k], step: i });
  }
  return log;
}
// index번 무기를 들고 교체가 끝난 상태의 세계
function armed(index, seed = 1) {
  const world = createWorld(CONFIG, createRng(seed));
  if (index !== 0) run(world, WS.switchTime, {}, { weaponSelect: index });
  return world;
}

test('기관단총의 처음 상태(레이저 조준기 포함)는 1·2단계 기준값과 같다', () => {
  const s = computeStats(WS, 'smg', { ...none, laser: true });
  for (const key of ['magazine', 'roundsPerMinute', 'reloadTime', 'range', 'damage', 'spreadMin', 'spreadMax', 'spreadPerShot',
    'spreadRecover', 'spreadRecoverDelay', 'pitchSpreadRatio', 'hitSpanMin', 'hitSpanMax', 'hitHeightCap']) {
    assert.equal(s[key], CONFIG.weapon[key], key);
  }
  const world = createWorld(CONFIG);
  assert.equal(world.weapon.id, 'smg');
  assert.equal(world.weapon.cfg.spreadMin, 0.01);
  assert.equal(world.weapon.has.laser, true, '기관단총은 처음부터 레이저 조준기가 달려 있다');
  assert.equal(world.weapon.attachCount, 1);
});

test('무기 수치가 기획서 표와 같다', () => {
  const smg = computeStats(WS, 'smg', none);
  const rifle = computeStats(WS, 'rifle', none);
  const shotgun = computeStats(WS, 'shotgun', none);
  assert.deepEqual([smg.magazine, smg.roundsPerMinute, smg.damage, smg.range, smg.reloadTime], [30, 600, 10, 12, 1.6]);
  assert.deepEqual([rifle.magazine, rifle.roundsPerMinute, rifle.damage, rifle.range, rifle.reloadTime], [25, 420, 20, 18, 2.1]);
  assert.deepEqual([rifle.spreadMin, rifle.spreadMax], [0.004, 0.05]);
  assert.deepEqual([shotgun.magazine, shotgun.roundsPerMinute, shotgun.damage, shotgun.pellets, shotgun.range], [6, 75, 9, 8, 8]);
  assert.deepEqual([shotgun.spreadMin, shotgun.spreadMax, shotgun.reloadTime, shotgun.shellReload], [0.11, 0.11, 0.5, true]);
  assert.equal(WS.switchTime, 0.4);
  assert.equal(WS.maxAttachments, 2);
});

test('부착물 효과가 기획서 표와 같다', () => {
  const stat = (id, has) => computeStats(WS, id, { ...none, ...has });
  // 확장 탄창 +50%
  assert.deepEqual(['smg', 'rifle', 'shotgun'].map((id) => stat(id, { mag: true }).magazine), [45, 38, 9]);
  // 긴 총열 +25%
  assert.deepEqual(['smg', 'rifle', 'shotgun'].map((id) => stat(id, { barrel: true }).range), [15, 22.5, 10]);
  // 손잡이: 최대 퍼짐 −35%, 흔들림 −30%
  assert.ok(near(stat('smg', { grip: true }).spreadMax, 0.09 * 0.65));
  assert.ok(near(stat('rifle', { grip: true }).spreadMax, 0.05 * 0.65));
  assert.ok(near(stat('smg', { grip: true }).shake, 0.7));
  assert.ok(near(stat('shotgun', { grip: true }).shake, 3 * 0.7));
  // 레이저 조준기: 첫 발 퍼짐 −50% + 조준선
  assert.ok(near(stat('smg', { laser: true }).spreadMin, 0.01));
  assert.ok(near(stat('rifle', { laser: true }).spreadMin, 0.002));
  assert.equal(stat('rifle', { laser: true }).laser, true);
  assert.equal(stat('rifle', {}).laser, false);
  // 산탄총은 퍼짐이 늘 같아서, 손잡이·레이저를 달면 알이 그만큼 모인다
  assert.ok(near(stat('shotgun', { grip: true }).spreadMin, 0.11 * 0.65) && near(stat('shotgun', { grip: true }).spreadMax, 0.11 * 0.65));
  assert.ok(near(stat('shotgun', { laser: true }).spreadMin, 0.055));
  // 다른 수치는 건드리지 않는다
  const full = stat('rifle', { mag: true, barrel: true });
  assert.deepEqual([full.damage, full.roundsPerMinute, full.spreadMin, full.spreadMax], [20, 420, 0.004, 0.05]);
});

test('무기를 바꾸면 0.4초 동안 쏠 수 없고, 그 뒤 새 무기로 쏜다', () => {
  const world = createWorld(CONFIG, createRng(1));
  const log = run(world, 1, { fire: true }, { weaponSelect: RIFLE });
  const sw = log.filter((e) => e.type === 'weaponSwitch');
  assert.equal(sw.length, 1);
  assert.equal(sw[0].index, RIFLE);
  assert.equal(world.weapon.id, 'rifle');
  assert.equal(world.arsenal.current, RIFLE);
  const shots = shotsOf(log);
  assert.equal(shots[0].step, Math.round(WS.switchTime / STEP), '교체한 스텝부터 24스텝(0.4초) 뒤 첫 발');
  // 0.6초 동안 분당 420발(간격 1/7초) → 0, 1/7, ... 5발
  assert.equal(shots.length, 5);
  assert.equal(world.weapon.ammo, 20);
  assert.equal(world.arsenal.slots[SMG].ammo, 30, '기관단총 탄은 그대로');
});

test('교체 중에는 재장전도 시작되지 않고, 하던 재장전은 교체로 취소된다', () => {
  const world = createWorld(CONFIG, createRng(1));
  run(world, 0.5, { fire: true }); // 기관단총 5발
  assert.equal(world.weapon.ammo, 25);
  run(world, 0.5, {}, { reload: true });
  assert.equal(world.weapon.reloading, true);
  run(world, 0.2, { reload: true }, { weaponSelect: SHOTGUN });
  assert.equal(world.arsenal.slots[SMG].reloading, false, '기관단총 재장전은 취소');
  assert.equal(world.arsenal.slots[SMG].ammo, 25);
  assert.equal(world.weapon.id, 'shotgun');
  assert.equal(world.weapon.reloading, false, '교체 중에는 재장전 입력을 받지 않는다');
});

test('무기마다 남은 탄수를 따로 기억한다', () => {
  const world = createWorld(CONFIG, createRng(1));
  run(world, 0.7, { fire: true }); // 기관단총 7발
  assert.equal(world.weapon.ammo, 23);
  run(world, WS.switchTime, {}, { weaponSelect: RIFLE });
  run(world, 0.5, { fire: true }); // 돌격소총 4발(0, 1/7, 2/7, 3/7초)
  assert.equal(world.weapon.ammo, 21);
  run(world, WS.switchTime, {}, { weaponSelect: SHOTGUN });
  run(world, STEP, { fire: true });
  assert.equal(world.weapon.ammo, 5);
  run(world, WS.switchTime, {}, { weaponSelect: SMG });
  assert.equal(world.weapon.ammo, 23);
  assert.deepEqual(world.arsenal.slots.map((w) => w.ammo), [23, 21, 5, 12, 5]);
});

test('"다음 무기"는 차례로 돌고, 같은 무기를 고르면 아무 일도 없다', () => {
  const world = createWorld(CONFIG);
  const ids = [];
  for (let i = 0; i < 5; i++) { run(world, 0.5, {}, { weaponNext: 1 }); ids.push(world.weapon.id); }
  assert.deepEqual(ids, ['rifle', 'shotgun', 'pistol', 'sniper', 'smg']); // 4단계: 소음 권총·저격총이 더해졌다
  run(world, 0.5, {}, { weaponNext: -1 });
  assert.equal(world.weapon.id, 'sniper');
  run(world, 0.5, {}, { weaponNext: -1 });
  assert.equal(world.weapon.id, 'pistol');
  run(world, 0.5, {}, { weaponNext: -1 });
  assert.equal(world.weapon.id, 'shotgun');
  const log = run(world, 0.5, {}, { weaponSelect: SHOTGUN });
  assert.equal(log.some((e) => e.type === 'weaponSwitch'), false);
  assert.equal(world.arsenal.switchLeft, 0);
  assert.equal(switchWeapon(world, 7), false);
});

test('산탄총: 한 번에 8알이 ±0.11 안에서 흩어지고, 탄은 1발만 줄어든다', () => {
  const world = armed(SHOTGUN);
  const log = run(world, STEP, { fire: true });
  const shots = shotsOf(log);
  assert.equal(shots.length, 8);
  assert.deepEqual(shots.map((s) => s.pellet), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(world.weapon.ammo, 5);
  const angles = shots.map((s) => Math.atan2(s.dz, s.dx) + Math.PI / 2); // 정면(-z) 기준 각도
  for (const a of angles) assert.ok(Math.abs(a) <= 0.11 + 1e-9, `각도 ${a}`);
  assert.ok(Math.max(...angles) - Math.min(...angles) > 0.03, '알이 서로 다른 방향으로 나간다');
});

test('산탄총: 분당 75발(0.8초 간격), 6발을 쏘면 빈다', () => {
  const world = armed(SHOTGUN);
  const log = drain(world);
  const pulls = shotsOf(log).filter((s) => s.pellet === 0);
  assert.equal(pulls.length, 6);
  assert.deepEqual(pulls.map((s) => s.step), [0, 48, 96, 144, 192, 240]);
  assert.equal(world.weapon.ammo, 0);
  assert.equal(shotsOf(log).length, 48);
});

test('산탄총: 한 발씩 0.5초에 장전하고, 장전 중에 쏘면 장전을 멈춘다', () => {
  const world = armed(SHOTGUN);
  drain(world);
  assert.equal(world.weapon.ammo, 0);
  run(world, 0.5 + STEP, {}, { reload: true }); // 입력을 받은 스텝에 시작해서 0.5초 뒤 첫 발이 들어간다
  assert.equal(world.weapon.ammo, 1, '0.5초에 1발');
  assert.equal(world.weapon.reloading, true);
  run(world, 1.0);
  assert.equal(world.weapon.ammo, 3);
  assert.ok(Math.abs(reloadProgress(world.weapon) - 0.5) < 0.01, "6발 중 3발 = 절반");
  // 장전 중 사격: 멈추고 쏜다
  const log = run(world, STEP, { fire: true });
  assert.equal(shotsOf(log).length, 8);
  assert.equal(world.weapon.reloading, false);
  assert.equal(world.weapon.ammo, 2);
  // 끝까지 장전하면 6발에서 멈춘다
  const done = run(world, 2.5, {}, { reload: true });
  assert.equal(world.weapon.ammo, 6);
  assert.equal(world.weapon.reloading, false);
  assert.equal(done.filter((e) => e.type === 'reloadDone').length, 1);
});

test('산탄총: 탄이 0발이면 장전 중에 사격 입력이 있어도 첫 발이 들어갈 때까지 장전한다', () => {
  const world = armed(SHOTGUN);
  drain(world);
  run(world, 1); // 마지막 발의 발사 간격(0.8초)이 지나게 둔다
  const log = run(world, 0.6, { fire: true }, { reload: true });
  const pulls = shotsOf(log).filter((s) => s.pellet === 0);
  assert.equal(pulls.length, 1, '0.5초에 한 발 들어가자마자 쏜다');
  assert.equal(pulls[0].step, Math.round(0.5 / STEP) + 1);
});

test('돌격소총: 한 발 피해 20, 사거리 18m(15m 표적판에 닿는다)', () => {
  const world = armed(RIFLE);
  // 5m 표적판(내구도 30)을 치우고 15m 표적판을 쏜다.
  world.targets.boards[0].solid.active = false;
  world.targets.boards[1].solid.active = false;
  const log = run(world, STEP, { fire: true });
  const hit = log.find((e) => e.type === 'boardHit');
  assert.ok(hit, '15m 표적판에 맞는다');
  assert.equal(hit.index, 2);
  assert.equal(hit.damage, 20);
  assert.equal(hit.hp, 10);
  // 기관단총(12m)으로는 닿지 않는다
  const smg = createWorld(CONFIG, createRng(1));
  smg.targets.boards[0].solid.active = false;
  smg.targets.boards[1].solid.active = false;
  assert.equal(run(smg, STEP, { fire: true }).some((e) => e.type === 'boardHit'), false);
});

test('산탄총: 가까운 뛰는 좀비(체력 60)는 한 번에 쓰러진다(9 × 8알 = 72). 걷는 좀비(7단계부터 체력 80)는 한 번에는 안 쓰러진다', () => {
  for (const type of ['runner', 'walker']) {
    const world = armed(SHOTGUN);
    startMission(world);
    switchWeapon(world, SHOTGUN); world.arsenal.switchLeft = 0; // 임무는 소음 권총으로 시작하므로 산탄총으로 다시 든다
    const zb = spawnZombie(world, type, 0, -1.6);
    const log = run(world, STEP, { fire: true });
    const hits = log.filter((e) => e.type === 'zombieHit');
    assert.ok(hits.length >= 7, `${type}: 맞은 알 ${hits.length}`);
    assert.equal(hits[0].damage, 9);
    if (type === 'runner') assert.equal(zb.dying, true);
    else { assert.equal(zb.dying, false); assert.equal(zb.hp, 80 - 9 * hits.length); }
  }
});

test('부착물: 달고 떼기, 2개를 넘겨 달 수 없다', () => {
  const world = armed(RIFLE);
  const w = world.weapon;
  assert.equal(w.attachCount, 0);
  let log = run(world, STEP, {}, { attachToggle: 0 }); // 확장 탄창
  assert.equal(w.has.mag, true);
  assert.equal(w.cfg.magazine, 38);
  assert.equal(w.ammo, 25, '달아도 탄은 그대로(재장전해야 찬다)');
  assert.equal(log.filter((e) => e.type === 'attachChange' && e.index === 0 && e.hit === true).length, 1);
  run(world, STEP, {}, { attachToggle: 2 }); // 긴 총열
  assert.equal(w.cfg.range, 22.5);
  assert.equal(w.attachCount, 2);
  log = run(world, STEP, {}, { attachToggle: 3 }); // 레이저: 3개째 → 거절
  assert.equal(w.has.laser, false);
  assert.equal(w.attachCount, 2);
  assert.equal(log.filter((e) => e.type === 'attachDenied').length, 1);
  assert.equal(log.some((e) => e.type === 'attachChange'), false);
  // 하나를 떼면 다시 달 수 있다
  log = run(world, STEP, {}, { attachToggle: 2 });
  assert.equal(w.has.barrel, false);
  assert.equal(w.cfg.range, 18);
  assert.equal(log.filter((e) => e.type === 'attachChange' && e.hit === false).length, 1);
  run(world, STEP, {}, { attachToggle: 3 });
  assert.equal(w.has.laser, true);
  assert.equal(w.cfg.laser, true);
  assert.equal(w.cfg.spreadMin, 0.002);
});

test('부착물은 무기마다 따로 기억한다', () => {
  const world = createWorld(CONFIG);
  run(world, STEP, {}, { attachToggle: 1 }); // 기관단총에 손잡이
  assert.deepEqual([world.weapon.has.grip, world.weapon.has.laser], [true, true]);
  run(world, 0.5, {}, { weaponSelect: RIFLE });
  assert.equal(world.weapon.attachCount, 0);
  run(world, STEP, {}, { attachToggle: 0 });
  run(world, 0.5, {}, { weaponSelect: SMG });
  assert.deepEqual([world.weapon.has.grip, world.weapon.has.mag], [true, false]);
  assert.equal(world.arsenal.slots[RIFLE].has.mag, true);
});

test('확장 탄창: 재장전하면 늘어난 만큼 차고, 떼면 넘치는 탄은 버려진다', () => {
  const world = createWorld(CONFIG, createRng(1));
  // 기관단총: 레이저(기본) + 확장 탄창
  run(world, STEP, {}, { attachToggle: 0 });
  assert.equal(world.weapon.cfg.magazine, 45);
  run(world, 1.7, {}, { reload: true });
  assert.equal(world.weapon.ammo, 45);
  let shots = shotsOf(drain(world)).length;
  assert.equal(shots, 45);
  run(world, 1.7, {}, { reload: true });
  run(world, STEP, {}, { attachToggle: 0 });
  assert.equal(world.weapon.cfg.magazine, 30);
  assert.equal(world.weapon.ammo, 30);
  shots = shotsOf(drain(world)).length;
  assert.equal(shots, 30);
});

test('긴 총열: 사거리가 늘어 조준선과 탄이 더 멀리 간다', () => {
  const world = createWorld(CONFIG, createRng(1));
  world.targets.boards.forEach((b) => { b.solid.active = false; });
  const line = { x: 0, z: 0, dist: 0, hit: false };
  aimLine(world, line);
  assert.ok(near(line.dist, 12, 1e-6));
  run(world, STEP, {}, { attachToggle: 2 });
  aimLine(world, line);
  assert.ok(near(line.dist, 15, 1e-6));
  // 15m 표적판을 다시 세우면 기관단총으로도 닿는다(총구부터 14.33m)
  world.targets.boards[2].solid.active = true;
  assert.ok(run(world, STEP, { fire: true }).some((e) => e.type === 'boardHit' && e.index === 2));
});

test('손잡이: 연사해도 퍼짐이 줄어든 최대값을 넘지 않는다', () => {
  const world = createWorld(CONFIG, createRng(1));
  run(world, STEP, {}, { attachToggle: 1 });
  run(world, 2.5, { fire: true });
  assert.ok(near(world.weapon.spread, 0.09 * 0.65));
  // 떼면 지금 퍼짐은 그대로이고, 계속 쏘면 원래 최대값까지 커진다
  run(world, STEP, {}, { attachToggle: 1 });
  world.weapon.ammo = 30;
  run(world, 2.5, { fire: true });
  assert.ok(near(world.weapon.spread, 0.09));
});

test('레이저 조준기를 떼면 기관단총 첫 발 퍼짐이 0.02가 된다', () => {
  const world = createWorld(CONFIG);
  assert.equal(world.weapon.cfg.laser, true);
  toggleAttachment(world, 'laser');
  assert.equal(world.weapon.cfg.laser, false);
  assert.equal(world.weapon.cfg.spreadMin, 0.02);
  assert.equal(world.weapon.spread, 0.02, '지금 퍼짐도 새 범위 안으로');
});

test('"다시 하기"를 하면 무기·탄·부착물이 모두 처음 상태가 된다', () => {
  const world = createWorld(CONFIG, createRng(1));
  run(world, STEP, {}, { attachToggle: 0 });
  run(world, 0.5, { fire: true }, { weaponSelect: SHOTGUN });
  run(world, STEP, {}, { attachToggle: 1 });
  resetWorld(world);
  assert.equal(world.weapon.id, 'smg');
  assert.equal(world.arsenal.current, 0);
  assert.equal(world.arsenal.switchLeft, 0);
  assert.deepEqual(world.arsenal.slots.map((w) => w.ammo), [30, 25, 6, 12, 5]);
  assert.deepEqual(world.arsenal.slots.map((w) => w.attachCount), [1, 0, 0, 0, 0]);
  assert.equal(world.weapon.cfg.magazine, 30);
  assert.equal(world.arsenal.slots[2].has.grip, false);
});

test('결과 화면(패배)에서는 무기 교체·부착물 조작을 받지 않는다', () => {
  const world = createWorld(CONFIG);
  startMission(world);
  world.game.mode = 'lost';
  run(world, 0.5, {}, { weaponSelect: RIFLE, attachToggle: 0 });
  assert.equal(world.weapon.id, 'pistol'); // 임무는 소음 권총으로 시작한다
  assert.equal(world.weapon.has.mag, false);
});
