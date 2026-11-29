// 사수 임시 모델: 캡슐 몸통 + 머리 + 두 팔 + 총. 나중에 에셋으로 교체한다.
// 3-B: 총은 무기마다 모양이 다르고(기관단총·돌격소총·산탄총), 단 부착물이 작은 도형으로 붙는다.
// 그리기 호출: 몸통 1 + 팔 1 + 총 1 + 부착물 0~2.
import * as THREE from 'three';
import { mergeColored, barMatrix } from './util.js';

const DARK = 0x1d2025;
const STEEL = 0x2a2e35;
const WOOD = 0x6b4a2a;

export function createShooter(config) {
  const P = config.player;
  const WS = config.weapons;
  const m4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const box = (w, h, d, color, x, y, z) => ({ geometry: new THREE.BoxGeometry(w, h, d), color, matrix: m4(x, y, z) });
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });

  // 모델은 +x 방향을 본다.
  const body = new THREE.Mesh(
    mergeColored([
      { geometry: new THREE.CapsuleGeometry(0.29, 0.72, 4, 14), color: 0x5d6a48, matrix: m4(0, 0.65, 0) },
      { geometry: new THREE.SphereGeometry(0.17, 14, 10), color: 0x2c3628, matrix: m4(0.02, 1.42, 0) },
      { geometry: new THREE.BoxGeometry(0.2, 0.42, 0.4), color: 0x3c4532, matrix: m4(-0.27, 0.86, 0) }, // 배낭
    ]),
    material,
  );
  body.castShadow = true;

  const gy = P.muzzleHeight;
  const tip = P.muzzleForward; // 총구 위치는 무기가 달라도 같다(탄도 규칙과 맞춘다)
  const arms = new THREE.Mesh(
    mergeColored([
      // 팔(어깨 → 총 손잡이)
      { geometry: new THREE.BoxGeometry(1, 1, 1), color: 0x6c7953, matrix: barMatrix(0.02, 1.05, 0.27, 0.36, gy + 0.02, 0.05, 0.1, 0.1) },
      { geometry: new THREE.BoxGeometry(1, 1, 1), color: 0x6c7953, matrix: barMatrix(0.02, 1.05, -0.27, 0.22, gy + 0.02, -0.05, 0.1, 0.1) },
    ]),
    material,
  );
  arms.castShadow = true;

  // 무기별 총 모양과 부착물 모양. 위에서 내려다보므로 부착물은 옆으로 조금 튀어나오게 해서 눈에 띄게 한다.
  const laserBox = (x) => [
    box(0.1, 0.045, 0.04, 0x14161a, x, gy + 0.02, 0.06),
    box(0.025, 0.035, 0.03, 0xff3a26, x + 0.06, gy + 0.02, 0.06),
  ];
  const SHAPES = {
    smg: {
      base: [
        box(0.3, 0.1, 0.07, DARK, tip - 0.27, gy, 0), // 몸통
        box(0.14, 0.045, 0.045, STEEL, tip - 0.07, gy + 0.01, 0), // 총열
        box(0.06, 0.16, 0.05, 0x15171b, tip - 0.27, gy - 0.11, 0), // 탄창
        box(0.16, 0.07, 0.05, DARK, tip - 0.5, gy + 0.02, 0), // 개머리판
      ],
      mag: [box(0.08, 0.27, 0.1, 0x3d4652, tip - 0.27, gy - 0.15, 0)],
      grip: [box(0.045, 0.13, 0.11, 0x8a6a40, tip - 0.15, gy - 0.08, 0)],
      barrel: [box(0.2, 0.062, 0.062, 0x59626d, tip - 0.04, gy + 0.01, 0)],
      laser: laserBox(tip - 0.22),
    },
    rifle: {
      base: [
        box(0.42, 0.1, 0.07, DARK, tip - 0.4, gy, 0), // 몸통
        box(0.22, 0.078, 0.066, 0x33402f, tip - 0.2, gy, 0), // 총열 덮개
        box(0.12, 0.04, 0.04, STEEL, tip - 0.06, gy + 0.01, 0), // 총열
        box(0.07, 0.18, 0.05, 0x15171b, tip - 0.36, gy - 0.12, 0), // 탄창
        box(0.2, 0.085, 0.055, 0x33402f, tip - 0.68, gy + 0.01, 0), // 개머리판
      ],
      mag: [box(0.09, 0.29, 0.1, 0x3d4652, tip - 0.36, gy - 0.16, 0)],
      grip: [box(0.045, 0.13, 0.11, 0x8a6a40, tip - 0.2, gy - 0.09, 0)],
      barrel: [box(0.24, 0.058, 0.058, 0x59626d, tip - 0.04, gy + 0.01, 0)],
      laser: laserBox(tip - 0.3),
    },
    shotgun: {
      base: [
        box(0.46, 0.062, 0.062, 0x26292e, tip - 0.23, gy + 0.01, 0), // 굵은 총열
        box(0.17, 0.07, 0.09, WOOD, tip - 0.22, gy - 0.035, 0), // 펌프 손잡이
        box(0.2, 0.1, 0.078, DARK, tip - 0.52, gy, 0), // 몸통
        box(0.2, 0.085, 0.06, WOOD, tip - 0.71, gy, 0), // 개머리판
      ],
      mag: [box(0.4, 0.045, 0.045, 0x3d4652, tip - 0.2, gy - 0.02, -0.058)], // 총열 옆의 긴 탄 통
      grip: [box(0.045, 0.13, 0.12, 0x8a6a40, tip - 0.36, gy - 0.08, 0)],
      barrel: [box(0.22, 0.075, 0.075, 0x59626d, tip - 0.03, gy + 0.01, 0)],
      laser: laserBox(tip - 0.34),
    },
  };

  const guns = new THREE.Group(); // 총과 부착물(반동·교체 동작으로 함께 움직인다)
  const parts = {}; // parts[무기] = { base, mag, grip, barrel, laser } (Mesh)
  for (const id of WS.order) {
    parts[id] = {};
    for (const key of ['base', ...WS.wheel]) {
      const mesh = new THREE.Mesh(mergeColored(SHAPES[id][key]), material);
      mesh.castShadow = true;
      mesh.visible = false;
      guns.add(mesh);
      parts[id][key] = mesh;
    }
  }

  const group = new THREE.Group();
  group.add(body, arms, guns);

  let shownId = '';
  let shownBits = -1;

  return {
    group,
    parts,
    // kick: 반동으로 총이 뒤로 밀린 거리(m), weapon: 지금 든 무기, swap: 교체 진행(1 → 0, 0이면 교체 중 아님)
    update(x, z, aim, kick, weapon, swap) {
      group.position.set(x, 0, z);
      group.rotation.y = -aim;
      arms.position.x = -kick;
      // 교체하는 동안 총을 내렸다가 올린다.
      const dip = swap > 0 ? Math.sin(Math.PI * Math.min(1, swap)) : 0;
      guns.position.set(-kick - dip * 0.12, -dip * 0.22, 0);

      // 든 무기와 단 부착물만 보이게(바뀔 때만 고친다)
      let bits = 0;
      for (let i = 0; i < WS.wheel.length; i++) if (weapon.has[WS.wheel[i]]) bits |= 1 << i;
      if (weapon.id !== shownId || bits !== shownBits) {
        shownId = weapon.id;
        shownBits = bits;
        for (const id of WS.order) {
          const on = id === weapon.id;
          parts[id].base.visible = on;
          for (let i = 0; i < WS.wheel.length; i++) parts[id][WS.wheel[i]].visible = on && (bits & (1 << i)) !== 0;
        }
      }
    },
  };
}
