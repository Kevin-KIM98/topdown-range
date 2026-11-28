// 화면 쪽 공용 도구: 인스턴스 행렬을 객체 생성 없이 바로 써 넣기, 도형 합치기, 그림 텍스처.
import * as THREE from 'three';

// InstancedMesh의 행렬 배열(arr)의 i번째 칸에 위치·회전(쿼터니언)·크기를 써 넣는다.
export function composeInto(arr, i, px, py, pz, qx, qy, qz, qw, sx, sy, sz) {
  const o = i * 16;
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;
  arr[o] = (1 - (yy + zz)) * sx;
  arr[o + 1] = (xy + wz) * sx;
  arr[o + 2] = (xz - wy) * sx;
  arr[o + 3] = 0;
  arr[o + 4] = (xy - wz) * sy;
  arr[o + 5] = (1 - (xx + zz)) * sy;
  arr[o + 6] = (yz + wx) * sy;
  arr[o + 7] = 0;
  arr[o + 8] = (xz + wy) * sz;
  arr[o + 9] = (yz - wx) * sz;
  arr[o + 10] = (1 - (xx + yy)) * sz;
  arr[o + 11] = 0;
  arr[o + 12] = px;
  arr[o + 13] = py;
  arr[o + 14] = pz;
  arr[o + 15] = 1;
}

// i번째 인스턴스를 안 보이게(크기 0) 한다.
export function hideInstance(arr, i) {
  const o = i * 16;
  for (let k = 0; k < 15; k++) arr[o + k] = 0;
  arr[o + 15] = 1;
}

// 물리 풀(BodyPool)의 조각들을 InstancedMesh에 옮겨 적는다. 바뀐 게 없으면 아무것도 하지 않는다.
export function syncBodies(pool, mesh) {
  if (!pool.dirty) return;
  const m = mesh.instanceMatrix.array;
  const n = pool.used;
  for (let i = 0; i < n; i++) {
    const p = i * 3, q = i * 4;
    composeInto(m, i, pool.pos[p], pool.pos[p + 1], pool.pos[p + 2],
      pool.quat[q], pool.quat[q + 1], pool.quat[q + 2], pool.quat[q + 3],
      pool.size[p], pool.size[p + 1], pool.size[p + 2]);
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  pool.dirty = false;
}

// 여러 도형을 색을 입혀 하나로 합친다 → 한 번에 그려진다.
// parts: [{ geometry, color(16진수), matrix(선택) }]
export function mergeColored(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  const c = new THREE.Color();
  for (const part of parts) {
    let g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (part.matrix) g.applyMatrix4(part.matrix);
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    c.set(part.color);
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      colors.push(c.r, c.g, c.b);
    }
    g.dispose();
    part.geometry.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return out;
}

// 캔버스에 그림을 그려 텍스처로 만든다. draw(ctx, w, h)
export function canvasTexture(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 두 점을 잇는 막대의 변환 행렬(x축 방향으로 긴 단위 상자 기준)
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _x = new THREE.Vector3(1, 0, 0);
export function barMatrix(ax, ay, az, bx, by, bz, thickY, thickZ) {
  _a.set(ax, ay, az);
  _b.set(bx, by, bz);
  const len = _a.distanceTo(_b);
  const dir = _b.clone().sub(_a).normalize();
  _q.setFromUnitVectors(_x, dir);
  const mid = _a.clone().add(_b).multiplyScalar(0.5);
  return new THREE.Matrix4().compose(mid, _q, new THREE.Vector3(len, thickY, thickZ));
}
