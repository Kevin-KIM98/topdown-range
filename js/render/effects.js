// 사격 효과: 탄알 궤적(트레이서), 총구 화염과 순간 조명, 탄피 배출, 레이저 조준선.
// 전부 미리 만들어 둔 칸(풀)을 돌려 쓰고, 종류별로 한 번에 그린다.
import * as THREE from 'three';
import { BodyPool } from '../sim/bodies.js';
import { Ring } from '../sim/pool.js';
import { composeInto, hideInstance, mergeColored, syncBodies } from './util.js';

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createEffects(config, scene) {
  const TR = config.tracer;
  const FX = config.effects;
  const A = config.arena;
  const color = new THREE.Color();

  // ── 궤적: 한 발마다 가는 심(밝은 색) + 굵은 빛무리(주황) 두 칸을 쓴다 ──────────
  const N = FX.tracerPool;
  const tracerRing = new Ring(N);
  const tr = {
    age: new Float32Array(N).fill(-1), // -1 = 꺼짐
    len: new Float32Array(N),
    miss: new Uint8Array(N),
    o: new Float32Array(N * 3), // 출발점
    d: new Float32Array(N * 3), // 방향(단위 벡터)
    q: new Float32Array(N * 4), // 방향에 맞춘 회전
  };
  const tracerMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    N * 2,
  );
  tracerMesh.frustumCulled = false;
  tracerMesh.renderOrder = 5;
  for (let i = 0; i < N * 2; i++) {
    hideInstance(tracerMesh.instanceMatrix.array, i);
    tracerMesh.setColorAt(i, color.setRGB(0, 0, 0));
  }
  scene.add(tracerMesh);
  let tracersLive = 0;

  // oy = 화면에 보이는 총구 높이(주인공 모델은 총을 어깨 높이로 든다. 규칙의 총구 높이와 다를 수 있다)
  function spawnTracer(e, oy) {
    const dx = e.x - e.ox;
    const dy = e.y - oy;
    const dz = e.z - e.oz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.05) return;
    const i = tracerRing.next();
    if (tr.age[i] < 0) tracersLive += 1;
    tr.age[i] = 0;
    tr.len[i] = len;
    tr.miss[i] = e.hit ? 0 : 1;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    tr.o[i * 3] = e.ox; tr.o[i * 3 + 1] = oy; tr.o[i * 3 + 2] = e.oz;
    tr.d[i * 3] = ux; tr.d[i * 3 + 1] = uy; tr.d[i * 3 + 2] = uz;
    // x축(1,0,0)을 진행 방향으로 돌리는 회전
    let qx = 0, qy = -uz, qz = uy, qw = 1 + ux;
    if (qw < 1e-6) { qx = 0; qy = 1; qz = 0; qw = 0; }
    const inv = 1 / Math.hypot(qx, qy, qz, qw);
    tr.q[i * 4] = qx * inv; tr.q[i * 4 + 1] = qy * inv; tr.q[i * 4 + 2] = qz * inv; tr.q[i * 4 + 3] = qw * inv;
  }

  function stepTracers(dt) {
    if (tracersLive === 0) return;
    const m = tracerMesh.instanceMatrix.array;
    for (let i = 0; i < N; i++) {
      if (tr.age[i] < 0) continue;
      tr.age[i] += dt;
      const age = tr.age[i];
      const len = tr.len[i];
      const p = Math.min(1, age / TR.travelTime); // 0→1: 총구에서 명중점까지
      const head = p * len;
      const tail = Math.max(0, head - TR.streakLength); // 도착한 뒤에는 끝부분이 남아 0.1초 동안 흐려진다
      let bright = age <= TR.travelTime ? 1 : 1 - (age - TR.travelTime) / TR.fadeTime;
      // 사거리 밖으로 나가는 탄은 끝으로 갈수록 흐려지며 사라진다.
      if (tr.miss[i]) bright *= 1 - smooth(TR.missFadeStart, 1, p);
      const seg = head - tail;
      if (bright <= 0.01 || seg <= 0.01) {
        hideInstance(m, i * 2);
        hideInstance(m, i * 2 + 1);
        if (age > TR.travelTime) { tr.age[i] = -1; tracersLive -= 1; }
        continue;
      }
      const mid = (head + tail) / 2;
      const o = i * 3, q = i * 4;
      const cx = tr.o[o] + tr.d[o] * mid;
      const cy = tr.o[o + 1] + tr.d[o + 1] * mid;
      const cz = tr.o[o + 2] + tr.d[o + 2] * mid;
      composeInto(m, i * 2, cx, cy, cz, tr.q[q], tr.q[q + 1], tr.q[q + 2], tr.q[q + 3], seg, TR.width * 0.5, TR.width * 0.5);
      composeInto(m, i * 2 + 1, cx, cy, cz, tr.q[q], tr.q[q + 1], tr.q[q + 2], tr.q[q + 3], seg, TR.width * 2.2, TR.width * 2.2);
      tracerMesh.setColorAt(i * 2, color.setRGB(1.0 * bright, 0.93 * bright, 0.7 * bright));
      tracerMesh.setColorAt(i * 2 + 1, color.setRGB(0.55 * bright, 0.27 * bright, 0.05 * bright));
    }
    tracerMesh.instanceMatrix.needsUpdate = true;
    tracerMesh.instanceColor.needsUpdate = true;
  }

  // ── 총구 화염 + 순간 조명 ─────────────────────────────────────────
  const rotZ = (a) => new THREE.Matrix4().makeRotationZ(a);
  const flashGeo = mergeColored([
    // 앞으로 뻗는 불꽃(뾰족한 쪽이 +x)
    { geometry: new THREE.ConeGeometry(0.085, 0.5, 6), color: 0xffa23a, matrix: new THREE.Matrix4().makeTranslation(0.25, 0, 0).multiply(rotZ(-Math.PI / 2)) },
    // 옆으로 퍼지는 별 모양(위에서 보이도록 눕힌 판 두 장)
    { geometry: new THREE.PlaneGeometry(0.46, 0.09), color: 0xfff0b0, matrix: new THREE.Matrix4().makeTranslation(0.06, 0, 0).multiply(new THREE.Matrix4().makeRotationY(0.9)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)) },
    { geometry: new THREE.PlaneGeometry(0.46, 0.09), color: 0xfff0b0, matrix: new THREE.Matrix4().makeTranslation(0.06, 0, 0).multiply(new THREE.Matrix4().makeRotationY(-0.9)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)) },
  ]);
  const flash = new THREE.Mesh(
    flashGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide, toneMapped: false }),
  );
  flash.visible = false;
  flash.renderOrder = 6;
  scene.add(flash);
  const flashLight = new THREE.PointLight(0xffb060, 0, 7, 2);
  scene.add(flashLight);
  let flashLeft = 0;
  let flashPower = 1; // 무기별 총구 화염 크기(산탄총은 크게)

  // ── 탄피: 옆으로 튀어 바닥에 굴러 남는다(상한을 넘으면 오래된 것부터 재사용) ──
  const casings = new BodyPool(config.limits.casings, {
    ...config.physics,
    bounds: { minX: -A.halfWidth + 0.05, maxX: A.halfWidth - 0.05, minZ: A.back + 0.05, maxZ: A.front - 0.05 },
  });
  const casingMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1, 8).rotateZ(Math.PI / 2), // 길이 방향이 x
    new THREE.MeshStandardMaterial({ color: 0xe2ad45, metalness: 0.35, roughness: 0.38, emissive: 0x3d2b08 }),
    casings.capacity,
  );
  casingMesh.count = 0;
  casingMesh.frustumCulled = false;
  scene.add(casingMesh);

  function ejectCasing(e, oy, aimX, aimZ, big) {
    // 조준 방향의 오른쪽 = (-aimZ, aimX)
    const rx = -aimZ, rz = aimX;
    const side = 1.3 + Math.random() * 1.9;
    const back = Math.random() * 1.1 - 0.3;
    const px = e.ox - aimX * 0.3 + rx * 0.06;
    const pz = e.oz - aimZ * 0.3 + rz * 0.06;
    casings.spawn(
      px, oy + 0.04, pz,
      rx * side - aimX * back, 2.2 + Math.random() * 1.1, rz * side - aimZ * back,
      big ? 0.16 : 0.11, big ? 0.06 : 0.04, big ? 0.06 : 0.04, // 산탄총 탄피는 굵다
      (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30,
    );
  }

  // ── 레이저 조준선: 총구에서 조준 방향으로 붉은 선 + 닿은 곳의 점 ─────────────
  const laser = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0), // 한쪽 끝이 원점
    new THREE.MeshBasicMaterial({ color: 0xff2a1e, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.75, toneMapped: false }),
  );
  laser.renderOrder = 4;
  const laserDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff5540, toneMapped: false }),
  );
  scene.add(laser, laserDot);

  let recoil = 0; // 총이 뒤로 밀린 거리(m)
  let muzzleY = config.player.muzzleHeight; // 화면에 보이는 총구 높이(사수 모델이 알려 준다)

  return {
    casings,
    casingMesh,
    tracerMesh,
    get flashVisible() { return flash.visible; },
    get laserVisible() { return laser.visible; },
    get flashScale() { return flash.scale.y; },
    get recoil() { return recoil; },
    get tracersLive() { return tracersLive; },
    get muzzleY() { return muzzleY; },
    // 화면에 보이는 총구 높이를 맞춘다(궤적·총구 화염·탄피·레이저가 여기서 나온다). 판정에는 영향이 없다.
    setMuzzleY(y) { muzzleY = y; },

    // 발사 사건 하나를 효과로 바꾼다. aimX/aimZ는 사수가 보는 방향, stats는 쏜 무기의 수치.
    // 산탄총은 알마다 사건이 오는데, 궤적은 알마다 그리고 총구 화염·탄피·반동은 첫 알에만 낸다.
    onShot(e, aimX, aimZ, settings, stats) {
      // 코앞의 표적(궤적 길이 0)이 아니면 보이는 총구 높이에서 시작한다.
      const oy = e.oy === config.player.muzzleHeight ? muzzleY : e.oy;
      if (settings.tracer) spawnTracer(e, oy);
      if (e.pellet > 0) return;
      flashPower = (stats && stats.flash) || 1;
      const big = stats && stats.pellets > 1;
      flashLeft = FX.muzzleFlashTime * (big ? 1.6 : 1);
      flash.position.set(e.ox, oy, e.oz);
      // 위에서 내려다보므로 별 모양을 항상 눕혀 둔다. 매번 방향·크기를 조금씩 바꿔 깜빡임을 준다.
      flash.rotation.set(0, -Math.atan2(aimZ, aimX) + (Math.random() - 0.5) * 0.3, 0);
      const s = (0.8 + Math.random() * 0.5) * flashPower;
      flash.scale.set(s * (0.9 + Math.random() * 0.4), s, Math.random() < 0.5 ? s : -s);
      flashLight.position.set(e.ox + aimX * 0.25, oy + 0.25, e.oz + aimZ * 0.25);
      ejectCasing(e, oy, aimX, aimZ, big);
      recoil = FX.recoilKick * Math.min(2.2, (stats && stats.shake) || 1);
    },

    // 모두 치운다("다시 하기"): 탄피·궤적
    reset() {
      casings.reset();
      casingMesh.count = 0;
      for (let i = 0; i < N; i++) {
        tr.age[i] = -1;
        hideInstance(tracerMesh.instanceMatrix.array, i * 2);
        hideInstance(tracerMesh.instanceMatrix.array, i * 2 + 1);
      }
      tracersLive = 0;
      tracerMesh.instanceMatrix.needsUpdate = true;
    },

    // 고정 타임스텝마다 호출
    step(dt) {
      stepTracers(dt);
      casings.step(dt);
      if (flashLeft > 0) flashLeft -= dt;
      recoil *= Math.exp(-22 * dt);
    },

    // 화면을 그리기 직전에 호출. (mx,mz)=총구 위치, dist=조준선 길이, hit=표적에 닿았는가,
    // laserOn=지금 든 무기에 레이저 조준기가 달려 있는가(3-B: 달린 무기에서만 조준선이 보인다)
    frame(mx, mz, aimX, aimZ, dist, hit, settings, laserOn = true) {
      flash.visible = flashLeft > 0;
      flashLight.intensity = flashLeft > 0 ? FX.muzzleLightIntensity * flashPower * Math.min(1, flashLeft / FX.muzzleFlashTime) : 0;
      syncBodies(casings, casingMesh);

      const show = settings.laser && laserOn && dist > 0.02;
      laser.visible = show;
      laserDot.visible = show && hit;
      if (show) {
        const y = muzzleY + 0.03;
        laser.position.set(mx, y, mz);
        laser.rotation.y = -Math.atan2(aimZ, aimX);
        laser.scale.set(dist, 0.022, 0.022);
        laserDot.position.set(mx + aimX * dist, y, mz + aimZ * dist);
      }
    },
  };
}
