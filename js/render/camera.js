// 카메라: 머리 위 탑다운으로 사수를 따라가고, 조준 방향으로 살짝 앞서 본다.
// 화면 흔들림(사격·파괴)도 여기서 처리한다.
import * as THREE from 'three';

const _v = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class FollowCamera {
  constructor(config) {
    this.cfg = config.camera;
    this.camera = new THREE.PerspectiveCamera(this.cfg.fov, 1, 0.5, 150);
    const tilt = (this.cfg.tiltDeg * Math.PI) / 180;
    this.offsetDir = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    this.dist = 20;
    this.target = new THREE.Vector3();
    this.started = false;
    this.trauma = 0; // 흔들림 세기 0~1
    this.kickX = 0;
    this.kickZ = 0;
    this.width = 1;
    this.height = 1;
    this.viewHalf = 1;
    this.arenaHalf = config.arena.halfWidth + config.arena.wallThickness; // 벽 바깥 면까지
    // 방향은 고정(회전하지 않음): 한 번만 맞춘다.
    this.camera.position.copy(this.offsetDir);
    this.camera.lookAt(0, 0, 0);
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    const cam = this.camera;
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // 세로 화면에서는 좌우가, 가로 화면에서는 위아래가 최소한 보이도록 거리를 정한다.
    const t = Math.tan((this.cfg.fov * Math.PI) / 360);
    this.dist = Math.max(this.cfg.minHalfWidth / (t * cam.aspect), this.cfg.minHalfHeight / t);
    this.viewHalf = this.dist * t * cam.aspect; // 화면 가운데 높이에서 좌우로 보이는 거리(m)
  }

  addShake(amount) {
    this.trauma = Math.min(this.cfg.shakeMax, this.trauma + amount);
  }

  // 쏠 때 조준 반대 방향으로 살짝 밀린다.
  addKick(dx, dz, amount) {
    this.kickX -= dx * amount;
    this.kickZ -= dz * amount;
  }

  // py = 사수가 서 있는 높이(9단계: 옥상). 카메라가 그만큼 따라 올라가 사수가 화면의 같은 자리에 온다.
  update(dt, px, pz, aimX, aimZ, shakeOn, py = 0) {
    const c = this.cfg;
    let tx = px + aimX * c.lead;
    const tz = pz + aimZ * c.lead;
    // 좌우 벽 바깥의 빈 공간이 화면을 차지하지 않게, 벽 근처에서는 카메라가 멈춘다.
    const limit = Math.max(0, this.arenaHalf - this.viewHalf);
    tx = Math.max(-limit, Math.min(limit, tx));
    if (!this.started) {
      this.target.set(tx, py, tz);
      this.started = true;
    } else {
      const k = 1 - Math.exp(-c.followRate * dt);
      this.target.x += (tx - this.target.x) * k;
      this.target.z += (tz - this.target.z) * k;
      this.target.y += (py - this.target.y) * (1 - Math.exp(-6 * dt));
    }

    this.trauma = Math.max(0, this.trauma - c.shakeDecay * dt);
    const kd = Math.exp(-18 * dt);
    this.kickX *= kd;
    this.kickZ *= kd;

    let ox = 0;
    let oz = 0;
    if (shakeOn) {
      const s = this.trauma * this.trauma * c.shakeOffset;
      ox = (Math.random() * 2 - 1) * s + this.kickX;
      oz = (Math.random() * 2 - 1) * s + this.kickZ;
    }
    const cam = this.camera;
    cam.position.set(
      this.target.x + ox + this.offsetDir.x * this.dist,
      this.target.y + this.offsetDir.y * this.dist,
      this.target.z + oz + this.offsetDir.z * this.dist,
    );
    cam.updateMatrixWorld();
  }

  // 화면 좌표(픽셀) → 높이 y인 수평면 위의 점. out={x,z}. 못 구하면 false.
  screenToGround(clientX, clientY, y, out) {
    const cam = this.camera;
    _v.set((clientX / this.width) * 2 - 1, -(clientY / this.height) * 2 + 1, 0.5).unproject(cam);
    _dir.copy(_v).sub(cam.position).normalize();
    if (_dir.y > -1e-4) return false;
    const t = (y - cam.position.y) / _dir.y;
    out.x = cam.position.x + _dir.x * t;
    out.z = cam.position.z + _dir.z * t;
    return true;
  }

  // 세계 좌표 → 화면 좌표(픽셀). out={x,y}
  worldToScreen(x, y, z, out) {
    _v.set(x, y, z).project(this.camera);
    out.x = (_v.x * 0.5 + 0.5) * this.width;
    out.y = (-_v.y * 0.5 + 0.5) * this.height;
    return out;
  }
}

// 1인칭 저격 모드(4단계 13번)의 카메라: 사수의 눈높이에서 시선(yaw·pitch) 방향을 본다. 줌은 화각을 좁힌다.
export class ScopeCamera {
  constructor(config) {
    this.cfg = config.scope;
    this.camera = new THREE.PerspectiveCamera(this.cfg.fov, 1, 0.1, 260);
    this.width = 1;
    this.height = 1;
    this.zoom = 0;
    this.kick = 0; // 쏠 때 화면이 위로 튄 각도(라디안). 보이는 것만 흔들린다
  }

  // 쏠 때: 화면이 위로 튀었다가 돌아온다(k = 무기별 세기). 줌이 클수록 각도는 작게(화면에서는 비슷하게 보인다).
  addKick(k = 1) {
    this.kick = Math.min(0.05, this.kick + ((this.cfg.kick * Math.PI) / 180 / (this.zoom || 1)) * k);
  }

  step(dt) {
    if (this.kick > 0) this.kick = Math.max(0, this.kick - this.kick * Math.min(1, this.cfg.kickRecover * dt) - 0.0002);
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    // 십자선은 화면 한가운데가 아니라 조금 위(centerY)에 있다(아래쪽 단추 자리를 비우려고).
    // 카메라가 보는 중심을 그 자리로 옮겨, 십자선이 가리키는 곳과 탄이 맞는 곳을 일치시킨다.
    const off = Math.round((0.5 - (this.cfg.centerY ?? 0.5)) * h);
    if (off) this.camera.setViewOffset(w, h, 0, off, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  update(px, pz, yaw, pitch, zoom, py = 0) {
    const cam = this.camera;
    if (zoom !== this.zoom) {
      this.zoom = zoom;
      cam.fov = (Math.atan(Math.tan((this.cfg.fov * Math.PI) / 360) / zoom) * 360) / Math.PI;
      cam.updateProjectionMatrix();
    }
    const y = this.cfg.eyeHeight + py; // 9단계: 옥상에서는 눈높이가 그만큼 높다
    cam.position.set(px, y, pz);
    const p = pitch + this.kick;
    const c = Math.cos(p);
    cam.lookAt(px + Math.cos(yaw) * c, y + Math.sin(p), pz + Math.sin(yaw) * c);
    cam.updateMatrixWorld();
  }

  // 1인칭에서는 바닥을 가리켜 조준하지 않는다.
  screenToGround() { return false; }

  // 세계 좌표 → 화면 좌표(픽셀). 카메라 뒤쪽이면 화면 밖으로 보낸다.
  worldToScreen(x, y, z, out) {
    _v.set(x, y, z).project(this.camera);
    if (_v.z > 1) { out.x = -9999; out.y = -9999; return out; }
    out.x = (_v.x * 0.5 + 0.5) * this.width;
    out.y = (-_v.y * 0.5 + 0.5) * this.height;
    return out;
  }
}
