// 명중·파괴 효과: 판자 파편(물리), 탄흔, 재질별 입자(나무 조각·먼지·불꽃·플라스틱 파편).
// 종류별 InstancedMesh 하나씩, 개수 상한을 넘으면 오래된 것부터 재사용한다(기획서 7번).
import * as THREE from 'three';
import { BodyPool } from '../sim/bodies.js';
import { Ring } from '../sim/pool.js';
import { composeInto, hideInstance, canvasTexture, syncBodies } from './util.js';

const rand = (a, b) => a + Math.random() * (b - a);

export function createImpacts(config, scene, solids) {
  const FX = config.effects;
  const L = config.limits;
  const A = config.arena;
  const color = new THREE.Color();

  // ── 판자 파편 ────────────────────────────────────────────────
  const debris = new BodyPool(L.debris, {
    ...config.physics,
    bounds: { minX: -A.halfWidth + 0.08, maxX: A.halfWidth - 0.08, minZ: A.back + 0.08, maxZ: A.front - 0.08 },
  });
  const debrisMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    debris.capacity,
  );
  debrisMesh.count = 0;
  debrisMesh.frustumCulled = false;
  debrisMesh.castShadow = true;
  debrisMesh.setColorAt(0, color.setRGB(1, 1, 1)); // 인스턴스 색 칸을 미리 만든다
  scene.add(debrisMesh);

  function plank(x, y, z, vx, vy, vz, len, width) {
    const i = debris.spawn(x, y, z, vx, vy, vz, len, 0.035, width, rand(-14, 14), rand(-14, 14), rand(-14, 14));
    const k = rand(0.75, 1.1); // 판자마다 색이 조금씩 다르게
    debrisMesh.setColorAt(i, color.setRGB(0.69 * k, 0.48 * k, 0.26 * k));
    debrisMesh.instanceColor.needsUpdate = true;
  }

  // ── 탄흔 ─────────────────────────────────────────────────────
  const decalRing = new Ring(L.decals);
  const decalMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(64, 64, (ctx, w, h) => {
        // 가운데가 진하고 가장자리가 깨진 구멍 모양(색은 인스턴스 색으로 입힌다)
        const g = ctx.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.35, 'rgba(255,255,255,0.95)');
        g.addColorStop(0.6, 'rgba(255,255,255,0.45)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.7)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 7; i++) { // 금 간 자국
          const a = (i / 7) * Math.PI * 2 + (i % 2) * 0.4;
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(a) * 8, h / 2 + Math.sin(a) * 8);
          ctx.lineTo(w / 2 + Math.cos(a + 0.2) * (18 + (i % 3) * 5), h / 2 + Math.sin(a + 0.2) * (18 + (i % 3) * 5));
          ctx.stroke();
        }
      }),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      toneMapped: false,
    }),
    L.decals,
  );
  decalMesh.count = 0;
  decalMesh.frustumCulled = false;
  decalMesh.renderOrder = 2;
  decalMesh.setColorAt(0, color.setRGB(0, 0, 0));
  scene.add(decalMesh);

  const decalSolid = new Int16Array(L.decals).fill(-1); // 탄흔이 붙은 표적 번호(그 표적이 부서지면 같이 치운다)
  function addDecal(e, r, g, b, scale = 1) {
    const size = FX.decalSize * rand(0.8, 1.3) * scale;
    const half = size / 2;
    let x = e.x, y = e.y, z = e.z;
    // 탄흔이 면 밖으로 삐져나오지 않게 맞은 면 안쪽으로 넣는다.
    const s = solids[e.index];
    if (s) {
      y = Math.max(half, Math.min(s.height - half, y));
      if (e.nz !== 0) x = Math.max(s.minX + half, Math.min(s.maxX - half, x));
      else z = Math.max(s.minZ + half, Math.min(s.maxZ - half, z));
    }
    const yaw = Math.atan2(e.nx, e.nz); // 판의 앞면(+z)을 맞은 면 방향으로
    const roll = Math.random() * Math.PI * 2;
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2);
    const sr = Math.sin(roll / 2), cr = Math.cos(roll / 2);
    const i = decalRing.next();
    decalSolid[i] = e.index;
    if (e.ny) {
      // 위를 보는 면(물체의 윗면·바닥, 조준경으로 내려다보고 쏜 것): 판을 눕혀서 놓는다.
      x = e.x; z = e.z;
      if (s) {
        x = Math.max(s.minX + half, Math.min(s.maxX - half, x));
        z = Math.max(s.minZ + half, Math.min(s.maxZ - half, z));
      }
      const q = Math.SQRT1_2;
      composeInto(decalMesh.instanceMatrix.array, i,
        x, (s ? s.height : 0) + 0.03, z,
        -q * cr, q * sr, q * sr, q * cr,
        size, size, 1);
      decalMesh.setColorAt(i, color.setRGB(r, g, b));
      decalMesh.count = decalRing.used;
      decalMesh.instanceMatrix.needsUpdate = true;
      decalMesh.instanceColor.needsUpdate = true;
      return;
    }
    composeInto(decalMesh.instanceMatrix.array, i,
      x + e.nx * 0.012, y, z + e.nz * 0.012,
      sy * sr, sy * cr, cy * sr, cy * cr,
      size, size, 1);
    decalMesh.setColorAt(i, color.setRGB(r, g, b));
    decalMesh.count = decalRing.used;
    decalMesh.instanceMatrix.needsUpdate = true;
    decalMesh.instanceColor.needsUpdate = true;
  }

  // ── 입자 ─────────────────────────────────────────────────────
  const N = L.particles;
  const pRing = new Ring(N);
  const P = {
    pos: new Float32Array(N * 3),
    vel: new Float32Array(N * 3),
    age: new Float32Array(N),
    life: new Float32Array(N), // 0 = 꺼짐
    size0: new Float32Array(N),
    size1: new Float32Array(N),
    grav: new Float32Array(N),
    drag: new Float32Array(N),
    stretch: new Uint8Array(N), // 1이면 진행 방향으로 길게(불꽃)
  };
  let particlesLive = 0;
  const leakAcc = new Float32Array(64); // 가스 누출 자리별로 "다음 입자까지" 쌓아 두는 값
  const particleMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.5, 0),
    new THREE.MeshLambertMaterial(), // 조명을 받아 덩어리감이 보이게
    N,
  );
  particleMesh.frustumCulled = false;
  for (let i = 0; i < N; i++) {
    hideInstance(particleMesh.instanceMatrix.array, i);
    particleMesh.setColorAt(i, color.setRGB(1, 1, 1));
  }
  scene.add(particleMesh);

  // ── 3-D: 차에 붙은 불(스스로 빛나는 불꽃). 밤 맵에서도 보이도록 조명을 받지 않는 재질로 따로 그린다 ──
  const FLAMES = 60;
  const flameRing = new Ring(FLAMES);
  const FL = { pos: new Float32Array(FLAMES * 3), vel: new Float32Array(FLAMES * 3), age: new Float32Array(FLAMES), life: new Float32Array(FLAMES), size: new Float32Array(FLAMES) };
  let flamesLive = 0;
  const flameMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.5, 0),
    new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, fog: false }),
    FLAMES,
  );
  flameMesh.frustumCulled = false;
  flameMesh.renderOrder = 3;
  flameMesh.count = 0;
  flameMesh.setColorAt(0, color.setRGB(1, 0.5, 0.1));
  scene.add(flameMesh);
  function flame(x, y, z, size) {
    const i = flameRing.next();
    if (FL.life[i] <= 0) flamesLive += 1;
    const p = i * 3;
    FL.pos[p] = x + rand(-0.25, 0.25); FL.pos[p + 1] = y; FL.pos[p + 2] = z + rand(-0.25, 0.25);
    FL.vel[p] = rand(-0.3, 0.3); FL.vel[p + 1] = rand(1.2, 2.4); FL.vel[p + 2] = rand(-0.3, 0.3);
    FL.age[i] = 0;
    FL.life[i] = rand(0.35, 0.7);
    FL.size[i] = size * rand(0.7, 1.3);
    flameMesh.count = flameRing.used;
  }
  function stepFlames(dt) {
    if (flamesLive === 0) return;
    const m = flameMesh.instanceMatrix.array;
    for (let i = 0; i < flameRing.used; i++) {
      if (FL.life[i] <= 0) continue;
      FL.age[i] += dt;
      const t = FL.age[i] / FL.life[i];
      if (t >= 1) { FL.life[i] = 0; flamesLive -= 1; hideInstance(m, i); continue; }
      const p = i * 3;
      FL.pos[p] += FL.vel[p] * dt; FL.pos[p + 1] += FL.vel[p + 1] * dt; FL.pos[p + 2] += FL.vel[p + 2] * dt;
      const sz = FL.size[i] * (1 - t * 0.75);
      composeInto(m, i, FL.pos[p], FL.pos[p + 1], FL.pos[p + 2], 0, 0, 0, 1, sz, sz * 1.5, sz);
      // 노란 속불 → 붉은 겉불로 식어 간다
      flameMesh.setColorAt(i, color.setRGB(1.0 * (1 - t * 0.4), 0.62 * (1 - t), 0.14 * (1 - t)));
    }
    flameMesh.instanceMatrix.needsUpdate = true;
    flameMesh.instanceColor.needsUpdate = true;
  }
  const carAcc = new Float32Array(16); // 차마다 "다음 연기·불꽃까지" 쌓아 두는 값

  // 작은 조각 하나(물리 파편 풀을 같이 쓴다): 색은 (r,g,b)
  function chip(x, y, z, vx, vy, vz, size, r, g, b) {
    const i = debris.spawn(x, y, z, vx, vy, vz, size, size * rand(0.4, 0.8), size * rand(0.6, 1.1), rand(-14, 14), rand(-14, 14), rand(-14, 14));
    const k = rand(0.8, 1.1);
    debrisMesh.setColorAt(i, color.setRGB(r * k, g * k, b * k));
    debrisMesh.instanceColor.needsUpdate = true;
  }

  // n개를 (x,y,z)에서 (dx,dy,dz) 방향 중심으로 흩뿌린다. cone이 클수록 넓게 퍼진다.
  function emit(n, x, y, z, dx, dy, dz, cone, speedMin, speedMax, lifeMin, lifeMax, size0, size1, grav, drag, r, g, b, stretch) {
    for (let k = 0; k < n; k++) {
      const i = pRing.next();
      if (P.life[i] <= 0) particlesLive += 1;
      let vx = dx + rand(-cone, cone);
      let vy = dy + rand(-cone, cone);
      let vz = dz + rand(-cone, cone);
      const inv = rand(speedMin, speedMax) / (Math.hypot(vx, vy, vz) || 1);
      vx *= inv; vy *= inv; vz *= inv;
      const p = i * 3;
      P.pos[p] = x; P.pos[p + 1] = y; P.pos[p + 2] = z;
      P.vel[p] = vx; P.vel[p + 1] = vy; P.vel[p + 2] = vz;
      P.age[i] = 0;
      P.life[i] = rand(lifeMin, lifeMax);
      const sv = rand(0.75, 1.25);
      P.size0[i] = size0 * sv;
      P.size1[i] = size1 * sv;
      P.grav[i] = grav;
      P.drag[i] = drag;
      P.stretch[i] = stretch ? 1 : 0;
      const cv = rand(0.8, 1.1);
      particleMesh.setColorAt(i, color.setRGB(r * cv, g * cv, b * cv));
    }
    particleMesh.instanceColor.needsUpdate = true;
  }

  function stepParticles(dt) {
    if (particlesLive === 0) return;
    const m = particleMesh.instanceMatrix.array;
    const n = pRing.used;
    for (let i = 0; i < n; i++) {
      if (P.life[i] <= 0) continue;
      P.age[i] += dt;
      const t = P.age[i] / P.life[i];
      if (t >= 1) {
        P.life[i] = 0;
        particlesLive -= 1;
        hideInstance(m, i);
        continue;
      }
      const p = i * 3;
      const k = Math.exp(-P.drag[i] * dt);
      P.vel[p + 1] -= P.grav[i] * dt;
      P.vel[p] *= k; P.vel[p + 1] *= k; P.vel[p + 2] *= k;
      P.pos[p] += P.vel[p] * dt;
      P.pos[p + 1] += P.vel[p + 1] * dt;
      P.pos[p + 2] += P.vel[p + 2] * dt;
      if (P.pos[p + 1] < 0.02) { // 바닥에서 한 번 튀고 구른다
        P.pos[p + 1] = 0.02;
        P.vel[p + 1] = Math.abs(P.vel[p + 1]) * 0.3;
        P.vel[p] *= 0.6; P.vel[p + 2] *= 0.6;
      }
      // 크기: 처음→끝 크기로 변하다가 마지막 30%에서 줄어들며 사라진다.
      let s = P.size0[i] + (P.size1[i] - P.size0[i]) * t;
      if (t > 0.7) s *= (1 - t) / 0.3;
      if (P.stretch[i]) {
        const vx = P.vel[p], vy = P.vel[p + 1], vz = P.vel[p + 2];
        const sp = Math.hypot(vx, vy, vz) || 1;
        const ux = vx / sp, uy = vy / sp, uz = vz / sp;
        let qx = 0, qy = -uz, qz = uy, qw = 1 + ux;
        if (qw < 1e-6) { qy = 1; qz = 0; qw = 0; }
        const inv = 1 / Math.hypot(qx, qy, qz, qw);
        composeInto(m, i, P.pos[p], P.pos[p + 1], P.pos[p + 2], qx * inv, qy * inv, qz * inv, qw * inv, s * (1 + sp * 0.9), s, s);
      } else {
        composeInto(m, i, P.pos[p], P.pos[p + 1], P.pos[p + 2], 0, 0, 0, 1, s, s, s);
      }
    }
    particleMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    debris,
    get particlesLive() { return particlesLive; },
    get particlesUsed() { return pRing.used; },
    get particleCursor() { return pRing.cursor; }, // 다음에 쓸 칸(점검용)
    get decalCount() { return decalRing.used; },
    get flamesLive() { return flamesLive; },
    flameMesh,
    decalMesh,
    debrisMesh,
    particleMesh,

    // 탄이 무언가에 맞았을 때(재질별 효과). e는 발사 사건.
    // chunky = 콘크리트가 파이는 맵(3-D 거리): 조각이 떨어지고 깨진 자국이 크게 남는다.
    onHit(e, chunky = false) {
      const { x, nx, nz } = e;
      const z = e.z;
      const px = x + nx * 0.03;
      const pz = z + nz * 0.03;
      const y = e.y + (e.ny ? 0.03 : 0);
      if (e.material === 'ground') {
        // 바닥(조준경으로 내려다보고 쏜 것): 흙먼지가 위로 피어오르고 작은 자국이 남는다.
        emit(6, px, y, pz, 0, 1.4, 0, 0.7, 0.8, 2.6, 0.45, 0.9, 0.09, 0.3, -0.3, 3, 0.5, 0.48, 0.44, false);
        emit(4, px, y, pz, 0, 2.2, 0, 0.9, 2, 5, 0.25, 0.5, 0.045, 0.03, 10, 1, 0.34, 0.32, 0.3, false);
        addDecal(e, 0.1, 0.095, 0.09, 1.3);
      } else if (e.material === 'wood') {
        // 나무 조각 + 먼지 (판자 파편은 onCrateHit에서)
        emit(7, px, y, pz, nx, 0.5, nz, 0.8, 2, 5, 0.35, 0.7, 0.055, 0.04, 12, 1, 0.74, 0.54, 0.31, false);
        emit(3, px, y, pz, nx, 0.4, nz, 0.6, 0.5, 1.5, 0.4, 0.7, 0.08, 0.24, -0.5, 3, 0.55, 0.46, 0.35, false);
      } else if (e.material === 'plastic') {
        // 작은 파편 + 검은 탄흔
        emit(6, px, y, pz, nx, 0.5, nz, 0.7, 2.5, 6, 0.3, 0.6, 0.05, 0.035, 12, 0.8, 0.96, 0.47, 0.1, false);
        addDecal(e, 0.02, 0.02, 0.02);
      } else if (e.material === 'concrete') {
        // 불꽃 + 회색 먼지 + 탄흔
        emit(7, px, y, pz, nx, 0.35, nz, 0.75, 5, 11, 0.08, 0.2, 0.04, 0.025, 6, 1, 2.2, 1.7, 0.7, true);
        emit(5, px, y, pz, nx, 0.5, nz, 0.6, 0.6, 2, 0.5, 0.9, 0.09, 0.3, -0.4, 3, 0.56, 0.56, 0.57, false);
        if (chunky) {
          // 벽 조각이 떨어져 바닥에 남고, 깨진 자국이 보통 탄흔의 두 배쯤으로 남는다.
          const n = Math.random() < 0.5 ? 2 : 1;
          for (let k = 0; k < n; k++) chip(px, y, pz, nx * rand(1, 3) + rand(-1, 1), rand(0.5, 2.5), nz * rand(1, 3) + rand(-1, 1), rand(0.07, 0.15), 0.42, 0.43, 0.46);
          addDecal(e, 0.07, 0.07, 0.08, 2.1);
        } else {
          addDecal(e, 0.2, 0.2, 0.21);
        }
      } else if (e.material === 'metal') {
        // 가스통: 금속 불꽃(탄흔은 남기지 않는다 — 곧 터져 사라지므로)
        emit(8, px, y, pz, nx, 0.4, nz, 0.8, 5, 12, 0.08, 0.22, 0.04, 0.025, 6, 1, 2.4, 1.9, 0.9, true);
      } else if (e.material === 'board') {
        emit(4, px, y, pz, nx, 0.4, nz, 0.7, 1.5, 4, 0.3, 0.5, 0.04, 0.03, 10, 1, 0.92, 0.9, 0.82, false);
      }
    },

    // 상자가 맞을 때마다 판자 조각이 떨어진다.
    onCrateHit(e) {
      for (let k = 0; k < FX.debrisPerHit; k++) {
        plank(
          e.x + e.nx * 0.05, e.y, e.z + e.nz * 0.05,
          e.nx * rand(1.2, 3.2) + rand(-1.4, 1.4), rand(1.8, 4), e.nz * rand(1.2, 3.2) + rand(-1.4, 1.4),
          rand(0.2, 0.38), rand(0.06, 0.11),
        );
      }
    },

    // 내구도 0: 상자가 완전히 부서져 판자가 사방으로 흩어진다.
    onCrateBreak(e) {
      const half = config.targets.crate.size / 2;
      const h = config.targets.crate.height;
      for (let k = 0; k < FX.debrisOnBreak; k++) {
        const ox = rand(-half, half);
        const oz = rand(-half, half);
        const oy = rand(0.1, h);
        const d = Math.hypot(ox, oz) || 1;
        const out = rand(1.5, 4.5);
        // 바깥으로 터지되, 탄이 날아온 반대쪽(맞은 면의 안쪽)으로 조금 더 밀린다.
        plank(
          e.x + ox, oy, e.z + oz,
          (ox / d) * out - e.nx * rand(0.5, 2.5), rand(2.5, 6.5), (oz / d) * out - e.nz * rand(0.5, 2.5),
          rand(0.35, 0.8), rand(0.1, 0.18),
        );
      }
      emit(22, e.x, h * 0.5, e.z, 0, 0.8, 0, 1.2, 2, 6.5, 0.4, 0.9, 0.07, 0.045, 12, 1, 0.74, 0.54, 0.31, false);
      emit(12, e.x, h * 0.4, e.z, 0, 0.6, 0, 1.0, 0.8, 2.6, 0.6, 1.1, 0.14, 0.46, -0.3, 2.5, 0.55, 0.46, 0.35, false);
    },

    // 3-D: 차가 맞았을 때 — 쇳조각이 떨어진다(불꽃은 onHit의 쇠 효과가 낸다). e는 carHit 사건.
    onCarHit(e) {
      if (Math.random() < 0.6) chip(e.x + e.nx * 0.05, e.y, e.z + e.nz * 0.05, e.nx * rand(1.5, 4) + rand(-1.2, 1.2), rand(1, 3.5), e.nz * rand(1.5, 4) + rand(-1.2, 1.2), rand(0.06, 0.13), 0.2, 0.21, 0.24);
    },

    // 3-D: 방벽이 맞았을 때 — 주황 플라스틱 조각이 떨어진다. e는 barrierHit 사건.
    onBarrierHit(e) {
      chip(e.x + e.nx * 0.05, e.y, e.z + e.nz * 0.05, e.nx * rand(1.2, 3.2) + rand(-1.2, 1.2), rand(1.2, 3.5), e.nz * rand(1.2, 3.2) + rand(-1.2, 1.2), rand(0.07, 0.14), 0.95, 0.46, 0.1);
    },

    // 3-D: 방벽이 부서질 때 — 조각이 사방으로 흩어진다. e는 barrierBreak 사건, barrier는 그 방벽(크기·방향).
    onBarrierBreak(e, barrier) {
      const B = config.targets.barrier;
      const hx = (barrier.rot ? B.depth : B.width) / 2, hz = (barrier.rot ? B.width : B.depth) / 2;
      for (let k = 0; k < 14; k++) {
        const ox = rand(-hx, hx), oz = rand(-hz, hz);
        chip(e.x + ox, rand(0.1, B.height), e.z + oz, ox * 3 - e.nx * rand(0.5, 2.5) + rand(-1.5, 1.5), rand(2.5, 6), oz * 3 - e.nz * rand(0.5, 2.5) + rand(-1.5, 1.5), rand(0.14, 0.3), 0.95, 0.46, 0.1);
      }
      emit(20, e.x, B.height * 0.5, e.z, 0, 0.8, 0, 1.2, 2, 6.5, 0.4, 0.8, 0.07, 0.045, 12, 1, 0.96, 0.47, 0.1, false);
      emit(10, e.x, B.height * 0.4, e.z, 0, 0.6, 0, 1.0, 0.8, 2.6, 0.6, 1.1, 0.14, 0.46, -0.3, 2.5, 0.5, 0.42, 0.36, false);
    },

    // 3-D: 창문이 깨질 때 — 유리 조각이 쏟아진다.
    onGlass(x, y, z) {
      emit(12, x, y, z + 0.05, 0, 0.3, 1, 0.9, 1.5, 4.5, 0.4, 0.8, 0.05, 0.035, 12, 0.6, 0.75, 0.9, 1.0, false);
    },

    // 3-D: 부서진 표적(방벽)에 붙어 있던 탄흔을 치운다(허공에 뜬 자국이 남지 않게).
    clearDecalsOf(solidId) {
      for (let i = 0; i < decalRing.used; i++) {
        if (decalSolid[i] !== solidId) continue;
        decalSolid[i] = -1;
        hideInstance(decalMesh.instanceMatrix.array, i);
      }
      decalMesh.instanceMatrix.needsUpdate = true;
    },

    // 3-D: 닳은 차에서 연기가 나고(내구도 절반 아래), 불붙은 차는 불꽃이 인다. 잔해에서는 옅은 연기가 피어오른다.
    stepCars(targets, dt) {
      const D = targets.destruction;
      if (!D) return;
      const blocks = targets.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const c = blocks[i];
        if (c.kind !== 'car') continue;
        const ratio = c.hp / D.car.hp;
        const rate = c.wrecked ? 3 : c.burning ? 30 : ratio < D.car.smokeAt ? 7 : 0;
        if (rate === 0) { carAcc[i] = 0; continue; }
        carAcc[i] += rate * dt;
        // 보닛 자리(차 앞쪽)
        const fx = c.along === 'x' ? 1.2 : 0, fz = c.along === 'z' ? 1.2 : 0;
        while (carAcc[i] >= 1) {
          carAcc[i] -= 1;
          const hx = c.x + (c.wrecked ? rand(-0.8, 0.8) * (fx ? 1 : 0.4) : fx * rand(0.6, 1.2)) + rand(-0.25, 0.25);
          const hz = c.z + (c.wrecked ? rand(-0.8, 0.8) * (fz ? 1 : 0.4) : fz * rand(0.6, 1.2)) + rand(-0.25, 0.25);
          if (c.burning && Math.random() < 0.7) flame(hx, 0.85, hz, 0.6);
          else emit(1, hx, 0.95, hz, 0, 1, 0, 0.3, 0.7, 1.6, 0.9, 1.6, 0.16, c.burning ? 0.85 : 0.6, -1.2, 1.4, c.burning ? 0.1 : 0.34, c.burning ? 0.1 : 0.34, c.burning ? 0.11 : 0.36, false);
        }
      }
    },

    // 좀비가 맞았을 때(3-A): 초록빛 파편이 튄다(순한 표현). e는 zombieHit 사건.
    onFleshHit(e) {
      emit(5, e.x, e.y, e.z, e.nx, 0.4, e.nz, 0.8, 1.5, 4.5, 0.3, 0.6, 0.06, 0.04, 11, 1, 0.36, 0.62, 0.22, false);
      emit(2, e.x, e.y, e.z, e.dx, 0.3, e.dz, 0.6, 1.5, 3.5, 0.3, 0.5, 0.05, 0.035, 11, 1, 0.2, 0.36, 0.14, false);
      // 15번: 저격 부위별 — 머리는 뒤로 크게 튀고, 몸통은 뒤로 뿜고, 팔은 옆으로, 다리는 발밑에 흙먼지.
      if (e.zone === 'head') {
        emit(12, e.x, e.y, e.z, e.dx * 1.6, 0.9, e.dz * 1.6, 1.0, 2.5, 7, 0.35, 0.8, 0.07, 0.04, 11, 1, 0.34, 0.6, 0.2, false);
        emit(5, e.x, e.y, e.z, e.dx, 0.6, e.dz, 0.5, 0.5, 1.6, 0.5, 0.9, 0.12, 0.34, -0.3, 3, 0.3, 0.48, 0.2, false);
      } else if (e.zone === 'torso') {
        emit(8, e.x, e.y, e.z, e.dx * 1.4, 0.3, e.dz * 1.4, 0.7, 2, 6, 0.3, 0.6, 0.06, 0.04, 11, 1, 0.3, 0.55, 0.19, false);
      } else if (e.zone === 'arm') {
        emit(6, e.x, e.y, e.z, e.nx, 0.2, e.nz, 1.2, 2, 5, 0.3, 0.6, 0.055, 0.04, 12, 1, 0.5, 0.62, 0.36, false);
      } else if (e.zone === 'leg') {
        emit(5, e.x, 0.08, e.z, 0, 0.8, 0, 0.8, 0.6, 2, 0.4, 0.8, 0.09, 0.3, -0.3, 3, 0.5, 0.48, 0.44, false);
      }
    },

    // 좀비가 쓰러질 때: 파편이 한 번 크게 튄다.
    onZombieDie(e, y = 0) {
      const big = e.material === 'brute';
      emit(big ? 22 : 12, e.x, y + 0.9, e.z, e.dx, 0.8, e.dz, 1.1, 1.5, 5.5, 0.4, 0.8, 0.08, 0.05, 11, 1, 0.34, 0.6, 0.2, false);
      emit(big ? 8 : 4, e.x, y + 0.6, e.z, 0, 0.5, 0, 1.0, 0.6, 1.8, 0.5, 0.9, 0.15, 0.45, -0.3, 2.5, 0.28, 0.4, 0.2, false);
    },

    // 8단계: 숨어 있던 좀비가 벽에서 나온다 — 그 자리에 먼지가 인다.
    onEmerge(e, y = 0) {
      emit(7, e.x, y + 0.5, e.z, 0, 0.6, 0, 1.3, 0.5, 1.6, 0.5, 0.9, 0.2, 0.6, -0.2, 2.5, 0.62, 0.58, 0.5, false);
    },

    // 모두 치운다("다시 하기"): 파편·탄흔·입자
    reset() {
      debris.reset();
      debrisMesh.count = 0;
      decalRing.reset();
      decalMesh.count = 0;
      decalSolid.fill(-1);
      flameRing.reset();
      FL.life.fill(0);
      flamesLive = 0;
      flameMesh.count = 0;
      carAcc.fill(0);
      pRing.reset();
      P.life.fill(0);
      particlesLive = 0;
      leakAcc.fill(0);
      for (let i = 0; i < N; i++) hideInstance(particleMesh.instanceMatrix.array, i);
      particleMesh.instanceMatrix.needsUpdate = true;
    },

    // 폭발(2단계): 화염 → 연기, 불꽃, 흙먼지, 흙덩이. kind = 'grenade' | 'canister'
    // 입자는 600, 흙덩이는 물리 파편 200 상한 안에서 쓴다(넘으면 오래된 것부터 재사용).
    onExplosion(e) {
      const { x, z } = e;
      const y = Math.max(0.25, e.y);
      const car = e.material === 'car'; // 3-D: 차 폭발은 가스통보다 크고, 쇳조각이 튄다
      const big = e.material === 'canister' || car;
      // 섬광: 폭발 첫 순간에 번쩍이고 바로 사라지는 밝은 덩어리 하나
      emit(1, x, y + 0.25, z, 0, 1, 0, 0, 0, 0.1, 0.09, 0.11, big ? 2.0 : 1.7, 0.4, 0, 0, 4.2, 3.7, 2.6, false);
      // 화염: 밝게 빛나는 덩어리가 빠르게 부풀었다 사라진다(가스통은 더 붉고 크다)
      if (car) {
        emit(24, x, y, z, 0, 0.9, 0, 1.0, 2, 8, 0.32, 0.6, 0.8, 2.0, -3, 3, 3.2, 1.1, 0.25, false);
        for (let k = 0; k < 10; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = rand(3, 9);
          chip(x + Math.cos(a) * 0.6, rand(0.4, 1.2), z + Math.sin(a) * 0.6, Math.cos(a) * sp, rand(4, 9), Math.sin(a) * sp, rand(0.14, 0.32), 0.12, 0.12, 0.14);
        }
      } else if (big) emit(16, x, y, z, 0, 0.9, 0, 1.0, 1.5, 6, 0.28, 0.5, 0.6, 1.5, -3, 3, 3.2, 1.0, 0.25, false);
      else emit(13, x, y, z, 0, 0.8, 0, 1.0, 1.5, 5.5, 0.22, 0.42, 0.5, 1.2, -2, 3, 3.0, 1.7, 0.5, false);
      // 불꽃 파편
      emit(10, x, y, z, 0, 0.7, 0, 1.0, 7, 15, 0.15, 0.4, 0.06, 0.03, 9, 0.8, 2.6, 1.8, 0.7, true);
      // 검은 연기: 작게 시작해 커지면서 천천히 피어오른다(첫 순간의 화염을 가리지 않게)
      emit(11, x, y + 0.3, z, 0, 1, 0, 0.7, 0.8, 2.6, 0.9, 1.7, 0.1, 1.5, -1.6, 1.8, 0.1, 0.1, 0.11, false);
      // 흙먼지: 바닥을 따라 퍼진다
      emit(9, x, 0.2, z, 0, 0.25, 0, 1.0, 2, 5.5, 0.6, 1.1, 0.3, 0.9, -0.2, 2.5, 0.42, 0.33, 0.24, false);
      // 흙덩이(물리): 사방으로 튀어 바닥에 남는다
      for (let k = 0; k < config.explosion.clods; k++) {
        const a = Math.random() * Math.PI * 2;
        const sp = rand(2.5, 7.5);
        const size = rand(0.09, 0.2);
        const i = debris.spawn(
          x + Math.cos(a) * 0.3, 0.2, z + Math.sin(a) * 0.3,
          Math.cos(a) * sp, rand(3, 8), Math.sin(a) * sp,
          size, size * rand(0.5, 0.8), size * rand(0.7, 1.1),
          rand(-12, 12), rand(-12, 12), rand(-12, 12),
        );
        const c = rand(0.75, 1.1);
        debrisMesh.setColorAt(i, color.setRGB(0.3 * c, 0.22 * c, 0.15 * c));
      }
      debrisMesh.instanceColor.needsUpdate = true;
    },

    // 가스 누출: 총알구멍마다 옅은 가스가 구멍 바깥 방향으로 계속 뿜어져 나온다.
    // 가스통이 터지거나 다시 채워지면(leakCount=0) 멎는다.
    stepLeaks(canisters, dt) {
      const rate = config.canister.leakRate;
      for (let i = 0; i < canisters.length; i++) {
        const c = canisters[i];
        if (!c.alive || c.leakCount === 0) continue;
        for (let k = 0; k < c.leakCount; k++) {
          const slot = i * c.leaks.length + k;
          leakAcc[slot] += rate * dt;
          while (leakAcc[slot] >= 1) {
            leakAcc[slot] -= 1;
            const l = c.leaks[k];
            // 세게 뿜어져 나와 금방 느려지고, 퍼지면서 살짝 떠오른다.
            emit(1, l.x + l.nx * 0.04, l.y, l.z + l.nz * 0.04, l.nx, 0.12, l.nz, 0.2, 3.2, 5.2, 0.4, 0.7, 0.05, 0.34, -0.7, 3.2, 0.8, 0.9, 0.84, false);
          }
        }
      }
    },

    step(dt) {
      debris.step(dt);
      stepParticles(dt);
      stepFlames(dt);
    },

    frame() {
      syncBodies(debris, debrisMesh);
    },
  };
}
