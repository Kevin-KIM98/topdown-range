// 잠입 규칙(4단계, design/plan-stage4.md 3번): 좀비의 상태(평소·의심·발견), 시야, 소리, 순찰, 은밀 제거.
// 쫓아와 때리는 것(발견 상태)은 zombies.js의 지금까지 규칙 그대로다. 화면과 무관하다.

import { damageZombie } from './zombies.js';
import { computeField, tracePath, clearLine } from './pathfield.js';
import { sees as canSee, markSeen, hiddenOnRoof } from './roof.js';

const RAD = Math.PI / 180;
const PATH_POINTS = 320; // 좀비 한 마리가 기억하는 길의 지점 수

export function createStealth() {
  return {
    exposure: 0, // 들킴 게이지(가장 많이 찬 좀비 기준, 0~1)
    suspects: 0, // 의심 상태 좀비 수
    alerts: 0, // 발견 상태 좀비 수
    target: -1, // 지금 은밀 제거할 수 있는 좀비 번호(-1 = 없음)
    spotted: 0, // 들킨 횟수(발견 상태 좀비가 0 → 1 이상이 된 횟수)
    takedowns: 0, // 은밀 제거 수
    chasers: 0, // 지금 사수를 보면서 쫓는 좀비 수(6단계: 0인데 alerts > 0이면 "놓침")
    hidden: false, // 가까운 좀비가 있는데 모두 은폐물에 막혀 못 보고 있다(6단계: "숨음" 표시)
  };
}

export function resetStealth(st) {
  st.exposure = 0; st.suspects = 0; st.alerts = 0; st.target = -1; st.spotted = 0; st.takedowns = 0;
  st.chasers = 0; st.hidden = false;
}

// 좀비 칸에 잠입용 값들을 붙인다(칸을 만들 때 한 번).
export function addStealthFields(q) {
  q.state = 'alert'; // idle(평소) | suspect(의심) | alert(발견)
  q.task = 'chase'; // patrol(순찰·경계) | goto(살피러 감) | look(둘러봄) | return(제자리로) | chase(쫓음)
  q.gauge = 0; // 들킴 게이지(0~1)
  q.peak = 0; // 이번에 보인 동안의 최대 게이지
  q.sees = false; // 지금 사수가 보이는가
  q.visionAt = 0; // 다음에 시야를 확인할 시각
  q.lastSeenX = 0; q.lastSeenZ = 0; q.lastSeenLevel = 0; // 마지막으로 본 자리와 층(9단계: 0 = 땅, 1 = 옥상)
  q.lostFor = 0; // 쫓는 중 사수를 못 본 시간
  q.search = false; // 쫓다가 놓쳐서 마지막으로 본 자리로 가는 중(6단계)
  q.blocked = false; // 시야 거리 안인데 은폐물에 막혀 사수를 못 본다(6단계: "숨음" 표시용)
  q.route = null; q.routeAt = 0; q.wait = 0;
  q.homeX = 0; q.homeZ = 0; q.homeFace = 0; q.sweep = false;
  q.tx = 0; q.tz = 0; // 살피러 가는 자리
  q.look = 0; // 둘러보는 남은 시간
  q.taskTime = 0; // 지금 하는 일을 시작한 뒤 지난 시간
  q.path = new Float32Array(PATH_POINTS * 2);
  q.pathLen = 0; q.pathAt = 0;
  q.takedown = -1; // 제거당하는 중 남은 시간(-1 = 아님)
  q.known = false; // 사수가 본 적 있는가(작은 지도 표시용)
  q.noticed = new Uint8Array(64); // 이미 알아챈 쓰러진 좀비(번호별)
}

// 배치(post)대로 평소 상태로 세운다. post = { face(도), route, sweep }
export function initPost(q, post) {
  q.state = 'idle';
  q.task = 'patrol';
  q.facing = (post.face || 0) * RAD;
  q.homeX = q.x; q.homeZ = q.z; q.homeFace = q.facing;
  q.sweep = !!post.sweep;
  q.route = post.route && post.route.length > 1 ? post.route : null;
  q.routeAt = q.route ? 1 : 0;
  q.wait = 0;
}

