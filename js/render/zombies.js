// 좀비 그리기(3-A): 종류별 InstancedMesh 하나씩(걷는·뛰는·덩치), 쓰러진 자리의 얼룩, 벽의 출입구.
// 임시 모델(캡슐 몸통 + 머리 + 앞으로 뻗은 팔)이고, 걷는 흔들림·때리기·쓰러짐은 인스턴스 변형으로 표현한다.
import * as THREE from 'three';
import { Ring } from '../sim/pool.js';
import { composeInto, hideInstance, mergeColored, canvasTexture, barMatrix } from './util.js';

// 몸집(k)에 맞춘 좀비 도형. 모델은 +x 방향을 본다.
function zombieGeometry(k, shirt, skin) {
  const up = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  return mergeColored([
    { geometry: new THREE.CapsuleGeometry(0.25 * k, 0.6 * k, 4, 12), color: shirt, matrix: up(0, 0.6 * k, 0) },
    { geometry: new THREE.SphereGeometry(0.17 * k, 12, 9), color: skin, matrix: up(0.03 * k, 1.3 * k, 0) },
    // 앞으로 뻗은 두 팔
    { geometry: new THREE.BoxGeometry(1, 1, 1), color: skin, matrix: barMatrix(0.05 * k, 1.0 * k, 0.26 * k, 0.55 * k, 0.95 * k, 0.2 * k, 0.1 * k, 0.1 * k) },
    { geometry: new THREE.BoxGeometry(1, 1, 1), color: skin, matrix: barMatrix(0.05 * k, 1.0 * k, -0.26 * k, 0.55 * k, 0.95 * k, -0.2 * k, 0.1 * k, 0.1 * k) },
  ]);
}

function stainTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // 가운데 큰 얼룩 + 주변에 튄 방울(색은 인스턴스 색으로 입힌다)
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2;
      const r = rnd() * rnd() * w * 0.42;
      const size = i < 6 ? 14 + rnd() * 16 : 3 + rnd() * 8;
      ctx.fillStyle = `rgba(255,255,255,${0.55 + rnd() * 0.4})`;
      ctx.beginPath();
      ctx.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, size, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

