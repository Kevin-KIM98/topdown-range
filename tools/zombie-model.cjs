// 받은 좀비 모델(.glb: 뼈대 + 걷는 동작)을 게임용으로 바꾼다(기획서 4단계 16번).
// 뼈대로 움직이는 모델을 좀비 수만큼 따로 그리면 그리기 호출이 너무 늘어서, 걷는 동작을 자세 N장으로 미리 구워 둔다.
// 게임은 자세마다 InstancedMesh 하나로 그리고, 좀비는 걸음에 맞는 자세 한 장을 골라 쓴다.
//
//   node tools/zombie-model.cjs <받은.glb | 주인공식 .json> <이름> [--frames 12] [--tex 1024] [--yaw 0] [--clip 0] [--preview 그림.png]
//     --frames  구울 자세 수(동작 한 바퀴를 이만큼으로 나눈다)
//     --yaw     모델이 보는 방향을 돌린다(도). 결과는 +x를 보고, 발이 y = 0, 키가 1이 되게 맞춘다
//     --preview 구운 자세를 한 줄로 세워 그린 그림(방향·모양 확인용. --side 를 붙이면 옆에서 본다)
//     --range   구울 구간(초, "시작,끝"). 안 주면 걸음 한 바퀴를 찾아 그 구간만 굽는다
//     --height  키 1로 삼을 원본 높이. 같은 모델의 다른 동작(달리기)을 구울 때, 먼저 구운 동작이 찍어 준 height 값을 넣어 크기를 똑같이 맞춘다
//               (안 주면 이 동작에서 가장 높이 올라간 점이 키 1이 된다 — 몸을 숙인 동작은 그만큼 크게 구워진다)
// 결과: assets/models/<이름>.json(자세별 꼭짓점·법선, 그림 좌표, 삼각형) + assets/models/<이름>.jpg(질감)
// 로컬 서버가 8002번에 떠 있어야 한다(저장소의 three.js를 쓴다): python3 -m http.server 8002
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const [src, name] = args;
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i === -1 ? d : args[i + 1]; };
if (!src || !name) { console.error('쓰는 법: node tools/zombie-model.cjs <받은.glb> <이름> [--frames 12] [--tex 1024] [--yaw 0] [--preview 그림.png]'); process.exit(1); }
const FRAMES = Number(opt('frames', 12));
const TEX = Number(opt('tex', 1024));
const YAW = Number(opt('yaw', 0));
const CLIP = Number(opt('clip', 0));
const PREVIEW = opt('preview', '');
const HEIGHT = Number(opt('height', 0));

// .glb를 읽는다(주인공 모델처럼 { gltf, bin } 꼴의 .json이면 .glb로 묶는다).
function toGlb(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32LE(0) === 0x46546c67) return buf;
  const data = JSON.parse(buf.toString('utf8'));
  const json = Buffer.from(JSON.stringify(data.gltf), 'utf8');
  const bin = Buffer.from(data.bin, 'base64');
  const jl = (json.length + 3) & ~3, bl = (bin.length + 3) & ~3;
  const out = Buffer.alloc(28 + jl + bl, 0x20);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jl, 12); out.writeUInt32LE(0x4e4f534a, 16); json.copy(out, 20);
  out.writeUInt32LE(bl, 20 + jl); out.writeUInt32LE(0x004e4942, 24 + jl); out.fill(0, 28 + jl); bin.copy(out, 28 + jl);
  return out;
}
// .glb 안의 첫 그림(질감)을 꺼낸다. 없으면 null.
function firstImage(glb) {
  let off = 12, json = null, bin = null;
  while (off < glb.length) {
    const len = glb.readUInt32LE(off), type = glb.readUInt32LE(off + 4);
    const chunk = glb.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  // 바탕색 그림을 먼저 찾는다(없으면 첫 그림).
  let index = 0;
  const mat = (json.materials || [])[0];
  const tex = mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorTexture;
  if (tex && json.textures && json.textures[tex.index]) index = json.textures[tex.index].source;
  const im = (json.images || [])[index];
  if (!im || im.bufferView == null) return null;
  const v = json.bufferViews[im.bufferView];
  return { mime: im.mimeType || 'image/png', data: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength) };
}