// 좀비를 내보낼 때마다 잠입용 값을 처음으로 돌린다(배치가 없으면 바로 쫓는 좀비).
export function clearStealth(q, time) {
  q.state = 'alert'; q.task = 'chase';
  q.gauge = 0; q.peak = 0; q.sees = false; q.search = false; q.blocked = false;
  q.visionAt = time + (q.index % 10) * 0.01; // 좀비마다 확인 시각을 엇갈리게
  q.lostFor = 0;
  q.route = null; q.routeAt = 0; q.wait = 0; q.sweep = false;
  q.look = 0; q.taskTime = 0; q.pathLen = 0; q.pathAt = 0;
  q.takedown = -1; q.known = false; q.lastSeenLevel = 0;
  q.noticed.fill(0);
}

// (x0,z0)에서 (x1,z1)이 보이는가: 건물·차·방벽·상자·벽이 사이에 있으면 안 보인다(가스통은 작아서 가리지 않는다).
// skip = 건너뛸 물체(9단계: 옥상에 선 쪽의 건물), minHeight = 이보다 낮은 것은 가리지 않는다(위아래로 볼 때).
export function sightClear(solids, x0, z0, x1, z1, skip = null, minHeight = 0) {
  const dx = x1 - x0, dz = z1 - z0;
  for (let k = 0; k < solids.length; k++) {
    const s = solids[k];
    if (!s.active || s.kind === 'canister' || s === skip || s.height < minHeight) continue;
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (x0 < s.minX || x0 > s.maxX) continue; }
    else {
      let a = (s.minX - x0) / dx, b = (s.maxX - x0) / dx;
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-9) { if (z0 < s.minZ || z0 > s.maxZ) continue; }
    else {
      let a = (s.minZ - z0) / dz, b = (s.maxZ - z0) / dz;
      if (a > b) { const t = a; a = b; b = t; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) continue;
    }
    return false;
  }
  return true;
}

// 좀비 q의 앞쪽 부채꼴 안에 (x,z)가 있고 가려지지 않았는가.
export function inCone(world, q, x, z, range) {
  const V = world.config.stealth.vision;
  const dx = x - q.x, dz = z - q.z;
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d > 1e-6) {
    const dot = (dx * Math.cos(q.facing) + dz * Math.sin(q.facing)) / d;
    if (dot < Math.cos(V.halfAngle * RAD)) return false;
  }
  return sightClear(world.targets.solids, q.x, q.z, x, z);
}

// q가 (tx,tz)까지 갈 길을 정한다. 곧장 갈 수 있으면 한 지점, 아니면 길 찾기 표를 만들어 따라간다.
export function pathTo(world, q, tx, tz) {
  const zs = world.zombies;
  const solids = world.targets.solids;
  q.pathAt = 0;
  if (clearLine(solids, q.x, q.z, tx, tz, q.radius + 0.02)) {
    q.path[0] = tx; q.path[1] = tz; q.pathLen = 1;
    return;
  }
  const f = q.radius > zs.aux.small.radius ? zs.aux.large : zs.aux.small;
  // 같은 스텝에 같은 자리로 가는 좀비가 여럿이면(총소리 등) 표는 한 번만 만든다.
  if (f.builtAt !== world.time || f.targetX !== tx || f.targetZ !== tz) {
    computeField(f, solids, world.config.arena, tx, tz);
    f.builtAt = world.time; f.targetX = tx; f.targetZ = tz;
  }
  q.pathLen = tracePath(f, q.x, q.z, q.path);
}

// 발견 상태로 만든다(소리침 없이, 한 마리만).
function wake(world, q) {
  q.state = 'alert';
  q.task = 'chase';
  q.gauge = 1; q.peak = 0; q.lostFor = 0; q.takedown = -1;
  // 발견한 순간에는 사수가 어디 있는지 안다(맞았거나, 봤거나, 옆 좀비가 소리쳤다). 그 뒤로는 보이는 동안만 안다(6단계).
  q.sees = true; q.search = false;
  markSeen(world, q);
  const e = world.events.push('zombieAlert');
  e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
}

const screamers = []; // 소리칠 차례를 기다리는 좀비(매번 새로 만들지 않는다)
const screamHops = [];

