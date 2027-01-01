// 9단계: 옥상 저격(design/plan-stage9.md). 스테이지마다 한 채의 "저격 건물"에 오르내린다.
// 층은 둘뿐이다: 0 = 땅, 1 = 저격 건물의 옥상. 건물 안(실내)은 없다 — 문으로 들어가면 정해진 시간 뒤 옥상 계단실 앞에 선다.
// 사수는 문(계단)과 바깥 사다리를 둘 다 쓴다. 좀비는 올라오지 못한다(고침 9-2. roof.zombieClimbs를 켜면 옛 규칙대로 문(계단)만 쓴다).
// three.js와 화면에 의존하지 않는다.

import { sightClear, giveUp, stepCalm } from './stealth.js';
import { pathTo } from './stealth.js';

const SIDES = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 맵의 roof 설정({ building, door: [변, 치우침], ladder: [변, 치우침] })에서 자리들을 구한다. 저격 건물이 없는 맵은 null.
export function createRoof(config, solids) {
  const M = config.roofSite;
  const R = config.roof;
  if (!M || !R) return null;
  const solid = solids.find((s) => s.kind === 'building' && Math.abs(s.x - M.x) < 1e-6 && Math.abs(s.z - M.z) < 1e-6);
  if (!solid) throw new Error(`저격 건물이 없다: ${config.mapId} (${M.x}, ${M.z})`);
  // 변 위의 한 점(벽 바깥면)과 바깥 방향
  const wall = ([side, at]) => {
    const [nx, nz] = SIDES[side];
    const x = nx !== 0 ? (nx > 0 ? solid.maxX : solid.minX) : solid.x + at;
    const z = nz !== 0 ? (nz > 0 ? solid.maxZ : solid.minZ) : solid.z + at;
    return { x, z, nx, nz };
  };
  const d = wall(M.door), l = wall(M.ladder);
  const H = R.hut;
  // 계단실(옥상의 작은 방): 문 쪽 난간에 붙어 있고, 옥상 안쪽을 보고 열린다.
  const hx = d.x - d.nx * (R.parapet + H.d / 2), hz = d.z - d.nz * (R.parapet + H.d / 2);
  const hw = d.nx !== 0 ? H.d : H.w, hd = d.nx !== 0 ? H.w : H.d;
  return {
    cfg: R,
    solid,
    height: solid.height,
    // 옥상에서 걸을 수 있는 범위(난간 안쪽)
    minX: solid.minX + R.parapet, maxX: solid.maxX - R.parapet, minZ: solid.minZ + R.parapet, maxZ: solid.maxZ - R.parapet,
    door: { x: d.x + d.nx * R.wallGap, z: d.z + d.nz * R.wallGap, nx: d.nx, nz: d.nz, wallX: d.x, wallZ: d.z }, // 문 앞(땅)
    stair: { x: hx - d.nx * (H.d / 2 + R.stairGap), z: hz - d.nz * (H.d / 2 + R.stairGap) }, // 계단실 앞(옥상)
    hut: { x: hx, z: hz, minX: hx - hw / 2, maxX: hx + hw / 2, minZ: hz - hd / 2, maxZ: hz + hd / 2, height: H.h },
    ladderBase: { x: l.x + l.nx * R.wallGap, z: l.z + l.nz * R.wallGap, nx: l.nx, nz: l.nz, wallX: l.x, wallZ: l.z }, // 사다리 아래(땅)
    ladderTop: { x: l.x - l.nx * (R.parapet + R.ladderInset), z: l.z - l.nz * (R.parapet + R.ladderInset) }, // 사다리 위(옥상)
    // 옥상에 한꺼번에 올라올 수 있는 좀비 수(넓이 3㎡에 한 마리, 3~12마리). 다 차면 나머지는 문 앞에서 기다린다.
    capacity: Math.max(3, Math.min(12, Math.floor(((solid.maxX - solid.minX) * (solid.maxZ - solid.minZ)) / 3))),
    action: '', // 지금 누를 수 있는 것: '' | 'up'(문으로 올라가기) | 'down'(계단으로 내려가기) | 'ladderUp' | 'ladderDown'
    doorFreeAt: 0, // 좀비가 다음으로 문에 들어설 수 있는 시각(한 마리씩)
    upFor: 0, // 사수가 옥상에 서 있은 시간(초. 고침 9-2: giveUpTime이 지나면 쫓던 좀비가 그만둔다). 땅에 있거나 오르내리는 중이면 0
  };
}

