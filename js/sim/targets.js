// 표적 규칙: 상자 내구도·재생성, 표적판 쓰러짐·복귀, 방벽·벽(사격장에서는 파괴 안 됨).
// 3-D: 파괴가 켜진 맵(거리)에서는 방벽이 부서지고, 차는 불붙어 폭발한 뒤 잔해로 남는다.
// 모든 표적은 위에서 본 사각형(solid)으로 판정한다.

function makeSolid(id, kind, material, x, z, halfX, halfZ, height, index) {
  return {
    id,
    kind, // crate | board | barrier | wall | canister | building | car
    material, // wood | board | plastic | concrete | metal
    index, // 같은 종류 안에서의 번호
    x, z,
    minX: x - halfX,
    maxX: x + halfX,
    minZ: z - halfZ,
    maxZ: z + halfZ,
    height,
    active: true, // false면 탄도·충돌에서 빠진다
    blocksPlayer: true,
    tall: kind === 'wall' || kind === 'building', // 수류탄이 높이 날아도 넘지 못한다
  };
}

export function createTargets(config) {
  const T = config.targets;
  const A = config.arena;
  const t = {
    cfg: T,
    solids: [],
    crates: [],
    boards: [],
    barriers: [],
    walls: [],
    canisters: [],
    blocks: [], // 3-C: 건물·차(지나갈 수도 부술 수도 없는 장애물)
    crateRespawnLeft: -1, // 0 이상이면 재생성 대기 중
    canisterRespawnLeft: -1,
    canisterCfg: config.canister,
    // 3-D: 파괴 수치(파괴가 꺼진 맵에서는 null → 방벽·차가 부서지지 않는다)
    destruction: T.destructible ? config.destruction : null,
    carRespawnLeft: -1,
    barrierRespawnLeft: -1,
  };
  const D = t.destruction;
  let id = 0;
  const add = (solid) => { t.solids.push(solid); return solid; };

  // 자리: 사격장은 line(사격선에서의 거리), 다른 맵은 z로 적는다.
  const zOf = (o) => (o.z !== undefined ? o.z : -o.line);
  T.layout.crates.forEach((c, i) => {
    const h = T.crate.size / 2;
    const z = zOf(c);
    const solid = add(makeSolid(id++, 'crate', 'wood', c.x, z, h, h, T.crate.height, i));
    t.crates.push({ index: i, x: c.x, z, line: c.line, hp: T.crateHp, alive: true, solid });
  });
  T.layout.boards.forEach((b, i) => {
    const z = zOf(b);
    const solid = add(makeSolid(id++, 'board', 'board', b.x, z, T.board.width / 2, T.board.depth / 2, T.board.height, i));
    t.boards.push({ index: i, x: b.x, z, line: b.line, hp: T.boardHp, down: false, downLeft: 0, solid });
  });
  T.layout.barriers.forEach((b, i) => {
    const z = zOf(b);
    // rot = 세로로 놓인 방벽(가로·세로 크기를 바꾼다)
    const hx = (b.rot ? T.barrier.depth : T.barrier.width) / 2;
    const hz = (b.rot ? T.barrier.width : T.barrier.depth) / 2;
    const solid = add(makeSolid(id++, 'barrier', 'plastic', b.x, z, hx, hz, T.barrier.height, i));
    t.barriers.push({ index: i, x: b.x, z, line: b.line, rot: !!b.rot, hp: D ? D.barrier.hp : Infinity, alive: true, solid });
  });
  // 3-C: 건물·차. 총알·수류탄·사수·좀비 모두 막고, 부서지지 않는다.
  (T.layout.blocks || []).forEach((b, i) => {
    const solid = add(makeSolid(id++, b.kind, b.material, b.x, b.z, b.w / 2, b.d / 2, b.height, i));
    const block = { index: i, kind: b.kind, style: b.style, x: b.x, z: b.z, w: b.w, d: b.d, height: b.height, along: b.along, color: b.color, face: b.face, solid };
    if (b.kind === 'car') {
      // burning = 불이 붙어 스스로 닳는 중, wrecked = 폭발해 잔해가 됨(계속 길을 막는다), explodeAt = 터질 시각(-1 = 예약 없음)
      block.hp = D ? D.car.hp : Infinity;
      block.burning = false;
      block.wrecked = false;
      block.explodeAt = -1;
    }
    t.blocks.push(block);
  });

  // 콘크리트 벽 4면(사격장 경계). 안쪽 면이 arena 수치와 맞는다.
  const th = A.wallThickness;
  const midZ = (A.back + A.front) / 2;
  const lenZ = (A.front - A.back) / 2 + th;
  const walls = [
    { x: -(A.halfWidth + th / 2), z: midZ, hx: th / 2, hz: lenZ, h: A.wallHeight }, // 왼쪽
    { x: A.halfWidth + th / 2, z: midZ, hx: th / 2, hz: lenZ, h: A.wallHeight }, // 오른쪽
    { x: 0, z: A.back - th / 2, hx: A.halfWidth + th, hz: th / 2, h: A.wallHeight }, // 표적 너머
    { x: 0, z: A.front + th / 2, hx: A.halfWidth + th, hz: th / 2, h: A.frontWallHeight }, // 사수 뒤
  ];
  walls.forEach((w, i) => {
    const solid = add(makeSolid(id++, 'wall', 'concrete', w.x, w.z, w.hx, w.hz, w.h, i));
    t.walls.push({ index: i, x: w.x, z: w.z, halfX: w.hx, halfZ: w.hz, height: w.h, solid });
  });

  // 가스통(2단계): 쏘면 터지고, 폭발에 휘말리면 연달아 터진다.
  const K = config.canister;
  if (K) {
    // 자리: 사격장은 한 줄(x 고정, lines), 다른 맵은 positions로 하나씩 적는다.
    const spots = K.positions || K.lines.map((line) => ({ x: K.x, z: -line, line }));
    spots.forEach((spot, i) => {
      const line = spot.line;
      const solid = add(makeSolid(id++, 'canister', 'metal', spot.x, spot.z, K.halfSize, K.halfSize, K.height, i));
      // explodeAt: 터질 시각(게임 시간). -1이면 예약 없음
      // leaks: 총알구멍에서 가스가 새는 자리(맞은 위치와 면 방향). 터지거나 다시 채워지면 사라진다.
      const leaks = Array.from({ length: K.leakMax }, () => ({ x: 0, y: 0, z: 0, nx: 0, nz: 0 }));
      t.canisters.push({ index: i, x: spot.x, z: spot.z, line, hp: K.hp, alive: true, explodeAt: -1, solid, leaks, leakCount: 0 });
    });
  }
  return t;
}