// 발견 상태로 만든다. scream = 소리쳐 가까운 좀비도 부른다(true면 설정의 횟수만큼 번진다. 숫자를 주면 그 횟수만큼).
// 7단계: 소리에 깬 좀비도 소리쳐서 무리가 한꺼번에 몰려온다(번지는 횟수 = stealth.screamChain).
export function setAlert(world, q, scream) {
  if (!q.live || q.dying || q.state === 'alert') return;
  // 고침 9-1: 옥상의 사수는 땅의 좀비에게 새로 들키지 않는다. 맞았어도 어디서 쐈는지 몰라 제자리에서 둘러본다.
  if (hiddenOnRoof(world, q)) { lookAround(world, q); return; }
  wake(world, q);
  const S = world.config.stealth;
  const hops = scream === true ? (S.screamChain || 1) : (scream | 0);
  if (hops <= 0) return;
  const r = S.noise.scream;
  const list = world.zombies.list;
  // 가까운 순서대로 번진다(먼저 깬 좀비가 먼저 소리친다).
  screamers.length = 0; screamHops.length = 0;
  screamers.push(q); screamHops.push(hops);
  for (let k = 0; k < screamers.length; k++) {
    const from = screamers[k], left = screamHops[k];
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o.live || o.dying || o.state === 'alert') continue;
      if (Math.hypot(o.x - from.x, o.z - from.z) > r) continue;
      wake(world, o);
      if (left > 1) { screamers.push(o); screamHops.push(left - 1); }
    }
  }
  screamers.length = 0;
}

// 의심 상태로 만들어 제자리에서 둘러보게 한다(둘러본 뒤에는 하던 일로 돌아간다).
function lookAround(world, q) {
  if (q.takedown >= 0 || q.inside > 0) return;
  const was = q.state;
  q.state = 'suspect';
  q.task = 'look';
  q.look = world.config.stealth.lookTime;
  q.taskTime = 0;
  q.gauge = 0; q.peak = 0; q.windup = -1; q.search = false; q.sees = false;
  if (was !== 'suspect') {
    const e = world.events.push('zombieSuspect');
    e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
  }
}

// 의심 상태로 만들어 (x,z)를 살피러 보낸다.
export function setSuspect(world, q, x, z) {
  if (!q.live || q.dying || q.state === 'alert' || q.takedown >= 0 || q.level === 1 || q.inside > 0) return;
  // 9단계: 옥상에서 난 소리·옥상에서 본 사수 → 그 건물의 문 앞을 살핀다(의심만으로는 올라오지 않는다).
  const roof = world.roof;
  if (roof && roof.solid.active && x >= roof.solid.minX && x <= roof.solid.maxX && z >= roof.solid.minZ && z <= roof.solid.maxZ) { x = roof.door.x; z = roof.door.z; }
  const was = q.state;
  q.state = 'suspect';
  q.task = 'goto';
  q.tx = x; q.tz = z;
  q.taskTime = 0;
  pathTo(world, q, x, z);
  if (was !== 'suspect') {
    const e = world.events.push('zombieSuspect');
    e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
  }
}

// (x,z)에서 반경 radius까지 들리는 소리가 났다: 들은 좀비(평소·의심)가 그 자리를 살피러 온다.
// 이미 쫓아오는 좀비가 있으면(싸움 중) 들은 좀비도 바로 쫓아온다(7단계).
export function emitNoise(world, x, z, radius) {
  if (world.game.mode !== 'mission' || radius <= 0) return 0;
  const list = world.zombies.list;
  let heard = 0;
  // 7단계: 쫓아오는 좀비가 한 마리라도 있을 때 난 소리인가(소리가 나기 전부터 싸움 중이었나).
  let fight = false;
  if (world.config.stealth.fightNoise) for (let i = 0; i < list.length; i++) if (list[i].live && !list[i].dying && list[i].state === 'alert') { fight = true; break; }
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q.live || q.dying || q.state === 'alert' || q.takedown >= 0) continue;
    if (Math.hypot(q.x - x, q.z - z) > radius) continue;
    // 싸움이 났다: 살피러 오지 않고 바로 쫓아온다(소리치지는 않는다). 고침 9-1: 사수가 옥상에 있으면 살피러만 온다.
    if (fight && !hiddenOnRoof(world, q)) setAlert(world, q, false);
    else setSuspect(world, q, x, z);
    heard += 1;
  }
  const e = world.events.push('noise');
  e.x = x; e.z = z; e.radius = radius; e.index = heard;
  return heard;
}