export function resetRoof(roof) {
  if (!roof) return;
  roof.action = '';
  roof.doorFreeAt = 0;
  roof.upFor = 0;
}

export function addRoofFields(obj) {
  obj.level = 0; // 0 = 땅, 1 = 옥상
  obj.inside = 0; // 계단을 오르내리는 중인 남은 시간(이 동안은 보이지도 맞지도 않는다)
  obj.insideTo = 0; // 계단 끝에서 설 층
}

// 옥상 가장자리(난간)까지의 거리. 옥상 밖이면 0.
export function edgeDist(roof, x, z) {
  return Math.max(0, Math.min(x - roof.solid.minX, roof.solid.maxX - x, z - roof.solid.minZ, roof.solid.maxZ - z));
}

// 옥상 위의 것(사수·좀비)을 난간 안쪽에 두고, 계단실을 뚫고 지나가지 못하게 한다.
export function clampRoof(roof, o, radius) {
  o.x = clamp(o.x, roof.minX + radius, roof.maxX - radius);
  o.z = clamp(o.z, roof.minZ + radius, roof.maxZ - radius);
  const h = roof.hut;
  const cx = clamp(o.x, h.minX, h.maxX), cz = clamp(o.z, h.minZ, h.maxZ);
  const dx = o.x - cx, dz = o.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= radius * radius) return;
  if (d2 > 1e-12) {
    const d = Math.sqrt(d2);
    o.x = cx + (dx / d) * radius; o.z = cz + (dz / d) * radius;
  } else {
    // 계단실 한가운데: 옥상 가운데 쪽으로 내보낸다.
    const ox = roof.solid.x - h.x, oz = roof.solid.z - h.z;
    if (Math.abs(ox) > Math.abs(oz)) o.x = ox > 0 ? h.maxX + radius : h.minX - radius;
    else o.z = oz > 0 ? h.maxZ + radius : h.minZ - radius;
  }
  o.x = clamp(o.x, roof.minX + radius, roof.maxX - radius);
  o.z = clamp(o.z, roof.minZ + radius, roof.maxZ - radius);
}

// 고침 9-1: 옥상에 서 있는 사수는 땅의 좀비 q에게 새로 들키지 않는다(사다리를 타는 동안은 건물 바깥이라 아니다).
export function hiddenOnRoof(world, q) {
  const { roof, player } = world;
  return !!roof && roof.cfg.safe && player.level === 1 && !(player.climb > 0) && q.level === 0;
}

// 좀비 q가 사수를 볼 수 있는 자리인가(거리·방향은 부르는 쪽이 본다).
// 같은 땅: 지금까지의 규칙. 같은 옥상: 가릴 것이 없다. 층이 다르면: 위에 있는 쪽이 가장자리(edge 안)에 서 있고, 사이에 다른 높은 것이 없어야 한다.
export function sees(world, q) {
  const { roof, player } = world;
  const solids = world.targets.solids;
  if (!roof) return sightClear(solids, q.x, q.z, player.x, player.z);
  if (player.inside > 0 || q.inside > 0) return false;
  if (q.level === 0 && player.level === 0) return sightClear(solids, q.x, q.z, player.x, player.z);
  if (q.level === 1 && player.level === 1) return true;
  if (hiddenOnRoof(world, q)) return false; // 고침 9-1: 옥상에 선 사수는 아래에서 보이지 않는다(가장자리에 서 있어도)
  const top = player.level === 1 ? player : q;
  if (edgeDist(roof, top.x, top.z) > roof.cfg.edge) return false;
  return sightClear(solids, q.x, q.z, player.x, player.z, roof.solid, roof.cfg.sightHeight);
}

// 좀비가 사수를 찾아갈 때 향하는 자리: 같은 층이면 사수, 사수가 옥상에 있으면 문 앞, 좀비가 옥상에 있고 사수가 땅에 있으면 계단실 앞.
export function playerLevel(world) {
  const p = world.player;
  return p.climb > 0 ? p.climbTo : p.level;
}

