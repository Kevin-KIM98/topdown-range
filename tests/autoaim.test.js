// 6단계: 자동 조준 규칙 (design/plan-stage6.md 2번·6번의 1~8)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { configForMap } from '../js/sim/maps.js';
import { createWorld, createInput, stepWorld } from '../js/sim/world.js';
import { startMission } from '../js/sim/game.js';
import { spawnZombie } from '../js/sim/zombies.js';
import { setAlert } from '../js/sim/stealth.js';
import { createRng } from '../js/sim/rng.js';

const STEP = CONFIG.sim.step;
const CITY = configForMap(CONFIG, 'street');
const M = CONFIG.maps.street;
const A = CONFIG.autoAim;
const AUTO = { autoAim: true };

function emptyMission() {
  const config = { ...CITY, mission: { exit: M.mission.exit, zombies: [] } };
  const world = createWorld(config, createRng(4));
  for (const s of world.targets.solids) if (s.kind !== 'wall') s.active = false;
  startMission(world);
  world.events.clear();
  return world;
}
function place(world, x, z, aim = -Math.PI / 2) { const p = world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; p.aim = aim; }
function run(world, seconds, patch = {}) {
  const input = { ...createInput(), ...patch };
  const n = Math.max(1, Math.round(seconds / STEP));
  for (let i = 0; i < n; i++) { stepWorld(world, input, STEP); input.weaponSelect = -1; input.scopeToggle = false; }
}
// 좀비는 사수를 등지고 세운다(자동 조준만으로 들키지 않는 것까지 같이 본다).
const zombie = (world, type, x, z, face = 0) => spawnZombie(world, type, x, z, { face });
const reach = (world) => world.config.player.muzzleForward + world.weapon.cfg.range;
const angle = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
const select = (world, id) => { run(world, STEP, { weaponSelect: world.arsenal.slots.findIndex((s) => s.id === id) }); run(world, world.arsenal.cfg.switchTime + 0.1); assert.equal(world.weapon.id, id); };

test('자동 조준: 사거리 안의 가려지지 않은 좀비를 잡고, 사수가 그쪽으로 돈다. 그것만으로는 좀비가 깨지 않는다', () => {
  const world = emptyMission();
  place(world, 0, 0); // 북쪽을 본다
  const q = zombie(world, 'walker', 6, 0, 0); // 동쪽 6m, 사수를 등지고 있다
  assert.equal(world.autoAim.index, -1);
  run(world, STEP, AUTO);
  assert.equal(world.autoAim.index, q.index, '첫 스텝에 잡는다');
  assert.ok(Math.abs(world.autoAim.x - 6) < 1e-6 && Math.abs(world.autoAim.z) < 1e-6);
  assert.ok(angle(world.player.aim, 0) > 0.5, '한 번에 돌지는 않는다(초당 720도)');
  run(world, 0.3, AUTO);
  assert.ok(angle(world.player.aim, 0) < 0.01, `표적 쪽(동쪽)을 본다: ${world.player.aim.toFixed(3)}`);
  run(world, 5, AUTO);
  assert.equal(q.state, 'idle', '보는 것만으로는 깨지 않는다');
  assert.equal(world.stealth.alerts, 0);
  // 켜지 않으면(설정 끔) 예전 그대로: 표적도 없고 몸도 돌지 않는다.
  const w2 = emptyMission();
  place(w2, 0, 0);
  zombie(w2, 'walker', 6, 0, 0);
  run(w2, 0.5);
  assert.equal(w2.autoAim.index, -1);
  assert.ok(angle(w2.player.aim, -Math.PI / 2) < 1e-9);
});

test('자동 조준: 끌지 않고 "발사"만 눌러도 옆·뒤의 좀비에 맞는다(쏘는 순간 바로 표적에 맞춘다)', () => {
  for (const [x, z] of [[6, 0], [0, 6], [-5, 3]]) { // 옆, 뒤, 비스듬히 뒤
    const world = emptyMission();
    place(world, 0, 0); // 북쪽을 본다
    const q = zombie(world, 'brute', x, z, Math.atan2(z, x) * 180 / Math.PI); // 덩치(한 발에 안 죽는다), 등지고 있다
    const hp = q.hp;
    run(world, STEP * 2, { ...AUTO, fire: true, aiming: true, aimX: 0, aimZ: -1 }); // 폰의 "발사": 지금 방향 그대로(손 조준 아님)
    assert.ok(q.hp < hp, `(${x}, ${z})의 좀비가 맞았다: ${hp} → ${q.hp}`);
    assert.ok(world.stats.hits >= 1);
    // 자동 조준이 꺼져 있으면 보던 쪽(북쪽)으로 날아가 맞지 않는다.
    const w2 = emptyMission();
    place(w2, 0, 0);
    const q2 = zombie(w2, 'brute', x, z, Math.atan2(z, x) * 180 / Math.PI);
    run(w2, STEP * 2, { fire: true, aiming: true, aimX: 0, aimZ: -1 });
    assert.equal(q2.hp, hp);
  }
});