// 좀비들의 시야·게이지·쫓기 그만두기를 한 스텝 진행하고, 화면에 쓸 요약(들킴 게이지, 제거 대상)을 만든다.
export function stepAwareness(world, dt) {
  const st = world.stealth;
  const zs = world.zombies;
  const S = world.config.stealth;
  const V = S.vision;
  const { player } = world;
  const solids = world.targets.solids;
  const list = zs.list;
  const hadAlerts = st.alerts;
  st.exposure = 0; st.suspects = 0; st.alerts = 0; st.target = -1; st.chasers = 0; st.hidden = false;
  if (world.game.mode !== 'mission') return;
  let blocked = 0, seen = 0;
  let bestD = S.takedown.range;
  // 고침 9-2: 좀비가 못 올라오는 옥상에 사수가 선 지 giveUpTime이 지났다 → 쫓던 땅의 좀비는 모두 그만둔다.
  const roof = world.roof;
  const roofOut = !!roof && !roof.cfg.zombieClimbs && roof.upFor >= roof.cfg.giveUpTime - 1e-9;

  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q.live || q.dying) continue;
    // 9단계: 계단 안에서는 아무것도 못 본다. 사수를 쫓아 올라오는(내려오는) 중이면 쫓는 것으로 센다("발견됨!"이 이어진다).
    if (q.inside > 0) {
      q.sees = false; q.blocked = false;
      // 고침 9-1: 옥상의 사수는 아래에서 보이지 않아 "놓침"이 되지만, 올라가는 것을 보고 계단을 올라오는 좀비는 쫓는 것으로 센다.
      if (q.state === 'alert') { st.alerts += 1; if (!q.search || (q.insideTo === 1 && player.level === 1)) { st.chasers += 1; seen += 1; } }
      continue;
    }
    const dx = player.x - q.x, dz = player.z - q.z;
    const d = Math.hypot(dx, dz);

    // 제거당하는 중: 아무것도 보지 못한다. 시간이 되면 소리 없이 쓰러진다.
    if (q.takedown >= 0) {
      q.takedown -= dt;
      if (q.takedown <= 1e-9) {
        q.takedown = -1;
        st.takedowns += 1;
        const e = world.events.push('takedown');
        e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
        damageZombie(world, q, 99999, 0, 0, 0, false, q.x, 1.0, q.z);
      }
      continue;
    }

    // 시야 확인은 0.1초에 한 번(좀비마다 엇갈려서).
    const tick = world.time >= q.visionAt - 1e-9;
    if (tick) {
      q.visionAt = world.time + V.interval;
      const los = d <= V.knownRange ? canSee(world, q) : false;
      if (los) q.known = true;
      q.blocked = d <= V.range && !los;
      if (q.state === 'alert') {
        q.sees = d <= V.chaseRange && (d <= V.knownRange ? los : canSee(world, q));
        // 6단계: 보이는 동안만 사수의 위치를 안다. 가려지면 마지막으로 본 자리로 간다.
        if (q.sees) { markSeen(world, q); q.search = false; }
        else if (!q.search) {
          q.search = true; q.taskTime = 0;
          // 9단계: 옥상에서 놓쳤으면 그 건물의 문으로 간다(올라가서 찾는다). 옥상 위의 좀비는 길 찾기 없이 곧장 간다.
          if (q.level === 1) q.pathLen = 0;
          else if (q.lastSeenLevel === 1 && world.roof) pathTo(world, q, world.roof.door.x, world.roof.door.z);
          else pathTo(world, q, q.lastSeenX, q.lastSeenZ);
        }
      } else {
        const facingDot = d > 1e-6 ? (dx * Math.cos(q.facing) + dz * Math.sin(q.facing)) / d : 1;
        q.sees = d <= V.range && los && facingDot >= Math.cos(V.halfAngle * RAD);
        // 쓰러진 좀비를 보면 그 자리를 살피러 간다(한 번만).
        if (zs.alive < zs.spawned) {
          for (let k = 0; k < list.length; k++) {
            const c = list[k];
            if (!c.live || !c.dying || q.noticed[k]) continue;
            if (inCone(world, q, c.x, c.z, V.corpseRange)) {
              q.noticed[k] = 1;
              setSuspect(world, q, c.x, c.z);
            }
          }
        }
      }
    }

    if (q.state === 'alert') {
      st.alerts += 1;
      // 쫓다가 오래 못 보면 그만두고 그 자리를 둘러본 뒤 돌아간다.
      if (q.sees) { q.lostFor = 0; st.chasers += 1; seen += 1; } else q.lostFor += dt;
      if (q.lostFor >= S.loseTime - 1e-9 || (roofOut && q.level === 0 && !q.sees)) {
        giveUp(world, q);
        st.alerts -= 1;
        st.suspects += 1;
      }
      continue;
    }

    // 평소·의심: 보이는 동안 게이지가 찬다(가까울수록 빨리). 다 차면 발견.
    if (q.sees) {
      const k = Math.max(0, Math.min(1, (d - V.nearRange) / (V.range - V.nearRange)));
      const time = V.nearTime + (V.farTime - V.nearTime) * k;
      q.gauge += (dt / time) * (q.state === 'suspect' ? 1.5 : 1);
      q.peak = Math.max(q.peak, q.gauge);
      markSeen(world, q);
      if (q.gauge >= 1 - 1e-9) { setAlert(world, q, true); st.alerts += 1; continue; }
    } else {
      // 절반 넘게 찼다가 놓치면 마지막으로 본 자리를 살피러 간다.
      if (q.peak >= V.suspectAt) setSuspect(world, q, q.lastSeenX, q.lastSeenZ);
      q.peak = 0;
      q.gauge = Math.max(0, q.gauge - V.decay * dt);
    }
    if (q.state === 'suspect') st.suspects += 1;
    if (q.gauge > st.exposure) st.exposure = q.gauge;
    if (q.sees) seen += 1; else if (q.blocked) blocked += 1;

    // 은밀 제거 대상: 가장 가까운, 등 뒤쪽에 선 좀비
    if (d <= bestD && q.level === player.level && !(player.climb > 0) && dx * Math.cos(q.facing) + dz * Math.sin(q.facing) < 0) { bestD = d; st.target = q.index; }
  }
  // 소리쳐 부른 좀비까지 다시 센다(위에서 상태가 바뀐 좀비가 있을 수 있다).
  let alerts = 0;
  for (let i = 0; i < list.length; i++) if (list[i].live && !list[i].dying && list[i].state === 'alert') alerts += 1;
  st.alerts = alerts;
  if (alerts > 0) st.exposure = 1;
  st.hidden = blocked > 0 && seen === 0;
  if (hadAlerts === 0 && alerts > 0) st.spotted += 1;
}

