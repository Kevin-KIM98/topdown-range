// 장소 부품(5단계): 스테이지마다 다른 장소를 만드는 블록들 — 컨테이너, 창고, 담, 판자 울타리, 가판대, 천막.
// 판정은 규칙 쪽의 상자 그대로이고(js/sim/maps.js), 여기서는 그 상자 안에 모양만 그린다.
// 같은 재질끼리 한 덩어리로 합친다 → 그리기 호출은 종류가 몇 개든 최대 3번(금속·나무·단색).
import * as THREE from 'three';
import { mergeColored } from './util.js';
import { loadSurfaces } from './surfaces.js';

// 건물 그림(buildings.js)이 그리는 모양. 나머지는 여기서 그린다.
export const BUILDING_STYLES = ['tall', 'shop', 'yard'];

const CONTAINER_COLORS = [0xb5482f, 0x2f6f9f, 0x3f7f55, 0xc9a23a, 0x8b8f93, 0xd3d5d6, 0x7a3d2b, 0x2f8a8a];
const AWNING_COLORS = [0xc2413a, 0x2f6fb0, 0x3d8a52, 0xd98a2b, 0x8a4fa8];
const CREAM = 0xf1ead8;

function bag() { return { pos: [], nor: [], uv: [], col: [], idx: [] }; }
const rgb = (hex, k = 1) => [((hex >> 16) & 255) / 255 * k, ((hex >> 8) & 255) / 255 * k, (hex & 255) / 255 * k];

// 네모 면 하나. 꼭짓점 네 개(반시계), 법선, 그림 좌표 네 개.
function face(G, p, n, uv, c) {
  const i = G.pos.length / 3;
  for (let k = 0; k < 4; k++) {
    G.pos.push(p[k][0], p[k][1], p[k][2]);
    G.nor.push(n[0], n[1], n[2]);
    G.uv.push(uv[k][0], uv[k][1]);
    G.col.push(c[0], c[1], c[2]);
  }
  G.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
}

// 상자(바닥 면은 없다). 그림 좌표는 실제 길이(m) ÷ tile → 큰 상자에도 무늬 크기가 같다. 윗면은 topK만큼 어둡게.
function box(G, x0, y0, z0, x1, y1, z1, color, tile, topK = 0.8) {
  const c = rgb(color), t = rgb(color, topK);
  const u = (v) => v / tile;
  face(G, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[u(x0), u(y0)], [u(x1), u(y0)], [u(x1), u(y1)], [u(x0), u(y1)]], c);
  face(G, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[u(x1), u(y0)], [u(x0), u(y0)], [u(x0), u(y1)], [u(x1), u(y1)]], c);
  face(G, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[u(z1), u(y0)], [u(z0), u(y0)], [u(z0), u(y1)], [u(z1), u(y1)]], c);
  face(G, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[u(z0), u(y0)], [u(z1), u(y0)], [u(z1), u(y1)], [u(z0), u(y1)]], c);
  face(G, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)], [u(x0), u(z0)]], t);
}

