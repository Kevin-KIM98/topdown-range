// 장면: 렌더러, 맵별 바닥과 조명. 사격장은 여기(해 1개·그림자 1024, 바닥 글씨), 거리는 street.js.
import * as THREE from 'three';
import { canvasTexture } from './util.js';
import { createStreetScene } from './street.js';

const FLOOR = { minX: -6, maxX: 6, minZ: -19, maxZ: 5 }; // 바닥 판 범위(m)

function drawFloor(ctx, w, h, config) {
  const A = config.arena;
  const sx = w / (FLOOR.maxX - FLOOR.minX);
  const sz = h / (FLOOR.maxZ - FLOOR.minZ);
  const X = (x) => (x - FLOOR.minX) * sx;
  const Z = (z) => (z - FLOOR.minZ) * sz;

  // 아스팔트 바탕 + 잔 얼룩
  ctx.fillStyle = '#3a3d43';
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 9000; i++) {
    const v = 40 + Math.floor(rnd() * 50);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.35)`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }

  // 구역 사이 세로 구분선(옅게)
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 3;
  for (const x of [-1.6, 1.6]) {
    ctx.beginPath();
    ctx.moveTo(X(x), Z(A.back));
    ctx.lineTo(X(x), Z(0));
    ctx.stroke();
  }

  // 사격선(노란 실선)
  ctx.fillStyle = '#e8b62c';
  ctx.fillRect(X(-A.halfWidth), Z(0) - 5, X(A.halfWidth) - X(-A.halfWidth), 10);
  ctx.font = '700 30px system-ui, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(232,182,44,0.9)';
  ctx.fillText('사격선', X(-A.halfWidth) + 14, Z(0) + 14);

  // 거리 표시선(흰 점선) + 거리 글씨
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 6;
  ctx.setLineDash([26, 20]);
  for (const d of A.lines) {
    const z = -d;
    ctx.beginPath();
    ctx.moveTo(X(-A.halfWidth), Z(z));
    ctx.lineTo(X(A.halfWidth), Z(z));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.font = '800 54px system-ui, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const d of A.lines) {
    const z = -d;
    ctx.textAlign = 'left';
    ctx.fillText(`${d}m`, X(-1.45), Z(z) + 12);
    ctx.textAlign = 'right';
    ctx.fillText(`${d}m`, X(1.45), Z(z) + 12);
  }

  // 구역 이름(사격선 바로 앞)
  ctx.font = '800 60px system-ui, "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  for (const zone of config.targets.zones) {
    ctx.fillText(zone.name, X(zone.x), Z(-1.5));
  }
}

// 렌더러는 한 번만 만든다(맵을 바꿔도 그대로 쓴다).
export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  return renderer;
}

// 맵에 맞는 장면(바닥·조명)을 만든다. 돌려주는 frame(px, pz, aimX, aimZ, camDist)은 화면을 그리기 직전에 부른다(해 그림자 범위·안개).
export function buildScene(config, renderer) {
  // 거리 맵(넓은 거리 'street', 점검용 교차로 'crossing')은 street.js가 그린다. 사격장만 arena가 없다.
  if (config.maps[config.mapId || 'range'].arena) return createStreetScene(config, renderer);
  return createRangeScene(config, renderer);
}

// 장면에 딸린 것들(도형·재질·그림·그림자 지도)을 모두 치운다. 맵을 바꿀 때 부른다.
export function disposeScene(scene, renderer) {
  scene.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) {
      if (m.map) m.map.dispose();
      m.dispose();
    }
    if (o.isInstancedMesh) o.dispose();
    if (o.isLight && o.dispose) o.dispose(); // 그림자 지도
  });
  renderer.renderLists.dispose();
}

// 사격장(낮): 해 하나가 그림자를 만든다.
function createRangeScene(config, renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14161a);

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3d3a34, 1.25));

  // 그림자를 만드는 조명은 이것 하나(기획서 7번: 조명 1개, 1024)
  const A = config.arena;
  const centerZ = (A.back + A.front) / 2;
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.3);
  sun.position.set(-9, 20, centerZ + 12);
  sun.target.position.set(0, 0, centerZ);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -9;
  sun.shadow.camera.right = 9;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 45;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const floorTex = canvasTexture(1024, 2048, (ctx, w, h) => drawFloor(ctx, w, h, config));
  floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(FLOOR.maxX - FLOOR.minX, FLOOR.maxZ - FLOOR.minZ),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((FLOOR.minX + FLOOR.maxX) / 2, 0, (FLOOR.minZ + FLOOR.maxZ) / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  return { scene, sun, floor, frame() {} };
}
