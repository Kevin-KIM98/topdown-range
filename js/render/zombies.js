// 좀비 그리기(3-A): 종류별 InstancedMesh 하나씩(걷는·뛰는·덩치), 쓰러진 자리의 얼룩.
// 4단계: 바닥의 시야 부채꼴(평소 흰색 → 들킬수록 노랑·주황), 머리 위 ?(의심)·!(발견) 표시. 벽의 출입구는 없어졌다.
// 임시 모델(캡슐 몸통 + 머리 + 앞으로 뻗은 팔)이고, 걷는 흔들림·때리기·쓰러짐은 인스턴스 변형으로 표현한다.
import * as THREE from 'three';
import { Ring } from '../sim/pool.js';
import { composeInto, hideInstance, mergeColored, canvasTexture, barMatrix } from './util.js';

// 실사 좀비 모델(4단계 16번): 걷는 동작을 자세 여러 장으로 미리 구운 자료(tools/zombie-model.cjs)를 읽는다.
// 자세마다 도형 하나 — 그림 좌표와 삼각형은 함께 쓰고, 위치·법선만 자세마다 다르다. 모델은 +x를 보고 발이 y = 0, 키가 1이다.
// 질감 주소를 안 주면 질감은 읽지 않는다(달리기 자세는 걷는 모델의 질감을 같이 쓴다).
async function loadZombieModel(url, textureUrl) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`모델 자료를 받지 못함(${res.status})`);
  const d = await res.json();
  const bytes = (s) => { const t = atob(s); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
  const qp = new Uint16Array(bytes(d.pos).buffer);
  const qn = new Int8Array(bytes(d.nor).buffer);
  const uv = new THREE.BufferAttribute(new Float32Array(bytes(d.uv).buffer), 2);
  const ib = bytes(d.idx).buffer;
  const index = new THREE.BufferAttribute(d.verts < 65536 ? new Uint16Array(ib) : new Uint32Array(ib), 1);
  const n = d.verts * 3;
  const size = [d.max[0] - d.min[0], d.max[1] - d.min[1], d.max[2] - d.min[2]];
  const geometries = [];
  for (let f = 0; f < d.frames; f++) {
    const pos = new Float32Array(n);
    for (let i = 0; i < n; i++) { const c = i % 3; pos[i] = d.min[c] + (qp[f * n + i] / 65535) * size[c]; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(qn.slice(f * n, (f + 1) * n), 3, true));
    g.setAttribute('uv', uv);
    g.setIndex(index);
    geometries.push(g);
  }
  let texture = null;
  if (textureUrl) {
    texture = await new THREE.TextureLoader().loadAsync(textureUrl);
    texture.flipY = false; // 자료의 그림 좌표는 glTF 방식
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  return { geometries, texture, stride: d.stride || 0.4, frames: d.frames };
}

// 몸집(k)에 맞춘 좀비 도형. 모델은 +x 방향을 본다.
function zombieGeometry(k, shirt, skin) {
  const up = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  return mergeColored([
    { geometry: new THREE.CapsuleGeometry(0.25 * k, 0.6 * k, 4, 12), color: shirt, matrix: up(0, 0.6 * k, 0) },
    { geometry: new THREE.SphereGeometry(0.17 * k, 12, 9), color: skin, matrix: up(0.03 * k, 1.3 * k, 0) },
    // 앞으로 뻗은 두 팔
    { geometry: new THREE.BoxGeometry(1, 1, 1), color: skin, matrix: barMatrix(0.0 * k, 1.1 * k, 0.2 * k, 0.45 * k, 1.05 * k, 0.24 * k, 0.1 * k, 0.1 * k) },
    { geometry: new THREE.BoxGeometry(1, 1, 1), color: skin, matrix: barMatrix(0.0 * k, 1.1 * k, -0.2 * k, 0.45 * k, 1.05 * k, -0.24 * k, 0.1 * k, 0.1 * k) },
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

// opts.model = 실사 좀비 모델을 쓸 것인가. 불러오는 동안, 그리고 못 불러왔을 때는 도형 좀비가 그대로 보인다.
export function createZombiesView(config, scene, world, opts = {}) {
  const Z = config.zombie;
  const EMERGE = (config.reinforce && config.reinforce.emergeTime) || 0.5; // 8단계: 벽에서 나오는 시간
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

  // ── 실사 모델(16번): 자세마다 InstancedMesh 하나. 좀비는 걸음에 맞는 자세 한 장을 골라 쓴다 ──
  const G = config.zombieModel;
  let real = null; // 걷는 자세 묶음 { meshes: [자세별], used: [자세별 개수], frames, stride }
  let run = null; // 달리기 자세 묶음(17번). 같은 모양. 못 받으면 null — 뛰는 좀비도 걷는 자세로 보인다
  let failed = false, runFailed = false;
  const phase = new Float32Array(L.zombies); // 걸음 동작의 어디쯤인가(0~1)
  const lastX = new Float32Array(L.zombies), lastZ = new Float32Array(L.zombies);
  const gait = new Uint8Array(L.zombies); // 0 = 걷는 자세, 1 = 달리기 자세
  const slowFor = new Float32Array(L.zombies); // 달리다가 느려진 지 몇 초(잠깐 멈칫할 때 자세가 튀지 않게)
  let lastNow = -1;
  const R = G && G.run;
  if (opts.model && G) {
    const poseSet = (m, mat) => {
      const list = m.geometries.map((geo) => {
        const mesh = new THREE.InstancedMesh(geo, mat, L.zombies);
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.count = 0;
        mesh.setColorAt(0, color.setRGB(1, 1, 1));
        scene.add(mesh);
        return mesh;
      });
      return { meshes: list, used: list.map(() => 0), frames: m.frames, stride: m.stride };
    };
    loadZombieModel(G.url, G.texture).then((m) => {
      const mat = new THREE.MeshStandardMaterial({ map: m.texture, roughness: 0.9, metalness: 0, emissive: 0xffffff, emissiveMap: m.texture, emissiveIntensity: G.glow || 0 });
      for (let i = 0; i < L.zombies; i++) phase[i] = (i * 0.377) % 1;
      real = poseSet(m, mat);
      if (!R) return null;
      // 달리기 자세: 꼭짓점·그림 좌표는 제 것, 질감은 걷는 모델의 것을 같이 쓴다(따로 주면 그것을 쓴다).
      return loadZombieModel(R.url, R.texture || null).then((r) => {
        const rmat = r.texture ? new THREE.MeshStandardMaterial({ map: r.texture, roughness: 0.9, metalness: 0, emissive: 0xffffff, emissiveMap: r.texture, emissiveIntensity: G.glow || 0 }) : mat;
        run = poseSet(r, rmat);
      }).catch((err) => {
        runFailed = true;
        console.warn(`좀비 달리기 동작을 불러오지 못해 걷는 동작으로 대신합니다: ${err && err.message ? err.message : err}`);
      });
    }).catch((err) => {
      failed = true;
      console.warn(`좀비 모델을 불러오지 못해 도형 좀비로 대신합니다: ${err && err.message ? err.message : err}`);
    });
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

  // ── 시야 부채꼴(4단계): 좀비가 보는 범위를 바닥에 옅게 그린다. 모델은 +x 방향을 본다 ──
  const V = config.stealth.vision;
  const half = (V.halfAngle * Math.PI) / 180;
  // 6단계: 부채꼴을 은폐물(건물·차·방벽·상자·담)에서 끊어 그린다 → 부채꼴이 닿지 않는 그늘이 숨을 자리다.
  // 좀비마다 광선 SEG+1개를 쏘아 막히는 거리까지만 그린다. 좀비 전체를 Mesh 하나로(그리기 호출 1번).
  const SEG = 28;
  const FAN_VERTS = SEG + 2; // 가운데 + 테두리
  const fanPos = new Float32Array(L.zombies * FAN_VERTS * 3);
  const fanCol = new Float32Array(L.zombies * FAN_VERTS * 3);
  const fanIdx = [];
  for (let k = 0; k < L.zombies; k++) for (let i = 1; i <= SEG; i++) fanIdx.push(k * FAN_VERTS, k * FAN_VERTS + i + 1, k * FAN_VERTS + i);
  const fanGeo = new THREE.BufferGeometry();
  fanGeo.setAttribute('position', new THREE.BufferAttribute(fanPos, 3).setUsage(THREE.DynamicDrawUsage));
  fanGeo.setAttribute('color', new THREE.BufferAttribute(fanCol, 3).setUsage(THREE.DynamicDrawUsage));
  fanGeo.setIndex(fanIdx);
  fanGeo.setDrawRange(0, 0);
  const coneMesh = new THREE.Mesh(fanGeo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.26, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  coneMesh.count = 0; // 그린 부채꼴 수(점검용)
  coneMesh.frustumCulled = false;
  coneMesh.renderOrder = 3;
  scene.add(coneMesh);
  const near = []; // 좀비 한 마리의 시야 거리 안에 걸치는 은폐물(광선마다 전부 훑지 않게 먼저 추린다)
  // (x,z)에서 (dx,dz) 방향으로 max까지 가다가 은폐물에 막히는 거리. 규칙(stealth.js의 sightClear)과 같은 것이 가린다: 가스통만 빼고 전부.
  function sightLength(x, z, dx, dz, max) {
    let best = max;
    for (let k = 0; k < near.length; k++) {
      const b = near[k];
      let t0 = 0, t1 = best;
      if (Math.abs(dx) < 1e-9) { if (x < b.minX || x > b.maxX) continue; }
      else {
        let a = (b.minX - x) / dx, c = (b.maxX - x) / dx;
        if (a > c) { const t = a; a = c; c = t; }
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        if (t0 > t1) continue;
      }
      if (Math.abs(dz) < 1e-9) { if (z < b.minZ || z > b.maxZ) continue; }
      else {
        let a = (b.minZ - z) / dz, c = (b.maxZ - z) / dz;
        if (a > c) { const t = a; a = c; c = t; }
        if (a > t0) t0 = a;
        if (c < t1) t1 = c;
        if (t0 > t1) continue;
      }
      best = t0;
    }
    return best;
  }
  // slot번 부채꼴을 (x,z)에서 facing 쪽으로 그린다(색 r,g,b).
  function writeFan(slot, x, z, facing, r, g, b) {
    const solids = world.targets.solids;
    const R = V.range;
    near.length = 0;
    for (let k = 0; k < solids.length; k++) {
      const s = solids[k];
      if (!s.active || s.kind === 'canister') continue;
      if (s.minX > x + R || s.maxX < x - R || s.minZ > z + R || s.maxZ < z - R) continue;
      near.push(s);
    }
    let o = slot * FAN_VERTS * 3;
    fanPos[o] = x; fanPos[o + 1] = 0.045; fanPos[o + 2] = z;
    fanCol[o] = r; fanCol[o + 1] = g; fanCol[o + 2] = b;
    for (let i = 0; i <= SEG; i++) {
      const a = facing - half + (2 * half * i) / SEG;
      const dx = Math.cos(a), dz = Math.sin(a);
      const len = sightLength(x, z, dx, dz, R);
      o += 3;
      fanPos[o] = x + dx * len; fanPos[o + 1] = 0.045; fanPos[o + 2] = z + dz * len;
      fanCol[o] = r; fanCol[o + 1] = g; fanCol[o + 2] = b;
    }
  }

  // ── 6단계: 자동 조준 고리. 표적 좀비의 발밑에서 천천히 도는 붉은 조준 표시(그리기 호출 1번) ──
  const lockTex = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 9;
    for (let k = 0; k < 4; k++) { // 네 토막으로 끊긴 고리
      const a = (k * Math.PI) / 2 + 0.3;
      ctx.beginPath(); ctx.arc(w / 2, h / 2, 50, a, a + Math.PI / 2 - 0.6); ctx.stroke();
    }
    ctx.lineWidth = 7;
    for (let k = 0; k < 4; k++) { // 안쪽을 가리키는 눈금
      const a = (k * Math.PI) / 2;
      ctx.beginPath(); ctx.moveTo(w / 2 + Math.cos(a) * 58, h / 2 + Math.sin(a) * 58); ctx.lineTo(w / 2 + Math.cos(a) * 40, h / 2 + Math.sin(a) * 40); ctx.stroke();
    }
  });
  const lockMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: lockTex, color: 0xff4a32, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
  }));
  lockMesh.visible = false;
  lockMesh.frustumCulled = false;
  lockMesh.renderOrder = 19;
  scene.add(lockMesh);

  // ── 머리 위 표시: ?(의심, 노랑)와 !(발견, 빨강). 카메라를 마주 보는 작은 판 ──
  const markTexture = (ch, fill) => canvasTexture(64, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.font = '900 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(10,10,12,0.9)';
    ctx.strokeText(ch, w / 2, h / 2 + 3);
    ctx.fillStyle = fill;
    ctx.fillText(ch, w / 2, h / 2 + 3);
  });
  const markMesh = (ch, fill) => {
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: markTexture(ch, fill), transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false }), L.zombies);
    m.count = 0;
    m.frustumCulled = false;
    m.renderOrder = 20;
    scene.add(m);
    return m;
  };
  const suspectMesh = markMesh('?', '#ffd23a');
  const alertMesh = markMesh('!', '#ff4a3a');
  // 6단계: 자동 조준 표적의 머리 위 표시(아래를 가리키는 붉은 세모). ?·! 표시가 있으면 그 위에 뜬다.
  const lockMark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map: canvasTexture(64, 64, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.beginPath(); ctx.moveTo(12, 16); ctx.lineTo(w - 12, 16); ctx.lineTo(w / 2, h - 10); ctx.closePath();
      ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(10,10,12,0.9)'; ctx.stroke();
      ctx.fillStyle = '#ff4a32'; ctx.fill();
    }),
    transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false,
  }));
  lockMark.visible = false;
  lockMark.frustumCulled = false;
  lockMark.renderOrder = 21;
  scene.add(lockMark);
  const camQ = { x: 0, y: 0, z: 0, w: 1 }; // 카메라의 방향(판이 카메라를 마주 보게)

  // ── 소리 고리: 총소리·폭발이 어디까지 들리는지 바닥에 번지는 고리로 보여 준다(동시에 6개까지) ──
  const NOISE = 6, NOISE_TIME = 0.7;
  const noises = Array.from({ length: NOISE }, () => ({ x: 0, z: 0, r: 0, at: -1e9 }));
  let noiseNext = 0;
  const noiseMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.965, 1, 64).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }),
    NOISE,
  );
  noiseMesh.frustumCulled = false;
  noiseMesh.renderOrder = 5;
  for (let i = 0; i < NOISE; i++) { hideInstance(noiseMesh.instanceMatrix.array, i); noiseMesh.setColorAt(i, color.setRGB(0, 0, 0)); }
  scene.add(noiseMesh);
  const HEAD = { walker: 1.0, runner: 0.88, brute: 1.55 };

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
    coneMesh,
    lockMesh,
    lockMark,
    noiseMesh,
    suspectMesh,
    alertMesh,
    get stains() { return stainRing.used; },
    get drawn() { return real ? real.used.reduce((a, b) => a + b, 0) + (run ? run.used.reduce((a, b) => a + b, 0) : 0) : used.walker + used.runner + used.brute; },
    // 실사 모델의 상태(점검용): ready = 다 불러왔다, failed = 못 불러와 도형으로 대신한다, poses = 지금 쓰이는 자세 수
    get model() {
      return {
        ready: !!real, failed, frames: real ? real.frames : 0, poses: real ? real.used.filter((n) => n > 0).length : 0,
        run: { ready: !!run, failed: runFailed, frames: run ? run.frames : 0, poses: run ? run.used.filter((n) => n > 0).length : 0, drawn: run ? run.used.reduce((x, y) => x + y, 0) : 0 },
      };
    },
    // 점검용: i번 좀비가 지금 달리기 자세인가
    runningOf(i) { return !!(run && i >= 0 && gait[i] === 1); },
    // i번 좀비가 지금 쓰는 자세 번호(점검용). 실사 모델이 없으면 -1.
    poseOf(i) { return real && i >= 0 ? Math.min(real.frames - 1, Math.floor(phase[i] * real.frames)) : -1; },
    // 카메라 방향을 알려 준다(맵마다 한 번): 머리 위 표시가 카메라를 마주 본다.
    // (x,z)에서 반경 r까지 들리는 소리가 났다.
    addNoise(x, z, r) {
      const n = noises[noiseNext];
      noiseNext = (noiseNext + 1) % NOISE;
      n.x = x; n.z = z; n.r = r; n.at = world.time;
    },
    setCamera(camera) { camQ.x = camera.quaternion.x; camQ.y = camera.quaternion.y; camQ.z = camera.quaternion.z; camQ.w = camera.quaternion.w; },

    // 쓰러진 자리에 얼룩을 남긴다.
    addStain(x, z, type, y = 0) {
      const i = stainRing.next();
      const size = Z.stainSize * (type === 'brute' ? 1.6 : 1) * (0.85 + Math.random() * 0.4);
      const yaw = Math.random() * Math.PI * 2;
      composeInto(stainMesh.instanceMatrix.array, i, x, y + 0.016 + i * 0.0003, z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), size, 1, size);
      const c = 0.8 + Math.random() * 0.4;
      stainMesh.setColorAt(i, color.setRGB(0.2 * c, 0.34 * c, 0.14 * c));
      stainMesh.count = stainRing.used;
      stainMesh.instanceMatrix.needsUpdate = true;
      stainMesh.instanceColor.needsUpdate = true;
    },

    reset() {
      stainRing.reset();
      stainMesh.count = 0;
      for (const n of noises) n.at = -1e9;
    },

    // 화면을 그리기 직전에. alpha = 스텝 사이 보간 비율(0~1)
    frame(alpha) {
      used.walker = 0; used.runner = 0; used.brute = 0;
      let cones = 0, nSuspect = 0, nAlert = 0;
      const target = world.stealth.target;
      const calmView = world.game.mode === 'mission';
      const now = world.time;
      const list = zs.list;
      if (real) real.used.fill(0);
      if (run) run.used.fill(0);
      const dtNow = lastNow < 0 ? 0 : Math.max(0, Math.min(0.1, now - lastNow));
      lastNow = now;
      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (!z.live || z.inside > 0) continue; // 9단계: 계단을 오르내리는 중에는 보이지 않는다
        const by = z.level === 1 && world.roof ? world.roof.height : 0; // 옥상에 올라온 좀비
        const x = z.prevX + (z.x - z.prevX) * alpha;
        const zz = z.prevZ + (z.z - z.prevZ) * alpha;
        const tall = Z.types[z.type].tall || 1;
        let mesh, slot, size = 1;
        if (real) {
          // 걸은 거리만큼 걸음 동작을 돌린다(서 있으면 그 자세로 멈춘다). 너무 빨리 돌지 않게 1초에 maxRate바퀴까지만.
          const moved = Math.hypot(x - lastX[i], zz - lastZ[i]);
          lastX[i] = x; lastZ[i] = zz;
          // 17번: 뛰는 좀비는 빨리 움직일 때 달리기 자세를 쓴다. 서 있거나 천천히 걸을 때, 다리를 맞아 절뚝거릴 때는 걷는 자세.
          if (run && R.types.includes(z.type) && !z.limp && !z.dying && moved < 1 && dtNow > 0) {
            const v = moved / dtNow;
            if (v >= R.from) { gait[i] = 1; slowFor[i] = 0; }
            else if (gait[i] && v < R.until) { slowFor[i] += dtNow; if (slowFor[i] > R.hold) gait[i] = 0; }
          } else if (!z.dying) gait[i] = 0;
          const set = gait[i] && run ? run : real;
          if (moved < 1 && !z.dying) {
            const stretch = set === run ? (R.stretch || 1) : (G.stretch[z.type] || 1);
            phase[i] = (phase[i] + Math.min(moved / (set.stride * Z.height * tall * stretch), (set === run ? R.maxRate : G.maxRate) * dtNow)) % 1;
          }
          const f = Math.min(set.frames - 1, Math.floor(phase[i] * set.frames));
          mesh = set.meshes[f];
          slot = set.used[f]++;
          size = Z.height * tall;
        } else {
          mesh = meshes[z.type];
          slot = used[z.type]++;
        }
        let lean = 0, sway = 0, y = 0, scaleY = 1;
        if (z.dying) {
          // 뒤로 넘어간 뒤, 사라지기 직전에 바닥으로 가라앉는다.
          const fall = Math.min(1, z.deadFor / Z.fallTime);
          lean = (1 - (1 - fall) * (1 - fall)) * 1.45;
          if (z.zone === 'head') sway = Math.sin(z.index * 2.4) * 0.5 * fall; // 머리를 맞으면 비틀리며 넘어간다
          const left = Z.fallTime + Z.corpseTime - z.deadFor;
          if (left < 0.5) scaleY = Math.max(0.02, left / 0.5);
        } else {
          // 걷는 흔들림: 걸음마다 좌우로 기우뚱, 살짝 앞으로 숙인 자세
          const step = (x * 1.9 + zz * 2.3 + i) * 2.2;
          if (real) {
            // 실사 모델은 걷는 동작이 흔들림을 대신한다(뛰는 좀비만 앞으로 숙인다. 달리기 자세는 동작에 숙임이 들어 있어 조금만).
            lean = z.type === 'runner' ? (gait[i] && run ? -(R.lean || 0) : -0.22) : 0;
          } else {
            sway = Math.sin(step) * (z.type === 'runner' ? 0.16 : 0.1);
            y = Math.abs(Math.sin(step)) * 0.04;
            lean = z.type === 'runner' ? -0.3 : -0.1;
          }
          if (z.windup >= 0) {
            lean = 0.3 * (1 - z.windup / Z.attackWindup); // 때리기 전: 뒤로 젖힌다
          } else {
            const T = Z.types[z.type];
            const since = now - (z.nextAttackAt - T.attackInterval + Z.attackWindup); // 때린 뒤 지난 시간
            if (since >= 0 && since < 0.18) lean = -0.55 * (1 - since / 0.18); // 때리는 순간: 앞으로 덮친다
          }
          if (z.stagger > 0) lean = 0.25; // 맞고 멈칫
          // 15번: 다리를 맞으면 몸을 숙이고 크게 절뚝거린다. 팔을 맞으면 그쪽 어깨가 처진다.
          if (z.limp) {
            lean = z.stagger > 0 ? -1.0 : -0.5; // 고꾸라졌다가 숙인 채로 온다
            sway = Math.sin(step) * 0.3 + 0.12;
            y = 0;
            scaleY = 0.86;
          }
          if (z.armL || z.armR) sway += ((z.armR ? 1 : 0) - (z.armL ? 1 : 0)) * 0.16;
          if (z.takedown >= 0) lean = 0.5; // 뒤에서 붙잡혔다
          // 4단계: 시야 부채꼴과 머리 위 표시
          if (calmView && z.takedown < 0) {
            const hy = 1.95 * HEAD[z.type] + by;
            if (z.state === 'alert') {
              composeInto(alertMesh.instanceMatrix.array, nAlert++, x, hy, zz, camQ.x, camQ.y, camQ.z, camQ.w, 0.75, 0.75, 0.75);
            } else {
              // 들킴 게이지가 찰수록 흰색 → 노랑 → 주황. 은폐물에서 끊어 그린다(6단계).
              const g = Math.min(1, z.gauge);
              // 시야 부채꼴은 땅의 좀비만 그린다(옥상의 좀비는 머리 위 표시만).
              if (by === 0) {
                if (z.state === 'suspect') writeFan(cones, x, zz, z.facing, 1.6, 1.25 - g * 0.6, 0.2);
                else writeFan(cones, x, zz, z.facing, 1 + g * 0.6, 1 - g * 0.1, 1 - g * 0.9);
                cones += 1;
              }
              if (z.state === 'suspect') composeInto(suspectMesh.instanceMatrix.array, nSuspect++, x, hy, zz, camQ.x, camQ.y, camQ.z, camQ.w, 0.75, 0.75, 0.75);
            }
          }
        }
        // 8단계: 증원으로 나오는 좀비는 벽 쪽에서 작게 시작해 걸어 나오며 제 크기가 된다.
        let px = x, pz = zz;
        if (z.emerge > 0 && !z.dying) {
          const k = 1 - Math.min(1, z.emerge / EMERGE);
          size *= 0.35 + 0.65 * k;
          px -= z.emergeX * (1 - k) * 0.6;
          pz -= z.emergeZ * (1 - k) * 0.6;
          lean = -0.35 * (1 - k);
        }
        pose(-(z.facing + (z.spin || 0)), lean, sway);
        composeInto(mesh.instanceMatrix.array, slot, px, y + by, pz, q.x, q.y, q.z, q.w, size, size * scaleY, size);
        // 맞은 직후에는 잠깐 밝게 번쩍인다.
        const flash = now - z.hitAt < 0.07 && !z.dying;
        // 은밀 제거할 수 있는 좀비는 살짝 초록빛으로 밝힌다.
        if (flash) color.setRGB(2.4, 2.4, 2.4);
        else if (z.index === target && !z.dying) color.setRGB(0.85, 1.7, 0.95);
        else color.setRGB(1, 1, 1);
        if (real) { const t = G.tint[z.type]; color.r *= t[0]; color.g *= t[1]; color.b *= t[2]; } // 실사 모델은 종류를 색으로도 구분한다
        mesh.setColorAt(slot, color);
      }
      for (let i = 0; i < NOISE; i++) {
        const n = noises[i];
        const k = (now - n.at) / NOISE_TIME;
        if (k < 0 || k >= 1) { hideInstance(noiseMesh.instanceMatrix.array, i); continue; }
        const r = n.r * (1 - (1 - k) * (1 - k));
        composeInto(noiseMesh.instanceMatrix.array, i, n.x, 0.05, n.z, 0, 0, 0, 1, r, 1, r);
        const f = (1 - k) * 0.5;
        noiseMesh.setColorAt(i, color.setRGB(f, f * 0.85, f * 0.5));
      }
      noiseMesh.instanceMatrix.needsUpdate = true;
      noiseMesh.instanceColor.needsUpdate = true;
      coneMesh.count = cones;
      fanGeo.setDrawRange(0, cones * SEG * 3);
      fanGeo.attributes.position.needsUpdate = true;
      fanGeo.attributes.color.needsUpdate = true;
      // 6단계: 자동 조준 고리
      const lock = world.autoAim && world.autoAim.index >= 0 ? list[world.autoAim.index] : null;
      lockMesh.visible = !!(lock && lock.live && !lock.dying);
      if (lockMesh.visible) {
        const ly = lock.level === 1 && world.roof ? world.roof.height : 0;
        const lx = lock.prevX + (lock.x - lock.prevX) * alpha, lz = lock.prevZ + (lock.z - lock.prevZ) * alpha;
        const size = (lock.radius + 0.42) * 2 * (1 + Math.sin(now * 6) * 0.05);
        lockMesh.position.set(lx, ly + 0.07, lz);
        lockMesh.rotation.y = now * 1.4;
        lockMesh.scale.set(size, 1, size);
        const marked = lock.state !== 'idle' && lock.takedown < 0; // ?·! 표시가 이미 떠 있다
        lockMark.position.set(lx, ly + 1.95 * HEAD[lock.type] + (marked ? 0.62 : 0.05) + Math.sin(now * 6) * 0.04, lz);
        lockMark.quaternion.set(camQ.x, camQ.y, camQ.z, camQ.w);
        lockMark.scale.set(0.42, 0.42, 0.42);
      }
      lockMark.visible = lockMesh.visible;
      suspectMesh.count = nSuspect; suspectMesh.instanceMatrix.needsUpdate = true;
      alertMesh.count = nAlert; alertMesh.instanceMatrix.needsUpdate = true;
      for (const type of Object.keys(meshes)) {
        const mesh = meshes[type];
        mesh.count = used[type];
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      for (const set of [real, run]) {
        if (!set) continue;
        for (let f = 0; f < set.frames; f++) {
          const mesh = set.meshes[f];
          mesh.count = set.used[f];
          if (!mesh.count) continue; // 쓰이지 않는 자세는 그리지 않는다(그리기 호출도 없다)
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
