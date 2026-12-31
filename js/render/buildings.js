// 거리(3-F)의 블록 모양: 높은 건물(벽돌·회벽 앞면 + 자갈 옥상 + 난간), 낮은 가게(콘크리트 옥상), 산울타리 마당(잔디).
// 모든 블록을 그림 한 장(아틀라스)을 쓰는 도형 하나로 합쳐 그린다 → 그리기 호출 1번.
// 판정은 규칙 쪽(js/sim/targets.js)의 상자 그대로다. 여기는 보이는 모양만 맡는다.
import * as THREE from 'three';
import { canvasTexture } from './util.js';
import { loadSurfaces } from './surfaces.js';

// 아틀라스(1024×1024) 안의 구역: [x0, y0, x1, y1] 픽셀
const R = {
  brick: [0, 0, 512, 256],
  plaster: [512, 0, 1024, 256],
  gravel: [0, 256, 384, 640],
  concrete: [384, 256, 768, 640],
  hedge: [768, 256, 1024, 512],
  hedgeTop: [768, 512, 1024, 768],
  grass: [0, 640, 384, 1024],
  shop: [384, 640, 896, 896],
  parapet: [384, 896, 896, 1024],
};

function noise(ctx, [x0, y0, x1, y1], n, rgb, alpha, size, seed) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) {
    const v = (rnd() - 0.5) * 2;
    ctx.fillStyle = `rgba(${rgb[0] + v * 18 | 0},${rgb[1] + v * 18 | 0},${rgb[2] + v * 18 | 0},${alpha})`;
    const w = size * (0.5 + rnd());
    ctx.fillRect(x0 + rnd() * (x1 - x0 - w), y0 + rnd() * (y1 - y0 - w), w, w);
  }
}

function stains(ctx, [x0, y0, x1, y1], n, color, seed) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i++) {
    const x = x0 + rnd() * (x1 - x0), y = y0 + rnd() * (y1 - y0);
    const r = 8 + rnd() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

// 앞면 위층 창문 줄(아래층 창문은 targets.js의 깰 수 있는 유리가 덮는다)
function upperWindows(ctx, [x0, y0, x1, y1], frame) {
  const h = y1 - y0;
  for (let x = x0 + 30; x < x1 - 40; x += 64) {
    ctx.fillStyle = frame;
    ctx.fillRect(x - 3, y0 + h * 0.14 - 3, 40, h * 0.26 + 6);
    const g = ctx.createLinearGradient(0, y0 + h * 0.14, 0, y0 + h * 0.4);
    g.addColorStop(0, '#9fb3c1');
    g.addColorStop(1, '#4d5f6c');
    ctx.fillStyle = g;
    ctx.fillRect(x, y0 + h * 0.14, 34, h * 0.26);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x + 3, y0 + h * 0.15, 8, h * 0.24);
  }
  // 층 사이 띠와 처마
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(x0, y0 + h * 0.48, x1 - x0, 5);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x0, y0, x1 - x0, 8);
}

// 아틀라스 구역 reg를 그림 img로 반복해 채운다: 구역이 실제 widthM × heightM미터(벽 면에 늘려 붙는 크기), 그림 한 장이 tileM미터를 덮는다.
function fillRegion(ctx, reg, img, widthM, tileM, heightM = widthM) {
  const [x0, y0, x1, y1] = reg;
  const p = ctx.createPattern(img, 'repeat');
  const kx = ((x1 - x0) / widthM) * tileM / img.width;
  const ky = ((y1 - y0) / heightM) * tileM / img.height;
  p.setTransform(new DOMMatrix([kx, 0, 0, ky, x0, y0]));
  ctx.fillStyle = p;
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
}

