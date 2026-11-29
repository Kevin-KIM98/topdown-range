// 폭발 쪽 화면(2단계): 날아가는 수류탄, 포물선 미리보기, 폭발 조명·충격파 고리, 흙 크레이터.
// 화염·연기·흙덩이 같은 입자는 impacts.js가 맡는다. 전부 풀을 돌려 쓰고 종류별로 한 번에 그린다.
import * as THREE from 'three';
import { planThrow, trajectoryPoint } from '../sim/grenades.js';
import { Ring } from '../sim/pool.js';
import { composeInto, hideInstance, canvasTexture } from './util.js';

function craterTexture() {
  return canvasTexture(256, 256, (ctx, w, h) => {
    const cx = w / 2, cy = h / 2;
    let seed = 31;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // 바깥: 그을음이 옅게 퍼진다
    let g = ctx.createRadialGradient(cx, cy, w * 0.2, cx, cy, w * 0.5);
    g.addColorStop(0, 'rgba(22,18,14,0.75)');
    g.addColorStop(0.7, 'rgba(22,18,14,0.35)');
    g.addColorStop(1, 'rgba(22,18,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 가장자리: 밀려 올라온 흙(울퉁불퉁한 덩어리들)
    for (let i = 0; i < 140; i++) {
      const a = rnd() * Math.PI * 2;
      const r = w * (0.25 + rnd() * 0.13);
      const v = 70 + Math.floor(rnd() * 50);
      ctx.fillStyle = `rgba(${v + 28},${v + 4},${v - 24},${0.55 + rnd() * 0.4})`;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 4 + rnd() * 11, 0, Math.PI * 2);
      ctx.fill();
    }
    // 가운데: 파인 자리(어두운 흙)
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.3);
    g.addColorStop(0, 'rgba(14,11,9,0.97)');
    g.addColorStop(0.55, 'rgba(38,29,21,0.95)');
    g.addColorStop(0.9, 'rgba(70,53,37,0.9)');
    g.addColorStop(1, 'rgba(84,64,44,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // 사방으로 튄 흙 자국
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const r0 = w * 0.3, r1 = w * (0.38 + rnd() * 0.11);
      ctx.strokeStyle = `rgba(60,46,32,${0.25 + rnd() * 0.35})`;
      ctx.lineWidth = 2 + rnd() * 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
  });
}

