// 거리 장면(3-F, 4단계에서 넓은 맵용으로 다시 씀): 낮 거리의 바닥·빛·꾸밈.
// 길 목록(세로 길 roadsX, 가로 길 roadsZ)만 있으면 교차로가 몇 개든 같은 방식으로 그린다
// (넓은 거리 'street'와 점검용 작은 교차로 'crossing'이 같은 코드를 쓴다).
// 건물·차·상자 같은 "막는 것"은 targets.js가 그리고, 여기는 바닥과 빛, 꾸밈만 맡는다. 꾸밈은 아무것도 막지 않는다.
// 맵이 넓어 바닥을 큰 그림 한 장으로 그리지 않고, 재질 그림을 반복해 깐 판 위에 차선·횡단보도·얼룩을 도형으로 얹는다:
// 아스팔트 1 + 보도 1 + 빈 터 2 + 페인트 1 + 얼룩 1 + 맵 밖 건물 1 + 꾸밈 1 + 표지판 1 + 풀포기 1 (+ 탈출 지점 2).
import * as THREE from 'three';
import { canvasTexture, mergeColored, composeInto } from './util.js';
import { loadSurfaces } from './surfaces.js';

const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';

function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// ── 도형 모으기: 위를 보는 판들을 한 덩어리로 쌓는다 ───────────────────
function bag() { return { pos: [], uv: [], col: [], idx: [] }; }
function vert(G, x, y, z, u, v, c) {
  G.pos.push(x, y, z); G.uv.push(u, v); G.col.push(c[0], c[1], c[2]);
  return G.pos.length / 3 - 1;
}
// 축에 나란한 네모. uv = 세계 좌표 / tile (재질 그림을 반복해 깐다)
function quad(G, x0, z0, x1, z1, y, c, tile = 1) {
  const a = vert(G, x0, y, z0, x0 / tile, z0 / tile, c);
  const b = vert(G, x0, y, z1, x0 / tile, z1 / tile, c);
  const d = vert(G, x1, y, z1, x1 / tile, z1 / tile, c);
  const e = vert(G, x1, y, z0, x1 / tile, z0 / tile, c);
  G.idx.push(a, b, d, a, d, e);
}
// 가운데 (cx,cz), 크기 w×d, yaw만큼 돌린 네모(아틀라스 칸 uvRect)
function spunQuad(G, cx, cz, w, d, yaw, y, c, uvRect) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (lx, lz) => [cx + lx * cs - lz * sn, cz + lx * sn + lz * cs];
  const [u0, v0, u1, v1] = uvRect;
  const a = vert(G, ...insertY(P(-w / 2, -d / 2), y), u0, v0, c);
  const b = vert(G, ...insertY(P(-w / 2, d / 2), y), u0, v1, c);
  const e = vert(G, ...insertY(P(w / 2, d / 2), y), u1, v1, c);
  const f = vert(G, ...insertY(P(w / 2, -d / 2), y), u1, v0, c);
  G.idx.push(a, b, e, a, e, f);
}
const insertY = (p, y) => [p[0], y, p[1]];
// 모서리가 둥근 네모(가운데에서 부채꼴로 채운다)
function roundRect(G, x0, z0, x1, z1, r, y, c, tile) {
  const center = vert(G, (x0 + x1) / 2, y, (z0 + z1) / 2, (x0 + x1) / 2 / tile, (z0 + z1) / 2 / tile, c);
  const ring = [];
  const corners = [[x1 - r, z1 - r, 0], [x0 + r, z1 - r, 90], [x0 + r, z0 + r, 180], [x1 - r, z0 + r, 270]];
  for (const [cx, cz, a0] of corners) {
    for (let k = 0; k <= 5; k++) {
      const a = ((a0 + k * 18) * Math.PI) / 180;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      ring.push(vert(G, x, y, z, x / tile, z / tile, c));
    }
  }
  for (let i = 0; i < ring.length; i++) G.idx.push(center, ring[(i + 1) % ring.length], ring[i]);
}
function toGeometry(G) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
  const nor = new Float32Array(G.pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(G.idx);
  return geo;
}

// 길 가운데 좌표들에서 길 사이 구간(보도 + 블록 터)을 구한다. edge = 길 가운데에서 구간이 시작되는 거리
function spansBetween(roads, edge, lo, hi) {
  const out = [];
  let from = lo;
  for (const r of roads) { out.push([from, r - edge]); from = r + edge; }
  out.push([from, hi]);
  return out;
}