// 쫓기를 그만둔다: 그 자리에서 둘러본 뒤 순찰로 돌아간다(못 본 채 8초가 지났거나, 마지막으로 본 자리에 가도 없을 때).
export function giveUp(world, q) {
  const S = world.config.stealth;
  q.state = 'suspect';
  q.task = 'look';
  q.look = S.lookTime;
  q.taskTime = 0;
  q.gauge = 0; q.peak = 0; q.windup = -1; q.search = false; q.sees = false;
  const e = world.events.push('zombieCalm');
  e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
}

// "제거"를 눌렀다: 대상이 있으면 제거를 시작한다. 덩치는 한 번에 제거되지 않고 들킨다.
export function tryTakedown(world) {
  const st = world.stealth;
  if (world.game.mode !== 'mission' || st.target < 0) return false;
  const q = world.zombies.list[st.target];
  if (!q.live || q.dying || q.state === 'alert' || q.takedown >= 0) return false;
  const T = world.config.stealth.takedown;
  st.target = -1;
  if (q.type === 'brute') {
    const hp = world.zombies.cfg.types.brute.hp;
    const e = world.events.push('takedownFail');
    e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
    const dead = damageZombie(world, q, hp * T.bruteDamage, Math.cos(q.facing), Math.sin(q.facing), 0, false, q.x, 1.2, q.z);
    if (!dead) setAlert(world, q, true);
    return true;
  }
  q.takedown = T.time;
  q.windup = -1;
  const e = world.events.push('takedownStart');
  e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
  return true;
}

function turnToward(q, angle, maxStep) {
  let diff = angle - q.facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  q.facing += Math.max(-maxStep, Math.min(maxStep, diff));
}

// 길(q.path)을 따라 speed로 걷는다. 다 갔으면 true.
function followPath(q, speed, dt, turn) {
  while (q.pathAt < q.pathLen) {
    const px = q.path[q.pathAt * 2], pz = q.path[q.pathAt * 2 + 1];
    const dx = px - q.x, dz = pz - q.z;
    const d = Math.hypot(dx, dz);
    const last = q.pathAt === q.pathLen - 1;
    if (d <= (last ? 0.12 : 0.3)) { q.pathAt += 1; continue; }
    // 8단계: 여럿이 같은 길목에 몰리면 서로 밀려 그 지점에 닿지 못한다 → 다음 지점에 더 가까워졌으면 지나친 것으로 친다.
    if (!last) {
      const nx = q.path[q.pathAt * 2 + 2], nz = q.path[q.pathAt * 2 + 3];
      if (Math.hypot(nx - q.x, nz - q.z) < Math.hypot(nx - px, nz - pz)) { q.pathAt += 1; continue; }
    }
    const step = Math.min(d, speed * dt);
    q.x += (dx / d) * step;
    q.z += (dz / d) * step;
    turnToward(q, Math.atan2(dz, dx), turn);
    return false;
  }
  return true;
}