export function createExplosionsView(config, scene, world) {
  const X = config.explosion;
  const G = config.grenade;
  const L = config.limits;
  const color = new THREE.Color();

  // ── 폭발 순간 조명(1개를 돌려 쓴다) ─────────────────────────────
  const light = new THREE.PointLight(0xffa64a, 0, 14, 2);
  scene.add(light);
  let lightLeft = 0;

  // ── 충격파 고리 ───────────────────────────────────────────────
  const ringAlloc = new Ring(X.ringPool);
  const rings = {
    age: new Float32Array(X.ringPool).fill(-1),
    x: new Float32Array(X.ringPool),
    z: new Float32Array(X.ringPool),
    r: new Float32Array(X.ringPool),
  };
  let ringsLive = 0;
  const ringMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, side: THREE.DoubleSide }),
    X.ringPool,
  );
  ringMesh.frustumCulled = false;
  ringMesh.renderOrder = 3;
  for (let i = 0; i < X.ringPool; i++) {
    hideInstance(ringMesh.instanceMatrix.array, i);
    ringMesh.setColorAt(i, color.setRGB(0, 0, 0));
  }
  scene.add(ringMesh);

  // ── 흙 크레이터(최대 12개, 오래된 것부터 덮어쓴다 — 칸 번호는 규칙 쪽이 정해 준다) ──
  const craterMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: craterTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    L.craters,
  );
  craterMesh.frustumCulled = false;
  craterMesh.receiveShadow = true;
  craterMesh.renderOrder = 1;
  for (let i = 0; i < L.craters; i++) hideInstance(craterMesh.instanceMatrix.array, i);
  scene.add(craterMesh);
  let cratersShown = 0;

  // ── 날아가는 수류탄 ────────────────────────────────────────────
  const grenadeMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 12, 8),
    new THREE.MeshLambertMaterial(),
    L.grenades,
  );
  grenadeMesh.frustumCulled = false;
  grenadeMesh.castShadow = true;
  for (let i = 0; i < L.grenades; i++) {
    hideInstance(grenadeMesh.instanceMatrix.array, i);
    grenadeMesh.setColorAt(i, color.setRGB(0.5, 0.62, 0.34));
  }
  scene.add(grenadeMesh);

  // ── 포물선 미리보기: 점선 + 착지 지점의 폭발 반경 원 ─────────────
  const DOTS = 18;
  const dotMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.05, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
    DOTS,
  );
  dotMesh.frustumCulled = false;
  dotMesh.renderOrder = 7;
  dotMesh.visible = false;
  const blastRing = new THREE.Mesh(
    new THREE.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  );
  blastRing.renderOrder = 7;
  blastRing.visible = false;
  const landDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.16, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }),
  );
  landDot.renderOrder = 7;
  landDot.visible = false;
  scene.add(dotMesh, blastRing, landDot);
  const plan = {};
  const pt = { x: 0, y: 0, z: 0 };
  const preview = { visible: false, x: 0, z: 0 };

  return {
    ringMesh,
    craterMesh,
    grenadeMesh,
    dotMesh,
    blastRing,
    preview,
    get ringsLive() { return ringsLive; },
    get cratersShown() { return cratersShown; },
    get lightOn() { return lightLeft > 0; },

    // 폭발 사건 하나: 조명, 충격파 고리, 크레이터
    onExplosion(e) {
      lightLeft = X.lightTime;
      light.position.set(e.x, Math.max(0.8, e.y + 0.6), e.z);
      light.color.setHex(e.material === 'canister' ? 0xff7a3a : 0xffb060);

      const i = ringAlloc.next();
      if (rings.age[i] < 0) ringsLive += 1;
      rings.age[i] = 0;
      rings.x[i] = e.x; rings.z[i] = e.z; rings.r[i] = e.radius;

      // 크레이터: 규칙 쪽이 정한 칸(e.index)에 그린다 → 12개를 넘으면 가장 오래된 것이 바뀐다.
      const c = world.craters.list[e.index];
      const size = c.r * 2 * 1.45; // 그림에 그을음 번짐까지 들어 있어 실제 지름보다 크게
      const yaw = Math.random() * Math.PI * 2;
      composeInto(craterMesh.instanceMatrix.array, e.index, c.x, 0.012 + e.index * 0.0007, c.z,
        0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), size, 1, size);
      craterMesh.instanceMatrix.needsUpdate = true;
      cratersShown = world.craters.ring.used;
    },

    // 모두 치운다("다시 하기"): 크레이터·충격파
    reset() {
      for (let i = 0; i < L.craters; i++) hideInstance(craterMesh.instanceMatrix.array, i);
      craterMesh.instanceMatrix.needsUpdate = true;
      cratersShown = 0;
      for (let i = 0; i < X.ringPool; i++) { rings.age[i] = -1; hideInstance(ringMesh.instanceMatrix.array, i); }
      ringsLive = 0;
      ringMesh.instanceMatrix.needsUpdate = true;
    },

    // 고정 타임스텝마다
    step(dt) {
      if (lightLeft > 0) lightLeft -= dt;
      if (ringsLive > 0) {
        const m = ringMesh.instanceMatrix.array;
        for (let i = 0; i < X.ringPool; i++) {
          if (rings.age[i] < 0) continue;
          rings.age[i] += dt;
          const t = rings.age[i] / X.ringTime;
          if (t >= 1) {
            rings.age[i] = -1;
            ringsLive -= 1;
            hideInstance(m, i);
            continue;
          }
          const ease = 1 - (1 - t) * (1 - t); // 처음에 빠르게 퍼진다
          const r = rings.r[i] * (0.15 + 0.85 * ease);
          composeInto(m, i, rings.x[i], 0.06, rings.z[i], 0, 0, 0, 1, r, 1, r);
          const b = (1 - t) * (1 - t);
          ringMesh.setColorAt(i, color.setRGB(1.0 * b, 0.72 * b, 0.4 * b));
        }
        ringMesh.instanceMatrix.needsUpdate = true;
        ringMesh.instanceColor.needsUpdate = true;
      }
    },

    // 화면을 그리기 직전에. aiming=수류탄 조준 중, (tx,tz)=목표, (px,pz)=사수 위치
    frame(aiming, tx, tz, px, pz, aim) {
      light.intensity = lightLeft > 0 ? X.lightIntensity * (lightLeft / X.lightTime) : 0;

      // 날아가는 수류탄: 규칙 쪽 상태를 그대로 그린다. 터질 때가 가까울수록 빨갛게 빨리 깜빡인다.
      const gm = grenadeMesh.instanceMatrix.array;
      const list = world.grenades.active;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (!s.live) { hideInstance(gm, i); continue; }
        composeInto(gm, i, s.x, s.y + 0.03, s.z, 0, 0, 0, 1, 1, 1, 1);
        const left = Math.max(0, s.explodeAt - world.time);
        const done = 1 - left / G.fuse;
        const blink = Math.sin(done * done * 60) > 0 ? 1 : 0;
        grenadeMesh.setColorAt(i, blink ? color.setRGB(2.4, 0.4, 0.2) : color.setRGB(0.5, 0.62, 0.34));
      }
      grenadeMesh.instanceMatrix.needsUpdate = true;
      grenadeMesh.instanceColor.needsUpdate = true;

      // 미리보기: 던질 수 있을 때만 보인다.
      const show = aiming && world.grenades.count > 0;
      preview.visible = show;
      dotMesh.visible = show;
      blastRing.visible = show;
      landDot.visible = show;
      if (show) {
        planThrow(config, px, pz, tx, tz, aim, plan);
        preview.x = plan.tx; preview.z = plan.tz;
        const dm = dotMesh.instanceMatrix.array;
        for (let k = 0; k < DOTS; k++) {
          trajectoryPoint(config, plan, ((k + 1) / DOTS) * plan.steps, pt);
          composeInto(dm, k, pt.x, Math.max(0.05, pt.y), pt.z, 0, 0, 0, 1, 1, 1, 1);
        }
        dotMesh.instanceMatrix.needsUpdate = true;
        blastRing.position.set(plan.tx, 0.04, plan.tz);
        blastRing.scale.set(G.radius, 1, G.radius);
        landDot.position.set(plan.tx, 0.045, plan.tz);
      }
    },
  };
}
