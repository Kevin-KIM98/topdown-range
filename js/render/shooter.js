// 사수 임시 모델: 캡슐 몸통 + 머리 + 두 팔 + 총. 나중에 에셋으로 교체한다.
// 몸통과 팔·총 두 덩어리로 합쳐서 그리기 호출을 2번으로 줄였다.
import * as THREE from 'three';
import { mergeColored, barMatrix } from './util.js';

export function createShooter(config) {
  const P = config.player;
  const m4 = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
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
  const tip = P.muzzleForward;
  const arms = new THREE.Mesh(
    mergeColored([
      // 팔(어깨 → 총 손잡이)
      { geometry: new THREE.BoxGeometry(1, 1, 1), color: 0x6c7953, matrix: barMatrix(0.02, 1.05, 0.27, 0.36, gy + 0.02, 0.05, 0.1, 0.1) },
      { geometry: new THREE.BoxGeometry(1, 1, 1), color: 0x6c7953, matrix: barMatrix(0.02, 1.05, -0.27, 0.22, gy + 0.02, -0.05, 0.1, 0.1) },
      // 총 몸통, 총열, 탄창, 개머리판
      { geometry: new THREE.BoxGeometry(0.3, 0.1, 0.07), color: 0x1d2025, matrix: m4(tip - 0.27, gy, 0) },
      { geometry: new THREE.BoxGeometry(0.14, 0.045, 0.045), color: 0x2a2e35, matrix: m4(tip - 0.07, gy + 0.01, 0) },
      { geometry: new THREE.BoxGeometry(0.06, 0.16, 0.05), color: 0x15171b, matrix: m4(tip - 0.27, gy - 0.11, 0) },
      { geometry: new THREE.BoxGeometry(0.16, 0.07, 0.05), color: 0x1d2025, matrix: m4(tip - 0.5, gy + 0.02, 0) },
    ]),
    material,
  );
  arms.castShadow = true;

  const group = new THREE.Group();
  group.add(body, arms);

  return {
    group,
    // kick: 반동으로 총이 뒤로 밀린 거리(m)
    update(x, z, aim, kick) {
      group.position.set(x, 0, z);
      group.rotation.y = -aim;
      arms.position.x = -kick;
    },
  };
}
