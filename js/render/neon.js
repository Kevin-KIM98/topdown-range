// 네온 거리(3-C)의 장면: 밤 교차로 바닥, 손전등(그림자를 만드는 조명은 이것 하나), 네온 간판 8개와 색 조명 4개, 가로등 4개.
// 건물·차·상자 같은 "막는 것"은 targets.js가 그리고, 여기는 바닥과 빛, 꾸밈만 맡는다.
import * as THREE from 'three';
import { canvasTexture, mergeColored, composeInto } from './util.js';

const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", system-ui, sans-serif';
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

// 밤거리 바닥: 아스팔트, 건물 앞 보도, 가운데 차선, 횡단보도.
function drawStreet(ctx, w, h, A) {
  const size = A.halfWidth * 2;
  const s = w / size;
  const X = (x) => (x + A.halfWidth) * s;
  const Z = (z) => (z - A.back) * s;
  const rect = (x0, z0, x1, z1) => ctx.fillRect(X(x0), Z(z0), (x1 - x0) * s, (z1 - z0) * s);

  ctx.fillStyle = '#2b2d33';
  ctx.fillRect(0, 0, w, h);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 16000; i++) {
    const v = 28 + Math.floor(rnd() * 42);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 8},0.4)`;
    ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
  // 물기 어린 얼룩(조명이 닿으면 번들거려 보인다)
  for (let i = 0; i < 40; i++) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(70,76,92,0.35)');
    g.addColorStop(1, 'rgba(70,76,92,0)');
    ctx.save();
    ctx.translate(rnd() * w, rnd() * h);
    ctx.scale(30 + rnd() * 90, 14 + rnd() * 40);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 보도: 건물을 따라 1m 폭(거리 안쪽 가장자리)
  ctx.fillStyle = '#3d4048';
  for (const sx of [-1, 1]) {
    for (const [z0, z1] of [[A.back, -4], [4, A.front]]) rect(Math.min(sx * 4, sx * 3), z0, Math.max(sx * 4, sx * 3), z1);
    for (const [x0, x1] of [[-A.halfWidth, -4], [4, A.halfWidth]]) rect(x0, Math.min(sx * 4, sx * 3), x1, Math.max(sx * 4, sx * 3));
  }
  // 보도 턱
  ctx.strokeStyle = 'rgba(160,166,180,0.5)';
  ctx.lineWidth = 3;
  for (const sx of [-1, 1]) {
    for (const [z0, z1] of [[A.back, -4], [4, A.front]]) { ctx.beginPath(); ctx.moveTo(X(sx * 3), Z(z0)); ctx.lineTo(X(sx * 3), Z(z1)); ctx.stroke(); }
    for (const [x0, x1] of [[-A.halfWidth, -4], [4, A.halfWidth]]) { ctx.beginPath(); ctx.moveTo(X(x0), Z(sx * 3)); ctx.lineTo(X(x1), Z(sx * 3)); ctx.stroke(); }
  }
  // 가운데 차선(노란 점선): 교차로 안은 비운다
  ctx.strokeStyle = 'rgba(214,170,58,0.8)';
  ctx.lineWidth = 5;
  ctx.setLineDash([34, 28]);
  for (const [a, b] of [[A.back, -6.2], [6.2, A.front]]) {
    ctx.beginPath(); ctx.moveTo(X(0), Z(a)); ctx.lineTo(X(0), Z(b)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(a), Z(0)); ctx.lineTo(X(b), Z(0)); ctx.stroke();
  }
  ctx.setLineDash([]);
  // 횡단보도: 교차로 네 어귀
  ctx.fillStyle = 'rgba(225,228,235,0.78)';
  for (let k = -5; k <= 5; k++) {
    const c = k * 0.56;
    rect(c - 0.16, -5.9, c + 0.16, -4.5);
    rect(c - 0.16, 4.5, c + 0.16, 5.9);
    rect(-5.9, c - 0.16, -4.5, c + 0.16);
    rect(4.5, c - 0.16, 5.9, c + 0.16);
  }
  // 맨홀
  ctx.fillStyle = 'rgba(20,21,25,0.85)';
  for (const [x, z] of [[1.6, 1.4], [-1.2, -8.2], [9.4, 0.9]]) { ctx.beginPath(); ctx.arc(X(x), Z(z), 0.38 * s, 0, Math.PI * 2); ctx.fill(); }
}

// 간판 그림: 한 장에 8줄(간판마다 한 줄). 어두운 바탕 + 빛나는 테두리와 글자.
function drawSigns(ctx, w, h, signs, colors) {
  const rowH = h / signs.length;
  signs.forEach((sign, i) => {
    const y = i * rowH;
    const c = hex(colors[sign.color]);
    ctx.fillStyle = '#0b0c12';
    ctx.fillRect(0, y, w, rowH);
    ctx.shadowColor = c;
    ctx.shadowBlur = 22;
    ctx.strokeStyle = c;
    ctx.lineWidth = 9;
    ctx.strokeRect(16, y + 14, w - 32, rowH - 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 ${Math.floor(rowH * 0.6)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sign.text, w / 2, y + rowH / 2 + 4);
    ctx.shadowBlur = 10;
    ctx.fillStyle = c;
    ctx.globalAlpha = 0.55;
    ctx.fillText(sign.text, w / 2, y + rowH / 2 + 4);
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  });
}

export function createNeonScene(config, renderer) {
  const M = config.maps.neon;
  const A = config.arena;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05060a);
  scene.fog = new THREE.Fog(0x05060a, 20, 46);

  // 밤: 전체는 어둡게만 보인다.
  const ambient = new THREE.HemisphereLight(0x55689c, 0x0b0b12, M.ambient);
  scene.add(ambient);

  // ── 바닥 ──
  const floorTex = canvasTexture(2048, 2048, (ctx, w, h) => drawStreet(ctx, w, h, A));
  floorTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const size = A.halfWidth * 2 + 1;
  floorTex.repeat.set(1, 1);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(A.halfWidth * 2, A.front - A.back),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.72, metalness: 0.05 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (A.back + A.front) / 2);
  floor.receiveShadow = true;
  scene.add(floor);
  // 맵 밖(벽 너머)은 어두운 판으로 덮는다.
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(size + 40, size + 40), new THREE.MeshBasicMaterial({ color: 0x05060a }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.set(0, -0.02, (A.back + A.front) / 2);
  scene.add(outside);

  // ── 손전등: 그림자를 만드는 조명은 이것 하나(1024) ──
  const F = M.flashlight;
  const flashlight = new THREE.SpotLight(0xfff1d6, F.intensity, F.distance, F.angle, F.penumbra, 1.4);
  flashlight.castShadow = true;
  flashlight.shadow.mapSize.set(1024, 1024);
  flashlight.shadow.camera.near = 0.3;
  flashlight.shadow.camera.far = F.distance;
  flashlight.shadow.bias = -0.0015;
  flashlight.shadow.normalBias = 0.03;
  scene.add(flashlight, flashlight.target);

  // ── 네온 색 조명 4개(그림자 없음) ──
  const neonLights = M.lights.map((l) => {
    const light = new THREE.PointLight(M.colors[l.color], M.neonLight.intensity, M.neonLight.distance, 1.8);
    light.position.set(l.x, l.y, l.z);
    scene.add(light);
    return light;
  });

  // ── 네온 간판 8개: 화면 쪽(+z)을 보고 위로 조금 젖혀져 있어, 위에서 내려다봐도 글자가 보인다 ──
  const tilt = -0.6; // 뒤로 젖힌 각도(라디안)
  const signTex = canvasTexture(512, 128 * M.signs.length, (ctx, w, h) => drawSigns(ctx, w, h, M.signs, M.colors));
  signTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const pos = [], uv = [], idx = [];
  const signPlaces = [];
  M.signs.forEach((sign, i) => {
    const w = sign.w || 2.3, hgt = sign.h || 0.95;
    const building = sign.roof ? 1.2 : 3.0;
    const y = sign.roof ? building + hgt * 0.5 + 0.05 : 2.35; // 낮은 건물은 지붕 위에 세운다
    const z = sign.roof ? sign.z + 0.3 : sign.z + 0.45; // 벽(또는 지붕 끝)에서 조금 앞으로
    const cy = Math.cos(tilt), sy = Math.sin(tilt);
    const v0 = 1 - (i + 1) / M.signs.length, v1 = 1 - i / M.signs.length;
    const base = pos.length / 3;
    for (const [dx, dy, u, v] of [[-w / 2, -hgt / 2, 0, v0], [w / 2, -hgt / 2, 1, v0], [w / 2, hgt / 2, 1, v1], [-w / 2, hgt / 2, 0, v1]]) {
      pos.push(sign.x + dx, y + dy * cy, z + dy * sy); // x축으로 젖힘: 위쪽 가장자리가 뒤(-z)로 간다
      uv.push(u, v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    signPlaces.push({ x: sign.x, y, z, color: sign.color });
  });
  const signGeo = new THREE.BufferGeometry();
  signGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  signGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  signGeo.setIndex(idx);
  const signMesh = new THREE.Mesh(signGeo, new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, side: THREE.DoubleSide, fog: false }));
  signMesh.frustumCulled = false;
  scene.add(signMesh);

  // ── 바닥에 번지는 색 빛 무늬(간판 8 + 가로등 4): 조명이 아니라 바닥에 덧그리는 그림 ──
  const glowTex = canvasTexture(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  const glowCount = M.signs.length + M.lamps.length;
  const glowMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false }),
    glowCount,
  );
  glowMesh.frustumCulled = false;
  glowMesh.renderOrder = 1;
  const color = new THREE.Color();
  const glowPlaces = [];
  M.signs.forEach((sign, i) => {
    // 간판 앞(화면 쪽) 바닥. 지붕 위 간판은 건물 앞 거리 쪽으로 번진다.
    const gz = sign.roof ? sign.z - 1.6 : sign.z + 1.5;
    composeInto(glowMesh.instanceMatrix.array, i, sign.x, 0.03 + i * 0.001, gz, 0, 0, 0, 1, 5.2, 1, 3.6);
    glowMesh.setColorAt(i, color.set(M.colors[sign.color]).multiplyScalar(0.5));
    glowPlaces.push({ x: sign.x, z: gz, color: sign.color });
  });
  M.lamps.forEach((lamp, k) => {
    const i = M.signs.length + k;
    const tx = lamp.x - Math.sign(lamp.x) * 0.9, tz = lamp.z - Math.sign(lamp.z) * 0.9; // 가로등 머리 아래
    composeInto(glowMesh.instanceMatrix.array, i, tx, 0.045 + k * 0.001, tz, 0, 0, 0, 1, 4.4, 1, 4.4);
    glowMesh.setColorAt(i, color.set(0xffd9a0).multiplyScalar(0.32));
  });
  glowMesh.instanceMatrix.needsUpdate = true;
  glowMesh.instanceColor.needsUpdate = true;
  scene.add(glowMesh);

  // ── 가로등 4개: 기둥·팔(어두운 쇠) + 빛나는 머리 ──
  const poles = [];
  const heads = [];
  for (const lamp of M.lamps) {
    const dx = -Math.sign(lamp.x), dz = -Math.sign(lamp.z); // 교차로 쪽으로 팔을 뻗는다
    poles.push({ geometry: new THREE.CylinderGeometry(0.06, 0.08, 3.4, 8), color: 0x1a1c21, matrix: new THREE.Matrix4().makeTranslation(lamp.x, 1.7, lamp.z) });
    poles.push({ geometry: new THREE.BoxGeometry(0.07, 0.07, 1.3), color: 0x1a1c21, matrix: new THREE.Matrix4().makeTranslation(lamp.x + dx * 0.45, 3.38, lamp.z + dz * 0.45).multiply(new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz))) });
    heads.push({ geometry: new THREE.BoxGeometry(0.42, 0.1, 0.42), color: 0xffe2ae, matrix: new THREE.Matrix4().makeTranslation(lamp.x + dx * 0.9, 3.3, lamp.z + dz * 0.9) });
  }
  const poleMesh = new THREE.Mesh(mergeColored(poles), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 }));
  const headMesh = new THREE.Mesh(mergeColored(heads), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }));
  scene.add(poleMesh, headMesh);

  return {
    scene,
    floor,
    ambient,
    flashlight,
    neonLights,
    signMesh,
    glowMesh,
    headMesh,
    signPlaces,
    glowPlaces,
    // 화면을 그리기 직전에: 손전등을 총 앞에 두고 조준 방향을 비춘다.
    frame(px, pz, aimX, aimZ) {
      flashlight.position.set(px + aimX * F.forward, F.height, pz + aimZ * F.forward);
      flashlight.target.position.set(px + aimX * F.aimAhead, 0.2, pz + aimZ * F.aimAhead);
    },
  };
}
