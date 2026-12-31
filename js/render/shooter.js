// 사수 임시 모델: 캡슐 몸통 + 머리 + 두 팔 + 총. 나중에 에셋으로 교체한다.
// 3-B: 총은 무기마다 모양이 다르고(기관단총·돌격소총·산탄총), 단 부착물이 작은 도형으로 붙는다.
// 그리기 호출: 몸통 1 + 팔 1 + 총 1 + 부착물 0~2.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/three/addons/loaders/GLTFLoader.js';
import { mergeColored, barMatrix } from './util.js';

const DARK = 0x1d2025;
const STEEL = 0x2a2e35;
const WOOD = 0x6b4a2a;

// 주인공 모델 파일을 읽는다. 모델 자료(.json: glTF 내용 + 꼭짓점·동작 자료)와 질감 그림(.jpg)을 따로 받아 합친다.
// 한 파일(.glb)이나 파일 안에 넣은 자료(data: 주소)로 읽지 않는 이유: 폰 확인용 페이지는 .glb를 올릴 수 없고,
// 보안 정책 때문에 data: 주소와 임시(blob:) 주소를 읽지 못한다. 같은 자리의 .json과 .jpg는 읽을 수 있다.
async function loadHeroFiles(H) {
  const res = await fetch(H.url);
  if (!res.ok) throw new Error(`모델 자료를 받지 못함(${res.status})`);
  const data = await res.json();
  // 받은 자료를 메모리에서 GLB 한 덩어리로 묶어 로더에 넘긴다(로더가 다른 주소를 읽으러 가지 않게).
  const text = atob(data.bin);
  const bin = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bin[i] = text.charCodeAt(i);
  const json = new TextEncoder().encode(JSON.stringify(data.gltf));
  const jl = (json.length + 3) & ~3; // 4바이트 단위로 맞춘다
  const bl = (bin.length + 3) & ~3;
  const glb = new ArrayBuffer(28 + jl + bl);
  const view = new DataView(glb);
  const bytes = new Uint8Array(glb);
  view.setUint32(0, 0x46546c67, true); // 'glTF'
  view.setUint32(4, 2, true);
  view.setUint32(8, glb.byteLength, true);
  view.setUint32(12, jl, true);
  view.setUint32(16, 0x4e4f534a, true); // 'JSON'
  bytes.set(json, 20);
  bytes.fill(0x20, 20 + json.length, 20 + jl);
  view.setUint32(20 + jl, bl, true);
  view.setUint32(24 + jl, 0x004e4942, true); // 'BIN'
  bytes.set(bin, 28 + jl);
  const [gltf, texture] = await Promise.all([
    new GLTFLoader().parseAsync(glb, ''),
    new THREE.TextureLoader().loadAsync(H.texture),
  ]);
  texture.flipY = false; // glTF의 그림 좌표 방식
  texture.colorSpace = THREE.SRGBColorSpace;
  return { gltf, texture };
}

