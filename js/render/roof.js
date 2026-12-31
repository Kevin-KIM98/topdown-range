// 9단계: 저격 건물의 그림 — 땅의 문, 옥상 계단실, 바깥 사다리, 옥상 난간(상자 하나를 늘려 그린다: InstancedMesh 1개)
// + 문·사다리 자리 표시(초록 등과 바닥 표시: InstancedMesh 1개, 그림자 없음). 그리기 호출 2번.
import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();

export function createRoofView(config, scene, roof) {
  if (!roof) return { frame() {}, count: 0 };
  const R = roof.cfg, H = roof.height, b = roof.solid;
  const boxes = []; // [x, y, z, sx, sy, sz, color]
  const marks = [];
  const box = (list, x, y, z, sx, sy, sz, color) => list.push([x, y, z, sx, sy, sz, color]);
  // 벽에 붙는 판(문): 벽을 따라 w, 높이 h, 두께 t. (nx,nz) = 벽의 바깥 방향
  const panel = (list, x, z, nx, nz, y, w, h, t, color, out = 0.02) =>
    box(list, x + nx * (out + t / 2), y, z + nz * (out + t / 2), nx !== 0 ? t : w, h, nx !== 0 ? w : t, color);

  const DOOR = 0x24503a, FRAME = 0xd8d2c4, HUT = 0x8f8b84, HUTTOP = 0x6f6c66, RAIL = 0x3c4046, LADDER = 0xe0b040, GLOW = 0x58ff9a;

  // ── 땅의 문(벽 바깥면) ──
  const d = roof.door;
  panel(boxes, d.wallX, d.wallZ, d.nx, d.nz, 1.02, 1.2, 2.04, 0.05, FRAME); // 문틀
  panel(boxes, d.wallX, d.wallZ, d.nx, d.nz, 0.98, 0.96, 1.96, 0.06, DOOR, 0.04); // 문
  panel(boxes, d.wallX, d.wallZ, d.nx, d.nz, 2.3, 1.5, 0.08, 0.5, 0x4a4d52, 0); // 문 위 차양
  // ── 옥상 계단실: 몸통 + 지붕 + 옥상 쪽으로 난 문 ──
  const h = roof.hut;
  const hw = h.maxX - h.minX, hd = h.maxZ - h.minZ;
  box(boxes, h.x, H + h.height / 2, h.z, hw, h.height, hd, HUT);
  box(boxes, h.x, H + h.height + 0.05, h.z, hw + 0.2, 0.1, hd + 0.2, HUTTOP);
  const ix = -d.nx, iz = -d.nz; // 옥상 안쪽 방향
  const fx = h.x + ix * ((d.nx !== 0 ? hw : hd) / 2), fz = h.z + iz * ((d.nx !== 0 ? hw : hd) / 2); // 계단실의 안쪽 벽면
  panel(boxes, fx, fz, ix, iz, H + 0.95, 0.9, 1.9, 0.05, DOOR);
  // ── 바깥 사다리: 세로대 둘 + 가로대. 옥상 위로 0.9m 올라온다 ──
  const l = roof.ladderBase;
  const top = H + 0.9, off = 0.1; // 벽에서 떨어진 거리
  const lx = l.wallX + l.nx * off, lz = l.wallZ + l.nz * off;
  const tx = -l.nz, tz = l.nx; // 벽을 따라가는 방향
  for (const s of [-0.22, 0.22]) box(boxes, lx + tx * s, top / 2, lz + tz * s, 0.05, top, 0.05, LADDER);
  for (let y = 0.3; y < H + 0.05; y += 0.3) box(boxes, lx, y, lz, tx !== 0 ? 0.44 : 0.035, 0.035, tz !== 0 ? 0.44 : 0.035, LADDER);
  // 옥상에 걸친 손잡이(사다리 위에서 옥상 안쪽으로)
  for (const s of [-0.22, 0.22]) box(boxes, l.wallX - l.nx * 0.2 + tx * s, top, l.wallZ - l.nz * 0.2 + tz * s, l.nx !== 0 ? 0.6 : 0.05, 0.05, l.nz !== 0 ? 0.6 : 0.05, LADDER);
  // ── 옥상 난간(가는 손잡이 + 기둥): 올라갈 수 있는 옥상이라는 표시 ──
  const x0 = b.minX + 0.1, x1 = b.maxX - 0.1, z0 = b.minZ + 0.1, z1 = b.maxZ - 0.1, ry = H + 0.85;
  box(boxes, (x0 + x1) / 2, ry, z0, x1 - x0, 0.05, 0.05, RAIL);
  box(boxes, (x0 + x1) / 2, ry, z1, x1 - x0, 0.05, 0.05, RAIL);
  box(boxes, x0, ry, (z0 + z1) / 2, 0.05, 0.05, z1 - z0, RAIL);
  box(boxes, x1, ry, (z0 + z1) / 2, 0.05, 0.05, z1 - z0, RAIL);
  const nxp = Math.max(1, Math.round((x1 - x0) / 2.6)), nzp = Math.max(1, Math.round((z1 - z0) / 2.6));
  for (let i = 0; i <= nxp; i++) for (const z of [z0, z1]) box(boxes, x0 + ((x1 - x0) * i) / nxp, H + 0.43, z, 0.05, 0.86, 0.05, RAIL);
  for (let i = 1; i < nzp; i++) for (const x of [x0, x1]) box(boxes, x, H + 0.43, z0 + ((z1 - z0) * i) / nzp, 0.05, 0.86, 0.05, RAIL);

  // ── 표시(스스로 빛난다, 천천히 깜빡인다): 문 위 초록 등, 계단실 문 위 등, 사다리 꼭대기 등, 바닥의 네모 표시 ──
  panel(marks, d.wallX, d.wallZ, d.nx, d.nz, 2.16, 0.5, 0.14, 0.08, GLOW, 0.06);
  panel(marks, fx, fz, ix, iz, H + 2.0, 0.4, 0.12, 0.06, GLOW, 0.04);
  box(marks, lx, top + 0.08, lz, 0.5, 0.1, 0.1, GLOW);
  box(marks, d.x, 0.03, d.z, 1.0, 0.02, 1.0, GLOW);
  box(marks, l.x, 0.03, l.z, 1.0, 0.02, 1.0, GLOW);
  box(marks, roof.stair.x, H + 0.03, roof.stair.z, 1.0, 0.02, 1.0, GLOW);
  box(marks, roof.ladderTop.x, H + 0.03, roof.ladderTop.z, 1.0, 0.02, 1.0, GLOW);

  const unit = new THREE.BoxGeometry(1, 1, 1);
  const fill = (mesh, list) => {
    for (let i = 0; i < list.length; i++) {
      const [x, y, z, sx, sy, sz, color] = list[i];
      _m.compose(_p.set(x, y, z), _q.identity(), _s.set(sx, sy, sz));
      mesh.setMatrixAt(i, _m);
      mesh.setColorAt(i, _c.setHex(color));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  const mesh = new THREE.InstancedMesh(unit, new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 }), boxes.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  fill(mesh, boxes);
  const glow = new THREE.InstancedMesh(unit, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false, fog: false }), marks.length);
  fill(glow, marks);
  scene.add(mesh, glow);

  let shown = -1;
  return {
    mesh, glow,
    count: boxes.length + marks.length,
    // 표시는 천천히 깜빡인다(누를 수 있는 자리). 값이 바뀔 때만 고친다.
    frame(time) {
      const k = Math.round((0.55 + 0.3 * Math.sin(time * 3.2)) * 20) / 20;
      if (k === shown) return;
      shown = k;
      glow.material.opacity = k;
    },
  };
}