test('자동 조준: 사거리 밖은 잡지 않는다. 무기를 바꾸면 그 무기의 사거리로 바뀐다', () => {
  const world = emptyMission();
  select(world, 'pistol');
  place(world, 0, 0);
  const far = reach(world) + 2; // 소음 권총 사거리 밖
  const q = zombie(world, 'walker', far, 0, 0);
  run(world, 0.2, AUTO);
  assert.equal(world.autoAim.index, -1, `${far.toFixed(1)}m는 소음 권총 사거리 밖`);
  select(world, 'rifle'); // 돌격소총은 더 멀리 간다
  assert.ok(reach(world) > far);
  run(world, 0.2, AUTO);
  assert.equal(world.autoAim.index, q.index);
  select(world, 'shotgun'); // 산탄총은 짧다
  run(world, 0.2, AUTO);
  assert.equal(world.autoAim.index, -1);
});

test('자동 조준: 은폐물 뒤의 좀비는 잡지 않는다. 잡은 표적이 0.3초 넘게 가려지면 놓는다', () => {
  const world = emptyMission();
  const c = world.targets.solids.find((s) => s.kind === 'crate');
  const cx = (c.minX + c.maxX) / 2, cz = (c.minZ + c.maxZ) / 2;
  place(world, cx - 3, cz);
  const q = zombie(world, 'walker', cx + 3, cz, 0);
  run(world, 0.2, AUTO);
  assert.equal(world.autoAim.index, q.index, '상자가 없으면 잡는다');
  c.active = true; // 사이에 상자가 생긴다
  run(world, A.loseTime - 0.1, AUTO);
  assert.equal(world.autoAim.index, q.index, '잠깐 가려진 것은 유지한다');
  run(world, 0.3, AUTO);
  assert.equal(world.autoAim.index, -1, '0.3초 넘게 가려지면 놓는다');
  run(world, 1, AUTO);
  assert.equal(world.autoAim.index, -1, '가려진 좀비는 새로 잡지 않는다');
  // 가스통도 탄을 막는다(자동 조준으로 가스통을 쏘게 되면 안 된다).
  const w2 = emptyMission();
  const g = w2.targets.solids.find((s) => s.kind === 'canister');
  g.active = true;
  const gx = (g.minX + g.maxX) / 2, gz = (g.minZ + g.maxZ) / 2;
  place(w2, gx - 3, gz);
  zombie(w2, 'walker', gx + 3, gz, 0);
  run(w2, 0.2, AUTO);
  assert.equal(w2.autoAim.index, -1);
});

test('자동 조준: 쫓아오는 좀비를 더 가까운 평소 좀비보다 먼저 잡는다', () => {
  const world = emptyMission();
  place(world, 0, 0);
  const calm = zombie(world, 'walker', 4, 0, 0); // 4m, 평소
  const chaser = zombie(world, 'brute', 0, 9, 90); // 9m, 등지고 있다
  run(world, 0.1, AUTO);
  assert.equal(world.autoAim.index, calm.index, '쫓는 좀비가 없으면 가까운 것');
  setAlert(world, chaser, false);
  run(world, STEP, AUTO);
  assert.equal(world.autoAim.index, chaser.index, '쫓아오는 좀비가 먼저');
});

test('자동 조준: 비슷한 거리의 좀비 사이에서 왔다 갔다 하지 않는다. 2m 넘게 더 가까우면 바꾼다', () => {
  const world = emptyMission();
  place(world, 0, 0);
  const a = zombie(world, 'walker', 6, 0, 0);
  run(world, 0.1, AUTO);
  assert.equal(world.autoAim.index, a.index);
  const b = zombie(world, 'walker', -5, 0, 180); // 1m 더 가깝다
  run(world, 0.5, AUTO);
  assert.equal(world.autoAim.index, a.index, '1m 차이로는 바꾸지 않는다');
  b.x = -3.5; // 2.5m 더 가깝다
  run(world, 0.1, AUTO);
  assert.equal(world.autoAim.index, b.index);
});