// img: 재질 그림(3-G). 있으면 벽돌·회벽·옥상 자갈·잔디 칸을 그 그림으로 채우고, 창문·얼룩은 그 위에 그린다.
function drawAtlas(ctx, img = null, tile = null) {
  // 벽돌
  if (img && img.brick) {
    fillRegion(ctx, R.brick, img.brick, 9, tile.brick, 3.3);
    stains(ctx, R.brick, 10, 'rgba(30,24,20,0.18)', 9);
    upperWindows(ctx, R.brick, '#d8d2c4');
  } else {
    const [x0, y0, x1, y1] = R.brick;
    ctx.fillStyle = '#7d4f3e';
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    let s = 3;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let row = 0, y = y0; y < y1; row++, y += 8) {
      for (let x = x0 - (row % 2) * 8; x < x1; x += 16) {
        const v = rnd() * 30 - 15;
        ctx.fillStyle = `rgb(${134 + v | 0},${82 + v * 0.6 | 0},${64 + v * 0.5 | 0})`;
        ctx.fillRect(x + 1, y + 1, 14, 6);
      }
    }
    stains(ctx, R.brick, 18, 'rgba(30,24,20,0.25)', 9);
    upperWindows(ctx, R.brick, '#d8d2c4');
  }
  // 회벽
  if (img && img.plaster) {
    fillRegion(ctx, R.plaster, img.plaster, 9, tile.plaster, 3.3);
    stains(ctx, R.plaster, 12, 'rgba(70,64,56,0.16)', 13);
    upperWindows(ctx, R.plaster, '#5a5f63');
  } else {
    ctx.fillStyle = '#b9b1a3';
    ctx.fillRect(R.plaster[0], R.plaster[1], 512, 256);
    noise(ctx, R.plaster, 2500, [180, 172, 158], 0.35, 3, 5);
    stains(ctx, R.plaster, 22, 'rgba(70,64,56,0.22)', 13);
    // 빗물 자국(세로 줄)
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = 'rgba(60,56,50,0.12)';
      ctx.fillRect(R.plaster[0] + 10 + i * 19.3, R.plaster[1] + 10, 3, 60 + (i * 37) % 120);
    }
    upperWindows(ctx, R.plaster, '#5a5f63');
  }
  // 자갈 옥상
  if (img && img.gravel) fillRegion(ctx, R.gravel, img.gravel, 9, tile.gravel);
  else {
    ctx.fillStyle = '#8c877d';
    ctx.fillRect(R.gravel[0], R.gravel[1], 384, 384);
    noise(ctx, R.gravel, 9000, [140, 134, 124], 0.55, 2.5, 21);
  }
  stains(ctx, R.gravel, 16, 'rgba(50,46,40,0.25)', 22);
  // 콘크리트 옥상(이음매 격자)
  ctx.fillStyle = '#a7a39b';
  ctx.fillRect(R.concrete[0], R.concrete[1], 384, 384);
  noise(ctx, R.concrete, 4000, [165, 161, 152], 0.4, 3, 31);
  ctx.strokeStyle = 'rgba(60,58,52,0.35)';
  ctx.lineWidth = 2;
  for (let k = 0; k <= 8; k++) {
    ctx.beginPath(); ctx.moveTo(R.concrete[0] + k * 48, R.concrete[1]); ctx.lineTo(R.concrete[0] + k * 48, R.concrete[3]); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(R.concrete[0], R.concrete[1] + k * 48); ctx.lineTo(R.concrete[2], R.concrete[1] + k * 48); ctx.stroke();
  }
  stains(ctx, R.concrete, 20, 'rgba(40,38,34,0.25)', 32);
  // 산울타리(옆면·윗면): 잎 무더기
  for (const [reg, base, seed] of [[R.hedge, [52, 78, 40], 41], [R.hedgeTop, [64, 94, 46], 43]]) {
    ctx.fillStyle = `rgb(${base[0] - 18},${base[1] - 22},${base[2] - 14})`;
    ctx.fillRect(reg[0], reg[1], reg[2] - reg[0], reg[3] - reg[1]);
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 2600; i++) {
      const v = rnd() * 44 - 22;
      ctx.fillStyle = `rgba(${base[0] + v | 0},${base[1] + v * 1.2 | 0},${base[2] + v * 0.6 | 0},0.8)`;
      ctx.beginPath();
      ctx.arc(reg[0] + rnd() * (reg[2] - reg[0]), reg[1] + rnd() * (reg[3] - reg[1]), 2 + rnd() * 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 잔디
  if (img && img.grass) fillRegion(ctx, R.grass, img.grass, 7.6, tile.grass);
  else {
    ctx.fillStyle = '#56713a';
    ctx.fillRect(R.grass[0], R.grass[1], 384, 384);
    noise(ctx, R.grass, 12000, [92, 118, 60], 0.5, 2, 51);
    stains(ctx, R.grass, 14, 'rgba(110,96,60,0.35)', 52); // 흙이 드러난 자리
  }
  // 가게 옆면: 콘크리트 벽 + 셔터
  {
    const [x0, y0] = R.shop;
    ctx.fillStyle = '#a49f95';
    ctx.fillRect(x0, y0, 512, 256);
    noise(ctx, R.shop, 2500, [160, 155, 146], 0.35, 3, 61);
    for (let k = 0; k < 3; k++) {
      const sx = x0 + 40 + k * 160;
      ctx.fillStyle = '#6f747a';
      ctx.fillRect(sx, y0 + 70, 120, 186);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      for (let y = y0 + 74; y < y0 + 256; y += 9) ctx.fillRect(sx, y, 120, 2);
    }
    ctx.fillStyle = '#7c3a30'; // 차양 띠
    ctx.fillRect(x0, y0 + 40, 512, 22);
    stains(ctx, R.shop, 14, 'rgba(40,38,34,0.25)', 62);
  }
  // 난간(윗면 테두리)
  ctx.fillStyle = '#c2bcb0';
  ctx.fillRect(R.parapet[0], R.parapet[1], 512, 128);
  noise(ctx, R.parapet, 1500, [190, 184, 172], 0.35, 3, 71);
}

// 아틀라스 구역의 uv 좌표(아래가 v=0)
const uvOf = (reg) => [reg[0] / 1024, 1 - reg[3] / 1024, reg[2] / 1024, 1 - reg[1] / 1024];

// 상자의 면들을 쌓는다. faces: { top, side, sideZ } 구역. bottom은 만들지 않는다.
function pushBox(G, x0, y0, z0, x1, y1, z1, faces) {
  const quad = (a, b, c, d, n, reg) => {
    const [u0, v0, u1, v1] = uvOf(reg);
    const base = G.pos.length / 3;
    for (const p of [a, b, c, d]) G.pos.push(p[0], p[1], p[2]);
    for (let k = 0; k < 4; k++) G.nor.push(n[0], n[1], n[2]);
    G.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    G.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  if (faces.top) quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], faces.top);
  const sx = faces.sideX || faces.side, sz = faces.sideZ || faces.side;
  // 벽은 약 9m마다 그림 한 장씩 나눠 붙인다(긴 벽에서 창문 그림이 늘어나지 않게).
  const parts = (len) => (faces.split ? Math.max(1, Math.round(len / 9)) : 1);
  if (sz) {
    const n = parts(x1 - x0);
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n, b = x0 + ((x1 - x0) * (i + 1)) / n;
      quad([a, y0, z1], [b, y0, z1], [b, y1, z1], [a, y1, z1], [0, 0, 1], sz); // 화면 쪽(+z)
      quad([b, y0, z0], [a, y0, z0], [a, y1, z0], [b, y1, z0], [0, 0, -1], sz);
    }
  }
  if (sx) {
    const n = parts(z1 - z0);
    for (let i = 0; i < n; i++) {
      const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n;
      quad([x1, y0, b], [x1, y0, a], [x1, y1, a], [x1, y1, b], [1, 0, 0], sx);
      quad([x0, y0, a], [x0, y0, b], [x0, y1, b], [x0, y1, a], [-1, 0, 0], sx);
    }
  }
}