// 탄이 solid에 맞았을 때 내구도를 깎고 일어난 일을 events에 적는다.
// (x,y,z)=명중점, (nx,nz)=맞은 면 방향 — 효과 쪽에서 쓰도록 그대로 넘긴다.
export function hitSolid(t, solid, damage, events, x, y, z, nx, nz) {
  if (solid.kind === 'crate') {
    const c = t.crates[solid.index];
    if (!c.alive) return;
    c.hp = Math.max(0, c.hp - damage);
    const e = events.push('crateHit');
    e.index = c.index; e.hp = c.hp; e.damage = damage;
    e.x = x; e.y = y; e.z = z; e.nx = nx; e.nz = nz;
    if (c.hp <= 0) {
      c.alive = false;
      solid.active = false;
      const b = events.push('crateBreak');
      b.index = c.index; b.x = c.x; b.y = t.cfg.crate.height / 2; b.z = c.z; b.nx = nx; b.nz = nz;
      if (t.crates.every((k) => !k.alive)) t.crateRespawnLeft = t.cfg.crateRespawn;
    }
  } else if (solid.kind === 'board') {
    const b = t.boards[solid.index];
    if (b.down) return;
    b.hp = Math.max(0, b.hp - damage);
    const e = events.push('boardHit');
    e.index = b.index; e.hp = b.hp; e.damage = damage;
    e.x = x; e.y = y; e.z = z; e.nx = nx; e.nz = nz;
    if (b.hp <= 0) {
      b.down = true;
      b.downLeft = t.cfg.boardRecover;
      solid.active = false; // 쓰러져 있는 동안은 맞지 않는다
      const d = events.push('boardDown');
      d.index = b.index; d.x = b.x; d.z = b.z;
    }
  } else if (solid.kind === 'canister') {
    const c = t.canisters[solid.index];
    if (!c.alive) return;
    c.hp = Math.max(0, c.hp - damage);
    const e = events.push('canisterHit');
    e.index = c.index; e.hp = c.hp; e.damage = damage;
    e.x = x; e.y = y; e.z = z; e.nx = nx; e.nz = nz;
    // 내구도 0: 즉시 폭발하도록 예약한다(실제 폭발은 explosions.js가 같은 스텝에 처리).
    if (c.hp <= 0 && c.explodeAt < 0) c.explodeAt = 0;
    // 아직 버티고 있으면 맞은 자리에 구멍이 나서 가스가 샌다(보이기만 하고 규칙에는 영향 없음).
    if (c.hp > 0 && c.leakCount < c.leaks.length) {
      const leak = c.leaks[c.leakCount++];
      leak.x = x; leak.y = y; leak.z = z; leak.nx = nx; leak.nz = nz;
      const l = events.push('canisterLeak');
      l.index = c.index; l.x = x; l.y = y; l.z = z; l.nx = nx; l.nz = nz;
    }
  } else if (solid.kind === 'barrier' && t.destruction) {
    // 3-D: 방벽은 내구도가 다하면 조각나 사라진다(그 자리는 지나갈 수 있고 총알도 지나간다).
    const b = t.barriers[solid.index];
    if (!b.alive) return;
    b.hp = Math.max(0, b.hp - damage);
    const e = events.push('barrierHit');
    e.index = b.index; e.hp = b.hp; e.damage = damage;
    e.x = x; e.y = y; e.z = z; e.nx = nx; e.nz = nz;
    if (b.hp <= 0) {
      b.alive = false;
      solid.active = false;
      const k = events.push('barrierBreak');
      k.index = b.index; k.x = b.x; k.y = t.cfg.barrier.height / 2; k.z = b.z; k.nx = nx; k.nz = nz;
      if (t.barriers.every((o) => !o.alive)) t.barrierRespawnLeft = t.destruction.barrier.respawn;
    }
  } else if (solid.kind === 'car' && t.destruction) {
    // 3-D: 차는 닳다가 불이 붙고, 내구도가 다하면 폭발한다(실제 폭발은 explosions.js가 처리). 잔해는 더 부서지지 않는다.
    const c = t.blocks[solid.index];
    if (c.wrecked) return;
    const C = t.destruction.car;
    c.hp = Math.max(0, c.hp - damage);
    const e = events.push('carHit');
    e.index = c.index; e.hp = c.hp; e.damage = damage;
    e.x = x; e.y = y; e.z = z; e.nx = nx; e.nz = nz;
    if (!c.burning && c.hp <= C.hp * C.burnAt) {
      c.burning = true;
      const f = events.push('carIgnite');
      f.index = c.index; f.x = c.x; f.z = c.z;
    }
    if (c.hp <= 0 && c.explodeAt < 0) c.explodeAt = 0;
  }
  // 사격장의 방벽, 그리고 벽·건물은 파괴되지 않는다(탄흔과 명중 효과만 남는다).
}

