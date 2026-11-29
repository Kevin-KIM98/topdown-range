// 무기 묶음(3-B): 무기 3종을 바꿔 들고, 무기마다 부착물을 2개까지 단다.
// 무기 한 자루의 실제 수치는 "기본 수치 × 단 부착물의 배율"로 계산해 그 무기의 cfg에 적어 둔다.
// 화면과 무관하다.

import { createWeapon, resetWeapon } from './weapon.js';

// 무기 id와 단 부착물(has = { mag, grip, barrel, laser })로 실제 수치를 계산해 out에 적는다.
export function computeStats(WS, id, has, out = {}) {
  const T = WS.types[id];
  const A = WS.attachments;
  Object.assign(out, WS.common, T);
  out.id = id;
  out.magazine = has.mag ? Math.round(T.magazine * A.mag.magazine) : T.magazine;
  out.range = T.range * (has.barrel ? A.barrel.range : 1);
  out.spreadMax = T.spreadMax * (has.grip ? A.grip.spreadMax : 1);
  // 첫 발 퍼짐이 최대 퍼짐보다 클 수는 없다(산탄총에 손잡이만 단 경우).
  out.spreadMin = Math.min(T.spreadMin * (has.laser ? A.laser.spreadMin : 1), out.spreadMax);
  out.shake = (T.shake ?? WS.common.shake) * (has.grip ? A.grip.shake : 1);
  out.laser = !!has.laser; // 레이저 조준선을 보여 주는가
  return out;
}

function applyDefaults(WS, w) {
  const T = WS.types[w.id];
  w.attachCount = 0;
  for (const key of WS.wheel) {
    w.has[key] = T.attachments.includes(key);
    if (w.has[key]) w.attachCount += 1;
  }
  computeStats(WS, w.id, w.has, w.cfg);
}

export function createArsenal(config) {
  const WS = config.weapons;
  const slots = WS.order.map((id) => {
    const w = createWeapon({ ...WS.common, ...WS.types[id] });
    w.id = id;
    w.has = {};
    w.attachCount = 0;
    applyDefaults(WS, w);
    resetWeapon(w);
    return w;
  });
  return {
    cfg: WS,
    slots,
    current: 0, // 지금 든 무기 번호
    switchLeft: 0, // 교체가 끝날 때까지 남은 시간(0보다 크면 쏠 수 없다)
  };
}

export function resetArsenal(ar) {
  for (const w of ar.slots) {
    applyDefaults(ar.cfg, w);
    resetWeapon(w);
  }
  ar.current = 0;
  ar.switchLeft = 0;
}

// index번 무기로 바꾼다. 같은 무기거나 없는 번호면 false.
export function switchWeapon(world, index) {
  const ar = world.arsenal;
  if (index < 0 || index >= ar.slots.length || index === ar.current) return false;
  const old = ar.slots[ar.current];
  old.reloading = false; // 하던 재장전은 취소된다(이미 넣은 탄은 남는다)
  old.reloadLeft = 0;
  ar.current = index;
  ar.switchLeft = ar.cfg.switchTime;
  const w = ar.slots[index];
  w.cooldown = 0;
  w.spread = w.cfg.spreadMin;
  w.sinceShot = Infinity;
  world.weapon = w;
  const e = world.events.push('weaponSwitch');
  e.index = index; e.material = w.id;
  return true;
}

// 지금 든 무기에 부착물을 달거나 뗀다. key = 'mag' | 'grip' | 'barrel' | 'laser'.
// 이미 가득(2개) 달려 있어 못 달면 false.
export function toggleAttachment(world, key) {
  const ar = world.arsenal;
  const WS = ar.cfg;
  const w = ar.slots[ar.current];
  const slot = WS.wheel.indexOf(key);
  if (slot < 0) return false;
  if (!w.has[key] && w.attachCount >= WS.maxAttachments) {
    const d = world.events.push('attachDenied');
    d.index = slot; d.material = key;
    return false;
  }
  w.has[key] = !w.has[key];
  w.attachCount += w.has[key] ? 1 : -1;
  computeStats(WS, w.id, w.has, w.cfg);
  // 탄창이 작아졌으면 넘치는 탄은 버린다. 퍼짐도 새 범위 안으로.
  if (w.ammo > w.cfg.magazine) w.ammo = w.cfg.magazine;
  if (w.reloading && w.ammo >= w.cfg.magazine) { w.reloading = false; w.reloadLeft = 0; }
  w.spread = Math.max(w.cfg.spreadMin, Math.min(w.cfg.spreadMax, w.spread));
  const e = world.events.push('attachChange');
  e.index = slot; e.material = key; e.hit = w.has[key];
  return true;
}

// 이번 스텝의 무기 조작(교체·부착물)을 처리하고, 지금 쏠 수 있는지(교체 중이 아닌지) 돌려준다.
export function stepArsenal(world, input, dt) {
  const ar = world.arsenal;
  const n = ar.slots.length;
  if (input.weaponSelect >= 0) switchWeapon(world, input.weaponSelect);
  else if (input.weaponNext) switchWeapon(world, (ar.current + (input.weaponNext > 0 ? 1 : n - 1)) % n);
  if (input.attachToggle >= 0) toggleAttachment(world, ar.cfg.wheel[input.attachToggle]);
  if (ar.switchLeft > 1e-9) {
    ar.switchLeft -= dt;
    if (ar.switchLeft <= 1e-9) ar.switchLeft = 0;
    return false;
  }
  return true;
}
