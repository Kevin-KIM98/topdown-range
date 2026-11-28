import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { Ring } from '../js/sim/pool.js';
import { BodyPool, MOVING, RESTING } from '../js/sim/bodies.js';

const STEP = CONFIG.sim.step;
const opts = (bounds) => ({ ...CONFIG.physics, bounds });

test('순환 번호표: 가득 차면 가장 오래된 칸부터 다시 내준다', () => {
  const r = new Ring(3);
  assert.deepEqual([r.next(), r.next(), r.next()], [0, 1, 2]);
  assert.equal(r.used, 3);
  assert.equal(r.next(), 0, '가장 오래된 0번을 재사용');
  assert.equal(r.next(), 1);
  assert.equal(r.used, 3, '상한을 넘지 않는다');
});

test('탄피는 120개를 넘지 않고 오래된 것부터 재사용된다 (기획서 7번)', () => {
  const pool = new BodyPool(CONFIG.limits.casings, opts());
  for (let i = 0; i < 500; i++) {
    const idx = pool.spawn(i, 1, 0, 0, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0);
    assert.equal(idx, i % 120);
  }
  assert.equal(pool.used, 120);
  assert.equal(pool.capacity, 120);
  // 가장 오래 남아 있는 것은 380번째로 던진 것(0~379는 덮어써졌다).
  const xs = Array.from({ length: 120 }, (_, i) => pool.pos[i * 3]);
  assert.equal(Math.min(...xs), 380);
  assert.equal(Math.max(...xs), 499);
});

test('파편 상한도 200개로 지켜진다', () => {
  const pool = new BodyPool(CONFIG.limits.debris, opts());
  for (let i = 0; i < 1000; i++) pool.spawn(0, 1, 0, 1, 2, 0, 0.4, 0.04, 0.12, 1, 2, 3);
  assert.equal(pool.used, 200);
  assert.ok(pool.moving <= 200);
});

test('던진 조각은 떨어져서 튕긴 뒤 바닥에 멈춘다', () => {
  const pool = new BodyPool(10, opts());
  const i = pool.spawn(0, 1, 0, 2, 3, 0, 0.4, 0.04, 0.12, 8, 5, 3);
  let maxY = 0;
  let bounced = false;
  let prevVy = 3;
  for (let s = 0; s < 600; s++) {
    pool.step(STEP);
    const y = pool.pos[i * 3 + 1];
    const vy = pool.vel[i * 3 + 1];
    maxY = Math.max(maxY, y);
    if (prevVy < 0 && vy > 0) bounced = true;
    prevVy = vy;
    assert.ok(y >= 0.02 - 1e-6, '바닥 아래로 내려가지 않는다');
  }
  assert.ok(maxY > 1.2, '위로 솟았다가');
  assert.ok(bounced, '바닥에서 튕기고');
  assert.equal(pool.state[i], RESTING, '결국 멈춘다');
  assert.equal(pool.moving, 0);
  assert.ok(Math.abs(pool.pos[i * 3 + 1] - 0.02) < 1e-6, '두께의 절반 높이로 바닥에 눕는다');
  assert.ok(pool.pos[i * 3] > 0.5, '던진 방향으로 나아갔다');
  // 평평하게 누운 자세(기울기 없음)
  assert.ok(Math.abs(pool.quat[i * 4]) < 1e-6 && Math.abs(pool.quat[i * 4 + 2]) < 1e-6);
});

test('멈춘 조각은 더 이상 움직이지 않는다(계산도 건너뛴다)', () => {
  const pool = new BodyPool(4, opts());
  const i = pool.spawn(0, 0.5, 0, 1, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0);
  for (let s = 0; s < 600; s++) pool.step(STEP);
  assert.equal(pool.state[i], RESTING);
  const x = pool.pos[i * 3];
  pool.dirty = false;
  for (let s = 0; s < 60; s++) pool.step(STEP);
  assert.equal(pool.pos[i * 3], x);
  assert.equal(pool.dirty, false, '움직이는 게 없으면 화면 갱신도 요청하지 않는다');
});

test('사격장 경계 밖으로 나가지 않는다', () => {
  const b = { minX: -5, maxX: 5, minZ: -18, maxZ: 4 };
  const pool = new BodyPool(4, opts(b));
  const i = pool.spawn(4.5, 0.5, 3.5, 12, 2, 12, 0.3, 0.04, 0.1, 0, 0, 0);
  for (let s = 0; s < 300; s++) {
    pool.step(STEP);
    assert.ok(pool.pos[i * 3] <= b.maxX + 1e-6);
    assert.ok(pool.pos[i * 3 + 2] <= b.maxZ + 1e-6);
  }
});

test('멈춘 칸을 다시 쓰면 움직이는 개수가 맞게 세어진다', () => {
  const pool = new BodyPool(2, opts());
  pool.spawn(0, 0.3, 0, 0, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0);
  pool.spawn(1, 0.3, 0, 0, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0);
  assert.equal(pool.moving, 2);
  pool.spawn(2, 0.3, 0, 0, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0); // 움직이는 0번을 덮어씀
  assert.equal(pool.moving, 2);
  for (let s = 0; s < 300; s++) pool.step(STEP);
  assert.equal(pool.moving, 0);
  pool.spawn(3, 0.3, 0, 0, 0, 0, 0.1, 0.04, 0.04, 0, 0, 0); // 멈춘 칸을 재사용
  assert.equal(pool.moving, 1);
  assert.equal(pool.state[1], MOVING);
});
