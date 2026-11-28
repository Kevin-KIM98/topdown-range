// 가벼운 자체 물리: 중력, 바닥 튕김, 감속, 멈춤. 외부 물리 엔진을 쓰지 않는다.
// 판자 파편과 탄피가 이 풀을 쓴다. 개수 상한을 넘으면 가장 오래된 것부터 재사용한다.
// 조각끼리, 조각과 표적 사이의 충돌은 계산하지 않는다(바닥과 사격장 경계만).

import { Ring } from './pool.js';

export const FREE = 0;
export const MOVING = 1;
export const RESTING = 2;

export class BodyPool {
  // opts: { gravity, restitution, impactFriction, groundDrag, sleepSpeed, bounds:{minX,maxX,minZ,maxZ} }
  constructor(capacity, opts) {
    this.capacity = capacity;
    this.opts = opts;
    this.ring = new Ring(capacity);
    this.state = new Uint8Array(capacity);
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.quat = new Float32Array(capacity * 4);
    this.spin = new Float32Array(capacity * 3); // 각속도(rad/s)
    this.size = new Float32Array(capacity * 3); // 길이, 두께, 폭
    this.tint = new Float32Array(capacity); // 색 변화용 0~1
    this.moving = 0; // 지금 움직이는 개수
    this.dirty = false; // 그릴 내용이 바뀌었는가(화면 쪽에서 확인 후 끈다)
    for (let i = 0; i < capacity; i++) this.quat[i * 4 + 3] = 1;
  }

  get used() {
    return this.ring.used;
  }

  // 새 조각을 던진다. 가득 차 있으면 가장 오래된 조각 자리를 쓴다.
  spawn(x, y, z, vx, vy, vz, sx, sy, sz, wx, wy, wz, tint = 0) {
    const i = this.ring.next();
    if (this.state[i] !== MOVING) this.moving += 1;
    this.state[i] = MOVING;
    const p = i * 3;
    const q = i * 4;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    this.vel[p] = vx; this.vel[p + 1] = vy; this.vel[p + 2] = vz;
    this.size[p] = sx; this.size[p + 1] = sy; this.size[p + 2] = sz;
    this.spin[p] = wx; this.spin[p + 1] = wy; this.spin[p + 2] = wz;
    // 처음 자세: 던지는 수평 방향을 따라 눕힌다.
    const yaw = Math.atan2(-vz, vx);
    this.quat[q] = 0; this.quat[q + 1] = Math.sin(yaw / 2); this.quat[q + 2] = 0; this.quat[q + 3] = Math.cos(yaw / 2);
    this.tint[i] = tint;
    this.dirty = true;
    return i;
  }

  step(dt) {
    if (this.moving === 0) return;
    const o = this.opts;
    const { pos, vel, quat, spin, size, state } = this;
    const b = o.bounds;
    const dragK = Math.exp(-o.groundDrag * dt);
    const n = this.ring.used;
    this.dirty = true;

    for (let i = 0; i < n; i++) {
      if (state[i] !== MOVING) continue;
      const p = i * 3;
      const q = i * 4;
      const ground = size[p + 1] / 2; // 누웠을 때 바닥에서 중심까지 높이

      vel[p + 1] -= o.gravity * dt;
      pos[p] += vel[p] * dt;
      pos[p + 1] += vel[p + 1] * dt;
      pos[p + 2] += vel[p + 2] * dt;

      // 회전: 각속도로 자세를 돌린다.
      const wx = spin[p], wy = spin[p + 1], wz = spin[p + 2];
      let qx = quat[q], qy = quat[q + 1], qz = quat[q + 2], qw = quat[q + 3];
      const h = 0.5 * dt;
      const nqx = qx + h * (wx * qw + wy * qz - wz * qy);
      const nqy = qy + h * (wy * qw + wz * qx - wx * qz);
      const nqz = qz + h * (wz * qw + wx * qy - wy * qx);
      const nqw = qw - h * (wx * qx + wy * qy + wz * qz);
      qx = nqx; qy = nqy; qz = nqz; qw = nqw;

      // 사격장 경계에서 튕긴다.
      if (b) {
        if (pos[p] < b.minX) { pos[p] = b.minX; vel[p] = Math.abs(vel[p]) * 0.4; }
        else if (pos[p] > b.maxX) { pos[p] = b.maxX; vel[p] = -Math.abs(vel[p]) * 0.4; }
        if (pos[p + 2] < b.minZ) { pos[p + 2] = b.minZ; vel[p + 2] = Math.abs(vel[p + 2]) * 0.4; }
        else if (pos[p + 2] > b.maxZ) { pos[p + 2] = b.maxZ; vel[p + 2] = -Math.abs(vel[p + 2]) * 0.4; }
      }

      let onGround = false;
      if (pos[p + 1] <= ground) {
        pos[p + 1] = ground;
        onGround = true;
        if (vel[p + 1] < 0) {
          const bounce = -vel[p + 1] * o.restitution;
          if (bounce > 0.7) {
            vel[p + 1] = bounce;
            vel[p] *= o.impactFriction;
            vel[p + 2] *= o.impactFriction;
            spin[p] *= 0.6; spin[p + 1] *= 0.6; spin[p + 2] *= 0.6;
          } else {
            vel[p + 1] = 0;
          }
        }
      }

      if (onGround && vel[p + 1] === 0) {
        // 바닥에서 구르며 감속하고, 자세를 평평하게 눕힌다.
        vel[p] *= dragK;
        vel[p + 2] *= dragK;
        spin[p] *= dragK; spin[p + 1] *= dragK; spin[p + 2] *= dragK;
        // 목표 자세: 지금 향한 방향(yaw)만 남긴 회전
        const axx = 1 - 2 * (qy * qy + qz * qz);
        const axz = 2 * (qx * qz - qy * qw);
        const yaw = Math.atan2(-axz, axx);
        let ty = Math.sin(yaw / 2);
        let tw = Math.cos(yaw / 2);
        if (qy * ty + qw * tw < 0) { ty = -ty; tw = -tw; }
        const k = Math.min(1, 14 * dt);
        qx += (0 - qx) * k;
        qy += (ty - qy) * k;
        qz += (0 - qz) * k;
        qw += (tw - qw) * k;

        const speed2 = vel[p] * vel[p] + vel[p + 2] * vel[p + 2];
        const flat = qx * qx + qz * qz; // 0에 가까우면 다 누운 것
        if (speed2 < o.sleepSpeed * o.sleepSpeed && flat < 1e-4) {
          vel[p] = 0; vel[p + 2] = 0;
          spin[p] = 0; spin[p + 1] = 0; spin[p + 2] = 0;
          qx = 0; qz = 0;
          state[i] = RESTING;
          this.moving -= 1;
        }
      }

      const inv = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      quat[q] = qx * inv; quat[q + 1] = qy * inv; quat[q + 2] = qz * inv; quat[q + 3] = qw * inv;
    }
  }
}
