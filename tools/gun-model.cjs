// 받은 무기 모델(.glb)을 게임이 읽는 형식으로 바꾼다: 자료(.json = glTF + 꼭짓점 자료) + 질감 그림(.jpg).
// 폰 확인용 페이지는 .glb를 받지 않고 data:·blob: 주소도 못 읽어서, 주인공 모델과 같은 방식으로 나눠 둔다.
// 모델은 총구 끝이 원점, 총열이 +x, 위가 +y, 길이가 1이 되게 맞춘다(게임 쪽은 길이만 곱해 총구 위치에 놓는다).
//
//   node tools/gun-model.cjs <받은.glb> <이름> [--axis x|y|z] [--flip] [--up x|y|z] [--updown] [--bore 0.5]
//     --axis   총열 방향 축(안 주면 가장 긴 축)     --flip    총구가 반대쪽일 때
//     --up     위쪽 축(안 주면 두 번째로 긴 축)      --updown  위아래가 뒤집혔을 때
//     --bore   총열 높이(아래 0 ~ 위 1, 기본 0.5)
//     --tris   삼각형 수를 이만큼으로 줄인다(받은 모델은 수십만 개라 그대로는 못 쓴다). npm 꾸러미 meshoptimizer가 있어야 한다
// 결과: assets/models/<이름>.json, 질감 원본은 <이름>.texture.<확장자>로 옆에 둔다(크기를 줄여 .jpg로 바꾸는 것은 따로 한다).
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const [src, name] = args;
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i === -1 ? d : args[i + 1]; };
const has = (k) => args.includes(`--${k}`);
if (!src || !name) { console.error('쓰는 법: node tools/gun-model.cjs <받은.glb> <이름> [옵션]'); process.exit(1); }

