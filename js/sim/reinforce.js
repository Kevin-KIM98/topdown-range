// 8단계: 들키면 숨어 있던 좀비가 쏟아져 나온다(끝없는 증원). design/plan-stage8.md
// 쫓기는 동안(좀비가 사수를 보고 있거나 마지막으로 본 지 얼마 안 됐을 때) 큰 물체의 벽 옆에서 무리가 계속 나온다.
// 총수에는 한도가 없고, 한 번에 살아 있는 수만 좀비 상한(40)을 넘지 않는다. three.js와 화면에 의존하지 않는다.

import { spawnZombie } from './zombies.js';
import { sightClear } from './stealth.js';
import { createField, computeField, PATH_FAR } from './pathfield.js';

const gapTo = (s, x, z) => Math.hypot(x - Math.max(s.minX, Math.min(x, s.maxX)), z - Math.max(s.minZ, Math.min(z, s.maxZ)));

// 좀비가 나올 자리를 미리 뽑는다: 사람 키보다 높은 큰 물체(건물·창고·컨테이너…)의 벽 바로 옆, 넓은 수풀 옆.
// 물체 속·맵 밖이 아니고, 덩치도 설 수 있으며, 탈출 지점까지 길이 이어진 자리만 남긴다.
function findPoints(config, solids) {
  const R = config.reinforce;
  const A = config.arena;
  const M = config.mission;
  const points = [];
  if (!M) return points;
  const field = createField(config, 0.55);
  computeField(field, solids, A, M.exit.x, M.exit.z);
  const reach = (x, z) => {
    const c = Math.max(0, Math.min(field.cols - 1, Math.floor((x - field.minX) / field.cell)));
    const r = Math.max(0, Math.min(field.rows - 1, Math.floor((z - field.minZ) / field.cell)));
    return field.dist[r * field.cols + c] < PATH_FAR;
  };
  const tryPoint = (x, z, nx, nz) => {
    if (Math.abs(x) > A.halfWidth - 0.8 || z < A.back + 0.8 || z > A.front - 0.8) return;
    for (let k = 0; k < solids.length; k++) if (solids[k].active && gapTo(solids[k], x, z) < R.wallGap - 0.05) return;
    if (!reach(x, z)) return;
    points.push({ x, z, nx, nz });
  };
  for (let k = 0; k < solids.length; k++) {
    const s = solids[k];
    if (s.kind !== 'building') continue;
    const w = s.maxX - s.minX, d = s.maxZ - s.minZ;
    // 사람 키보다 높은 것(건물·창고·컨테이너), 또는 몸을 숨길 만큼 넓은 수풀(산울타리 마당). 담·울타리 같은 얇은 것은 뺀다.
    const tall = s.height >= R.minHeight && Math.min(w, d) >= R.minSize;
    const bush = s.height >= R.bushHeight && Math.min(w, d) >= R.bushSize;
    if (!tall && !bush) continue;
    // 네 변을 따라 일정 간격으로(변의 가운데를 기준으로 좌우 대칭).
    const nxSide = Math.max(1, Math.floor(w / R.pointStep)), nzSide = Math.max(1, Math.floor(d / R.pointStep));
    for (let i = 0; i < nxSide; i++) {
      const x = s.minX + (w * (i + 0.5)) / nxSide;
      tryPoint(x, s.minZ - R.wallGap, 0, -1);
      tryPoint(x, s.maxZ + R.wallGap, 0, 1);
    }
    for (let i = 0; i < nzSide; i++) {
      const z = s.minZ + (d * (i + 0.5)) / nzSide;
      tryPoint(s.minX - R.wallGap, z, -1, 0);
      tryPoint(s.maxX + R.wallGap, z, 1, 0);
    }
  }
  return points;
}

export function createReinforce(config, solids) {
  const R = config.reinforce;
  const stage = config.stages ? config.stages.indexOf(config.mapId) : -1; // 0부터. 스테이지가 아닌 맵은 -1
  const tier = !R ? null : R.tiers[stage < 0 ? 1 : stage < 3 ? 0 : stage < 7 ? 1 : 2];
  const points = R ? findPoints(config, solids) : [];
  return {
    cfg: R || null,
    enabled: !!(R && R.enabled),
    points,
    order: points.map((_, i) => i), // 고를 때 쓰는 차례표(새로 만들지 않고 돌려 쓴다)
    score: new Float32Array(points.length),
    tier,
    stage,
    active: false, // 증원이 나오는 중인가(화면의 "증원 중")
    chase: false, // 발견 상태가 이어지는 중인가
    timer: 0, // 다음 무리까지 남은 시간
    unseen: 0, // 아무도 사수를 못 본 채 지난 시간
    seenX: 0, seenZ: 0, seenLevel: 0, // 좀비들이 마지막으로 사수를 본 자리와 층(9단계)
    groups: 0, // 지금까지 나온 무리 수
    spawned: 0, // 지금까지 나온 좀비 수(한도 없음)
  };
}

export function resetReinforce(r) {
  r.active = false; r.chase = false; r.timer = 0; r.unseen = 0; r.groups = 0; r.spawned = 0;
}