// 좀비 q가 지금 사수를 봤다: 본 자리와 층을 적는다. 사수가 사다리를 타는 중이면 어디로 가는지 안다(사다리 끝).
export function markSeen(world, q) {
  const p = world.player;
  if (p.climb > 0) { q.lastSeenX = p.climbX; q.lastSeenZ = p.climbZ; q.lastSeenLevel = p.climbTo; }
  else { q.lastSeenX = p.x; q.lastSeenZ = p.z; q.lastSeenLevel = p.level; }
}

// 이번 스텝에 누를 수 있는 것을 정한다(단추 표시용). 오르내리는 중이면 ''.
function findAction(world) {
  const { roof, player: p } = world;
  if (p.climb > 0 || p.scoped || world.game.mode !== 'mission') return '';
  const U = roof.cfg.useRange;
  if (p.level === 0) return Math.hypot(roof.door.x - p.x, roof.door.z - p.z) <= U ? 'up' : Math.hypot(roof.ladderBase.x - p.x, roof.ladderBase.z - p.z) <= U ? 'ladderUp' : '';
  const ds = Math.hypot(roof.stair.x - p.x, roof.stair.z - p.z), dl = Math.hypot(roof.ladderTop.x - p.x, roof.ladderTop.z - p.z);
  if (ds > U && dl > U) return '';
  return dl <= ds ? 'ladderDown' : 'down';
}

// 사수가 오르내리기 시작한다. 보고 있던 좀비는 어디로 갔는지 안다(문으로 들어갔다·사다리를 탔다).
function startClimb(world, action) {
  const { roof, player: p } = world;
  const R = roof.cfg;
  const ladder = action === 'ladderUp' || action === 'ladderDown';
  const up = action === 'up' || action === 'ladderUp';
  const to = up ? (ladder ? roof.ladderTop : roof.stair) : (ladder ? roof.ladderBase : roof.door);
  p.climb = ladder ? R.ladderTime : R.climbTime;
  p.climbTime = p.climb;
  p.climbTo = up ? 1 : 0;
  roof.upFor = 0; // 옥상을 떠나면(오르내리기 시작하면) 옥상에 선 시간을 다시 센다
  p.climbFromX = p.x; p.climbFromZ = p.z;
  p.climbX = to.x; p.climbZ = to.z;
  p.inside = ladder ? 0 : p.climb; // 계단으로 가면 건물 안이라 보이지 않는다. 사다리는 밖에서 보인다
  if (ladder) {
    // 사다리에 붙는다(벽 바로 앞).
    const base = roof.ladderBase;
    p.x = base.wallX + base.nx * (p.radius + 0.05); p.z = base.wallZ + base.nz * (p.radius + 0.05);
    p.prevX = p.x; p.prevZ = p.z;
    p.aim = Math.atan2(-base.nz, -base.nx);
  }
  const list = world.zombies.list;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (q.live && !q.dying && q.state === 'alert' && q.sees) { q.lastSeenX = to.x; q.lastSeenZ = to.z; q.lastSeenLevel = p.climbTo; }
  }
  const e = world.events.push('climb');
  e.material = action; e.x = to.x; e.z = to.z;
}

// 사수의 오르내리기 한 스텝. true를 돌려주면 이번 스텝에 사수는 움직이지도 쏘지도 못한다.
export function stepRoofPlayer(world, input, dt) {
  const { roof, player: p } = world;
  if (!roof) return false;
  roof.upFor = p.level === 1 && !(p.climb > 0) ? roof.upFor + dt : 0;
  if (p.climb > 0) {
    p.prevX = p.x; p.prevZ = p.z;
    p.climb -= dt;
    if (p.inside > 0) p.inside = Math.max(0, p.inside - dt);
    const k = 1 - Math.max(0, p.climb) / p.climbTime;
    // 사다리: 오르내리는 동안 높이가 바뀐다(화면용). 계단: 안 보이므로 끝에서 한 번에 옮긴다.
    if (p.inside <= 0 && p.climb > 1e-9) p.y = roof.height * (p.climbTo === 1 ? k : 1 - k);
    if (p.climb <= 1e-9) {
      p.climb = 0; p.inside = 0;
      p.level = p.climbTo;
      p.x = p.climbX; p.z = p.climbZ; p.prevX = p.x; p.prevZ = p.z;
      p.y = p.level ? roof.height : 0;
      const e = world.events.push('climbEnd');
      e.index = p.level; e.x = p.x; e.z = p.z;
    }
    roof.action = '';
    return true;
  }
  roof.action = findAction(world);
  if (input.climb && roof.action) { startClimb(world, roof.action); roof.action = ''; return true; }
  return false;
}