// 평소·의심 상태 좀비의 한 스텝: 순찰, 살피러 가기, 둘러보기, 제자리로 돌아가기.
export function stepCalm(world, q, dt) {
  const S = world.config.stealth;
  const T = world.zombies.cfg.types[q.type];
  const turn = S.turnRate * dt;
  const slow = q.limp ? world.config.hitZones.leg.slow : 1; // 다리를 맞으면 절뚝거린다(15번)
  q.taskTime += dt;
  if (q.takedown >= 0) return; // 붙잡혀 있다

  // 6단계: 쫓다가 놓쳤다 → 마지막으로 본 자리까지 쫓던 빠르기로 간다. 가도 없으면 둘러보고 돌아간다.
  if (q.state === 'alert') {
    const arrived = followPath(q, T.speed * slow, dt, turn * 2);
    const near = Math.hypot(q.lastSeenX - q.x, q.lastSeenZ - q.z) <= 0.8;
    if (arrived && !near && q.pathLen >= (q.path.length >> 1)) { pathTo(world, q, q.lastSeenX, q.lastSeenZ); return; }
    if (arrived || near || q.taskTime > 40) giveUp(world, q);
    return;
  }

  if (q.task === 'goto') {
    const arrived = followPath(q, T.investigate * slow, dt, turn);
    // 다 갔거나, 길이 끊겼거나(막힌 자리), 너무 오래 걸리면 그 자리에서 둘러본다.
    const near = Math.hypot(q.tx - q.x, q.tz - q.z) <= 0.8;
    if (arrived && !near && q.pathLen >= (q.path.length >> 1)) { pathTo(world, q, q.tx, q.tz); return; }
    if (arrived || near || q.taskTime > 40) { q.task = 'look'; q.look = S.lookTime; q.taskTime = 0; }
    return;
  }
  if (q.task === 'look') {
    q.look -= dt;
    // 좌우로 고개를 돌려 둘러본다.
    q.facing += Math.cos((S.lookTime - q.look) * 2.4) * 1.3 * dt;
    if (q.look <= 1e-9) {
      q.state = 'idle';
      q.task = 'return';
      q.taskTime = 0;
      const hx = q.route ? q.route[q.routeAt][0] : q.homeX;
      const hz = q.route ? q.route[q.routeAt][1] : q.homeZ;
      pathTo(world, q, hx, hz);
    }
    return;
  }
  if (q.task === 'return') {
    if (followPath(q, T.patrol * slow, dt, turn) || q.taskTime > 90) { q.task = 'patrol'; q.wait = 0; q.taskTime = 0; }
    return;
  }
  // 순찰·경계
  if (q.route) {
    const p = q.route[q.routeAt];
    const dx = p[0] - q.x, dz = p[1] - q.z;
    const d = Math.hypot(dx, dz);
    if (q.wait > 0) {
      // 멈춰 선 시간의 뒤 절반에 다음 지점 쪽으로 돌아선다.
      q.wait -= dt;
      if (q.wait < S.patrolPause / 2) turnToward(q, Math.atan2(dz, dx), turn);
      return;
    }
    if (d <= 0.12) {
      q.routeAt = (q.routeAt + 1) % q.route.length;
      q.wait = S.patrolPause;
      return;
    }
    const step = Math.min(d, T.patrol * slow * dt);
    q.x += (dx / d) * step;
    q.z += (dz / d) * step;
    turnToward(q, Math.atan2(dz, dx), turn);
    return;
  }
  // 서서 경계: 밀려났으면 제자리로, 아니면 정해진 쪽을 본다(둘러보는 좀비는 좌우로).
  const hd = Math.hypot(q.homeX - q.x, q.homeZ - q.z);
  if (hd > 0.4) { q.task = 'return'; q.taskTime = 0; pathTo(world, q, q.homeX, q.homeZ); return; }
  const want = q.homeFace + (q.sweep ? Math.sin((world.time / S.sweepPeriod) * Math.PI * 2 + q.index) * S.sweepAngle * RAD : 0);
  turnToward(q, want, turn);
}