(async () => {
  const glb = toGlb(src);
  const image = firstImage(glb);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 520 } })).newPage();
  page.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await page.goto('http://localhost:8002/index.html?start=practice&hero=0&post=0', { timeout: 90000 });
  await page.waitForFunction(() => window.__range && window.__range.renderer, null, { timeout: 90000 });
  const out = await page.evaluate(async ({ b64, img, frames, texSize, yawDeg, clipIndex, wantPreview, side, range, height }) => {
    const THREE = await import('three');
    const { GLTFLoader } = await import('/vendor/three/addons/loaders/GLTFLoader.js');
    window.__range.renderer.setAnimationLoop(null);
    const bytesOf = (s) => { const t = atob(s); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
    const b64Of = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
    const gltf = await new GLTFLoader().parseAsync(bytesOf(b64).buffer, '');
    const meshes = [];
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    if (!meshes.length) throw new Error('뼈대가 붙은 모델이 없다');
    const clip = gltf.animations[clipIndex];
    if (!clip) throw new Error('동작이 없다');
    const mixer = new THREE.AnimationMixer(gltf.scene);
    mixer.clipAction(clip).play();

    const total = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const P = new Float32Array(frames * total * 3);
    const N = new Float32Array(frames * total * 3);
    const UV = new Float32Array(total * 2);
    const IDX = [];
    {
      let base = 0;
      for (const m of meshes) {
        const g = m.geometry;
        const uv = g.attributes.uv;
        for (let i = 0; i < g.attributes.position.count; i++) { UV[(base + i) * 2] = uv ? uv.getX(i) : 0; UV[(base + i) * 2 + 1] = uv ? uv.getY(i) : 0; }
        if (g.index) for (let i = 0; i < g.index.count; i++) IDX.push(base + g.index.getX(i));
        else for (let i = 0; i < g.attributes.position.count; i++) IDX.push(base + i);
        base += g.attributes.position.count;
      }
    }
    // 발·엉덩이 뼈(걸음 폭과 제자리 여부를 잰다)
    const bones = meshes[0].skeleton.bones;
    const hipsBone = bones.find((b) => /hips|pelvis/i.test(b.name)) || bones[0];
    const feet = bones.filter((b) => /foot/i.test(b.name) && !/toe/i.test(b.name));
    const hips = [], feetPos = feet.map(() => []);
    const bonePos = bones.map(() => []); // 자세마다 뼈 위치(부위 높이를 재는 데 쓴다)
    const M = new THREE.Matrix4(), full = new THREE.Matrix4(), n3 = new THREE.Matrix3();
    const v = new THREE.Vector3(), nv = new THREE.Vector3(), w = new THREE.Vector3();
    // 받은 동작에는 걸음이 여러 바퀴 들어 있을 수 있다. 한 바퀴만 골라 굽는다(자세 수가 적어도 걸음이 촘촘하게).
    // 왼발이 몸 뒤에서 앞으로 넘어가는 순간들을 찾고, 그 사이 구간 가운데 처음과 끝 자세가 가장 비슷한 것을 고른다.
    let t0 = 0, t1 = clip.duration, cycles = 1;
    if (range) { t0 = range[0]; t1 = range[1]; } else if (feet.length) {
      const S = 240, rel = [], snap = [];
      for (let k = 0; k <= S; k++) {
        mixer.setTime((clip.duration * k) / S);
        gltf.scene.updateMatrixWorld(true);
        hipsBone.getWorldPosition(w); const hx = w.x, hy = w.y, hz = w.z;
        feet[0].getWorldPosition(w);
        rel.push(w.z - hz); // glTF 모델은 +z를 본다
        snap.push(bones.map((b) => { b.getWorldPosition(w); return [w.x - hx, w.y - hy, w.z - hz]; }));
      }
      const mean = rel.reduce((a, b) => a + b, 0) / rel.length;
      const amp = Math.max(...rel) - Math.min(...rel);
      const ups = [];
      let armed = false;
      for (let k = 1; k <= S; k++) {
        if (rel[k] < mean - amp * 0.15) armed = true; // 충분히 뒤로 갔다가
        if (armed && rel[k - 1] < mean && rel[k] >= mean) { ups.push(k); armed = false; } // 앞으로 넘어가는 순간
      }
      cycles = Math.max(1, ups.length - 1);
      if (ups.length >= 2) {
        let best = Infinity;
        for (let c = 0; c + 1 < ups.length; c++) {
          const a = snap[ups[c]], b = snap[ups[c + 1]];
          let d = 0;
          for (let j = 0; j < a.length; j++) d += (a[j][0] - b[j][0]) ** 2 + (a[j][1] - b[j][1]) ** 2 + (a[j][2] - b[j][2]) ** 2;
          if (d < best) { best = d; t0 = (clip.duration * ups[c]) / S; t1 = (clip.duration * ups[c + 1]) / S; }
        }
      }
    }
    for (let f = 0; f < frames; f++) {
      mixer.setTime(t0 + ((t1 - t0) * f) / frames);
      gltf.scene.updateMatrixWorld(true);
      let base = 0;
      for (const m of meshes) {
        m.skeleton.update();
        const bm = m.skeleton.boneMatrices;
        const g = m.geometry;
        const pos = g.attributes.position, nor = g.attributes.normal, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
        for (let i = 0; i < pos.count; i++) {
          // 꼭짓점에 걸린 뼈 넷의 변환을 무게대로 섞는다(셰이더가 하는 계산과 같다).
          const e = M.elements;
          for (let k = 0; k < 16; k++) e[k] = 0;
          let sum = 0;
          for (let j = 0; j < 4; j++) {
            const wt = sw.getComponent(i, j);
            if (!wt) continue;
            sum += wt;
            const o = si.getComponent(i, j) * 16;
            for (let k = 0; k < 16; k++) e[k] += bm[o + k] * wt;
          }
          if (sum > 0 && Math.abs(sum - 1) > 1e-4) for (let k = 0; k < 16; k++) e[k] /= sum;
          if (!sum) M.identity();
          full.copy(m.matrixWorld).multiply(m.bindMatrixInverse).multiply(M).multiply(m.bindMatrix);
          v.fromBufferAttribute(pos, i).applyMatrix4(full);
          n3.setFromMatrix4(full);
          if (nor) nv.fromBufferAttribute(nor, i).applyMatrix3(n3).normalize(); else nv.set(0, 1, 0);
          const o = (f * total + base + i) * 3;
          P[o] = v.x; P[o + 1] = v.y; P[o + 2] = v.z;
          N[o] = nv.x; N[o + 1] = nv.y; N[o + 2] = nv.z;
        }
        base += pos.count;
      }
      hipsBone.getWorldPosition(w); hips.push([w.x, w.y, w.z]);
      feet.forEach((b, k) => { b.getWorldPosition(w); feetPos[k].push([w.x, w.y, w.z]); });
      bones.forEach((b, k) => { b.getWorldPosition(w); bonePos[k].push([w.x, w.y, w.z]); });
    }

    // ── 게임 좌표로 맞춘다: 보는 방향 +x, 발 y = 0, 키 1, 엉덩이가 원점 위 ──
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < P.length; i += 3) { if (P[i] < minY) minY = P[i]; if (P[i] > maxY) maxY = P[i]; }
    const H = height > 0 ? height : maxY - minY;
    // 제자리 동작인가: 엉덩이가 동작 동안 수평으로 얼마나 움직이는가(키에 견준 비율)
    let hx0 = Infinity, hx1 = -Infinity, hz0 = Infinity, hz1 = -Infinity;
    for (const h of hips) { hx0 = Math.min(hx0, h[0]); hx1 = Math.max(hx1, h[0]); hz0 = Math.min(hz0, h[2]); hz1 = Math.max(hz1, h[2]); }
    const drift = Math.hypot(hx1 - hx0, hz1 - hz0) / H;
    const moving = drift > 0.25; // 앞으로 나아가는 동작이면 자세마다 엉덩이를 제자리로 당긴다
    const cx = hips.reduce((s, h) => s + h[0], 0) / frames, cz = hips.reduce((s, h) => s + h[2], 0) / frames;
    const yaw = Math.PI / 2 + (yawDeg * Math.PI) / 180; // glTF 모델은 +z를 본다 → +x로
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const fix = (x, z) => [x * cs + z * sn, -x * sn + z * cs];
    for (let f = 0; f < frames; f++) {
      const ox = moving ? hips[f][0] : cx, oz = moving ? hips[f][2] : cz;
      for (let i = 0; i < total; i++) {
        const o = (f * total + i) * 3;
        const [x, z] = fix(P[o] - ox, P[o + 2] - oz);
        P[o] = x / H; P[o + 1] = (P[o + 1] - minY) / H; P[o + 2] = z / H;
        const [nx, nz] = fix(N[o], N[o + 2]);
        N[o] = nx; N[o + 2] = nz;
      }
    }
    // 걸음 폭: 발이 몸에 견주어 앞뒤로 움직이는 폭 × 2 = 동작 한 바퀴에 나아가는 거리(키 1 기준)
    let stride = 0;
    if (feet.length) {
      let sum = 0;
      feetPos.forEach((list) => {
        let a = Infinity, b = -Infinity;
        list.forEach((p, f) => { const [x] = fix(p[0] - hips[f][0], p[2] - hips[f][2]); a = Math.min(a, x); b = Math.max(b, x); });
        sum += (b - a) / H;
      });
      stride = (sum / feet.length) * 2;
    }

    // 뼈 위치(게임 좌표, 키 1 기준, 자세 평균): [앞, 높이, 옆]
    const boneInfo = {};
    bones.forEach((b, k) => {
      let sx = 0, sy = 0, sz = 0;
      bonePos[k].forEach((p, f) => { const [x, z] = fix(p[0] - (moving ? hips[f][0] : cx), p[2] - (moving ? hips[f][2] : cz)); sx += x / H; sy += (p[1] - minY) / H; sz += z / H; });
      boneInfo[b.name] = [sx / frames, sy / frames, sz / frames].map((n) => Math.round(n * 100) / 100);
    });

    // ── 줄여 담는다: 위치는 16비트(전체 상자 기준), 법선은 8비트 ──
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i++) { const c = i % 3; if (P[i] < min[c]) min[c] = P[i]; if (P[i] > max[c]) max[c] = P[i]; }
    const qp = new Uint16Array(P.length), qn = new Int8Array(N.length);
    for (let i = 0; i < P.length; i++) { const c = i % 3; qp[i] = Math.round(((P[i] - min[c]) / (max[c] - min[c])) * 65535); qn[i] = Math.round(N[i] * 127); }
    const idx = total < 65536 ? new Uint16Array(IDX) : new Uint32Array(IDX);
    const model = {
      v: 1, frames, verts: total, tris: IDX.length / 3, duration: t1 - t0, stride, min, max,
      pos: b64Of(new Uint8Array(qp.buffer)), nor: b64Of(new Uint8Array(qn.buffer)), uv: b64Of(new Uint8Array(UV.buffer)), idx: b64Of(new Uint8Array(idx.buffer)),
    };

    // ── 질감: 크기를 줄여 jpg로 ──
    let jpg = '', texture = null;
    if (img) {
      const bmp = await createImageBitmap(new Blob([bytesOf(img.data)], { type: img.mime }));
      const c = document.createElement('canvas');
      c.width = texSize; c.height = texSize;
      c.getContext('2d').drawImage(bmp, 0, 0, texSize, texSize);
      jpg = c.toDataURL('image/jpeg', 0.86).split(',')[1];
      texture = new THREE.CanvasTexture(c);
      texture.flipY = false;
      texture.colorSpace = THREE.SRGBColorSpace;
    }

    // ── 확인용 그림: 자세를 한 줄로 세워 비스듬히 본다(+x가 화면 오른쪽) ──
    let preview = '';
    if (wantPreview) {
      const canvas = document.createElement('canvas');
      canvas.width = 1280; canvas.height = 300;
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(1280, 300, false);
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x8a9099);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x555555, 2.2));
      const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(2, 4, 3); scene.add(sun);
      const mat = new THREE.MeshStandardMaterial({ map: texture, color: texture ? 0xffffff : 0x9aa890, roughness: 0.85 });
      const show = Math.min(frames, 8);
      for (let k = 0; k < show; k++) {
        const f = Math.floor((k * frames) / show);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P.slice(f * total * 3, (f + 1) * total * 3), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(N.slice(f * total * 3, (f + 1) * total * 3), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        const m = new THREE.Mesh(g, mat);
        if (side) m.position.set((k - (show - 1) / 2) * 0.95, 0, 0); else m.position.set(0, 0, -(k - (show - 1) / 2) * 0.95);
        scene.add(m);
      }
      // 앞쪽(+x)을 알리는 붉은 막대
      const arrow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: 0xff3020 }));
      arrow.position.set(side ? -((show - 1) / 2) * 0.95 - 0.2 : 0.5, 0.01, side ? 0.5 : 0); scene.add(arrow);
      const cam = new THREE.OrthographicCamera(-4.1, 4.1, 0.96, -0.96, 0.1, 50);
      if (side) { cam.position.set(1.5, 1.2, 6); cam.lookAt(0, 0.5, 0); } // 옆에서 조금 비스듬히(+x가 화면 오른쪽)
      else { cam.position.set(6, 1.4, 1.2); cam.lookAt(0, 0.5, 0); } // 앞(+x)에서 마주 본다
      renderer.render(scene, cam);
      preview = canvas.toDataURL('image/png').split(',')[1];
    }
    return {
      model, jpg, preview,
      info: { meshes: meshes.length, verts: total, tris: IDX.length / 3, bones: bones.length, clip: clip.name, duration: clip.duration, cycles, baked: [t0, t1], clips: gltf.animations.map((a) => a.name), height: H, drift, moving, stride, feet: feet.map((b) => b.name), hips: hipsBone.name, boneInfo },
    };
  }, { b64: glb.toString('base64'), img: image ? { mime: image.mime, data: image.data.toString('base64') } : null, frames: FRAMES, texSize: TEX, yawDeg: YAW, clipIndex: CLIP, height: HEIGHT, wantPreview: !!PREVIEW, side: args.includes('--side'), range: opt('range', '') ? opt('range', '').split(',').map(Number) : null });
  await browser.close();

  const dir = path.join(__dirname, '..', 'assets', 'models');
  const file = path.join(dir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(out.model));
  if (out.jpg) fs.writeFileSync(path.join(dir, `${name}.jpg`), Buffer.from(out.jpg, 'base64'));
  if (PREVIEW && out.preview) fs.writeFileSync(PREVIEW, Buffer.from(out.preview, 'base64'));
  console.log(JSON.stringify(out.info));
  console.log(`${file} ${(fs.statSync(file).size / 1024).toFixed(0)}KB${out.jpg ? `, 질감 ${(Buffer.from(out.jpg, 'base64').length / 1024).toFixed(0)}KB` : ', 질감 없음(받은 파일에 그림이 없다)'}`);
})().catch((e) => { console.error(e); process.exit(1); });