test('자동 조준: 표적이 죽으면 다음 좀비로 넘어가고, 없으면 풀려서 걷는 방향을 본다', () => {
  const world = emptyMission();
  select(world, 'rifle');
  place(world, 0, 0);
  const a = zombie(world, 'walker', 5, 0, 0);
  const b = zombie(world, 'walker', -8, 0, 180);
  run(world, 0.1, AUTO);
  assert.equal(world.autoAim.index, a.index);
  let t = 0;
  while (a.live && !a.dying && t < 5) { run(world, 0.1, { ...AUTO, fire: true, aiming: true, aimX: 0, aimZ: -1 }); t += 0.1; }
  assert.ok(a.dying || !a.live, '표적을 쓰러뜨렸다');
  run(world, STEP, AUTO);
  assert.equal(world.autoAim.index, b.index, '다음 좀비로');
  while ((b.live && !b.dying) && t < 12) { run(world, 0.1, { ...AUTO, fire: true, aiming: true, aimX: 0, aimZ: -1 }); t += 0.1; }
  assert.ok(b.dying || !b.live);
  run(world, 0.5, { ...AUTO, moveX: 0, moveZ: 1 }); // 남쪽으로 걷는다
  assert.equal(world.autoAim.index, -1);
  assert.ok(angle(world.player.aim, Math.PI / 2) < 0.01, '걷는 방향을 본다');
});

test('자동 조준이 없는 때: 손 조준 중, 저격총을 들었을 때(3인칭·조준경 모두)', () => {
  const world = emptyMission();
  place(world, 0, 0);
  const q = zombie(world, 'brute', 6, 0, 0);
  // 손 조준(발사 단추를 끌거나 마우스): 표적을 잡지 않고, 끈 방향으로 쏜다.
  const hp = q.hp;
  run(world, 0.3, { ...AUTO, manualAim: true, fire: true, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(world.autoAim.index, -1);
  assert.ok(angle(world.player.aim, -Math.PI / 2) < 1e-6, '끈 방향(북쪽) 그대로');
  assert.equal(q.hp, hp, '북쪽으로 쐈으니 동쪽 좀비는 맞지 않는다');
  // 손을 떼면 다시 잡는다.
  const w2 = emptyMission();
  place(w2, 0, 0);
  const q2 = zombie(w2, 'walker', 6, 0, 0);
  run(w2, 0.1, AUTO);
  assert.equal(w2.autoAim.index, q2.index);
  // 저격총: 3인칭에서도 자동 조준이 없다.
  select(w2, 'sniper');
  place(w2, 0, 0);
  run(w2, 0.5, AUTO);
  assert.equal(w2.autoAim.index, -1, '저격총은 자동 조준 제외');
  assert.ok(angle(w2.player.aim, -Math.PI / 2) < 1e-6, '몸도 돌지 않는다');
  // 조준경(1인칭)에서도 없다.
  run(w2, STEP, { ...AUTO, scopeToggle: true });
  assert.equal(w2.player.scoped, true);
  run(w2, 0.5, { ...AUTO, aiming: true, aimX: 0, aimZ: -1 });
  assert.equal(w2.autoAim.index, -1);
  // 다른 무기로 바꾸면 다시 된다.
  select(w2, 'smg');
  run(w2, 0.1, AUTO);
  assert.equal(w2.autoAim.index, q2.index);
});

test('자동 조준: 제거당하는 중인 좀비·쓰러진 좀비는 잡지 않고, 다시 하기 뒤에는 표적이 비어 있다', () => {
  const world = emptyMission();
  place(world, 0, 0);
  const q = zombie(world, 'walker', 0.9, 0, 0); // 바로 등 뒤
  run(world, 0.05, AUTO);
  assert.equal(world.autoAim.index, q.index);
  run(world, STEP, { ...AUTO, takedown: true });
  assert.ok(q.takedown >= 0, '제거를 시작했다');
  run(world, STEP, AUTO);
  assert.equal(world.autoAim.index, -1, '제거 중인 좀비는 놓는다');
  run(world, 1, AUTO);
  assert.equal(world.autoAim.index, -1);
});