// 옥상 위 사수의 이동(난간 안쪽에서만. 같은 옥상의 좀비는 뚫고 지나가지 못한다).
export function moveOnRoof(world, input, dt) {
  const { roof, player: p } = world;
  const cfg = world.config.player;
  p.prevX = p.x; p.prevZ = p.z;
  let mx = input.moveX, mz = input.moveZ;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  p.x += mx * cfg.moveSpeed * dt;
  p.z += mz * cfg.moveSpeed * dt;
  const list = world.zombies.list;
  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q.live || q.dying || q.level !== 1 || q.inside > 0) continue;
    const dx = p.x - q.x, dz = p.z - q.z, min = p.radius + q.radius, d = Math.hypot(dx, dz);
    if (d < min && d > 1e-6) { p.x = q.x + (dx / d) * min; p.z = q.z + (dz / d) * min; }
  }
  clampRoof(roof, p, p.radius);
  if (input.aiming && (input.aimX !== 0 || input.aimZ !== 0)) p.aim = Math.atan2(input.aimZ, input.aimX);
  else if (len > cfg.faceMoveMin) p.aim = Math.atan2(mz, mx);
}

// ── 좀비 ──
// 좀비가 계단에 들어선다(문 앞 → 옥상, 또는 계단실 앞 → 땅). 문은 한 마리씩: 비어 있지 않으면 false.
function enterStairs(world, q, toLevel) {
  const { roof } = world;
  if (world.time < roof.doorFreeAt - 1e-9) return false;
  if (toLevel === 1) {
    // 옥상이 꽉 찼으면 올라가지 않는다.
    let up = 0;
    const list = world.zombies.list;
    for (let i = 0; i < list.length; i++) { const o = list[i]; if (o.live && !o.dying && (o.inside > 0 ? o.insideTo === 1 : o.level === 1)) up += 1; }
    if (up >= roof.capacity) return false;
  }
  roof.doorFreeAt = world.time + roof.cfg.doorGap;
  q.inside = roof.cfg.zombieClimb;
  q.insideTo = toLevel;
  q.windup = -1; q.sees = false;
  return true;
}

function toward(q, x, z, speed, dt) {
  const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz);
  if (d < 1e-6) return 0;
  const step = Math.min(d, speed * dt);
  q.x += (dx / d) * step; q.z += (dz / d) * step;
  q.facing = Math.atan2(dz, dx);
  return d - step;
}

