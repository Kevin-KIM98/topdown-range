// 표적 그리기: 상자·방벽·표적판·벽을 종류별 InstancedMesh 하나씩으로 그린다.
// 규칙(내구도, 쓰러짐)은 js/sim/targets.js가 정하고 여기서는 그 상태를 보여주기만 한다.
import * as THREE from 'three';
import { composeInto, hideInstance, canvasTexture, mergeColored } from './util.js';

function crateTexture() {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#b07d43';
    ctx.fillRect(0, 0, w, h);
    // 판자 결
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, (i * h) / 5, w, h / 5);
      ctx.fillStyle = 'rgba(40,22,8,0.55)';
      ctx.fillRect(0, (i * h) / 5, w, 2);
    }
    // 테두리 틀 + 대각선 보강대
    ctx.strokeStyle = '#7a4f24';
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(14, 14);
    ctx.lineTo(w - 14, h - 14);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(30,16,6,0.6)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, w - 32, h - 32);
  });
}

function boardTexture() {
  return canvasTexture(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ece6d6';
    ctx.fillRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h * 0.42;
    const rings = [['#1b1b1b', 56], ['#ece6d6', 44], ['#1b1b1b', 32], ['#ece6d6', 20], ['#d5302a', 10]];
    for (const [color, r] of rings) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#1b1b1b';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  });
}

export function createTargetsView(config, targets, scene) {
  const T = config.targets;
  const dummyColor = new THREE.Color();

  // 상자
  const crateMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(T.crate.size, T.crate.height, T.crate.size).translate(0, T.crate.height / 2, 0),
    new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.85 }),
    targets.crates.length,
  );
  // 방벽(주황 플라스틱)
  const barrierMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(T.barrier.width, T.barrier.height, T.barrier.depth).translate(0, T.barrier.height / 2, 0),
    new THREE.MeshStandardMaterial({ color: 0xf2761b, roughness: 0.5 }),
    targets.barriers.length,
  );
  // 표적판(바닥을 축으로 넘어간다)
  const boardMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(T.board.width, T.board.height, T.board.depth).translate(0, T.board.height / 2, 0),
    new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.7 }),
    targets.boards.length,
  );
  // 콘크리트 벽
  const wallMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x9c9ea1, roughness: 0.92 }),
    targets.walls.length,
  );

  // 가스통(2단계): 붉은 몸통 + 어두운 밸브. 색을 입혀 하나로 합친 도형을 인스턴스로 그린다.
  const K = config.canister;
  const up = (y) => new THREE.Matrix4().makeTranslation(0, y, 0);
  const canisterMesh = new THREE.InstancedMesh(
    mergeColored([
      { geometry: new THREE.CylinderGeometry(K.halfSize, K.halfSize, K.height * 0.72, 14), color: 0xc62a22, matrix: up(K.height * 0.36) },
      { geometry: new THREE.CylinderGeometry(K.halfSize * 0.55, K.halfSize, K.height * 0.14, 14), color: 0xa8231c, matrix: up(K.height * 0.79) },
      { geometry: new THREE.CylinderGeometry(K.halfSize * 1.03, K.halfSize * 1.03, K.height * 0.07, 14), color: 0xe9e2d0, matrix: up(K.height * 0.5) }, // 흰 띠
      { geometry: new THREE.CylinderGeometry(K.halfSize * 0.22, K.halfSize * 0.22, K.height * 0.14, 8), color: 0x2a2c30, matrix: up(K.height * 0.93) }, // 밸브
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }),
    Math.max(1, targets.canisters.length),
  );
  canisterMesh.count = targets.canisters.length;

  // 3-C: 건물(상자 모양, 건물마다 크기가 다르다)과 세워 둔 차. 맵에 없으면 만들지 않는다.
  const buildings = targets.blocks.filter((b) => b.kind === 'building');
  const cars = targets.blocks.filter((b) => b.kind === 'car');
  const extra = [];
  const panes = []; // 창문 하나하나: { x, y, z, w, h, color, broken }
  let buildingMesh = null;
  let carMesh = null;
  let windowMesh = null;
  if (buildings.length) {
    buildingMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }),
      buildings.length,
    );
    buildings.forEach((b, i) => {
      composeInto(buildingMesh.instanceMatrix.array, i, b.x, 0, b.z, 0, 0, 0, 1, b.w, b.height, b.d);
      buildingMesh.setColorAt(i, dummyColor.set(b.height > 2 ? 0x3a3e4a : 0x444854));
    });
    extra.push(buildingMesh);
    // 창문: 높은 건물의 화면 쪽 벽에 불 켜진 창·꺼진 창을 섞어 붙인다(빛나 보이기만 하는 그림).
    // 3-D: 창문은 맞으면 깨져 불이 꺼진다(창마다 색을 따로 바꿀 수 있게 인스턴스로 그린다).
    let seed = 5;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const b of buildings) {
      if (b.height <= 2) continue;
      const z = b.z + b.d / 2 + 0.012;
      for (let x = b.x - b.w / 2 + 0.9; x <= b.x + b.w / 2 - 0.9; x += 1.55) {
        const lit = rnd();
        const colorHex = lit < 0.38 ? 0xffd28a : lit < 0.52 ? 0x9fd8ff : 0x10131a;
        panes.push({ x, y: 1.05, z, w: 0.95, h: 0.8, color: colorHex, broken: false });
      }
    }
    windowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), panes.length);
    windowMesh.frustumCulled = false;
    panes.forEach((pane, i) => {
      composeInto(windowMesh.instanceMatrix.array, i, pane.x, pane.y, pane.z, 0, 0, 0, 1, pane.w, pane.h, 1);
      windowMesh.setColorAt(i, dummyColor.set(pane.color).multiplyScalar(0.55));
    });
    scene.add(windowMesh);
  }
  if (cars.length) {
    const L = config.maps.neon.car;
    const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    // 차 모델은 +x 방향을 본다. 몸통 색은 차마다 다르게 입힌다(인스턴스 색).
    carMesh = new THREE.InstancedMesh(
      mergeColored([
        { geometry: new THREE.BoxGeometry(L.length, 0.62, L.width), color: 0xffffff, matrix: at(0, 0.56, 0) },
        { geometry: new THREE.BoxGeometry(L.length * 0.52, 0.5, L.width * 0.88), color: 0x4a5261, matrix: at(-0.15, 1.1, 0) }, // 지붕·유리
        { geometry: new THREE.BoxGeometry(0.7, 0.6, L.width + 0.06), color: 0x1a1a1c, matrix: at(1.3, 0.3, 0) }, // 앞바퀴
        { geometry: new THREE.BoxGeometry(0.7, 0.6, L.width + 0.06), color: 0x1a1a1c, matrix: at(-1.3, 0.3, 0) }, // 뒷바퀴
        { geometry: new THREE.BoxGeometry(0.05, 0.14, L.width * 0.8), color: 0xfff3c4, matrix: at(L.length / 2 + 0.01, 0.62, 0) }, // 전조등
        { geometry: new THREE.BoxGeometry(0.05, 0.12, L.width * 0.8), color: 0xff5040, matrix: at(-L.length / 2 - 0.01, 0.66, 0) }, // 후미등
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }),
      cars.length,
    );
    cars.forEach((c, i) => {
      const h = c.along === 'z' ? Math.SQRT1_2 : 0; // 세로로 놓인 차는 90도 돌린다
      composeInto(carMesh.instanceMatrix.array, i, c.x, 0, c.z, 0, h, 0, c.along === 'z' ? Math.SQRT1_2 : 1, 1, 1, 1);
      carMesh.setColorAt(i, dummyColor.set(c.color));
    });
    extra.push(carMesh);
  }

  for (const m of [crateMesh, barrierMesh, boardMesh, wallMesh, canisterMesh, ...extra]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false; // 인스턴스가 넓게 퍼져 있어 통째 가림 판정을 끈다
    scene.add(m);
  }

  targets.barriers.forEach((b, i) => {
    const h = b.rot ? Math.SQRT1_2 : 0; // 세로로 놓인 방벽은 90도 돌린다
    composeInto(barrierMesh.instanceMatrix.array, i, b.x, 0, b.z, 0, h, 0, b.rot ? Math.SQRT1_2 : 1, 1, 1, 1);
  });
  targets.walls.forEach((w, i) => {
    composeInto(wallMesh.instanceMatrix.array, i, w.x, 0, w.z, 0, 0, 0, 1, w.halfX * 2, w.height, w.halfZ * 2);
  });
  barrierMesh.instanceMatrix.needsUpdate = true;
  wallMesh.instanceMatrix.needsUpdate = true;

  // 보여주기용 상태(애니메이션)
  const crateScale = targets.crates.map(() => 1); // 0=부서짐, 1=온전
  const cratePunch = targets.crates.map(() => 0); // 맞았을 때 움찔
  const boardAngle = targets.boards.map(() => 0); // 0=서 있음, 1=쓰러짐
  const boardPunch = targets.boards.map(() => 0);
  const canScale = targets.canisters.map(() => 1);
  const canPunch = targets.canisters.map(() => 0);
  // 3-D: 부서지는 방벽과 차(파괴가 켜진 맵에서만 움직인다)
  const D = targets.destruction;
  const barScale = targets.barriers.map(() => 1); // 0=부서짐, 1=온전
  const barPunch = targets.barriers.map(() => 0);
  const barHp = targets.barriers.map(() => -1); // 마지막으로 그린 내구도
  const carPunch = cars.map(() => 0);
  const carShown = cars.map(() => -2); // 마지막으로 그린 상태(내구도, 잔해면 -1)
  const carSlot = new Map(cars.map((c, i) => [c.index, i])); // 규칙 쪽 번호 → 여기서의 순서
  const baseColor = new THREE.Color();
  let first = true;

  function update(dt) {
    let crateDirty = first;
    targets.crates.forEach((c, i) => {
      const goal = c.alive ? 1 : 0;
      const before = crateScale[i] + cratePunch[i];
      // 부서질 때는 즉시 사라지고(파편이 대신 보인다), 다시 생길 때는 톡 튀어나온다.
      if (goal === 0) crateScale[i] = 0;
      else crateScale[i] = Math.min(1, crateScale[i] + dt * 5);
      cratePunch[i] = Math.max(0, cratePunch[i] - dt * 1.2);
      if (before !== crateScale[i] + cratePunch[i]) crateDirty = true;
    });
    if (crateDirty) {
      targets.crates.forEach((c, i) => {
        const s = crateScale[i];
        if (s <= 0) {
          hideInstance(crateMesh.instanceMatrix.array, i);
        } else {
          const e = s < 1 ? 1 - (1 - s) * (1 - s) : 1; // 튀어나오는 느낌
          const p = cratePunch[i];
          composeInto(crateMesh.instanceMatrix.array, i, c.x, 0, c.z, 0, 0, 0, 1, e * (1 + p), e * (1 - p * 0.8), e * (1 + p));
        }
        // 내구도가 줄수록 어둡게
        const k = 0.5 + 0.5 * (c.hp / T.crateHp);
        crateMesh.setColorAt(i, dummyColor.setRGB(k, k, k));
      });
      crateMesh.instanceMatrix.needsUpdate = true;
      crateMesh.instanceColor.needsUpdate = true;
    }

    let boardDirty = first;
    targets.boards.forEach((b, i) => {
      const goal = b.down ? 1 : 0;
      const before = boardAngle[i] + boardPunch[i];
      const speed = b.down ? 7 : 3.5; // 쓰러질 땐 빠르게, 일어날 땐 천천히
      if (boardAngle[i] < goal) boardAngle[i] = Math.min(goal, boardAngle[i] + dt * speed);
      else if (boardAngle[i] > goal) boardAngle[i] = Math.max(goal, boardAngle[i] - dt * speed);
      boardPunch[i] = Math.max(0, boardPunch[i] - dt * 1.5);
      if (before !== boardAngle[i] + boardPunch[i]) boardDirty = true;
    });
    if (boardDirty) {
      targets.boards.forEach((b, i) => {
        // 뒤쪽(-z)으로 넘어간다: x축 기준 음의 회전
        const a = -(boardAngle[i] * 1.5 + boardPunch[i] * 0.9);
        composeInto(boardMesh.instanceMatrix.array, i, b.x, boardAngle[i] * T.board.depth * 0.5, b.z, Math.sin(a / 2), 0, 0, Math.cos(a / 2), 1, 1, 1);
      });
      boardMesh.instanceMatrix.needsUpdate = true;
    }
    let canDirty = first;
    targets.canisters.forEach((c, i) => {
      const before = canScale[i] + canPunch[i];
      if (!c.alive) canScale[i] = 0; // 터지면 즉시 사라진다(폭발 효과가 대신 보인다)
      else canScale[i] = Math.min(1, canScale[i] + dt * 5);
      canPunch[i] = Math.max(0, canPunch[i] - dt * 1.2);
      if (before !== canScale[i] + canPunch[i]) canDirty = true;
    });
    if (canDirty) {
      targets.canisters.forEach((c, i) => {
        const sc = canScale[i];
        if (sc <= 0) {
          hideInstance(canisterMesh.instanceMatrix.array, i);
        } else {
          const e = sc < 1 ? 1 - (1 - sc) * (1 - sc) : 1;
          const p = canPunch[i];
          composeInto(canisterMesh.instanceMatrix.array, i, c.x, 0, c.z, 0, 0, 0, 1, e * (1 + p), e * (1 - p * 0.6), e * (1 + p));
        }
      });
      canisterMesh.instanceMatrix.needsUpdate = true;
    }
    if (D) {
      // 방벽: 닳을수록 어두워지고, 부서지면 사라졌다가 다시 생길 때 톡 튀어나온다.
      let barDirty = first;
      targets.barriers.forEach((b, i) => {
        const before = barScale[i] + barPunch[i];
        if (!b.alive) barScale[i] = 0;
        else barScale[i] = Math.min(1, barScale[i] + dt * 5);
        barPunch[i] = Math.max(0, barPunch[i] - dt * 1.2);
        if (before !== barScale[i] + barPunch[i] || barHp[i] !== b.hp) barDirty = true;
      });
      if (barDirty) {
        targets.barriers.forEach((b, i) => {
          barHp[i] = b.hp;
          const sc = barScale[i];
          if (sc <= 0) {
            hideInstance(barrierMesh.instanceMatrix.array, i);
          } else {
            const e = sc < 1 ? 1 - (1 - sc) * (1 - sc) : 1;
            const p = barPunch[i];
            const h = b.rot ? Math.SQRT1_2 : 0;
            composeInto(barrierMesh.instanceMatrix.array, i, b.x, 0, b.z, 0, h, 0, b.rot ? Math.SQRT1_2 : 1, e * (1 + p), e * (1 - p * 0.7), e * (1 + p));
          }
          const k = 0.4 + 0.6 * (b.hp / D.barrier.hp);
          barrierMesh.setColorAt(i, dummyColor.setRGB(k, k, k));
        });
        barrierMesh.instanceMatrix.needsUpdate = true;
        barrierMesh.instanceColor.needsUpdate = true;
      }
      // 차: 닳을수록 찌그러지고 어두워진다. 폭발하면 검게 탄 잔해로 주저앉는다.
      let carDirty = first;
      cars.forEach((c, i) => {
        const state = c.wrecked ? -1 : c.hp;
        if (carPunch[i] > 0) { carPunch[i] = Math.max(0, carPunch[i] - dt * 1.4); carDirty = true; }
        if (carShown[i] !== state) carDirty = true;
      });
      if (carDirty) {
        cars.forEach((c, i) => {
          carShown[i] = c.wrecked ? -1 : c.hp;
          const worn = 1 - c.hp / D.car.hp; // 0=새 차, 1=내구도 0
          const h = c.along === 'z' ? Math.SQRT1_2 : 0;
          const squash = c.wrecked ? 0.66 : 1 - worn * 0.12 - carPunch[i] * 0.5;
          const wide = c.wrecked ? 1.04 : 1 + carPunch[i] * 0.3;
          composeInto(carMesh.instanceMatrix.array, i, c.x, 0, c.z, 0, h, 0, c.along === 'z' ? Math.SQRT1_2 : 1, wide, squash, wide);
          if (c.wrecked) carMesh.setColorAt(i, dummyColor.set(0x1a1a1c));
          else carMesh.setColorAt(i, dummyColor.copy(baseColor.set(c.color)).multiplyScalar(1 - worn * 0.6));
        });
        carMesh.instanceMatrix.needsUpdate = true;
        carMesh.instanceColor.needsUpdate = true;
      }
    }
    first = false;
  }

  return {
    update,
    crateMesh,
    boardMesh,
    barrierMesh,
    wallMesh,
    canisterMesh,
    buildingMesh,
    carMesh,
    windowMesh,
    panes,
    punchCanister(i) { canPunch[i] = 0.08; },
    punchBarrier(i) { barPunch[i] = 0.06; },
    // i = 규칙 쪽 차 번호(targets.blocks 안에서의 번호)
    punchCar(i) { const k = carSlot.get(i); if (k !== undefined) carPunch[k] = 0.07; },
    // (x,y,z)에 맞은 창문이 있으면 깨뜨리고(불이 꺼진다) true를 돌려준다.
    breakWindowAt(x, y, z) {
      for (let i = 0; i < panes.length; i++) {
        const pane = panes[i];
        if (pane.broken || Math.abs(z - pane.z) > 0.1 || Math.abs(x - pane.x) > pane.w / 2 || Math.abs(y - pane.y) > pane.h / 2) continue;
        pane.broken = true;
        windowMesh.setColorAt(i, dummyColor.set(0x04050a));
        windowMesh.instanceColor.needsUpdate = true;
        return true;
      }
      return false;
    },
    // 깨진 창문을 처음대로("다시 하기")
    resetDecor() {
      if (!windowMesh) return;
      panes.forEach((pane, i) => {
        pane.broken = false;
        windowMesh.setColorAt(i, dummyColor.set(pane.color).multiplyScalar(0.55));
      });
      windowMesh.instanceColor.needsUpdate = true;
    },
    punchCrate(i) { cratePunch[i] = 0.07; },
    punchBoard(i) { boardPunch[i] = 0.16; },
  };
}