// ── 그림(코드로 그린다) ──────────────────────────────────────────────
// 페인트가 닳은 무늬(투명도 그림): 대부분 남아 있고 군데군데 벗겨졌다
function drawWear(ctx, w, h) {
  ctx.fillStyle = '#e6e6e6';
  ctx.fillRect(0, 0, w, h);
  const rnd = rng(31);
  for (let i = 0; i < 2600; i++) {
    const v = 40 + rnd() * 150;
    ctx.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(60,60,60,${0.3 + rnd() * 0.4})`;
    ctx.lineWidth = 1 + rnd() * 2;
    const x = rnd() * w, y = rnd() * h;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 60); ctx.stroke();
  }
}

// 바닥 얼룩 그림 한 장(4×4칸): 균열 4, 기름 2, 땜질 2, 맨홀, 빗물받이, 쓰레기 4, 흙먼지 2
const CELL = { crack: [0, 1, 2, 3], oil: [4, 5], patch: [6, 7], manhole: [8], drain: [9], litter: [10, 11, 12, 13], dirt: [14, 15] };
function drawDecals(ctx, w) {
  const n = w / 4;
  const rnd = rng(47);
  ctx.clearRect(0, 0, w, w);
  const at = (i, fn) => { ctx.save(); ctx.translate((i % 4) * n, Math.floor(i / 4) * n); ctx.beginPath(); ctx.rect(0, 0, n, n); ctx.clip(); fn(); ctx.restore(); };
  const blot = (x, y, rx, ry, color) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  };
  for (const i of CELL.crack) at(i, () => {
    ctx.strokeStyle = 'rgba(14,14,16,0.8)';
    for (let b = 0; b < 2 + (i % 2); b++) {
      let x = n * (0.15 + rnd() * 0.2), y = n * (0.2 + rnd() * 0.6);
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 7; k++) { x += n * (0.06 + rnd() * 0.08); y += n * (rnd() - 0.5) * 0.22; ctx.lineTo(Math.min(n - 8, x), Math.max(8, Math.min(n - 8, y))); }
      ctx.stroke();
    }
  });
  for (const i of CELL.oil) at(i, () => { for (let k = 0; k < 4; k++) blot(n * (0.3 + rnd() * 0.4), n * (0.3 + rnd() * 0.4), n * (0.12 + rnd() * 0.2), n * (0.1 + rnd() * 0.16), 'rgba(8,8,10,0.6)'); });
  for (const i of CELL.patch) at(i, () => {
    ctx.fillStyle = i % 2 ? 'rgba(22,23,26,0.5)' : 'rgba(96,97,99,0.3)';
    ctx.fillRect(n * 0.1, n * 0.16, n * 0.8, n * 0.68);
    ctx.strokeStyle = 'rgba(10,10,12,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(n * 0.1, n * 0.16, n * 0.8, n * 0.68);
  });
  at(CELL.manhole[0], () => {
    ctx.fillStyle = '#232427'; ctx.beginPath(); ctx.arc(n / 2, n / 2, n * 0.44, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(125,125,122,0.7)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(n / 2, n / 2, n * 0.36, 0, Math.PI * 2); ctx.stroke();
    for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(n * 0.24, n / 2 + k * n * 0.08); ctx.lineTo(n * 0.76, n / 2 + k * n * 0.08); ctx.stroke(); }
  });
  at(CELL.drain[0], () => {
    ctx.fillStyle = '#1a1b1d'; ctx.fillRect(n * 0.06, n * 0.28, n * 0.88, n * 0.44);
    ctx.fillStyle = 'rgba(110,110,108,0.75)';
    for (let k = 0; k < 8; k++) ctx.fillRect(n * (0.1 + k * 0.105), n * 0.31, n * 0.04, n * 0.38);
  });
  for (const i of CELL.litter) at(i, () => {
    for (let k = 0; k < 9; k++) {
      ctx.save(); ctx.translate(n * (0.15 + rnd() * 0.7), n * (0.15 + rnd() * 0.7)); ctx.rotate(rnd() * Math.PI);
      const t = rnd();
      if (t < 0.5) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(220,216,202,0.9)' : 'rgba(194,186,164,0.85)'; ctx.fillRect(-n * 0.06, -n * 0.04, n * (0.07 + rnd() * 0.09), n * (0.05 + rnd() * 0.06)); }
      else if (t < 0.85) { ctx.fillStyle = `rgba(${118 + rnd() * 50 | 0},${84 + rnd() * 30 | 0},${42 + rnd() * 20 | 0},0.9)`; ctx.beginPath(); ctx.ellipse(0, 0, n * 0.045, n * 0.026, 0, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillStyle = rnd() < 0.5 ? 'rgba(200,215,220,0.75)' : 'rgba(150,40,36,0.9)'; ctx.fillRect(-n * 0.03, -n * 0.02, n * 0.06, n * 0.04); }
      ctx.restore();
    }
  });
  for (const i of CELL.dirt) at(i, () => { for (let k = 0; k < 5; k++) blot(n * (0.25 + rnd() * 0.5), n * (0.3 + rnd() * 0.4), n * (0.2 + rnd() * 0.22), n * (0.1 + rnd() * 0.14), 'rgba(124,106,78,0.4)'); });
}
const cellUv = (i) => { const c = i % 4, r = Math.floor(i / 4); return [c / 4 + 0.004, 1 - (r + 1) / 4 + 0.004, (c + 1) / 4 - 0.004, 1 - r / 4 - 0.004]; };

// "정지" 표지판 그림(빨간 역삼각형, 흰 테두리)
function drawSign(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  const tri = (inset) => {
    ctx.beginPath();
    ctx.moveTo(inset * 1.15, inset * 0.7);
    ctx.lineTo(w - inset * 1.15, inset * 0.7);
    ctx.lineTo(w / 2, h - inset * 1.3);
    ctx.closePath();
  };
  ctx.fillStyle = '#f2f0ea'; tri(4); ctx.fill();
  ctx.fillStyle = '#c4262a'; tri(18); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.floor(h * 0.24)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('정지', w / 2, h * 0.36);
}

// 풀포기 그림(잎 여러 장, 바탕은 투명)
function drawGrass(ctx, w, h) {
  ctx.clearRect(0, 0, w, h);
  const rnd = rng(5);
  for (let i = 0; i < 26; i++) {
    const x = w * (0.2 + rnd() * 0.6);
    const top = h * (0.05 + rnd() * 0.45);
    const lean = (rnd() - 0.5) * w * 0.5;
    ctx.strokeStyle = `rgb(${70 + rnd() * 40 | 0},${100 + rnd() * 40 | 0},${40 + rnd() * 25 | 0})`;
    ctx.lineWidth = 2 + rnd() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, h);
    ctx.quadraticCurveTo(x + lean * 0.3, (h + top) / 2, x + lean, top);
    ctx.stroke();
  }
}

// 바닥 종류(5단계): 재질 그림 이름, 한 장이 덮는 크기(m, 맵의 surfaces.tile이 먼저), 그림에 곱하는 색, 그림이 없을 때의 단색.
const GROUND = {
  asphalt: { tex: 'asphalt', tile: 4, tint: 0xffffff, flat: 0x3a3c3f },
  parking: { tex: 'asphalt', tile: 4, tint: 0xb4b4b4, flat: 0x2f3134 },
  sidewalk: { tex: 'sidewalk', tile: 2, tint: 0xffffff, flat: 0x8f8b83 },
  site: { tex: 'gravel', tile: 2.5, tint: 0xc9b392, flat: 0x8a7a62 },
  gravel: { tex: 'gravel', tile: 2.5, tint: 0xffffff, flat: 0x8d8a82 },
  grass: { tex: 'grass', tile: 3, tint: 0xffffff, flat: 0x5a7440 },
  concrete: { tex: 'concrete', tile: 5, tint: 0xffffff, flat: 0x8b8d8c },
  dirt: { tex: 'dirt', tile: 5, tint: 0xffffff, flat: 0xb39a74 },
  cobble: { tex: 'cobble', tile: 3, tint: 0xffffff, flat: 0x6e675e },
  pavers: { tex: 'pavers', tile: 3, tint: 0xffffff, flat: 0x9a6a50 },
  planks: { tex: 'planks', tile: 2.4, tint: 0xffffff, flat: 0x7b6a55 },
};

export function createStreetScene(config, renderer) {
  const M = config.maps[config.mapId];
  const A = config.arena;
  const road = M.road, side = M.sidewalk;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(M.sky);
  scene.fog = new THREE.Fog(M.sky, 60, 120); // 화면 갱신 때 카메라 거리에 맞춰 다시 정한다(frame)

  const hemi = new THREE.HemisphereLight(M.hemi.sky, M.hemi.ground, M.hemi.intensity);
  scene.add(hemi);

  // ── 해: 그림자를 만드는 조명은 이것 하나(1024). 낮게 떠서 그림자가 길게 눕는다 ──
  const S = M.sun;
  const el = (S.elevation * Math.PI) / 180, az = (S.azimuth * Math.PI) / 180;
  const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); // 땅에서 해 쪽
  const sun = new THREE.DirectionalLight(S.color, S.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const hs = S.follow / 2;
  Object.assign(sun.shadow.camera, { left: -hs, right: hs, top: hs, bottom: -hs, near: 1, far: 80 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3; // 그림자 가장자리를 부드럽게
  scene.add(sun, sun.target);

  // ── 길과 블록의 틀 ──
  const OUT = 36; // 벽 너머로 보이는 범위(m)
  const X0 = -A.halfWidth - OUT, X1 = A.halfWidth + OUT, Z0 = A.back - OUT, Z1 = A.front + OUT;
  const xSpans = spansBetween(M.roadsX, road, X0, X1); // 보도까지 포함한 "섬"
  const zSpans = spansBetween(M.roadsZ, road, Z0, Z1);
  const inArena = (x, z, m = 0) => Math.abs(x) <= A.halfWidth - m && z >= A.back + m && z <= A.front - m;
  const onIsland = (x, z, grow = 0) => xSpans.some(([a, b]) => x > a - grow && x < b + grow) && zSpans.some(([a, b]) => z > a - grow && z < b + grow);
  const white = [1, 1, 1];
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const T = M.surfaces ? M.surfaces.tile : { asphalt: 4, sidewalk: 2, gravel: 2.5 };
  // 5단계: 맵의 ground가 바닥 종류를 정한다(없으면 지금까지처럼 아스팔트 + 보도블록).
  const GD = M.ground || {};
  const lookOf = (name) => { const L = GROUND[name] || GROUND.asphalt; return { ...L, tile: T[L.tex] || L.tile }; };
  const baseLook = lookOf(GD.base || 'asphalt'), islandLook = lookOf(GD.island || 'sidewalk');
  const textured = []; // [재질, 바닥 종류] — 재질 그림을 받으면 입힌다

  // ── 바닥(전체에 깐다. 보통은 아스팔트) ──
  const gAsphalt = bag();
  quad(gAsphalt, X0, Z0, X1, Z1, 0, white, baseLook.tile);
  const asphaltMat = new THREE.MeshStandardMaterial({ color: baseLook.flat, roughness: 0.92, metalness: 0, vertexColors: true });
  textured.push([asphaltMat, baseLook]);
  const floor = new THREE.Mesh(toGeometry(gAsphalt), asphaltMat);
  floor.receiveShadow = true;
  scene.add(floor);

  // ── 보도(섬): 밝은 연석 테두리 위에 보도블록. 모서리는 둥글다 ──
  const gIsland = bag();
  for (const [x0, x1] of xSpans) {
    for (const [z0, z1] of zSpans) {
      if (GD.curb !== false) roundRect(gIsland, x0 - 0.2, z0 - 0.2, x1 + 0.2, z1 + 0.2, 1.8, 0.003, [1.32, 1.3, 1.24], islandLook.tile); // 연석
      roundRect(gIsland, x0, z0, x1, z1, GD.curb !== false ? 1.6 : 0.01, 0.006, white, islandLook.tile);
    }
  }
  const islandMat = new THREE.MeshStandardMaterial({ color: islandLook.flat, roughness: 0.9, metalness: 0, vertexColors: true });
  textured.push([islandMat, islandLook]);
  const islands = new THREE.Mesh(toGeometry(gIsland), islandMat);
  islands.receiveShadow = true;
  scene.add(islands);

  // ── 빈 터 바닥: 주차장(어두운 아스팔트), 공사장(자갈·흙), 그 밖의 바닥 종류(잔디·흙·돌 포장…). 종류마다 도형 하나 ──
  const lotBags = new Map();
  for (const L of M.lots || []) {
    const name = GROUND[L.style] ? L.style : 'site';
    if (!lotBags.has(name)) lotBags.set(name, { G: bag(), look: lookOf(name) });
    const B = lotBags.get(name);
    const c = L.tint || white; // 같은 종류 안에서 칸마다 밝기를 조금 달리할 수 있다
    if (L.round) roundRect(B.G, L.x - L.w / 2, L.z - L.d / 2, L.x + L.w / 2, L.z + L.d / 2, L.round, 0.009 + (L.lift || 0), c, B.look.tile);
    else quad(B.G, L.x - L.w / 2, L.z - L.d / 2, L.x + L.w / 2, L.z + L.d / 2, 0.009 + (L.lift || 0), c, B.look.tile);
  }
  const lotMeshes = [];
  for (const { G, look } of lotBags.values()) {
    const mat = new THREE.MeshStandardMaterial({ color: look.flat, roughness: 0.95, vertexColors: true });
    textured.push([mat, look]);
    const m = new THREE.Mesh(toGeometry(G), mat);
    m.receiveShadow = true;
    scene.add(m);
    lotMeshes.push(m);
  }

  // ── 페인트: 차선(가운데 점선·가장자리 실선), 횡단보도, 정지선, 주차 칸 ──
  const gPaint = bag();
  const paint = [0.9, 0.89, 0.85];
  const WT = 5; // 닳은 무늬 한 장이 덮는 크기(m)
  const cw = road + side + 2.2; // 교차로 가운데에서 이만큼은 차선을 비운다(횡단보도·정지선 자리)
  const c0 = road + 1.7, c1 = c0 + 2.2; // 횡단보도가 놓이는 거리
  const gaps = (lo, hi, crossings) => {
    const out = [];
    let from = lo;
    for (const c of crossings) { if (c - cw > from) out.push([from, c - cw]); from = c + cw; }
    if (hi > from) out.push([from, hi]);
    return out;
  };
  const lanePaint = GD.paint !== false;
  for (const rx of lanePaint ? M.roadsX : []) {
    for (const [a, b] of gaps(Z0, Z1, M.roadsZ)) {
      for (let z = a + 0.4; z + 1.6 <= b; z += 3.0) quad(gPaint, rx - 0.065, z, rx + 0.065, z + 1.6, 0.011, paint, WT);
      for (const e of [-(road - 0.45), road - 0.45]) quad(gPaint, rx + e - 0.05, a, rx + e + 0.05, b, 0.011, paint, WT);
    }
    for (const rz of M.roadsZ) {
      for (let x = rx - road + 0.55; x <= rx + road - 0.5; x += 0.95) {
        quad(gPaint, x, rz - c1, x + 0.5, rz - c0, 0.011, paint, WT);
        quad(gPaint, x, rz + c0, x + 0.5, rz + c1, 0.011, paint, WT);
      }
      quad(gPaint, rx - road + 0.3, rz - c1 - 0.7, rx, rz - c1 - 0.38, 0.011, paint, WT); // 정지선(오른쪽 통행)
      quad(gPaint, rx, rz + c1 + 0.38, rx + road - 0.3, rz + c1 + 0.7, 0.011, paint, WT);
    }
  }
  for (const rz of lanePaint ? M.roadsZ : []) {
    for (const [a, b] of gaps(X0, X1, M.roadsX)) {
      for (let x = a + 0.4; x + 1.6 <= b; x += 3.0) quad(gPaint, x, rz - 0.065, x + 1.6, rz + 0.065, 0.011, paint, WT);
      for (const e of [-(road - 0.45), road - 0.45]) quad(gPaint, a, rz + e - 0.05, b, rz + e + 0.05, 0.011, paint, WT);
    }
    for (const rx of M.roadsX) {
      for (let z = rz - road + 0.55; z <= rz + road - 0.5; z += 0.95) {
        quad(gPaint, rx - c1, z, rx - c0, z + 0.5, 0.011, paint, WT);
        quad(gPaint, rx + c0, z, rx + c1, z + 0.5, 0.011, paint, WT);
      }
      quad(gPaint, rx + c1 + 0.38, rz - road + 0.3, rx + c1 + 0.7, rz, 0.011, paint, WT);
      quad(gPaint, rx - c1 - 0.7, rz, rx - c1 - 0.38, rz + road - 0.3, 0.011, paint, WT);
    }
  }
  for (const L of M.lots || []) {
    if (L.style !== 'parking' || L.bays === false) continue;
    const out = Math.sign(L.x) || 1; // 벽 쪽으로 차를 댄다
    const xa = L.x + out * (L.w / 2 - 0.2), xb = L.x + out * (L.w / 2 - 5.0);
    for (let z = L.z - L.d / 2 + 1.25; z <= L.z + L.d / 2 - 1; z += 3.5) quad(gPaint, Math.min(xa, xb), z - 0.05, Math.max(xa, xb), z + 0.05, 0.013, paint, WT);
  }
  // 5단계: 주차 칸 줄(차를 나란히 대는 줄). { z: 줄 가운데, x0·x1: 줄의 양 끝, pitch: 칸 너비, depth: 칸 길이 }
  for (const B of M.bays || []) {
    for (let x = B.x0; x <= B.x1 + 1e-6; x += B.pitch) quad(gPaint, x - 0.05, B.z - B.depth / 2, x + 0.05, B.z + B.depth / 2, 0.013, paint, WT);
  }
  const wearTex = canvasTexture(256, 256, drawWear);
  wearTex.wrapS = wearTex.wrapT = THREE.RepeatWrapping;
  wearTex.colorSpace = THREE.NoColorSpace;
  const paintMesh = new THREE.Mesh(toGeometry(gPaint), new THREE.MeshStandardMaterial({
    vertexColors: true, alphaMap: wearTex, transparent: true, depthWrite: false, roughness: 0.8,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  paintMesh.receiveShadow = true;
  paintMesh.renderOrder = 1;
  scene.add(paintMesh);

  // ── 바닥 얼룩: 균열·기름·땜질·맨홀·빗물받이·쓰레기·흙먼지를 길 위에 흩뿌린다(그림 한 장의 칸들) ──
  const gDecal = bag();
  const rd = rng(11);
  const pick = (list) => list[(rd() * list.length) | 0];
  const lanes = [
    ...M.roadsX.map((rx) => ({ along: 'z', c: rx, lo: A.back - 6, hi: A.front + 6 })),
    ...M.roadsZ.map((rz) => ({ along: 'x', c: rz, lo: -A.halfWidth - 6, hi: A.halfWidth + 6 })),
  ];
  const total = GD.decals === false ? 0 : lanes.reduce((n, l) => n + (l.hi - l.lo), 0);
  const scatter = (count, fn) => { for (let i = 0; i < Math.round((count * total) / 100); i++) { const l = pick(lanes); fn(l, l.lo + rd() * (l.hi - l.lo)); } };
  const put = (l, t, off, cell, w, d, yaw, y = 0.014) => {
    const x = l.along === 'z' ? l.c + off : t, z = l.along === 'z' ? t : l.c + off;
    spunQuad(gDecal, x, z, w, d, yaw, y, white, cellUv(cell));
    return [x, z];
  };
  // 100m당 개수: 길 가운데 쪽(균열·기름·땜질), 연석 쪽(쓰레기·흙먼지·빗물받이)
  scatter(22, (l, t) => put(l, t, (rd() - 0.5) * (road * 2 - 1.5), pick(CELL.crack), 1.6 + rd() * 1.8, 1.6 + rd() * 1.8, rd() * Math.PI * 2));
  scatter(11, (l, t) => put(l, t, (rd() < 0.5 ? -1 : 1) * (1.2 + rd() * 1.6), pick(CELL.oil), 0.9 + rd() * 1.3, 0.9 + rd() * 1.3, rd() * Math.PI * 2));
  scatter(7, (l, t) => put(l, t, (rd() - 0.5) * (road * 2 - 3), pick(CELL.patch), 1.6 + rd() * 2, 1.2 + rd() * 1.6, l.along === 'z' ? Math.PI / 2 : 0));
  scatter(3, (l, t) => put(l, t, (rd() < 0.5 ? -1 : 1) * (1.4 + rd() * 0.8), CELL.manhole[0], 0.8, 0.8, 0));
  scatter(4, (l, t) => put(l, t, (rd() < 0.5 ? -1 : 1) * (road - 0.25), CELL.drain[0], 0.8, 0.8, l.along === 'z' ? Math.PI / 2 : 0));
  scatter(30, (l, t) => put(l, t, (rd() < 0.5 ? -1 : 1) * (road - 0.3 - rd() * 1.5 + (rd() < 0.3 ? 1.6 : 0)), pick(CELL.litter), 0.9 + rd() * 0.7, 0.9 + rd() * 0.7, rd() * Math.PI * 2, 0.016));
  scatter(10, (l, t) => put(l, t, (rd() < 0.5 ? -1 : 1) * (road - 0.5 - rd() * 0.8), pick(CELL.dirt), 1.4 + rd() * 1.6, 1.0 + rd() * 0.8, l.along === 'z' ? Math.PI / 2 : 0));
  const decalTex = canvasTexture(1024, 1024, (c, w) => drawDecals(c, w));
  decalTex.anisotropy = aniso;
  const decalMesh = new THREE.Mesh(toGeometry(gDecal), new THREE.MeshStandardMaterial({
    map: decalTex, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  }));
  decalMesh.receiveShadow = true;
  decalMesh.renderOrder = 2;
  scene.add(decalMesh);

  // ── 맵 밖 건물: 블록이 벽 너머로 이어진다. 화면 아래쪽(카메라 쪽)은 낮게 해서 맵을 가리지 않는다 ──
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const rnd = rng(23);
  const walls = [0x8a7d70, 0x9a948a, 0x7a6658, 0xa39a8c, 0x6f7377, 0x8c8478];
  const outer = [];
  const AX = A.halfWidth + 1.2, AZ0 = A.back - 1.2, AZ1 = A.front + 1.2;
  const lotX = spansBetween(M.roadsX, road + side, X0 + 2, X1 - 2), lotZ = spansBetween(M.roadsZ, road + side, Z0 + 2, Z1 - 2);
  const addOuter = (x0, z0, x1, z1) => {
    // 긴 쪽을 16m 안쪽 덩어리로 나눠 건물을 하나씩 세운다.
    const nx = Math.max(1, Math.round((x1 - x0) / 16)), nz = Math.max(1, Math.round((z1 - z0) / 16));
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const ax = x0 + ((x1 - x0) * i) / nx, bx = x0 + ((x1 - x0) * (i + 1)) / nx;
        const az = z0 + ((z1 - z0) * j) / nz, bz = z0 + ((z1 - z0) * (j + 1)) / nz;
        const wx = bx - ax - 0.8, wz = bz - az - 0.8;
        if (wx < 3 || wz < 3) continue;
        const cx = (ax + bx) / 2, cz = (az + bz) / 2;
        const hgt = cz > A.front - 4 ? 1.2 + rnd() * 1.1 : 3 + rnd() * 4;
        outer.push({ geometry: new THREE.BoxGeometry(wx, hgt, wz), color: walls[(rnd() * walls.length) | 0], matrix: at(cx, hgt / 2, cz) });
        outer.push({ geometry: new THREE.BoxGeometry(wx + 0.1, 0.25, wz + 0.1), color: 0x8f8b84, matrix: at(cx, hgt + 0.12, cz) }); // 옥상 테두리
        outer.push({ geometry: new THREE.BoxGeometry(wx - 0.5, 0.1, wz - 0.5), color: 0x77736c, matrix: at(cx, hgt + 0.2, cz) }); // 옥상 바닥
      }
    }
  };
  const outerStyle = M.outer || 'city'; // 'city' 건물, 'trees' 나무만, 'none' 빈 땅
  for (const [x0, x1] of outerStyle === 'city' ? lotX : []) {
    for (const [z0, z1] of lotZ) {
      if (x0 < -AX) addOuter(x0, z0, Math.min(x1, -AX), z1);
      if (x1 > AX) addOuter(Math.max(x0, AX), z0, x1, z1);
      const ix0 = Math.max(x0, -AX), ix1 = Math.min(x1, AX);
      if (ix1 - ix0 > 3) {
        if (z0 < AZ0) addOuter(ix0, z0, ix1, Math.min(z1, AZ0));
        if (z1 > AZ1) addOuter(ix0, Math.max(z0, AZ1), ix1, z1);
      }
    }
  }
  if (!outer.length) outer.push({ geometry: new THREE.BoxGeometry(0.01, 0.01, 0.01), color: 0x000000, matrix: at(0, -5, 0) }); // 빈 도형을 피한다
  const outerMesh = new THREE.Mesh(mergeColored(outer), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  outerMesh.castShadow = true;
  outerMesh.receiveShadow = true;
  scene.add(outerMesh);

  // ── 꾸밈(하나로 합침): 가로등, 표지판 기둥, 옥상 설비, 나무 ──
  // 가로등·표지판은 맵에 적혀 있으면 그대로, 없으면 교차로마다 자동으로 놓는다.
  const crossings = [];
  for (const rx of M.roadsX) for (const rz of M.roadsZ) crossings.push([rx, rz]);
  const lamps = (M.lamps || crossings.flatMap(([rx, rz]) => [
    { x: rx - road - 0.45, z: rz - road - side - 3.5, arm: '+x' },
    { x: rx + road + 0.45, z: rz + road + side + 3.0, arm: '-x' },
  ])).filter((l) => inArena(l.x, l.z, 0.6));
  const signs = (M.signs || crossings.flatMap(([rx, rz]) => [
    { x: rx + road + 0.7, z: rz - road - 0.7 },
    { x: rx - road - 0.7, z: rz + road + 0.7 },
  ])).filter((g) => inArena(g.x, g.z, 0.6));
  const props = [];
  const pole = 0x56606b;
  for (const L of lamps) {
    const sgn = L.arm[0] === '-' ? -1 : 1, axis = L.arm[1];
    const dx = axis === 'x' ? sgn : 0, dz = axis === 'z' ? sgn : 0;
    props.push({ geometry: new THREE.CylinderGeometry(0.06, 0.09, 4.4, 8), color: pole, matrix: at(L.x, 2.2, L.z) });
    props.push({ geometry: new THREE.BoxGeometry(axis === 'x' ? 1.7 : 0.08, 0.08, axis === 'z' ? 1.7 : 0.08), color: pole, matrix: at(L.x + dx * 0.8, 4.35, L.z + dz * 0.8) });
    props.push({ geometry: new THREE.BoxGeometry(axis === 'x' ? 0.6 : 0.24, 0.12, axis === 'z' ? 0.6 : 0.24), color: 0x9aa0a6, matrix: at(L.x + dx * 1.55, 4.27, L.z + dz * 1.55) });
  }
  for (const g of signs) props.push({ geometry: new THREE.CylinderGeometry(0.035, 0.035, 2.3, 6), color: 0x8c9196, matrix: at(g.x, 1.15, g.z) });
  // 옥상 설비: 높은 건물은 실외기 3대·환기구 2개·옥상 출입구, 가게는 실외기 2대
  for (const b of M.buildings) {
    if (b.style !== 'tall' && b.style !== 'shop') continue;
    if (M.roof && b.x === M.roof.x && b.z === M.roof.z) continue; // 9단계: 저격 건물의 옥상은 비워 둔다(걸어 다니는 자리)
    const y = b.height;
    const units = b.style === 'shop' ? [[-1.8, -1.5], [1.6, 1.2]] : [[-2.2, -2.4], [-0.9, -2.4], [2.3, 1.8]];
    for (const [ux, uz] of units) {
      props.push({ geometry: new THREE.BoxGeometry(0.9, 0.55, 0.7), color: 0xc4c6c4, matrix: at(b.x + ux, y + 0.28, b.z + uz) });
      props.push({ geometry: new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12), color: 0x4a4d50, matrix: at(b.x + ux, y + 0.58, b.z + uz) });
    }
    if (b.style !== 'shop') {
      props.push({ geometry: new THREE.BoxGeometry(1.4, 1.0, 1.6), color: 0x9b958a, matrix: at(b.x + 2.0, y + 0.5, b.z - 1.6) }); // 옥상 출입구
      for (const [vx, vz] of [[-2.6, 1.6], [0.4, 2.6]]) props.push({ geometry: new THREE.CylinderGeometry(0.16, 0.16, 0.6, 10), color: 0x8e9396, matrix: at(b.x + vx, y + 0.3, b.z + vz) });
    }
  }
  // 나무: 줄기 + 수관(잎 덩어리 세 개). 마당 안(맵에 적혀 있거나 자동) + 맵 밖
  const yards = M.buildings.filter((b) => b.style === 'yard');
  const trees = [...(M.trees || yards.flatMap((b) => [
    { x: b.x - b.w * 0.22, z: b.z - b.d * 0.2, r: 1.5 }, { x: b.x + b.w * 0.22, z: b.z + b.d * 0.22, r: 1.3 }, { x: b.x - b.w * 0.24, z: b.z + b.d * 0.26, r: 1.1 },
  ]))];
  for (let i = 0; i < (outerStyle === 'trees' ? 150 : outerStyle === 'none' ? 0 : 26); i++) {
    const x = X0 + 3 + rnd() * (X1 - X0 - 6), z = Z0 + 3 + rnd() * (Z1 - Z0 - 6);
    if (inArena(x, z, -2.5) || !onIsland(x, z, -(side + 0.8))) continue; // 맵 밖의 블록 터에만
    trees.push({ x, z, r: 1.1 + rnd() * 0.9 });
  }
  const leaf = [0x4b6b34, 0x587a3a, 0x3f5c2e, 0x62803f];
  for (const t of trees) {
    const ht = 1.6 + t.r * 0.8;
    props.push({ geometry: new THREE.CylinderGeometry(0.1, 0.16, ht, 7), color: 0x5a4532, matrix: at(t.x, ht / 2, t.z) });
    for (let k = 0; k < 3; k++) {
      const r = t.r * (0.62 + rnd() * 0.3);
      const ox = (rnd() - 0.5) * t.r * 0.8, oz = (rnd() - 0.5) * t.r * 0.8;
      props.push({ geometry: new THREE.IcosahedronGeometry(r, 1), color: leaf[(rnd() * leaf.length) | 0], matrix: at(t.x + ox, ht + r * 0.55 + k * 0.2, t.z + oz) });
    }
  }
  const propsMesh = new THREE.Mesh(mergeColored(props), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05, flatShading: true }));
  propsMesh.castShadow = true;
  propsMesh.receiveShadow = true;
  scene.add(propsMesh);

  // ── 표지판 판(위에서 내려다봐도 보이게 뒤로 젖힌다). 해를 등져도 알아보게 반사판처럼 조금 스스로 밝다 ──
  const signTex = canvasTexture(256, 224, drawSign);
  const sw = 0.9, sh = 0.78, tilt = -0.55;
  const spos = [], suv = [], sidx = [];
  signs.forEach((g, i) => {
    const y = 2.0, z = g.z + 0.05;
    const cy = Math.cos(tilt), sy = Math.sin(tilt);
    for (const [dx, dy, u, v] of [[-sw / 2, -sh / 2, 0, 0], [sw / 2, -sh / 2, 1, 0], [sw / 2, sh / 2, 1, 1], [-sw / 2, sh / 2, 0, 1]]) {
      spos.push(g.x + dx, y + dy * cy, z + dy * sy);
      suv.push(u, v);
    }
    sidx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const signGeo = new THREE.BufferGeometry();
  signGeo.setAttribute('position', new THREE.Float32BufferAttribute(spos, 3));
  signGeo.setAttribute('uv', new THREE.Float32BufferAttribute(suv, 2));
  signGeo.setIndex(sidx);
  signGeo.computeVertexNormals();
  const signMesh = new THREE.Mesh(signGeo, new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.4, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 }));
  signMesh.castShadow = true;
  signMesh.frustumCulled = false;
  scene.add(signMesh);

  // ── 풀포기(십자로 엇갈린 두 장): 건물 밑동, 가로등 밑, 마당·공사장 안 ──
  const grassTex = canvasTexture(128, 128, drawGrass);
  const tuft = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const tuft2 = tuft.clone().rotateY(Math.PI / 2);
  const tuftGeo = new THREE.BufferGeometry();
  const merged = [tuft, tuft2].map((g) => g.toNonIndexed());
  for (const name of ['position', 'normal', 'uv']) {
    const arrs = merged.map((g) => g.getAttribute(name).array);
    const out = new Float32Array(arrs[0].length + arrs[1].length);
    out.set(arrs[0]); out.set(arrs[1], arrs[0].length);
    tuftGeo.setAttribute(name, new THREE.BufferAttribute(out, name === 'uv' ? 2 : 3));
  }
  const spots = [];
  const grass = rng(91);
  for (const b of M.buildings) {
    // 건물 둘레(벽에서 0.12m 바깥)에 드문드문. 가판대·천막 둘레에는 없다.
    if (b.style === 'stall' || b.style === 'tent') continue;
    for (let i = 0; i < Math.min(14, Math.ceil((b.w + b.d) * 0.7)); i++) {
      const t = grass(), sideIdx = (grass() * 4) | 0, o = 0.12 + grass() * 0.1;
      if (sideIdx === 0) spots.push([b.x - b.w / 2 + t * b.w, b.z + b.d / 2 + o]);
      else if (sideIdx === 1) spots.push([b.x - b.w / 2 + t * b.w, b.z - b.d / 2 - o]);
      else if (sideIdx === 2) spots.push([b.x - b.w / 2 - o, b.z - b.d / 2 + t * b.d]);
      else spots.push([b.x + b.w / 2 + o, b.z - b.d / 2 + t * b.d]);
    }
  }
  for (const L of lamps) spots.push([L.x + 0.15, L.z + 0.1], [L.x - 0.12, L.z - 0.14]);
  for (const b of yards) for (let i = 0; i < 26; i++) spots.push([b.x + (grass() - 0.5) * (b.w - 2), b.z + (grass() - 0.5) * (b.d - 2)]);
  for (const L of M.lots || []) if (L.style === 'site' || L.style === 'grass' || L.style === 'dirt') for (let i = 0; i < Math.min(40, Math.ceil(L.w * L.d * (L.style === 'grass' ? 0.12 : 0.09))); i++) spots.push([L.x + (grass() - 0.5) * (L.w - 1), L.z + (grass() - 0.5) * (L.d - 1)]);
  const inside = spots.filter(([x, z]) => inArena(x, z, 0.3));
  const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ map: grassTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), Math.max(1, inside.length));
  inside.forEach(([x, z], i) => {
    const k = 0.28 + grass() * 0.3, yaw = grass() * Math.PI;
    composeInto(tufts.instanceMatrix.array, i, x, 0, z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), k * 1.3, k, k * 1.3);
  });
  tufts.count = inside.length;
  tufts.instanceMatrix.needsUpdate = true;
  tufts.frustumCulled = false;
  scene.add(tufts);

  // ── 밤(5단계): 가로등 아래 바닥 불빛과 등 머리의 빛. 진짜 조명이 아니라 더해 그리는 그림이다(조명 상한을 지킨다) ──
  // 사수 둘레만은 그림자 없는 약한 조명 1개로 밝힌다(어두워도 내 주변의 좀비는 알아볼 수 있게).
  let glowMesh = null, playerLight = null;
  if (M.night) {
    const N = M.night;
    const glowTex = canvasTexture(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 128, 128);
    });
    const G = { pos: [], uv: [], idx: [] };
    const flat = (x, y, z, r) => {
      const i = G.pos.length / 3;
      G.pos.push(x - r, y, z - r, x + r, y, z - r, x + r, y, z + r, x - r, y, z + r);
      G.uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      G.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    };
    for (const L of lamps) {
      const sgn = L.arm[0] === '-' ? -1 : 1, axis = L.arm[1];
      const hx = L.x + (axis === 'x' ? sgn : 0) * 1.55, hz = L.z + (axis === 'z' ? sgn : 0) * 1.55;
      flat(hx, 0.02, hz, N.pool || 5.5); // 바닥 불빛
      flat(hx, 4.2, hz, 0.55); // 등 머리
    }
    if (G.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      geo.setIndex(G.idx);
      glowMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: glowTex, color: N.lamp || 0xffc27a, transparent: true, opacity: N.glow ?? 0.5, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      }));
      glowMesh.renderOrder = 2;
      glowMesh.frustumCulled = false;
      scene.add(glowMesh);
    }
    playerLight = new THREE.PointLight(N.torch || 0xcfd8ff, N.torchPower ?? 9, N.torchRange || 10, 1.6);
    scene.add(playerLight);
  }

  // ── 탈출 지점(4단계): 바닥의 초록 고리와 옅은 빛기둥 ──
  let exitMesh = null;
  if (config.mission) {
    const E = config.mission.exit;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(E.radius - 0.18, E.radius, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x53e07f, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false, fog: false }),
    );
    ring.position.set(E.x, 0.03, E.z);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(E.radius * 0.92, E.radius * 0.92, 3.2, 32, 1, true).translate(0, 1.6, 0),
      new THREE.MeshBasicMaterial({ color: 0x53e07f, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }),
    );
    beam.position.set(E.x, 0, E.z);
    ring.renderOrder = 3; beam.renderOrder = 4;
    scene.add(ring, beam);
    exitMesh = { ring, beam };
  }

  // ── 3-G: 재질 그림을 받으면 바닥 재질에 입힌다. 받기 전·못 받으면 단색 그대로 ──
  const surfaces = { ready: false, used: false };
  if (M.surfaces) {
    loadSurfaces(M.surfaces.files).then((img) => {
      if (img) {
        const tex = (image) => {
          const t = new THREE.Texture(image);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = aniso;
          t.needsUpdate = true;
          return t;
        };
        const made = new Map(); // 그림 한 장은 질감 하나로 같이 쓴다
        for (const [mat, look] of textured) {
          if (!img[look.tex]) continue; // 이 맵이 받지 않는 그림이면 단색 그대로
          if (!made.has(look.tex)) made.set(look.tex, tex(img[look.tex]));
          mat.map = made.get(look.tex); mat.color.set(look.tint); mat.needsUpdate = true;
        }
        surfaces.used = true;
      }
      surfaces.ready = true;
    });
  } else surfaces.ready = true;

  const haze = M.haze || { near: 8, far: 70 }; // 안개가 시작되는·다 덮는 거리(카메라가 보는 곳에서부터, m). 안개 낀 스테이지는 짧다
  const center = new THREE.Vector3();
  const snap = S.follow / 1024 * 4; // 그림자 지도를 몇 칸씩 끊어 옮겨 가장자리가 떨리지 않게 한다
  let pulse = 0;
  return {
    scene,
    floor,
    islands,
    paintMesh,
    decalMesh,
    lotMeshes,
    surfaces,
    sun,
    hemi,
    sunDir,
    outerMesh,
    propsMesh,
    signMesh,
    tufts,
    exitMesh,
    glowMesh,
    playerLight,
    lamps,
    signs,
    decor: { lamps: lamps.length, signs: signs.length, trees: trees.length, tufts: inside.length, outer: outer.length / 3, crossings: crossings.length, paint: gPaint.idx.length / 6, stains: gDecal.idx.length / 6 },
    // 화면을 그리기 직전에: 그림자 지도가 사수(와 조준 쪽) 근처를 덮게 해를 옮기고, 카메라 거리에 맞춰 안개를 정한다.
    frame(px, pz, aimX, aimZ, camDist, dt = 0) {
      center.set(Math.round((px + aimX * 2) / snap) * snap, 0, Math.round((pz + aimZ * 2) / snap) * snap);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(sunDir, 40);
      if (playerLight) playerLight.position.set(px, 2.4, pz);
      if (camDist) {
        scene.fog.near = camDist + haze.near;
        scene.fog.far = camDist + haze.far;
      }
      if (exitMesh) {
        pulse += dt;
        exitMesh.ring.material.opacity = 0.65 + Math.sin(pulse * 3) * 0.25;
        exitMesh.beam.material.opacity = 0.13 + Math.sin(pulse * 3) * 0.04;
      }
    },
  };
}