const buf = fs.readFileSync(src);
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('glb 파일이 아니다');
let off = 12, json = null, bin = null;
while (off < buf.length) {
  const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
  const chunk = buf.subarray(off + 8, off + 8 + len);
  if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
  else if (type === 0x004e4942) bin = chunk;
  off += 8 + len;
}
const COMP = { 5120: [Int8Array, 1], 5121: [Uint8Array, 1], 5122: [Int16Array, 2], 5123: [Uint16Array, 2], 5125: [Uint32Array, 4], 5126: [Float32Array, 4] };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
function read(i) {
  const a = json.accessors[i], v = json.bufferViews[a.bufferView];
  const [T, bytes] = COMP[a.componentType], n = SIZE[a.type];
  const start = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || bytes * n;
  const out = new Float64Array(a.count * n);
  for (let k = 0; k < a.count; k++) {
    const view = new T(bin.buffer.slice(bin.byteOffset + start + k * stride, bin.byteOffset + start + k * stride + bytes * n));
    for (let c = 0; c < n; c++) out[k * n + c] = a.normalized ? view[c] / (T === Uint8Array ? 255 : T === Uint16Array ? 65535 : 1) : view[c];
  }
  return out;
}
// 노드의 변환을 곱해 가며 모든 삼각형을 한 덩어리로 모은다.
const mul = (a, b) => { const o = new Array(16).fill(0); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function local(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
const P = [], N = [], UV = [], IDX = [];
let image = -1;
function walk(ni, m) {
  const n = json.nodes[ni], w = mul(m, local(n));
  if (n.mesh != null) for (const prim of json.meshes[n.mesh].primitives) {
    const p = read(prim.attributes.POSITION), nm = prim.attributes.NORMAL != null ? read(prim.attributes.NORMAL) : null, uv = prim.attributes.TEXCOORD_0 != null ? read(prim.attributes.TEXCOORD_0) : null;
    const base = P.length / 3, count = p.length / 3;
    for (let k = 0; k < count; k++) {
      const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
      P.push(w[0] * x + w[4] * y + w[8] * z + w[12], w[1] * x + w[5] * y + w[9] * z + w[13], w[2] * x + w[6] * y + w[10] * z + w[14]);
      if (nm) { const a = nm[k * 3], b = nm[k * 3 + 1], c = nm[k * 3 + 2]; N.push(w[0] * a + w[4] * b + w[8] * c, w[1] * a + w[5] * b + w[9] * c, w[2] * a + w[6] * b + w[10] * c); } else N.push(0, 1, 0);
      UV.push(uv ? uv[k * 2] : 0, uv ? uv[k * 2 + 1] : 0);
    }
    const ix = prim.indices != null ? read(prim.indices) : Float64Array.from({ length: count }, (_, k) => k);
    for (const v of ix) IDX.push(base + v);
    const mat = prim.material != null ? json.materials[prim.material] : null;
    const tex = mat && mat.pbrMetallicRoughness && mat.pbrMetallicRoughness.baseColorTexture;
    if (tex && image === -1) image = json.textures[tex.index].source;
  }
  for (const c of n.children || []) walk(c, w);
}
for (const r of json.scenes[json.scene || 0].nodes) walk(r, I);

// 방향 맞추기
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
for (let k = 0; k < P.length; k += 3) for (let c = 0; c < 3; c++) { min[c] = Math.min(min[c], P[k + c]); max[c] = Math.max(max[c], P[k + c]); }
const ext = [0, 1, 2].map((c) => max[c] - min[c]);
const order = [0, 1, 2].sort((a, b) => ext[b] - ext[a]);
const AX = { x: 0, y: 1, z: 2 };
const ax = opt('axis') ? AX[opt('axis')] : order[0];
const up = opt('up') ? AX[opt('up')] : order.find((c) => c !== ax);
const side = [0, 1, 2].find((c) => c !== ax && c !== up);
const sx = has('flip') ? -1 : 1, sy = has('updown') ? -1 : 1;
// 오른손 좌표를 지키도록 옆 방향 부호를 정한다(뒤집히면 면이 안팎으로 바뀐다).
const perm = [ax, up, side];
const parity = (perm[0] === 0 && perm[1] === 1) || (perm[0] === 1 && perm[1] === 2) || (perm[0] === 2 && perm[1] === 0) ? 1 : -1;
const sz = parity * sx * sy;
const len = ext[ax];
const bore = Number(opt('bore', 0.5));
const tipX = sx > 0 ? max[ax] : min[ax];
const boreY = sy > 0 ? min[up] + ext[up] * bore : max[up] - ext[up] * bore;
const midZ = (min[side] + max[side]) / 2;
const pos = new Float32Array(P.length), nor = new Float32Array(N.length);
for (let k = 0; k < P.length; k += 3) {
  pos[k] = ((P[k + ax] - tipX) * sx) / len; pos[k + 1] = ((P[k + up] - boreY) * sy) / len; pos[k + 2] = ((P[k + side] - midZ) * sz) / len;
  const a = N[k + ax] * sx, b = N[k + up] * sy, c = N[k + side] * sz, l = Math.hypot(a, b, c) || 1;
  nor[k] = a / l; nor[k + 1] = b / l; nor[k + 2] = c / l;
}
let uv = Float32Array.from(UV);
let pos2 = pos, nor2 = nor, idx32 = Uint32Array.from(IDX);
const tris = Number(opt('tris', 0));
main().catch((e) => { console.error(e); process.exit(1); });
async function main() {
if (tris > 0 && idx32.length / 3 > tris) {
  // 삼각형 줄이기: 꼭짓점을 새로 만들지 않고 있는 것끼리 합치므로 질감 좌표가 그대로 맞는다.
  const { MeshoptSimplifier } = require('meshoptimizer');
  await MeshoptSimplifier.ready;
  const [kept] = MeshoptSimplifier.simplify(idx32, pos, 3, tris * 3, 0.08, []);
  const map = new Map();
  const np = [], nn = [], nu = [], ni = new Uint32Array(kept.length);
  for (let k = 0; k < kept.length; k++) {
    const v = kept[k];
    let t = map.get(v);
    if (t === undefined) { t = np.length / 3; map.set(v, t); np.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); nn.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); nu.push(uv[v * 2], uv[v * 2 + 1]); }
    ni[k] = t;
  }
  pos2 = Float32Array.from(np); nor2 = Float32Array.from(nn); uv = Float32Array.from(nu); idx32 = ni;
}
write(pos2, nor2, uv, idx32);
}
function write(pos, nor, uv, idx32) {
const big = pos.length / 3 > 65535;
const idx = big ? idx32 : Uint16Array.from(idx32);
const pad = (b) => { const n = (4 - (b.length % 4)) % 4; return n ? Buffer.concat([b, Buffer.alloc(n)]) : b; };
const parts = [pos, nor, uv, idx].map((a) => pad(Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
const offs = []; let o = 0; for (const b of parts) { offs.push(o); o += b.length; }
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let k = 0; k < pos.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], pos[k + c]); mx[c] = Math.max(mx[c], pos[k + c]); }
const gltf = {
  asset: { version: '2.0', generator: 'topdown-range tools/gun-model.cjs' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: name, mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  materials: [{ name: 'gun', pbrMetallicRoughness: { roughnessFactor: 0.7, metallicFactor: 0.15 } }],
  buffers: [{ byteLength: o }],
  bufferViews: [
    { buffer: 0, byteOffset: offs[0], byteLength: pos.byteLength, target: 34962 }, { buffer: 0, byteOffset: offs[1], byteLength: nor.byteLength, target: 34962 },
    { buffer: 0, byteOffset: offs[2], byteLength: uv.byteLength, target: 34962 }, { buffer: 0, byteOffset: offs[3], byteLength: idx.byteLength, target: 34963 },
  ],
  accessors: [
    { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: mn, max: mx }, { bufferView: 1, componentType: 5126, count: nor.length / 3, type: 'VEC3' },
    { bufferView: 2, componentType: 5126, count: uv.length / 2, type: 'VEC2' }, { bufferView: 3, componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' },
  ],
};
const dir = path.join(__dirname, '..', 'assets', 'models');
fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ gltf, bin: Buffer.concat(parts).toString('base64') }));
let texOut = '';
if (image !== -1) {
  const im = json.images[image], v = json.bufferViews[im.bufferView];
  texOut = path.join(dir, `${name}.texture.${/png/.test(im.mimeType) ? 'png' : 'jpg'}`);
  fs.writeFileSync(texOut, bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
}
console.log(JSON.stringify({ triangles: idx.length / 3, vertices: pos.length / 3, extent: ext.map((e) => +e.toFixed(3)), axis: 'xyz'[ax], up: 'xyz'[up], size: [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]].map((e) => +e.toFixed(3)), json: fs.statSync(path.join(dir, `${name}.json`)).size, texture: texOut, images: (json.images || []).length, materials: (json.materials || []).length }));
}