// 좀비 한 마리의 층 이동. true를 돌려주면 이번 스텝의 이동·공격은 여기서 끝났다(부르는 쪽은 밀려남·충돌만 처리한다).
// false면 평소 규칙대로 움직인다(같은 층에서 쫓기·순찰).
export function stepRoofZombie(world, q, dt) {
  const { roof, player } = world;
  if (!roof) return false;
  const T = world.zombies.cfg.types[q.type];
  const slow = q.limp ? world.config.hitZones.leg.slow : 1;

  // 계단 안: 시간이 되면 반대쪽 끝에서 나온다.
  if (q.inside > 0) {
    q.inside -= dt;
    if (q.inside <= 1e-9) {
      q.inside = 0;
      q.level = q.insideTo;
      const at = q.level === 1 ? roof.stair : roof.door;
      q.x = at.x; q.z = at.z; q.prevX = q.x; q.prevZ = q.z;
      q.kx = 0; q.kz = 0;
      // 문에서 걸어 나온다(화면용: 벽 쪽에서 작게 시작한다). 옥상에서는 계단실에서 옥상 안쪽으로, 땅에서는 문 바깥으로.
      q.emerge = roof.cfg.emergeTime; q.emergeX = roof.door.nx * (q.level === 1 ? -1 : 1); q.emergeZ = roof.door.nz * (q.level === 1 ? -1 : 1);
      if (q.level === 0 && q.state !== 'alert') {
        // 쫓기를 그만두고 내려왔다 → 제자리(순찰 지점)로 돌아간다.
        q.task = 'return'; q.taskTime = 0;
        pathTo(world, q, q.route ? q.route[q.routeAt][0] : q.homeX, q.route ? q.route[q.routeAt][1] : q.homeZ);
      } else if (q.level === 0 && q.search) {
        pathTo(world, q, q.lastSeenX, q.lastSeenZ); // 땅에서 마지막으로 본 자리를 찾아간다
      }
      const e = world.events.push('zombieStairs');
      e.index = q.index; e.material = q.type; e.x = q.x; e.z = q.z;
    }
    return true;
  }
  if (q.stagger > 0 || q.takedown >= 0 || q.emerge > 0) return false;

  // 이 좀비가 가려는 층: 쫓는 중이면 사수가 있는 층(놓쳤으면 마지막으로 본 층), 아니면 땅.
  const alert = q.state === 'alert';
  const searching = alert && q.search && !q.sees;
  const want = !alert ? 0 : searching ? q.lastSeenLevel : playerLevel(world);

  if (q.level === 1) {
    if (alert && want === 1) {
      if (!searching) return false; // 같은 옥상의 사수를 쫓는다(평소 규칙)
      // 옥상에서 놓쳤다: 마지막으로 본 자리까지 가서 둘러본다.
      if (toward(q, q.lastSeenX, q.lastSeenZ, T.speed * slow, dt) <= 0.8 || (q.taskTime += dt) > 20) giveUp(world, q);
      return true;
    }
    if (!alert && q.task === 'look') { stepCalm(world, q, dt); return true; } // 둘러보는 중
    // 내려간다: 계단실 앞으로 가서 계단에 들어선다.
    if (toward(q, roof.stair.x, roof.stair.z, (alert ? T.speed : T.patrol) * slow, dt) <= 0.5) enterStairs(world, q, 0);
    return true;
  }

  // 땅에 있다.
  if (!alert || want === 0) return false; // 평소 규칙
  if (!roof.cfg.zombieClimbs) {
    // 고침 9-2: 좀비는 올라오지 못한다. 문 앞에 몰려와 문을 보고 서서 기다린다(사수가 옥상에 선 지 giveUpTime이 지나면 stealth.js가 그만두게 한다).
    if (Math.hypot(roof.door.x - q.x, roof.door.z - q.z) > roof.cfg.crowd) return false; // 문 앞까지는 평소 규칙(길은 문을 향한다)
    q.facing = Math.atan2(roof.door.wallZ - q.z, roof.door.wallX - q.x);
    return true;
  }
  if (searching) {
    // 옥상에서 놓친 사수를 찾으러 문으로 간다(길은 stealth.js가 문 앞으로 잡아 뒀다). 문 앞이면 올라간다.
    // 문이 비지 않았거나 옥상이 꽉 찼으면 문 앞에서 기다린다.
    if (Math.hypot(roof.door.x - q.x, roof.door.z - q.z) <= roof.cfg.doorReach) { enterStairs(world, q, 1); q.facing = Math.atan2(-roof.door.nz, -roof.door.nx); return true; }
    return false; // stepCalm이 문 앞까지 길을 따라간다
  }
  // 옥상의 사수를 쫓는다: 문 앞까지는 평소 규칙(길 찾기 표가 문을 향한다), 문 앞이면 올라간다.
  if (Math.hypot(roof.door.x - q.x, roof.door.z - q.z) <= roof.cfg.doorReach) { enterStairs(world, q, 1); q.facing = Math.atan2(-roof.door.nz, -roof.door.nx); return true; }
  return false;
}

// 조준경 사격: 옥상에서 가파르게 내려다보고 쏘면 자기 건물의 옥상 바닥에 맞는다.
// (직선-상자 계산은 출발점이 상자 안이면 그 상자를 건너뛴다.) 맞으면 그 거리, 아니면 -1.
export function ownRoofHit(roof, ox, oy, oz, dx, dz, slope) {
  if (slope >= 0) return -1;
  const s = roof.solid;
  const t = (s.height - oy) / slope;
  const x = ox + dx * t, z = oz + dz * t;
  return x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ ? t : -1;
}