// buildings: 규칙 쪽 블록 중 건물(kind 'building')들. style: tall | shop | yard
// surfaces: 맵의 재질 그림 설정(3-G, 없으면 코드 무늬만)
export function createBuildingMesh(buildings, surfaces = null) {
  const G = { pos: [], nor: [], uv: [], idx: [] };
  let tallCount = 0;
  for (const b of buildings) {
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.height;
    if (b.style === 'yard') {
      // 산울타리: 판정 상자의 테두리를 따라 0.7m 두께로 두르고, 안쪽 바닥은 잔디.
      const t = 0.7;
      const hedge = { top: R.hedgeTop, side: R.hedge };
      pushBox(G, x0, 0, z0, x1, h, z0 + t, hedge);
      pushBox(G, x0, 0, z1 - t, x1, h, z1, hedge);
      pushBox(G, x0, 0, z0 + t, x0 + t, h, z1 - t, hedge);
      pushBox(G, x1 - t, 0, z0 + t, x1, h, z1 - t, hedge);
      pushBox(G, x0 + t, 0, z0 + t, x1 - t, 0.03, z1 - t, { top: R.grass });
      continue;
    }
    const tall = b.style !== 'shop';
    const wall = tall ? (tallCount++ % 2 === 0 ? R.brick : R.plaster) : R.shop;
    const roof = tall ? R.gravel : R.concrete;
    pushBox(G, x0, 0, z0, x1, h, z1, { top: roof, side: wall, split: true });
    // 옥상 난간(0.3m 높이, 0.25m 두께): 옥상에 그림자 띠가 생겨 입체감이 난다
    const p = 0.25, ph = 0.3;
    const par = { top: R.parapet, side: R.parapet };
    pushBox(G, x0, h, z0, x1, h + ph, z0 + p, par);
    pushBox(G, x0, h, z1 - p, x1, h + ph, z1, par);
    pushBox(G, x0, h, z0 + p, x0 + p, h + ph, z1 - p, par);
    pushBox(G, x1 - p, h, z0 + p, x1, h + ph, z1 - p, par);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
  geo.setIndex(G.idx);
  const tex = canvasTexture(1024, 1024, (c) => drawAtlas(c));
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 }));
  // 재질 그림을 받으면 아틀라스를 다시 그린다(받기 전·못 받으면 코드 무늬 그대로)
  if (surfaces) {
    loadSurfaces(surfaces.files).then((img) => {
      if (!img) return;
      const c = tex.image.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      drawAtlas(c, img, surfaces.tile);
      tex.needsUpdate = true;
    });
  }
  return mesh;
}
