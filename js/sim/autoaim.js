// 자동 조준(6단계, design/plan-stage6.md 2번): 무기 사거리 안에 있고 은폐물에 가려지지 않은 좀비를 표적으로 잡는다.
// 방향만 맞춘다(발사는 단추). 저격총·조준경·손 조준 중에는 쓰지 않는다. three.js와 화면에 의존하지 않는다.

import { castRay } from './ballistics.js';

const ray = { hit: false, t: 0, solid: null, nx: 0, nz: 0, top: false, ground: false };

export function createAutoAim() {
  return {
    index: -1, // 표적 좀비 번호(-1 = 없음)
    x: 0, z: 0, // 표적 위치(화면의 조준 고리용)
    blockedFor: 0, // 표적이 가려진 채 지난 시간
  };
}

export function resetAutoAim(a) {
  a.index = -1; a.blockedFor = 0;
}

// 사수와 좀비 q 사이에 탄을 막는 것(건물·차·방벽·상자·가스통)이 없는가.
function lineClear(world, q, d) {
  const { player } = world;
  if (d <= q.radius + 1e-6) return true;
  if (player.level === 1) return true; // 9단계: 같은 옥상 위에는 가릴 것이 없다
  castRay(world.targets.solids, player.x, player.z, (q.x - player.x) / d, (q.z - player.z) / d, d - q.radius, ray);
  return !ray.hit;
}

const usable = (q) => q.live && !q.dying && !(q.takedown >= 0) && !(q.inside > 0);

// 한 스텝: 표적을 고른다. enabled가 false면 표적을 놓는다. 돌려주는 값은 표적 좀비(없으면 null).
export function stepAutoAim(world, enabled, dt) {
  const a = world.autoAim;
  const A = world.config.autoAim;
  const zs = world.zombies;
  if (!enabled || !A || zs.alive <= 0) { resetAutoAim(a); return null; }
  const { player } = world;
  const range = world.config.player.muzzleForward + world.weapon.cfg.range;
  const list = zs.list;

  // 지금 표적을 계속 잡고 있을 수 있는가: 살아 있고, 사거리 + 여유 안이고, 가려진 지 얼마 안 됐다.
  let cur = a.index >= 0 ? list[a.index] : null;
  let curD = 0;
  if (cur) {
    curD = Math.hypot(cur.x - player.x, cur.z - player.z);
    if (!usable(cur) || cur.level !== player.level || curD > range + A.keepExtra) cur = null;
    else if (lineClear(world, cur, curD)) a.blockedFor = 0;
    else {
      a.blockedFor += dt;
      if (a.blockedFor > A.loseTime + 1e-9) cur = null;
    }
  }

  // 새로 잡을 후보: 쫓아오는 좀비 먼저, 그다음 가까운 순.
  let best = null, bestD = Infinity, bestAlert = false;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!usable(q) || q.level !== player.level) continue; // 9단계: 같은 층의 좀비만 겨눈다
    const d = Math.hypot(q.x - player.x, q.z - player.z);
    if (d > range) continue;
    const alert = A.alertFirst && q.state === 'alert';
    if (best && (bestAlert && !alert)) continue;
    if (best && alert === bestAlert && d >= bestD) continue;
    if (!lineClear(world, q, d)) continue;
    best = q; bestD = d; bestAlert = alert;
  }

  if (cur && best && best !== cur) {
    const curAlert = A.alertFirst && cur.state === 'alert';
    // 바꾸는 때: 쫓아오는 좀비가 새로 생겼거나, 같은 급에서 훨씬 가까운 좀비가 있을 때만(왔다 갔다 하지 않게).
    const better = (bestAlert && !curAlert) || (bestAlert === curAlert && bestD < curD - A.switchMargin);
    if (!better) best = cur;
  } else if (cur) best = cur;

  if (!best) { resetAutoAim(a); return null; }
  if (best.index !== a.index) a.blockedFor = 0;
  a.index = best.index; a.x = best.x; a.z = best.z;
  return best;
}
