import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createTargets, hitSolid, stepTargets } from '../js/sim/targets.js';
import { EventQueue } from '../js/sim/events.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const T = CONFIG.targets;
const DMG = CONFIG.weapon.damage;

function setup() {
  return { t: createTargets(CONFIG), ev: new EventQueue() };
}
const types = (ev) => ev.items.slice(0, ev.count).map((e) => e.type);
const hit = (t, ev, solid) => { ev.clear(); hitSolid(t, solid, DMG, ev, solid.x, 0.5, solid.maxZ, 0, 1); return types(ev); };
function wait(t, ev, seconds) {
  const seen = [];
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) { ev.clear(); stepTargets(t, STEP, ev); seen.push(...types(ev)); }
  return seen;
}

test('수치가 기획서와 같다: 상자 60, 표적판 30, 재생성 5초, 복귀 3초', () => {
  assert.equal(T.crateHp, 60);
  assert.equal(T.boardHp, 30);
  assert.equal(T.crateRespawn, 5);
  assert.equal(T.boardRecover, 3);
});

test('상자: 맞을 때마다 내구도가 줄고 조각 사건이 나온다', () => {
  const { t, ev } = setup();
  const c = t.crates[0];
  assert.deepEqual(hit(t, ev, c.solid), ['crateHit']);
  assert.equal(c.hp, 50);
  assert.equal(c.alive, true);
});

test('상자: 내구도 0에서 완전히 부서진다 (6발)', () => {
  const { t, ev } = setup();
  const c = t.crates[0];
  for (let i = 0; i < 5; i++) assert.deepEqual(hit(t, ev, c.solid), ['crateHit'], `${i + 1}발째`);
  assert.equal(c.hp, 10);
  assert.deepEqual(hit(t, ev, c.solid), ['crateHit', 'crateBreak'], '6발째에 부서짐');
  assert.equal(c.hp, 0);
  assert.equal(c.alive, false);
  assert.equal(c.solid.active, false, '부서진 상자는 탄이 통과한다');
  assert.deepEqual(hit(t, ev, c.solid), [], '부서진 뒤에는 아무 일도 없다');
});

test('상자: 전부 부서져야 5초 뒤 한꺼번에 다시 채워진다', () => {
  const { t, ev } = setup();
  for (const c of t.crates.slice(0, 3)) for (let i = 0; i < 6; i++) hit(t, ev, c.solid);
  assert.deepEqual(wait(t, ev, 10), [], '하나라도 남아 있으면 다시 채워지지 않는다');
  assert.equal(t.crates.filter((c) => c.alive).length, 1);

  for (let i = 0; i < 6; i++) hit(t, ev, t.crates[3].solid);
  assert.equal(t.crates.every((c) => !c.alive), true);
  assert.deepEqual(wait(t, ev, 4.9), [], '4.9초까지는 그대로');
  assert.deepEqual(wait(t, ev, 0.2), ['cratesRespawn'], '5초에 다시 채워짐');
  for (const c of t.crates) {
    assert.equal(c.alive, true);
    assert.equal(c.hp, 60);
    assert.equal(c.solid.active, true);
  }
  assert.deepEqual(wait(t, ev, 10), [], '한 번만 일어난다');
});

test('표적판: 맞으면 데미지 숫자 사건이 나오고 3발에 쓰러진다', () => {
  const { t, ev } = setup();
  const b = t.boards[0];
  ev.clear();
  hitSolid(t, b.solid, DMG, ev, 0.1, 0.9, -4.95, 0, 1);
  assert.equal(ev.count, 1);
  const e = ev.items[0];
  assert.equal(e.type, 'boardHit');
  assert.equal(e.damage, 10, '표시할 데미지');
  assert.deepEqual([e.x, e.y, e.z], [0.1, 0.9, -4.95], '숫자가 뜰 위치 = 명중점');
  assert.equal(b.hp, 20);
  assert.deepEqual(hit(t, ev, b.solid), ['boardHit']);
  assert.deepEqual(hit(t, ev, b.solid), ['boardHit', 'boardDown']);
  assert.equal(b.down, true);
  assert.equal(b.solid.active, false, '쓰러져 있는 동안은 맞지 않는다');
});

test('표적판: 쓰러지고 3초 뒤 복귀한다', () => {
  const { t, ev } = setup();
  const b = t.boards[1];
  for (let i = 0; i < 3; i++) hit(t, ev, b.solid);
  assert.deepEqual(wait(t, ev, 2.9), []);
  assert.equal(b.down, true);
  assert.deepEqual(wait(t, ev, 0.2), ['boardUp']);
  assert.equal(b.down, false);
  assert.equal(b.hp, 30, '복귀하면 내구도도 돌아온다');
  assert.equal(b.solid.active, true);
  assert.equal(t.boards[0].down, false, '다른 표적판은 영향 없음');
});

test('방벽과 벽은 아무리 맞아도 파괴되지 않는다', () => {
  const { t, ev } = setup();
  for (const s of [t.barriers[0].solid, t.walls[2].solid]) {
    for (let i = 0; i < 500; i++) assert.deepEqual(hit(t, ev, s), []);
    assert.equal(s.active, true);
  }
});

test('실제 사격으로: 5m 상자에 6발 맞히면 부서진다', () => {
  const world = createWorld(CONFIG, createRng(3));
  const crate = world.targets.crates[0];
  world.player.x = crate.x; // 상자 정면
  const input = { ...createInput(), fire: true };
  let hits = 0;
  let broke = false;
  for (let i = 0; i < 180 && !broke; i++) {
    stepWorld(world, input, STEP);
    for (let k = 0; k < world.events.count; k++) {
      const e = world.events.items[k];
      if (e.type === 'crateHit' && e.index === crate.index) hits += 1;
      if (e.type === 'crateBreak' && e.index === crate.index) broke = true;
    }
  }
  assert.equal(broke, true);
  assert.equal(hits, 6);
  assert.equal(crate.alive, false);
});

test('실제 사격으로: 상자 4개를 모두 부수면 5초 뒤 다시 채워진다', () => {
  const world = createWorld(CONFIG, createRng(4));
  const idle = createInput();
  // 상자마다 정면 3m 앞에 서서 부순다(15m 선 상자는 사격선에서 닿지 않으므로 다가가야 한다).
  for (const crate of world.targets.crates) {
    world.player.x = crate.x;
    world.player.z = crate.z + 3;
    world.weapon.ammo = 30;
    const input = { ...createInput(), fire: true, aiming: true, aimX: 0, aimZ: -1 };
    for (let i = 0; i < 240 && crate.alive; i++) stepWorld(world, input, STEP);
    assert.equal(crate.alive, false, `상자 #${crate.index}`);
  }
  let respawned = false;
  for (let i = 0; i < Math.round(5.2 / STEP); i++) {
    stepWorld(world, idle, STEP);
    for (let k = 0; k < world.events.count; k++) if (world.events.items[k].type === 'cratesRespawn') respawned = true;
  }
  assert.equal(respawned, true);
  assert.equal(world.targets.crates.every((c) => c.alive && c.hp === 60), true);
});