// 처음 상태로: 상자·표적판·가스통을 모두 되살린다.
export function resetTargets(t) {
  for (const c of t.crates) { c.hp = t.cfg.crateHp; c.alive = true; c.solid.active = true; }
  for (const b of t.boards) { b.hp = t.cfg.boardHp; b.down = false; b.downLeft = 0; b.solid.active = true; }
  for (const c of t.canisters) { c.hp = t.canisterCfg.hp; c.alive = true; c.explodeAt = -1; c.leakCount = 0; c.solid.active = true; }
  restoreBarriers(t);
  restoreCars(t);
  t.crateRespawnLeft = -1;
  t.canisterRespawnLeft = -1;
}

function restoreBarriers(t) {
  for (const b of t.barriers) { b.hp = t.destruction ? t.destruction.barrier.hp : Infinity; b.alive = true; b.solid.active = true; }
  t.barrierRespawnLeft = -1;
}

function restoreCars(t) {
  for (const c of t.blocks) {
    if (c.kind !== 'car') continue;
    c.hp = t.destruction ? t.destruction.car.hp : Infinity;
    c.burning = false;
    c.wrecked = false;
    c.explodeAt = -1;
  }
  t.carRespawnLeft = -1;
}

export function stepTargets(t, dt, events) {
  // 3-D: 불붙은 차는 스스로 닳다가 폭발한다. 전부 부서진 방벽·차는 정해진 시간 뒤 새것으로 돌아온다.
  if (t.destruction) {
    const C = t.destruction.car;
    for (const c of t.blocks) {
      if (c.kind !== 'car' || !c.burning || c.wrecked) continue;
      c.hp = Math.max(0, c.hp - C.burnRate * dt);
      if (c.hp <= 1e-9 && c.explodeAt < 0) { c.hp = 0; c.explodeAt = 0; }
    }
    if (t.carRespawnLeft >= 0) {
      t.carRespawnLeft -= dt;
      if (t.carRespawnLeft <= 1e-9) { restoreCars(t); events.push('carsRespawn'); }
    }
    if (t.barrierRespawnLeft >= 0) {
      t.barrierRespawnLeft -= dt;
      if (t.barrierRespawnLeft <= 1e-9) { restoreBarriers(t); events.push('barriersRespawn'); }
    }
  }
  // 상자: 전부 부서진 뒤 정해진 시간이 지나면 한꺼번에 다시 채운다.
  if (t.crateRespawnLeft >= 0) {
    t.crateRespawnLeft -= dt;
    if (t.crateRespawnLeft <= 1e-9) {
      t.crateRespawnLeft = -1;
      for (const c of t.crates) {
        c.hp = t.cfg.crateHp;
        c.alive = true;
        c.solid.active = true;
      }
      events.push('cratesRespawn');
    }
  }
  // 가스통: 전부 터진 뒤 정해진 시간이 지나면 한꺼번에 다시 채운다.
  if (t.canisterRespawnLeft >= 0) {
    t.canisterRespawnLeft -= dt;
    if (t.canisterRespawnLeft <= 1e-9) {
      t.canisterRespawnLeft = -1;
      for (const c of t.canisters) {
        c.hp = t.canisterCfg.hp;
        c.alive = true;
        c.explodeAt = -1;
        c.leakCount = 0;
        c.solid.active = true;
      }
      events.push('canistersRespawn');
    }
  }
  // 표적판: 쓰러진 뒤 정해진 시간이 지나면 다시 선다.
  for (const b of t.boards) {
    if (!b.down) continue;
    b.downLeft -= dt;
    if (b.downLeft <= 1e-9) {
      b.down = false;
      b.downLeft = 0;
      b.hp = t.cfg.boardHp;
      b.solid.active = true;
      const e = events.push('boardUp');
      e.index = b.index; e.x = b.x; e.z = b.z;
    }
  }
}