// opts.hero = 주인공 3D 모델(3-E 시험)을 쓸 것인가. 모델을 불러오는 동안, 그리고 못 불러왔을 때는 도형 사수가 그대로 보인다.
export function createShooter(config, opts = {}) {
  const P = config.player;
  const H = config.hero;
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
    // 소음 권총(4단계): 짧은 몸통 + 굵고 긴 소음기
    pistol: {
      base: [
        box(0.2, 0.085, 0.06, DARK, tip - 0.36, gy + 0.01, 0), // 몸통(슬라이드)
        box(0.07, 0.14, 0.055, 0x15171b, tip - 0.42, gy - 0.09, 0), // 손잡이
        box(0.26, 0.07, 0.07, 0x101215, tip - 0.13, gy + 0.01, 0), // 소음기
      ],
      mag: [box(0.065, 0.1, 0.06, 0x3d4652, tip - 0.42, gy - 0.2, 0)],
      grip: [box(0.04, 0.1, 0.1, 0x8a6a40, tip - 0.3, gy - 0.07, 0)],
      barrel: [box(0.12, 0.062, 0.062, 0x59626d, tip + 0.02, gy + 0.01, 0)],
      laser: laserBox(tip - 0.3),
    },
    // 저격총(4단계 13번): 긴 총열 + 위에 얹은 조준경
    sniper: {
      base: [
        box(0.5, 0.1, 0.07, 0x3b3f36, tip - 0.6, gy, 0), // 몸통
        box(0.44, 0.04, 0.04, STEEL, tip - 0.16, gy + 0.01, 0), // 긴 총열
        box(0.26, 0.06, 0.06, 0x101215, tip - 0.56, gy + 0.09, 0), // 조준경
        box(0.07, 0.15, 0.05, 0x15171b, tip - 0.6, gy - 0.11, 0), // 탄창
        box(0.24, 0.09, 0.06, 0x3b3f36, tip - 0.96, gy, 0), // 개머리판
      ],
      mag: [box(0.09, 0.24, 0.1, 0x3d4652, tip - 0.6, gy - 0.15, 0)],
      grip: [box(0.045, 0.13, 0.11, 0x8a6a40, tip - 0.4, gy - 0.09, 0)],
      barrel: [box(0.2, 0.06, 0.06, 0x59626d, tip + 0.02, gy + 0.01, 0)],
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

  // ── 4단계 14번: 무기 실사 모델. 불러오면 그 무기의 도형 총 대신 보인다(못 불러오면 도형 총 그대로) ──
  const real = {}; // real[무기] = 실사 총 모델
  if (opts.hero && config.gunModels) {
    for (const id of Object.keys(config.gunModels)) {
      const G = config.gunModels[id];
      loadHeroFiles(G).then(({ gltf, texture }) => {
        const model = gltf.scene;
        model.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.material = new THREE.MeshStandardMaterial({ map: texture, metalness: 0.15, roughness: 0.7 });
        });
        model.scale.setScalar(G.length);
        model.position.set(tip + (G.ahead || 0), gy + (G.lift || 0), 0); // 총구 끝을 규칙의 총구 위치(+ ahead)에 맞춘다
        model.visible = false;
        guns.add(model);
        real[id] = model;
        shownId = ''; // 다음 갱신 때 보이는 총을 다시 고른다
      }).catch((err) => {
        console.warn(`무기 모델(${id})을 불러오지 못해 도형 총으로 대신합니다: ${err && err.message ? err.message : err}`);
      });
    }
  }

  // 9단계: 소음기(저격총). 총구 끝에 끼운 검은 원통 — 도형 총·실사 총 모두에 보인다.
  const suppressor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.034, 0.26, 10).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.5, metalness: 0.45 }),
  );
  suppressor.castShadow = true;
  suppressor.visible = false;
  guns.add(suppressor);
  const SUPPRESSOR_LENGTH = 0.22; // 총구가 이만큼 더 앞으로 나온다(실사 총)

  const group = new THREE.Group();
  group.add(body, arms, guns);

  let shownId = '';
  let shownBits = -1;

  // ── 3-E: 주인공 3D 모델(뼈대 + 걷는 동작). 총은 지금 도형을 두 손 높이에 맞춰 든다 ──
  let hero = null; // { model, mixer, action, right, left }
  let ready = !opts.hero; // 모델을 쓰지 않으면 처음부터 준비 끝
  let loadError = ''; // 모델을 못 불러왔을 때의 이유
  let muzzleY = gy; // 화면에 보이는 총구 높이(도형 사수는 규칙의 총구 높이와 같다)
  const hand = new THREE.Vector3();
  if (opts.hero) {
    loadHeroFiles(H).then(({ gltf, texture }) => {
      const model = gltf.scene;
      model.rotation.y = Math.PI / 2; // 모델은 +z를 보고 있다 → 사수가 보는 +x로 돌린다
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        o.frustumCulled = false; // 뼈대로 움직이는 모델은 가림 판정 범위가 맞지 않는다
        o.material.map = texture;
        o.material.metalness = 0;
        o.material.roughness = 0.85;
        o.material.needsUpdate = true;
      });
      const mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(gltf.animations[0]);
      action.play();
      mixer.setTime(H.idleTime); // 서 있을 때의 자세(조준 자세)
      const right = model.getObjectByName('RightHand');
      const left = model.getObjectByName('LeftHand');
      group.add(model);
      group.updateMatrixWorld(true);
      // 두 손의 가운데가 조준선 위에 오도록 모델을 옆으로 옮긴다(총을 오른쪽 어깨에 견착한 자세라 몸은 조준선 왼쪽에 선다).
      let side = 0;
      if (right && left) {
        side = (group.worldToLocal(right.getWorldPosition(hand)).z + group.worldToLocal(left.getWorldPosition(hand)).z) / 2;
        model.position.z = -side;
      }
      body.visible = false;
      arms.visible = false;
      hero = { model, mixer, action, right, left, clipLength: gltf.animations[0].duration };
      ready = true;
    }).catch((err) => {
      // 못 불러오면 도형 사수를 그대로 쓴다. 왜 못 불러왔는지는 남겨 둔다(조용히 넘어가면 알 수 없다).
      loadError = String(err && err.message ? err.message : err);
      console.warn(`주인공 모델을 불러오지 못해 도형 사수로 대신합니다: ${loadError}`);
      ready = true;
    });
  }

  return {
    group,
    parts,
    real, // 실사 총 모델(불러온 것만)
    // 실사 총 모델을 든 무기의 총구가 규칙의 총구보다 얼마나 앞에 있는가(m). 총구 화염·궤적을 그릴 때 쓴다.
    muzzleAhead(id) { return real[id] ? (config.gunModels[id].ahead || 0) + (WS.types[id].silenced ? SUPPRESSOR_LENGTH : 0) : 0; },
    get ready() { return ready; }, // 모델을 다 불러왔는가(또는 쓰지 않는가)
    suppressor, // 9단계: 저격총 소음기(점검용)
    get hero() { return hero; },
    get loadError() { return loadError; },
    get muzzleY() { return muzzleY + group.position.y; }, // 세계 기준 높이(9단계: 옥상에 서 있으면 그만큼 높다)
    // 주인공 모델의 걷는 동작을 진행한다. speed = 이동 속도(m/s), along = 조준 방향으로 가는 정도(-1 뒤로 ~ 1 앞으로)
    animate(dt, speed, along) {
      if (!hero) return;
      if (speed > 0.3) {
        // 뒤로 물러날 때는 걷는 동작을 거꾸로 튼다. 빠르기는 이동 속도에 맞춘다.
        const rate = Math.max(H.walkRateMin, H.walkRate * Math.min(1, speed / P.moveSpeed));
        hero.mixer.timeScale = (along < -0.35 ? -1 : 1) * rate;
        hero.mixer.update(dt);
      }
      // 총을 두 손 높이에 맞춘다(걸을 때 손이 오르내리는 만큼 총도 따라 움직인다).
      if (hero.right && hero.left) {
        const y = (hero.right.getWorldPosition(hand).y + hero.left.getWorldPosition(hand).y) / 2 + H.gunLift;
        muzzleY = y - group.position.y;
      }
    },
    // kick: 반동으로 총이 뒤로 밀린 거리(m), weapon: 지금 든 무기, swap: 교체 진행(1 → 0, 0이면 교체 중 아님)
    update(x, z, aim, kick, weapon, swap, y = 0) {
      group.position.set(x, y, z);
      group.rotation.y = -aim;
      arms.position.x = -kick;
      // 교체하는 동안 총을 내렸다가 올린다.
      const dip = swap > 0 ? Math.sin(Math.PI * Math.min(1, swap)) : 0;
      guns.position.set(-kick - dip * 0.12, muzzleY - gy - dip * 0.22, 0);

      // 든 무기와 단 부착물만 보이게(바뀔 때만 고친다)
      let bits = 0;
      for (let i = 0; i < WS.wheel.length; i++) if (weapon.has[WS.wheel[i]]) bits |= 1 << i;
      if (weapon.id !== shownId || bits !== shownBits) {
        shownId = weapon.id;
        shownBits = bits;
        for (const id of WS.order) {
          const on = id === weapon.id;
          parts[id].base.visible = on && !real[id];
          if (real[id]) real[id].visible = on;
          for (let i = 0; i < WS.wheel.length; i++) parts[id][WS.wheel[i]].visible = on && (bits & (1 << i)) !== 0;
        }
        suppressor.visible = !!WS.types[weapon.id].silenced;
        if (suppressor.visible) {
          const G = real[weapon.id] ? config.gunModels[weapon.id] : null;
          suppressor.position.set(tip + (G ? (G.ahead || 0) + 0.11 : 0.17), gy + (G ? G.lift || 0 : 0.01), 0);
        }
      }
    },
  };
}