export function createZombiesView(config, scene, world) {
  const Z = config.zombie;
  const L = config.limits;
  const A = config.arena;
  const color = new THREE.Color();
  const zs = world.zombies;

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  // 종류별 모양: 몸집과 옷 색이 다르다. 살갗은 초록빛(순한 표현).
  const KINDS = {
    walker: { k: 1.0, shirt: 0x50657a, skin: 0x86a26c },
    runner: { k: 0.88, shirt: 0x8d4f3c, skin: 0x93ad70 },
    brute: { k: 1.55, shirt: 0x4b3d60, skin: 0x7a9666 },
  };
  const meshes = {};
  const used = {};
  for (const type of Object.keys(KINDS)) {
    const K = KINDS[type];
    const mesh = new THREE.InstancedMesh(zombieGeometry(K.k, K.shirt, K.skin), material, L.zombies);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.count = 0;
    mesh.setColorAt(0, color.setRGB(1, 1, 1));
    scene.add(mesh);
    meshes[type] = mesh;
    used[type] = 0;
  }

  // ── 쓰러진 자리의 얼룩(최대 60, 오래된 것부터 덮어쓴다) ──────────────
  const stainRing = new Ring(L.stains);
  const stainMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: stainTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    L.stains,
  );
  stainMesh.count = 0;
  stainMesh.frustumCulled = false;
  stainMesh.receiveShadow = true;
  stainMesh.renderOrder = 2;
  stainMesh.setColorAt(0, color.setRGB(0.2, 0.34, 0.14));
  scene.add(stainMesh);

  // ── 출입구: 표적 너머 벽에 난 어두운 문 3개 + 문 위의 등(웨이브 중에는 붉게 켜진다) ──
  const doors = config.waves.doors;
  const doorMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.5, 1.85, 0.08).translate(0, 0.925, 0),
    new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.9 }),
    doors.length,
  );
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x3a3f46, toneMapped: false });
  const lampMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 0.14), lampMaterial, doors.length);
  // 문은 그 문이 달린 벽(side: back·front·left·right, 기본은 표적 너머 벽)의 안쪽 면에 붙인다.
  // 카메라 쪽 벽(front)은 낮아서 문도 낮게 그린다.
  const onWall = (d, out) => {
    const side = d.side || 'back';
    if (side === 'back') return { x: d.x, z: A.back + out, turn: false, low: false };
    if (side === 'front') return { x: d.x, z: A.front - out, turn: false, low: true };
    if (side === 'left') return { x: -A.halfWidth + out, z: d.z, turn: true, low: false };
    return { x: A.halfWidth - out, z: d.z, turn: true, low: false };
  };
  doors.forEach((d, i) => {
    const a = onWall(d, 0.03);
    const b = onWall(d, 0.06);
    const qy = a.turn ? Math.SQRT1_2 : 0, qw = a.turn ? Math.SQRT1_2 : 1;
    const lowScale = (A.frontWallHeight - 0.08) / 1.85;
    composeInto(doorMesh.instanceMatrix.array, i, a.x, 0, a.z, 0, qy, 0, qw, 1, a.low ? lowScale : 1, 1);
    composeInto(lampMesh.instanceMatrix.array, i, b.x, a.low ? A.frontWallHeight + 0.07 : 1.95, b.z, 0, qy, 0, qw, 1, 1, 1);
  });
  doorMesh.frustumCulled = false;
  lampMesh.frustumCulled = false;
  scene.add(doorMesh, lampMesh);
  let lampOn = null;

  // 회전을 합친다: 몸을 돌리고(yaw) → 앞뒤로 기울이고(lean) → 좌우로 흔든다(sway)
  const q = { x: 0, y: 0, z: 0, w: 1 };
  function pose(yaw, lean, sway) {
    // yaw: y축, lean: z축(음수가 앞으로 숙임), sway: x축
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
    const cl = Math.cos(lean / 2), sl = Math.sin(lean / 2);
    const cs = Math.cos(sway / 2), ss = Math.sin(sway / 2);
    // (y축 회전) × (z축 회전)
    const ax = sy * sl, ay = sy * cl, az = cy * sl, aw = cy * cl;
    // × (x축 회전)
    q.x = aw * ss + ax * cs;
    q.y = ay * cs + az * ss;
    q.z = az * cs - ay * ss;
    q.w = aw * cs - ax * ss;
  }

  return {
    meshes,
    stainMesh,
    lampMesh,
    get stains() { return stainRing.used; },
    get drawn() { return used.walker + used.runner + used.brute; },
    get lampOn() { return lampOn === true; },

    // 쓰러진 자리에 얼룩을 남긴다.
    addStain(x, z, type) {
      const i = stainRing.next();
      const size = Z.stainSize * (type === 'brute' ? 1.6 : 1) * (0.85 + Math.random() * 0.4);
      const yaw = Math.random() * Math.PI * 2;
      composeInto(stainMesh.instanceMatrix.array, i, x, 0.016 + i * 0.0003, z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), size, 1, size);
      const c = 0.8 + Math.random() * 0.4;
      stainMesh.setColorAt(i, color.setRGB(0.2 * c, 0.34 * c, 0.14 * c));
      stainMesh.count = stainRing.used;
      stainMesh.instanceMatrix.needsUpdate = true;
      stainMesh.instanceColor.needsUpdate = true;
    },

    reset() {
      stainRing.reset();
      stainMesh.count = 0;
    },

    // 화면을 그리기 직전에. alpha = 스텝 사이 보간 비율(0~1)
    frame(alpha) {
      // 문 위의 등: 웨이브 중에만 붉게
      const on = world.game.mode === 'wave';
      if (on !== lampOn) {
        lampOn = on;
        lampMaterial.color.setHex(on ? 0xff3b2e : 0x3a3f46);
      }

      used.walker = 0; used.runner = 0; used.brute = 0;
      const now = world.time;
      const list = zs.list;
      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (!z.live) continue;
        const mesh = meshes[z.type];
        const slot = used[z.type]++;
        const x = z.prevX + (z.x - z.prevX) * alpha;
        const zz = z.prevZ + (z.z - z.prevZ) * alpha;
        let lean = 0, sway = 0, y = 0, scaleY = 1;
        if (z.dying) {
          // 뒤로 넘어간 뒤, 사라지기 직전에 바닥으로 가라앉는다.
          const fall = Math.min(1, z.deadFor / Z.fallTime);
          lean = (1 - (1 - fall) * (1 - fall)) * 1.45;
          const left = Z.fallTime + Z.corpseTime - z.deadFor;
          if (left < 0.5) scaleY = Math.max(0.02, left / 0.5);
        } else {
          // 걷는 흔들림: 걸음마다 좌우로 기우뚱, 살짝 앞으로 숙인 자세
          const phase = (x * 1.9 + zz * 2.3 + i) * 2.2;
          sway = Math.sin(phase) * (z.type === 'runner' ? 0.16 : 0.1);
          y = Math.abs(Math.sin(phase)) * 0.04;
          lean = z.type === 'runner' ? -0.3 : -0.1;
          if (z.windup >= 0) {
            lean = 0.3 * (1 - z.windup / Z.attackWindup); // 때리기 전: 뒤로 젖힌다
          } else {
            const T = Z.types[z.type];
            const since = now - (z.nextAttackAt - T.attackInterval + Z.attackWindup); // 때린 뒤 지난 시간
            if (since >= 0 && since < 0.18) lean = -0.55 * (1 - since / 0.18); // 때리는 순간: 앞으로 덮친다
          }
          if (z.stagger > 0) lean = 0.25; // 맞고 멈칫
        }
        pose(-z.facing, lean, sway);
        composeInto(mesh.instanceMatrix.array, slot, x, y, zz, q.x, q.y, q.z, q.w, 1, scaleY, 1);
        // 맞은 직후에는 잠깐 밝게 번쩍인다.
        const flash = now - z.hitAt < 0.07 && !z.dying;
        mesh.setColorAt(slot, flash ? color.setRGB(2.4, 2.4, 2.4) : color.setRGB(1, 1, 1));
      }
      for (const type of Object.keys(meshes)) {
        const mesh = meshes[type];
        mesh.count = used[type];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
