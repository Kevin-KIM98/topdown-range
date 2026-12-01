// 거리(3-F)의 장면: 낮 교차로 바닥, 해(그림자를 만드는 조명은 이것 하나), 가로등·표지판·나무·풀포기·옥상 설비, 맵 밖 풍경.
// 건물·차·상자 같은 "막는 것"은 targets.js가 그리고, 여기는 바닥과 빛, 꾸밈만 맡는다. 꾸밈은 아무것도 막지 않는다.
// 같은 종류는 하나로 합쳐 그린다: 바닥 1 + 맵 밖 바닥 1 + 맵 밖 건물 1 + 꾸밈 1 + 표지판 1 + 풀포기 1.
import * as THREE from 'three';
import { canvasTexture, mergeColored, composeInto } from './util.js';
import { loadSurfaces, surfacePattern } from './surfaces.js';

const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';

function rng(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// 차도 모양(가운데 십자 + 네 모서리를 둥글게 깎은 보도): 미터 단위 좌표로 길을 낸다.
function roadPath(ctx, road, r, far) {
  const a = road, b = road + r;
  ctx.beginPath();
  ctx.moveTo(-a, -far);
  ctx.lineTo(-a, -b);
  ctx.arc(-b, -b, r, 0, Math.PI / 2);
  ctx.lineTo(-far, -a);
  ctx.lineTo(-far, a);
  ctx.lineTo(-b, a);
  ctx.arc(-b, b, r, -Math.PI / 2, 0);
  ctx.lineTo(-a, far);
  ctx.lineTo(a, far);
  ctx.lineTo(a, b);
  ctx.arc(b, b, r, Math.PI, Math.PI * 1.5);
  ctx.lineTo(far, a);
  ctx.lineTo(far, -a);
  ctx.lineTo(b, -a);
  ctx.arc(b, -b, r, Math.PI / 2, Math.PI);
  ctx.closePath();
}

function blot(ctx, x, y, rx, ry, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 낮 거리 바닥(맵 안 30m × 30m): 보도블록, 아스팔트, 연석, 차선, 횡단보도, 정지선, 맨홀, 흩어진 쓰레기.
// img: 재질 그림(3-G, 받기 전이면 null) — 있으면 보도·차도 바탕을 그 그림으로 깔고, 잔 무늬는 줄인다.
function drawStreet(ctx, w, h, A, M, img = null) {
  const half = A.halfWidth;
  const s = w / (half * 2);
  const road = M.road, side = M.sidewalk, R = 1.6, far = half + 1;
  const rnd = rng(11);
  ctx.setTransform(s, 0, 0, s, half * s, -A.back * s); // 이제부터 미터 단위(가운데 (0,0))
  const px = 1 / s; // 한 픽셀

  // ── 보도(전체를 먼저 깐다) ──
  ctx.fillStyle = img ? surfacePattern(ctx, img.sidewalk, M.surfaces.tile.sidewalk, 0, 0) : '#8f8b83';
  ctx.fillRect(-far, -far, far * 2, far * 2);
  for (let i = 0; i < (img ? 0 : 26000); i++) {
    const v = 120 + rnd() * 40;
    ctx.fillStyle = `rgba(${v | 0},${v - 3 | 0},${v - 9 | 0},0.35)`;
    ctx.fillRect(rnd() * far * 2 - far, rnd() * far * 2 - far, px * (1 + rnd() * 2), px * (1 + rnd() * 2));
  }
  ctx.strokeStyle = 'rgba(60,58,54,0.35)';
  ctx.lineWidth = px * 1.5;
  for (let t = -far; t <= far && !img; t += 0.5) { // 0.5m 보도블록 줄눈(재질 그림에는 줄눈이 그려져 있다)
    ctx.beginPath(); ctx.moveTo(t, -far); ctx.lineTo(t, far); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-far, t); ctx.lineTo(far, t); ctx.stroke();
  }
  for (let i = 0; i < 70; i++) blot(ctx, rnd() * 30 - 15, rnd() * 30 - 15, 0.4 + rnd() * 1.2, 0.3 + rnd() * 0.8, 'rgba(60,54,46,0.22)');

  // ── 연석(보도 쪽 흰 돌) → 차도 → 배수 홈 ──
  roadPath(ctx, road, R, far);
  ctx.strokeStyle = '#c3bfb6';
  ctx.lineWidth = 0.42;
  ctx.stroke();
  roadPath(ctx, road, R, far);
  ctx.fillStyle = img ? surfacePattern(ctx, img.asphalt, M.surfaces.tile.asphalt, 0.37, 0.71) : '#3a3c3f';
  ctx.fill();
  ctx.save();
  roadPath(ctx, road, R, far);
  ctx.clip();
  // 아스팔트 결: 잔 알갱이(재질 그림이 있으면 생략), 땜질 자국, 기름 얼룩, 바퀴 자국, 균열
  for (let i = 0; i < (img ? 0 : 70000); i++) {
    const v = 45 + rnd() * 40;
    ctx.fillStyle = `rgba(${v | 0},${v + 1 | 0},${v + 4 | 0},0.45)`;
    ctx.fillRect(rnd() * far * 2 - far, rnd() * far * 2 - far, px * (1 + rnd() * 1.8), px * (1 + rnd() * 1.8));
  }
  for (let i = 0; i < 14; i++) {
    const x = rnd() * 30 - 15, z = rnd() * 30 - 15, ww = 0.8 + rnd() * 2.5, hh = 0.6 + rnd() * 1.6;
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(30,31,34,0.45)' : 'rgba(85,86,88,0.25)';
    ctx.fillRect(x, z, ww, hh);
  }
  for (let i = 0; i < 40; i++) blot(ctx, rnd() * 30 - 15, rnd() * 30 - 15, 0.3 + rnd() * 0.9, 0.2 + rnd() * 0.6, 'rgba(12,12,14,0.4)');
  ctx.strokeStyle = 'rgba(20,20,22,0.18)';
  for (const sx of [-1.9, 1.9]) { // 바퀴가 지나간 자리(차로 가운데)
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(sx - 0.6, -far); ctx.lineTo(sx - 0.6, far); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + 0.6, -far); ctx.lineTo(sx + 0.6, far); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-far, sx - 0.6); ctx.lineTo(far, sx - 0.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-far, sx + 0.6); ctx.lineTo(far, sx + 0.6); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(18,18,20,0.55)';
  ctx.lineWidth = px * 2.2;
  for (let i = 0; i < 34; i++) { // 균열(꺾인 선)
    let x = rnd() * 30 - 15, z = rnd() * 30 - 15;
    ctx.beginPath();
    ctx.moveTo(x, z);
    const n = 3 + (rnd() * 6 | 0);
    for (let k = 0; k < n; k++) { x += (rnd() - 0.5) * 1.2; z += (rnd() - 0.5) * 1.2; ctx.lineTo(x, z); }
    ctx.stroke();
  }
  // 배수 홈(연석 바로 안쪽의 어두운 띠)
  roadPath(ctx, road, R, far);
  ctx.strokeStyle = 'rgba(25,24,22,0.45)';
  ctx.lineWidth = 0.5;
  ctx.stroke();

  // ── 차선(흰색) ──
  const paint = 'rgba(232,230,222,0.88)';
  const cw = road + side + 1.4; // 횡단보도·정지선이 있는 교차로 어귀까지는 비운다
  ctx.strokeStyle = paint;
  ctx.lineWidth = 0.13;
  ctx.setLineDash([1.6, 1.4]);
  for (const [a, b] of [[-far, -cw], [cw, far]]) {
    ctx.beginPath(); ctx.moveTo(0, a); ctx.lineTo(0, b); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(a, 0); ctx.lineTo(b, 0); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineWidth = 0.1;
  for (const e of [-(road - 0.45), road - 0.45]) { // 가장자리 실선
    for (const [a, b] of [[-far, -cw], [cw, far]]) {
      ctx.beginPath(); ctx.moveTo(e, a); ctx.lineTo(e, b); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(a, e); ctx.lineTo(b, e); ctx.stroke();
    }
  }
  ctx.fillStyle = paint;
  // 횡단보도: 교차로 네 어귀(줄무늬는 차가 다니는 방향으로 길다)
  const c0 = road + 1.7, c1 = c0 + 2.2;
  for (let x = -road + 0.55; x <= road - 0.5; x += 0.95) {
    ctx.fillRect(x, -c1, 0.5, c1 - c0);
    ctx.fillRect(x, c0, 0.5, c1 - c0);
    ctx.fillRect(-c1, x, c1 - c0, 0.5);
    ctx.fillRect(c0, x, c1 - c0, 0.5);
  }
  // 정지선: 교차로로 들어오는 차로 쪽(오른쪽 통행)
  ctx.fillRect(-road + 0.3, -c1 - 0.7, road - 0.3, 0.32);
  ctx.fillRect(0, c1 + 0.38, road - 0.3, 0.32);
  ctx.fillRect(c1 + 0.38, -road + 0.3, 0.32, road - 0.3);
  ctx.fillRect(-c1 - 0.7, 0, 0.32, road - 0.3);
  // 페인트가 닳은 자국(차선 위에 아스팔트 알갱이를 다시 뿌린다)
  for (let i = 0; i < (img ? 4000 : 9000); i++) {
    ctx.fillStyle = `rgba(58,60,63,${(0.3 + rnd() * 0.4) * (img ? 0.6 : 1)})`;
    ctx.fillRect(rnd() * far * 2 - far, rnd() * far * 2 - far, px * 2, px * 2);
  }
  // 맨홀·빗물받이
  for (const [x, z] of [[1.7, 1.3], [-1.4, -10.4], [10.6, 1.1], [-11.2, -2.0]]) {
    ctx.fillStyle = '#26272a';
    ctx.beginPath(); ctx.arc(x, z, 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,120,118,0.6)';
    ctx.lineWidth = px * 2;
    for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(x - 0.28, z + k * 0.1); ctx.lineTo(x + 0.28, z + k * 0.1); ctx.stroke(); }
  }
  ctx.restore();
  for (const [x, z, along] of [[-road + 0.25, -9.5, 'z'], [road - 0.25, 11, 'z'], [9, road - 0.25, 'x'], [-12, -road + 0.25, 'x']]) {
    ctx.fillStyle = '#1d1e20';
    if (along === 'z') ctx.fillRect(x - 0.18, z - 0.4, 0.36, 0.8); else ctx.fillRect(x - 0.4, z - 0.18, 0.8, 0.36);
  }

  // ── 흩어진 것: 종이·비닐·낙엽·흙먼지(연석 가까이에 더 많이) ──
  const nearCurb = () => {
    const along = rnd() * 30 - 15;
    const off = (road - 0.2 - rnd() * 1.4) * (rnd() < 0.5 ? -1 : 1);
    return rnd() < 0.5 ? [off, along] : [along, off];
  };
  for (let i = 0; i < 26; i++) {
    const [x, z] = nearCurb();
    blot(ctx, x, z, 0.6 + rnd() * 1.4, 0.3 + rnd() * 0.5, 'rgba(120,104,78,0.28)'); // 흙먼지
  }
  for (let i = 0; i < 260; i++) {
    const [x, z] = rnd() < 0.7 ? nearCurb() : [rnd() * 30 - 15, rnd() * 30 - 15];
    const k = rnd();
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(rnd() * Math.PI);
    if (k < 0.45) { // 종이
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(216,212,198,0.8)' : 'rgba(190,182,160,0.75)';
      ctx.fillRect(-0.06, -0.04, 0.05 + rnd() * 0.1, 0.04 + rnd() * 0.06);
    } else if (k < 0.8) { // 낙엽
      ctx.fillStyle = `rgba(${110 + rnd() * 50 | 0},${80 + rnd() * 30 | 0},${40 + rnd() * 20 | 0},0.85)`;
      ctx.beginPath(); ctx.ellipse(0, 0, 0.05, 0.03, 0, 0, Math.PI * 2); ctx.fill();
    } else { // 깨진 유리·캔
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(200,215,220,0.7)' : 'rgba(150,40,36,0.85)';
      ctx.fillRect(-0.03, -0.02, 0.06, 0.04);
    }
    ctx.restore();
  }
  // 보도 바깥쪽(블록 쪽) 가장자리의 이끼·풀 자국
  for (let i = 0; i < 240; i++) {
    const along = rnd() * 30 - 15, e = (road + side - 0.05 - rnd() * 0.3) * (rnd() < 0.5 ? -1 : 1);
    const [x, z] = rnd() < 0.5 ? [e, along] : [along, e];
    ctx.fillStyle = `rgba(${70 + rnd() * 30 | 0},${96 + rnd() * 30 | 0},${48 + rnd() * 20 | 0},0.6)`;
    ctx.beginPath(); ctx.arc(x, z, 0.03 + rnd() * 0.07, 0, Math.PI * 2); ctx.fill();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// 맵 밖 바닥(가로세로 120m): 길이 벽 너머로 이어지고, 블록 자리는 흙·자갈 마당. 멀리 있어 거칠게 그린다.
function drawOutside(ctx, w, h, M, size, img = null) {
  const s = w / size, half = size / 2;
  const rnd = rng(77);
  ctx.setTransform(s, 0, 0, s, half * s, half * s);
  ctx.fillStyle = '#6a675f';
  ctx.fillRect(-half, -half, size, size);
  for (let i = 0; i < 9000; i++) {
    const v = 85 + rnd() * 40;
    ctx.fillStyle = `rgba(${v | 0},${v - 2 | 0},${v - 8 | 0},0.5)`;
    ctx.fillRect(rnd() * size - half, rnd() * size - half, 0.3, 0.3);
  }
  for (let i = 0; i < 50; i++) blot(ctx, rnd() * size - half, rnd() * size - half, 2 + rnd() * 6, 1.5 + rnd() * 4, rnd() < 0.5 ? 'rgba(84,104,58,0.45)' : 'rgba(110,96,70,0.35)');
  const road = M.road, side = M.sidewalk;
  ctx.fillStyle = img ? surfacePattern(ctx, img.sidewalk, M.surfaces.tile.sidewalk) : '#8f8b83';
  ctx.fillRect(-road - side, -half, (road + side) * 2, size);
  ctx.fillRect(-half, -road - side, size, (road + side) * 2);
  roadPath(ctx, road, 1.6, half);
  ctx.strokeStyle = '#c3bfb6';
  ctx.lineWidth = 0.42;
  ctx.stroke();
  roadPath(ctx, road, 1.6, half);
  ctx.fillStyle = img ? surfacePattern(ctx, img.asphalt, M.surfaces.tile.asphalt, 0.37, 0.71) : '#3a3c3f';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,230,222,0.85)';
  ctx.lineWidth = 0.14;
  ctx.setLineDash([1.6, 1.4]);
  ctx.beginPath(); ctx.moveTo(0, -half); ctx.lineTo(0, half); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-half, 0); ctx.lineTo(half, 0); ctx.stroke();
  ctx.setLineDash([]);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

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

export function createStreetScene(config, renderer) {
  const M = config.maps[config.mapId];
  const A = config.arena;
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

  // ── 바닥(맵 안) ──
  const floorTex = canvasTexture(2048, 2048, (ctx, w, h) => drawStreet(ctx, w, h, A, M));
  floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(A.halfWidth * 2, A.front - A.back),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (A.back + A.front) / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  // ── 맵 밖 바닥 + 건물(벽 너머로 거리가 이어진다) ──
  const OUT = 120;
  const outTex = canvasTexture(1024, 1024, (ctx, w, h) => drawOutside(ctx, w, h, M, OUT));
  outTex.anisotropy = 4;
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(OUT, OUT), new THREE.MeshStandardMaterial({ map: outTex, roughness: 0.95 }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -0.02;
  outside.receiveShadow = true;
  scene.add(outside);

  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const rnd = rng(23);
  const walls = [0x8a7d70, 0x9a948a, 0x7a6658, 0xa39a8c, 0x6f7377, 0x8c8478];
  const outer = [];
  const edge = A.halfWidth + 1.2; // 벽 바깥
  const lot = M.road + M.sidewalk + 0.5;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // 각 사분면에 건물 3~4채. 화면 아래쪽(카메라 쪽)은 낮게 해서 맵을 가리지 않는다.
      const spots = [
        [edge + 1, edge + 9, lot, A.halfWidth], [edge + 1, edge + 12, edge + 1, edge + 11],
        [lot, A.halfWidth, edge + 1, edge + 9], [edge + 13, edge + 22, lot, edge + 6],
      ];
      for (const [a0, a1, b0, b1] of spots) {
        const x0 = sx * a0, x1 = sx * a1, z0 = sz * b0, z1 = sz * b1;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, wx = Math.abs(x1 - x0) - 0.6, wz = Math.abs(z1 - z0) - 0.6;
        const hgt = sz > 0 ? 1.2 + rnd() * 1.3 : 3 + rnd() * 4;
        outer.push({ geometry: new THREE.BoxGeometry(wx, hgt, wz), color: walls[(rnd() * walls.length) | 0], matrix: at(cx, hgt / 2, cz) });
        outer.push({ geometry: new THREE.BoxGeometry(wx + 0.1, 0.25, wz + 0.1), color: 0x8f8b84, matrix: at(cx, hgt + 0.12, cz) }); // 옥상 테두리
        outer.push({ geometry: new THREE.BoxGeometry(wx - 0.5, 0.1, wz - 0.5), color: 0x77736c, matrix: at(cx, hgt + 0.2, cz) }); // 옥상 바닥
      }
    }
  }
  const outerMesh = new THREE.Mesh(mergeColored(outer), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  outerMesh.castShadow = true;
  outerMesh.receiveShadow = true;
  scene.add(outerMesh);

  // ── 꾸밈(하나로 합침): 가로등, 표지판 기둥, 옥상 설비, 나무, 맵 밖의 버려진 차 ──
  const props = [];
  const pole = 0x56606b;
  for (const L of M.lamps) {
    const sgn = L.arm[0] === '-' ? -1 : 1, axis = L.arm[1];
    const dx = axis === 'x' ? sgn : 0, dz = axis === 'z' ? sgn : 0;
    props.push({ geometry: new THREE.CylinderGeometry(0.06, 0.09, 4.4, 8), color: pole, matrix: at(L.x, 2.2, L.z) });
    props.push({ geometry: new THREE.BoxGeometry(axis === 'x' ? 1.7 : 0.08, 0.08, axis === 'z' ? 1.7 : 0.08), color: pole, matrix: at(L.x + dx * 0.8, 4.35, L.z + dz * 0.8) });
    props.push({ geometry: new THREE.BoxGeometry(axis === 'x' ? 0.6 : 0.24, 0.12, axis === 'z' ? 0.6 : 0.24), color: 0x9aa0a6, matrix: at(L.x + dx * 1.55, 4.27, L.z + dz * 1.55) });
  }
  for (const g of M.signs) props.push({ geometry: new THREE.CylinderGeometry(0.035, 0.035, 2.3, 6), color: 0x8c9196, matrix: at(g.x, 1.15, g.z) });
  // 옥상 설비: 높은 건물은 실외기 3대·환기구 2개·옥상 출입구, 가게는 실외기 2대
  for (const b of M.buildings) {
    if (b.style === 'yard') continue;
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
  // 나무: 줄기 + 수관(잎 덩어리 두세 개). 마당의 나무 + 맵 밖 나무
  const trees = [...M.trees];
  for (let i = 0; i < 14; i++) {
    const sx = rnd() < 0.5 ? -1 : 1;
    const x = sx * (A.halfWidth + 3 + rnd() * 20), z = (rnd() < 0.5 ? -1 : 1) * (M.road + M.sidewalk + 1 + rnd() * 25);
    if (Math.abs(x) < M.road + M.sidewalk + 1 || Math.abs(z) < M.road + M.sidewalk + 1) continue;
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
  // 맵 밖 길가의 버려진 차 2대(녹슨 색, 장식)
  for (const [x, z, rot, color] of [[-0.9 - 2.2, -A.halfWidth - 6, 0.25, 0x8a5a3a], [A.halfWidth + 7, 2.4, 1.4, 0x6f7a5a]]) {
    const m = at(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(rot));
    props.push({ geometry: new THREE.BoxGeometry(1.8, 0.55, 4.0), color, matrix: m.clone().multiply(at(0, 0.5, 0)) });
    props.push({ geometry: new THREE.BoxGeometry(1.5, 0.45, 2.0), color: 0x3a3632, matrix: m.clone().multiply(at(0, 0.98, -0.1)) });
  }
  const propsMesh = new THREE.Mesh(mergeColored(props), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.05, flatShading: true }));
  propsMesh.castShadow = true;
  propsMesh.receiveShadow = true;
  scene.add(propsMesh);

  // ── 표지판 판(위에서 내려다봐도 보이게 뒤로 젖힌다). 해를 등져도 알아보게 반사판처럼 조금 스스로 밝다 ──
  const signTex = canvasTexture(256, 224, drawSign);
  const sw = 0.9, sh = 0.78, tilt = -0.55;
  const spos = [], suv = [], sidx = [];
  M.signs.forEach((g, i) => {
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
  scene.add(signMesh);

  // ── 풀포기(십자로 엇갈린 두 장): 보도 바깥 가장자리, 가로등 밑, 마당 안 ──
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
  const outerEdge = M.road + M.sidewalk - 0.15;
  for (let i = 0; i < 70; i++) {
    const along = (grass() < 0.5 ? -1 : 1) * (outerEdge + 0.2 + grass() * (A.halfWidth - outerEdge - 0.4));
    const e = (grass() < 0.5 ? -1 : 1) * (outerEdge - grass() * 0.15);
    spots.push(grass() < 0.5 ? [e, along] : [along, e]);
  }
  for (const L of M.lamps) spots.push([L.x + 0.15, L.z + 0.1], [L.x - 0.12, L.z - 0.14]);
  const yard = M.buildings.find((b) => b.style === 'yard');
  if (yard) {
    for (let i = 0; i < 26; i++) spots.push([yard.x + (grass() - 0.5) * (yard.w - 2), yard.z + (grass() - 0.5) * (yard.d - 2)]);
  }
  const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ map: grassTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }), spots.length);
  spots.forEach(([x, z], i) => {
    const k = 0.28 + grass() * 0.3, yaw = grass() * Math.PI;
    composeInto(tufts.instanceMatrix.array, i, x, 0, z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), k * 1.3, k, k * 1.3);
  });
  tufts.instanceMatrix.needsUpdate = true;
  tufts.frustumCulled = false;
  scene.add(tufts);

  // ── 3-G: 재질 그림을 받으면 바닥 그림판(맵 안·밖)을 그 그림으로 다시 그린다. 받기 전·못 받으면 코드 무늬 그대로 ──
  const surfaces = { ready: false, used: false };
  if (M.surfaces) {
    loadSurfaces(M.surfaces.files).then((img) => {
      if (img) {
        for (const [tex, draw] of [[floorTex, (c, w, h) => drawStreet(c, w, h, A, M, img)], [outTex, (c, w, h) => drawOutside(c, w, h, M, OUT, img)]]) {
          const cv = tex.image, c = cv.getContext('2d');
          c.setTransform(1, 0, 0, 1, 0, 0);
          draw(c, cv.width, cv.height);
          tex.needsUpdate = true;
        }
        surfaces.used = true;
      }
      surfaces.ready = true;
    });
  } else surfaces.ready = true;

  const center = new THREE.Vector3();
  const snap = S.follow / 1024 * 4; // 그림자 지도를 몇 칸씩 끊어 옮겨 가장자리가 떨리지 않게 한다
  return {
    scene,
    floor,
    surfaces,
    sun,
    hemi,
    sunDir,
    outerMesh,
    propsMesh,
    signMesh,
    tufts,
    decor: { lamps: M.lamps.length, signs: M.signs.length, trees: trees.length, tufts: spots.length, outer: outer.length / 3 },
    // 화면을 그리기 직전에: 그림자 지도가 사수(와 조준 쪽) 근처를 덮게 해를 옮기고, 카메라 거리에 맞춰 안개를 정한다.
    frame(px, pz, aimX, aimZ, camDist) {
      center.set(Math.round((px + aimX * 2) / snap) * snap, 0, Math.round((pz + aimZ * 2) / snap) * snap);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(sunDir, 40);
      if (camDist) {
        scene.fog.near = camDist + 8;
        scene.fog.far = camDist + 70;
      }
    },
  };
}