function toMesh(G, material) {
  if (!G.idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
  geo.setIndex(G.idx);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// blocks: 규칙 쪽 블록 가운데 건물 그림이 그리지 않는 것들({ style, x, z, w, d, height, color, face }).
// surfaces: 맵의 재질 그림 설정(없으면 단색). 돌려주는 값: { meshes, counts }.
export function createPlaceMeshes(blocks, surfaces = null) {
  const metal = bag(), wood = bag();
  const plain = []; // { geometry, color, matrix } — 단색 부품(mergeColored로 합친다)
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const solid = (x0, y0, z0, x1, y1, z1, color) => plain.push({
    geometry: new THREE.BoxGeometry(Math.max(0.01, x1 - x0), Math.max(0.01, y1 - y0), Math.max(0.01, z1 - z0)), color, matrix: at((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
  });
  const counts = {};
  const T = (surfaces && surfaces.tile) || {};
  const ribs = T.container || 2.4, planks = T.planks || 2.4;

  blocks.forEach((b, n) => {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.height;
    counts[b.style] = (counts[b.style] || 0) + 1;
    if (b.style === 'container') {
      // 컨테이너: 골판 철판 상자. 높이가 4m를 넘으면 두 단으로 쌓인 것(윗단은 다른 색).
      const c0 = b.color ?? CONTAINER_COLORS[n % CONTAINER_COLORS.length];
      if (h > 4) {
        box(metal, x0, 0, z0, x1, h / 2, z1, c0, ribs, 0.7);
        const c1 = CONTAINER_COLORS[(n * 3 + 2) % CONTAINER_COLORS.length];
        box(metal, x0 + 0.02, h / 2, z0 + 0.02, x1 - 0.02, h, z1 - 0.02, c1, ribs, 0.7);
      } else box(metal, x0, 0, z0, x1, h, z1, c0, ribs, 0.7);
      // 모서리 기둥과 위 테두리(어두운 띠)
      const e = 0.09, dark = 0x2c2f33;
      for (const [cx, cz] of [[x0, z0], [x1 - e, z0], [x0, z1 - e], [x1 - e, z1 - e]]) solid(cx, 0, cz, cx + e, h + 0.02, cz + e, dark);
    } else if (b.style === 'warehouse') {
      // 창고: 골판 벽 + 조금 튀어나온 지붕 + 셔터(face 쪽 벽).
      box(metal, x0, 0, z0, x1, h, z1, b.color ?? 0xa9b3ba, ribs, 0.75);
      solid(x0 - 0.2, h, z0 - 0.2, x1 + 0.2, h + 0.18, z1 + 0.2, 0x6f777d);
      const long = b.w >= b.d;
      if (long) solid(x0 + 0.4, h + 0.18, b.z - 0.25, x1 - 0.4, h + 0.42, b.z + 0.25, 0x5d646a); // 용마루
      else solid(b.x - 0.25, h + 0.18, z0 + 0.4, b.x + 0.25, h + 0.42, z1 - 0.4, 0x5d646a);
      const f = b.face || '+z', sw = Math.min(3.4, (f[1] === 'z' ? b.w : b.d) - 1), sh = Math.min(2.5, h - 0.4), p = 0.04, shut = 0x4d555b;
      if (f === '+z') solid(b.x - sw / 2, 0, z1, b.x + sw / 2, sh, z1 + p, shut);
      else if (f === '-z') solid(b.x - sw / 2, 0, z0 - p, b.x + sw / 2, sh, z0, shut);
      else if (f === '+x') solid(x1, 0, b.z - sw / 2, x1 + p, sh, b.z + sw / 2, shut);
      else solid(x0 - p, 0, b.z - sw / 2, x0, sh, b.z + sw / 2, shut);
    } else if (b.style === 'wall') {
      // 담: 단색 벽 + 밝은 덮개돌.
      solid(x0, 0, z0, x1, h, z1, b.color ?? 0x9a958c);
      solid(x0 - 0.04, h, z0 - 0.04, x1 + 0.04, h + 0.07, z1 + 0.04, 0xbdb8ad);
    } else if (b.style === 'fence') {
      // 판자 울타리.
      box(wood, x0, 0, z0, x1, h, z1, b.color ?? 0xc9b79a, planks, 0.85);
    } else if (b.style === 'stall') {
      // 가판대: 나무 좌판 + 기둥 넷 + 줄무늬 천막 지붕(위에서 보면 줄무늬 네모).
      box(wood, x0 + 0.12, 0, z0 + 0.12, x1 - 0.12, 0.85, z1 - 0.12, 0xd8c6a6, planks, 0.9);
      const post = 0.07, top = Math.max(1.9, h - 0.12);
      for (const [cx, cz] of [[x0, z0], [x1 - post, z0], [x0, z1 - post], [x1 - post, z1 - post]]) solid(cx, 0, cz, cx + post, top, cz + post, 0x5c5046);
      const color = b.color ?? AWNING_COLORS[n % AWNING_COLORS.length];
      const o = 0.22, along = b.w >= b.d; // 줄무늬는 긴 쪽을 따라 나눈다
      const lo = (along ? x0 : z0) - o, hi = (along ? x1 : z1) + o;
      const strips = Math.max(2, Math.round((hi - lo) / 0.55));
      for (let k = 0; k < strips; k++) {
        const a = lo + ((hi - lo) * k) / strips, c = lo + ((hi - lo) * (k + 1)) / strips;
        if (along) solid(a, top, z0 - o, c, top + 0.07, z1 + o, k % 2 ? CREAM : color);
        else solid(x0 - o, top, a, x1 + o, top + 0.07, c, k % 2 ? CREAM : color);
      }
      // 좌판 위의 물건 상자 몇 개(천막 아래로 살짝 보인다)
      for (let k = 0; k < 3; k++) {
        const gx = x0 + 0.3 + ((x1 - x0 - 0.9) * k) / 2, gz = b.z - 0.15;
        solid(gx, 0.85, gz, gx + 0.3, 1.05, gz + 0.3, [0xd0563a, 0x6da34d, 0xe0b43c][k]);
      }
    } else if (b.style === 'bench') {
      // 벤치: 다리 둘 + 앉는 판 + 등받이(긴 쪽을 따라).
      const along = b.w >= b.d, seat = 0.45, wd = b.color ?? 0x8a6a48;
      solid(x0, seat - 0.06, z0, x1, seat, z1, wd);
      if (along) {
        solid(x0, seat, z0, x1, h, z0 + 0.08, wd);
        solid(x0 + 0.1, 0, z0 + 0.05, x0 + 0.18, seat - 0.06, z1 - 0.05, 0x3b3d40);
        solid(x1 - 0.18, 0, z0 + 0.05, x1 - 0.1, seat - 0.06, z1 - 0.05, 0x3b3d40);
      } else {
        solid(x0, seat, z0, x0 + 0.08, h, z1, wd);
        solid(x0 + 0.05, 0, z0 + 0.1, x1 - 0.05, seat - 0.06, z0 + 0.18, 0x3b3d40);
        solid(x0 + 0.05, 0, z1 - 0.18, x1 - 0.05, seat - 0.06, z1 - 0.1, 0x3b3d40);
      }
    } else if (b.style === 'play') {
      // 놀이 기구: 기둥 넷 + 가로대 + 발판 + 지붕(알록달록).
      const p = 0.09, c = b.color ?? 0xd9482f, c2 = 0xe8b62e;
      for (const [cx, cz] of [[x0, z0], [x1 - p, z0], [x0, z1 - p], [x1 - p, z1 - p]]) solid(cx, 0, cz, cx + p, h, cz + p, c);
      solid(x0, h * 0.5, z0, x1, h * 0.5 + 0.1, z1, c2); // 발판
      solid(x0, h - 0.1, z0, x1, h, z0 + p, c2); solid(x0, h - 0.1, z1 - p, x1, h, z1, c2);
      solid(x0, h - 0.1, z0, x0 + p, h, z1, c2); solid(x1 - p, h - 0.1, z0, x1, h, z1, c2);
      for (let k = 1; k < 4; k++) { // 사다리 가로대
        const y = (h * 0.5 * k) / 4;
        solid(x0, y, z1 - p, x1, y + 0.05, z1, 0xdadfe3);
      }
    } else if (b.style === 'pile') {
      // 자재 더미: 받침목 위에 판자를 층층이 쌓았다(층마다 조금씩 어긋난다).
      const layers = Math.max(2, Math.round(h / 0.3)), lh = (h - 0.12) / layers, along = b.w >= b.d;
      if (along) { solid(x0 + 0.3, 0, z0, x0 + 0.5, 0.12, z1, 0x4a4038); solid(x1 - 0.5, 0, z0, x1 - 0.3, 0.12, z1, 0x4a4038); }
      else { solid(x0, 0, z0 + 0.3, x1, 0.12, z0 + 0.5, 0x4a4038); solid(x0, 0, z1 - 0.5, x1, 0.12, z1 - 0.3, 0x4a4038); }
      for (let k = 0; k < layers; k++) {
        const o = ((k * 7 + n * 3) % 5) * 0.03, y = 0.12 + k * lh;
        box(wood, x0 + (along ? o : 0.04), y, z0 + (along ? 0.04 : o), x1 - (along ? 0.12 - o : 0.04), y + lh - 0.02, z1 - (along ? 0.04 : 0.12 - o), b.color ?? (k % 2 ? 0xd9c7a2 : 0xc4ae86), planks, 0.9);
      }
    } else if (b.style === 'mound') {
      // 흙더미: 낮은 뿔 모양(판정은 네모 상자 그대로).
      const cone = new THREE.ConeGeometry(0.5, 1, 9, 1);
      plain.push({ geometry: cone, color: b.color ?? 0x8a7355, matrix: new THREE.Matrix4().compose(new THREE.Vector3(b.x, h / 2, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), n * 0.7), new THREE.Vector3(b.w * 1.25, h, b.d * 1.25)) });
    } else if (b.style === 'machine') {
      // 공사 장비(굴착기 꼴): 무한궤도 둘 + 노란 몸통 + 운전석 + 앞으로 뻗은 팔. 긴 쪽이 앞뒤다.
      const along = b.w >= b.d, yel = b.color ?? 0xd9a520, dark = 0x2b2d30;
      if (along) {
        solid(x0, 0, z0, x1 - b.w * 0.25, 0.5, z0 + b.d * 0.22, dark); solid(x0, 0, z1 - b.d * 0.22, x1 - b.w * 0.25, 0.5, z1, dark);
        solid(x0 + 0.15, 0.5, z0 + 0.12, x1 - b.w * 0.3, h * 0.62, z1 - 0.12, yel);
        solid(x0 + b.w * 0.3, h * 0.62, z0 + 0.2, x0 + b.w * 0.55, h, b.z, 0x3c4a55);
        solid(x1 - b.w * 0.32, h * 0.35, b.z + 0.05, x1, h * 0.55, b.z + 0.4, yel);
        solid(x1 - 0.5, 0.05, b.z - 0.1, x1, h * 0.38, b.z + 0.55, dark);
      } else {
        solid(x0, 0, z0 + b.d * 0.25, x0 + b.w * 0.22, 0.5, z1, dark); solid(x1 - b.w * 0.22, 0, z0 + b.d * 0.25, x1, 0.5, z1, dark);
        solid(x0 + 0.12, 0.5, z0 + b.d * 0.3, x1 - 0.12, h * 0.62, z1 - 0.15, yel);
        solid(x0 + 0.2, h * 0.62, z1 - b.d * 0.55, b.x, h, z1 - b.d * 0.3, 0x3c4a55);
        solid(b.x + 0.05, h * 0.35, z0, b.x + 0.4, h * 0.55, z0 + b.d * 0.32, yel);
        solid(b.x - 0.1, 0.05, z0, b.x + 0.55, h * 0.38, z0 + 0.5, dark);
      }
    } else if (b.style === 'tank') {
      // 저장 탱크: 둥근 통 + 위 테두리 + 띠(판정은 네모 상자 그대로).
      const r = Math.min(b.w, b.d) / 2;
      plain.push({ geometry: new THREE.CylinderGeometry(r, r, h, 18), color: b.color ?? 0xc9ced2, matrix: at(b.x, h / 2, b.z) });
      plain.push({ geometry: new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.14, 18), color: 0x7d858b, matrix: at(b.x, h * 0.55, b.z) });
      plain.push({ geometry: new THREE.CylinderGeometry(r * 0.25, r * 0.25, 0.2, 10), color: 0x7d858b, matrix: at(b.x, h + 0.1, b.z) });
    } else if (b.style === 'tent') {
      // 천막: 기둥 넷 + 네모뿔 지붕.
      const post = 0.06, eave = Math.max(1.8, h - 0.7);
      for (const [cx, cz] of [[x0, z0], [x1 - post, z0], [x0, z1 - post], [x1 - post, z1 - post]]) solid(cx, 0, cz, cx + post, eave, cz + post, 0x8d9499);
      const cone = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4); // 밑면이 1 × 1인 네모뿔
      plain.push({ geometry: cone, color: b.color ?? 0xe9e6dc, matrix: new THREE.Matrix4().compose(new THREE.Vector3(b.x, eave + (h - eave) / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w + 0.3, h - eave, b.d + 0.3)) });
      solid(x0 + 0.1, 0, z0 + 0.1, x1 - 0.1, 0.75, z1 - 0.1, 0xb9b3a4); // 안의 탁자·침상(지나가지 못하는 덩어리)
    }
  });

  const metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25 });
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const meshes = [toMesh(metal, metalMat), toMesh(wood, woodMat)];
  if (plain.length) {
    const m = new THREE.Mesh(mergeColored(plain), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, flatShading: true }));
    m.castShadow = true;
    m.receiveShadow = true;
    meshes.push(m);
  }
  const state = { ready: !surfaces, used: false };
  // 재질 그림을 받으면 입힌다(받기 전·못 받으면 단색 그대로).
  if (surfaces) {
    loadSurfaces(surfaces.files).then((img) => {
      if (img) {
        for (const [mat, name] of [[metalMat, 'container'], [woodMat, 'planks']]) {
          if (!img[name]) continue;
          const t = new THREE.Texture(img[name]);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 4;
          t.needsUpdate = true;
          mat.map = t;
          mat.needsUpdate = true;
          state.used = true;
        }
      }
      state.ready = true;
    });
  }
  return { meshes: meshes.filter(Boolean), counts, state };
}