// 한 무리를 내보낸다. 나온 마리 수를 돌려준다(빈 칸이 없으면 0).
function spawnGroup(world) {
  const r = world.reinforce;
  const R = r.cfg;
  const { player, rng } = world;
  const solids = world.targets.solids;
  const P = r.points;
  if (P.length === 0) return 0;

  // 자리마다 점수: 사수에게 안 보이는 자리 먼저, 거리 범위 안, 가까운 쪽 먼저. 사수 minDist 안은 쓰지 않는다.
  let usable = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const d = Math.hypot(p.x - player.x, p.z - player.z);
    let s = -1;
    if (d >= R.minDist) {
      // 지금 막힌 자리(상자·부서진 차 잔해가 생겼거나 좀비가 서 있다)는 건너뛴다.
      let free = true;
      for (let k = 0; k < solids.length && free; k++) if (solids[k].active && gapTo(solids[k], p.x, p.z) < 0.5) free = false;
      if (free) {
        const hidden = player.level === 1 || !sightClear(solids, p.x, p.z, player.x, player.z); // 옥상의 사수는 벽 옆 자리를 내려다보지 못한다
        s = (hidden ? 1000 : 0) + (d <= R.maxDist ? 500 : 0) - d + rng() * R.jitter;
        usable += 1;
      }
    }
    r.score[i] = s;
  }
  if (usable === 0) return 0;
  const order = r.order;
  for (let i = 0; i < order.length; i++) order[i] = i;
  order.sort((a, b) => r.score[b] - r.score[a]);

  // 무리의 구성: 걷는 2 : 뛰는 1. 스테이지 4부터 다섯 번째 무리마다 덩치 한 마리.
  const size = r.tier.size;
  const brute = r.stage + 1 >= R.bruteFromStage && (r.groups + 1) % R.bruteEvery === 0;
  const zs = world.zombies;
  let made = 0;
  for (let n = 0, at = 0; n < size && at < order.length; at++) {
    const p = P[order[at]];
    if (r.score[order[at]] < 0) break;
    // 같은 무리의 좀비끼리, 그리고 이미 서 있는 좀비와 겹치지 않게.
    let clear = true;
    for (let k = 0; k < zs.list.length && clear; k++) {
      const q = zs.list[k];
      if (q.live && !q.dying && Math.hypot(q.x - p.x, q.z - p.z) < 1.0) clear = false;
    }
    if (!clear) continue;
    const type = brute && n === 0 ? 'brute' : n % 3 === 1 ? 'runner' : 'walker';
    const q = spawnZombie(world, type, p.x, p.z);
    if (!q) break; // 좀비 상한(40)이 찼다
    // 나온 자리를 기억한다(포기하면 돌아와 그 앞을 지킨다). 사수가 마지막으로 보인 자리로 달려간다.
    q.homeX = p.x; q.homeZ = p.z; q.homeFace = Math.atan2(p.nz, p.nx);
    q.facing = q.homeFace;
    q.lastSeenX = r.seenX; q.lastSeenZ = r.seenZ; q.lastSeenLevel = r.seenLevel;
    q.sees = false; q.search = false;
    q.known = true; // 작은 지도에 바로 찍힌다
    q.emerge = R.emergeTime; q.emergeX = p.nx; q.emergeZ = p.nz;
    q.reinforced = true;
    n += 1; made += 1;
  }
  if (made > 0) {
    r.groups += 1;
    r.spawned += made;
    const e = world.events.push('reinforce');
    e.count = made; e.total = r.spawned; e.x = P[order[0]].x; e.z = P[order[0]].z;
  }
  return made;
}

// 한 스텝. 좀비의 시야 처리(stepAwareness) 뒤에 부른다.
export function stepReinforce(world, dt) {
  const r = world.reinforce;
  if (!r || !r.enabled || !r.tier) return;
  if (world.game.mode !== 'mission') { r.active = false; return; }
  const st = world.stealth;
  const R = r.cfg;
  // "쫓기는 동안": 발견 상태의 좀비가 있고, 그중 누군가 사수를 보고 있거나 마지막으로 본 지 stopAfter초가 안 됐다.
  // (증원으로 나온 좀비도 발견 상태라서, 이 조건이 없으면 숨어도 증원이 증원을 불러 끝나지 않는다.)
  if (st.alerts === 0) { r.active = false; r.chase = false; r.unseen = 0; return; }
  if (!r.chase) {
    // 막 들킨 순간: 소리·총에 깨어난 좀비도 그 순간의 사수 자리는 안다.
    r.chase = true; r.unseen = 0; r.seenX = world.player.x; r.seenZ = world.player.z; r.seenLevel = world.player.level;
  }
  if (st.chasers > 0) {
    r.unseen = 0;
    // 사수를 보고 있는 좀비가 아는 자리(0.1초마다 확인한 자리)를 쓴다 — 증원도 좀비들이 아는 만큼만 안다.
    const list = world.zombies.list;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      if (q.live && !q.dying && q.state === 'alert' && q.sees) { r.seenX = q.lastSeenX; r.seenZ = q.lastSeenZ; r.seenLevel = q.lastSeenLevel; break; }
    }
  } else r.unseen += dt;
  if (r.unseen >= R.stopAfter - 1e-9) { r.active = false; return; }
  if (!r.active) { r.active = true; r.timer = R.firstDelay; }
  r.timer -= dt;
  if (r.timer > 1e-9) return;
  const made = spawnGroup(world);
  // 자리가 없어 한 마리도 못 나왔으면 잠깐 뒤에 다시 본다(쓰러뜨려 자리가 나면 바로 나온다).
  r.timer = made > 0 ? r.tier.interval : R.retry;
}
