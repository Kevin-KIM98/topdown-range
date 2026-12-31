// 입력: 폰은 가상 스틱 2개(이동·조준) + 발사·재장전·수류탄·무기·제거 버튼,
// PC는 WASD + 마우스(좌클릭 사격) + R + 우클릭/G(수류탄) + 1~4·휠(무기) + Q(부착물 휠) + E/F(은밀 제거).
// 여기서는 손가락·키 상태만 모으고, sample()에서 게임 규칙이 쓰는 모양으로 바꿔 준다.

function makeStick(el) {
  return {
    el,
    knob: el.querySelector('.knob'),
    id: -1, // 이 스틱을 잡고 있는 손가락 번호
    baseX: 0, baseY: 0, // 지금 스틱 중심(화면 픽셀)
    homeX: 0, homeY: 0, // 손을 뗐을 때 돌아갈 자리
    x: 0, y: 0, // 기울기 -1~1 (오른쪽 +, 아래쪽 +)
    mag: 0, // 기울인 정도 0~1
  };
}

export function createInput(config, dom) {
  const C = config.input;
  const C_WEAPONS = config.weapons.order.length; // 숫자 키로 고를 수 있는 무기 수
  const keys = Object.create(null);
  const mouse = { x: 0, y: 0, down: false, seen: false };
  const move = makeStick(dom.stickMove);
  // 4단계 13번: 조준경(1인칭 저격 모드)의 시선. 규칙 쪽의 조준 방향은 여기 yaw를 따라간다.
  const SC = config.scope;
  const scope = { on: false, yaw: 0, pitch: 0, zoomIndex: 0, zoom: SC.zooms[0] };
  let scopeLatch = false; // "조준경" 단추·V·마우스 가운데 단추
  let lookId = -1, lookX = 0, lookY = 0; // 폰: 조준경 화면을 끄는 손가락
  const radPerPixel = () => (2 * Math.atan(Math.tan((SC.fov * Math.PI) / 360) / scope.zoom)) / window.innerHeight;
  const look = (dx, dy) => {
    const k = radPerPixel();
    scope.yaw += dx * k;
    const max = (SC.pitchMax * Math.PI) / 180;
    scope.pitch = Math.max(-pitchDown, Math.min(max, scope.pitch - dy * k));
  };
  const nextZoom = (dir) => {
    scope.zoomIndex = (scope.zoomIndex + dir + SC.zooms.length) % SC.zooms.length;
    scope.zoom = SC.zooms[scope.zoomIndex];
  };
  const ground = { x: 0, z: 0 };
  let mode = 'mouse'; // 마지막으로 쓴 조작 방식: 'touch' | 'mouse'
  let reloadHeld = false;
  let reloadLatch = false; // 짧게 눌렀다 떼도 한 번은 반드시 전달
  let fireLatch = false; // 한 프레임보다 짧은 클릭도 한 발은 나가게
  let leftBlocked = false; // 좌클릭이 버튼 위에서 시작됐으면 사격으로 치지 않는다

  // 수류탄(2단계): 누르고 있는 동안 조준(미리보기), 떼면 투척
  const G = config.grenade;
  const gren = { id: -1, sx: 0, sy: 0, dx: 0, dy: 0 }; // 폰: 수류탄 버튼을 누른 손가락과 끈 거리(픽셀)
  let pcAimMouse = false; // PC: 우클릭을 누르고 있음
  let pcAimKey = false; // PC: G 키를 누르고 있음
  let throwPending = null; // 떼는 순간 기록: { touch, dx, dy }
  // 3-A: "웨이브 시작"과 "다시 하기" 버튼(누르면 다음 스텝에 한 번 전달)
  let missionLatch = false; // 잠입 임무 시작(시작 화면에서 고르면 켜진다)
  let takedownLatch = false; // 은밀 제거("제거" 단추, E·F)
  let climbLatch = false; // 9단계: 저격 건물 오르내리기("올라가기·내려가기·사다리" 단추, C)
  let pitchDown = (config.scope.pitchMax * Math.PI) / 180; // 조준경으로 내려다볼 수 있는 각도(옥상에서는 더 깊다)
  let restartLatch = false;
  dom.takedown.addEventListener('pointerdown', (e) => { e.preventDefault(); takedownLatch = true; });
  if (dom.climb) dom.climb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); climbLatch = true; });
  dom.restart.addEventListener('click', () => { restartLatch = true; });
  const gpt = { x: 0, z: 0 };

  // 3-B: 무기 교체와 부착물 휠
  // 폰: 무기 버튼을 톡 누르면 다음 무기, 길게(0.3초) 누르면 버튼 둘레에 휠이 열리고 칸으로 끌어서 떼면 달기/떼기.
  // PC: 1·2·3 키와 마우스 휠로 교체, Q를 누르고 있으면 화면 가운데 휠(마우스로 칸을 가리키고 Q를 떼면 달기/떼기).
  const STEP = config.sim.step;
  // 칸이 놓이는 방향(화면 기준, 아래가 +y). 순서는 config.weapons.wheel과 같다.
  const FAN = [[0, -1], [-0.7071, -0.7071], [-1, 0], [-0.7071, 0.7071]]; // 폰: 버튼이 오른쪽 끝이라 왼쪽으로 부채꼴
  const RING = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // PC: 위·오른쪽·아래·왼쪽
  const wheel = { open: false, touch: false, x: 0, y: 0, selected: -1, dirs: RING };
  const wbtn = { id: -1, held: 0 }; // 폰: 무기 버튼을 누른 손가락과 누르고 있은 시간
  let selectLatch = -1; // 이 번호의 무기로
  let nextLatch = 0; // 다음(+1)·이전(-1) 무기
  let attachLatch = -1; // 휠에서 고른 칸
  let lastWheelAt = -Infinity;
  function pickSlot(dx, dy) {
    if (Math.hypot(dx, dy) < C.wheelDeadZone) return -1; // 가운데 근처: 고르지 않음(떼면 취소)
    let best = -1, bestDot = -Infinity;
    for (let i = 0; i < wheel.dirs.length; i++) {
      const dot = dx * wheel.dirs[i][0] + dy * wheel.dirs[i][1];
      if (dot > bestDot) { bestDot = dot; best = i; }
    }
    return best;
  }
  function closeWheel(apply) {
    if (wheel.open && apply && wheel.selected >= 0) attachLatch = wheel.selected;
    wheel.open = false;
    wheel.selected = -1;
  }
  dom.weapon.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || wbtn.id !== -1) return;
    e.preventDefault();
    e.stopPropagation();
    wbtn.id = e.pointerId;
    wbtn.held = 0;
    dom.weapon.classList.add('active');
    try { dom.weapon.setPointerCapture(e.pointerId); } catch { /* 실패해도 동작에는 지장 없음 */ }
  });
  dom.weapon.addEventListener('pointermove', (e) => {
    if (e.pointerId !== wbtn.id || !wheel.open) return;
    e.preventDefault();
    wheel.selected = pickSlot(e.clientX - wheel.x, e.clientY - wheel.y);
  });
  dom.weapon.addEventListener('pointerup', (e) => {
    if (e.pointerId !== wbtn.id) return;
    if (wheel.open && wheel.touch) {
      wheel.selected = pickSlot(e.clientX - wheel.x, e.clientY - wheel.y);
      closeWheel(true);
    } else {
      nextLatch = 1; // 톡 누르기: 다음 무기
    }
    wbtn.id = -1;
    dom.weapon.classList.remove('active');
  });
  const weaponCancel = (e) => {
    if (e.pointerId !== wbtn.id) return;
    wbtn.id = -1;
    dom.weapon.classList.remove('active');
    if (wheel.touch) closeWheel(false);
  };
  dom.weapon.addEventListener('pointercancel', weaponCancel);
  dom.weapon.addEventListener('lostpointercapture', weaponCancel);
  window.addEventListener('wheel', (e) => {
    if (e.timeStamp - lastWheelAt < 120 || e.deltaY === 0) return; // 한 번 굴릴 때 여러 번 오는 신호는 한 번으로 친다
    lastWheelAt = e.timeStamp;
    if (scope.on) { nextZoom(e.deltaY < 0 ? 1 : -1); return; } // 조준경을 볼 때는 휠이 줌이다
    nextLatch = e.deltaY > 0 ? 1 : -1;
  }, { passive: true });

  function showTouchUi(on) {
    dom.touch.classList.toggle('hidden', !on);
  }
  function markMode() {
    document.body.classList.toggle('mouse', mode === 'mouse');
  }
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (coarse) { mode = 'touch'; showTouchUi(true); }
  markMode();

  function place(stick) {
    stick.el.style.transform = `translate(${stick.baseX}px, ${stick.baseY}px)`;
    const r = C.stickRadius;
    stick.knob.style.transform = `translate(${stick.x * r}px, ${stick.y * r}px)`;
  }

  function layout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const y = h - 150;
    move.homeX = 92; move.homeY = y;
    for (const s of [move]) {
      if (s.id === -1) { s.baseX = s.homeX; s.baseY = s.homeY; }
      place(s);
    }
  }

  function setStick(stick, clientX, clientY) {
    const r = C.stickRadius;
    let dx = (clientX - stick.baseX) / r;
    let dy = (clientY - stick.baseY) / r;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    stick.x = dx;
    stick.y = dy;
    stick.mag = Math.min(1, m);
    place(stick);
  }

  function release(stick) {
    stick.id = -1;
    stick.x = 0; stick.y = 0; stick.mag = 0;
    stick.baseX = stick.homeX; stick.baseY = stick.homeY;
    stick.el.classList.remove('active');
    place(stick);
  }

  function bindZone(zone, stick) {
    zone.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || stick.id !== -1) return;
      e.preventDefault();
      mode = 'touch';
      markMode();
      stick.id = e.pointerId;
      // 손가락이 닿은 곳이 스틱 중심이 된다(어디를 잡아도 편하게).
      stick.baseX = e.clientX;
      stick.baseY = e.clientY;
      stick.el.classList.add('active');
      setStick(stick, e.clientX, e.clientY);
      try { zone.setPointerCapture(e.pointerId); } catch { /* 일부 브라우저에서 실패해도 동작에는 지장 없음 */ }
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stick.id) return;
      e.preventDefault();
      setStick(stick, e.clientX, e.clientY);
    });
    const end = (e) => { if (e.pointerId === stick.id) release(stick); };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
  }
  bindZone(dom.zoneMove, move);
  // 조준경 단추·줌 단추·조준경 화면 끌기
  dom.scopeBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); scopeLatch = true; });
  dom.zoomBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); nextZoom(1); });
  dom.scope.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || lookId !== -1) return;
    e.preventDefault();
    lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY;
    try { dom.scope.setPointerCapture(e.pointerId); } catch { /* 실패해도 동작에는 지장 없음 */ }
  });
  dom.scope.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    e.preventDefault();
    look(e.clientX - lookX, e.clientY - lookY);
    lookX = e.clientX; lookY = e.clientY;
  });
  const lookEnd = (e) => { if (e.pointerId === lookId) lookId = -1; };
  dom.scope.addEventListener('pointerup', lookEnd);
  dom.scope.addEventListener('pointercancel', lookEnd);
  dom.scope.addEventListener('lostpointercapture', lookEnd);

  // 재장전 버튼
  dom.reload.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    reloadHeld = true;
    reloadLatch = true;
  });
  const reloadEnd = () => { reloadHeld = false; };
  dom.reload.addEventListener('pointerup', reloadEnd);
  dom.reload.addEventListener('pointercancel', reloadEnd);
  dom.reload.addEventListener('pointerleave', reloadEnd);

  // 발사 단추(폰, 4단계): 누르고 있는 동안 연사. 누른 채 끌면 그 방향으로 조준하며 쏜다.
  const fireBtn = { id: -1, sx: 0, sy: 0, dx: 0, dy: 0 };
  let fireTap = false; // 한 스텝보다 짧게 톡 눌러도 한 발은 나가게
  dom.fire.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || fireBtn.id !== -1) return;
    e.preventDefault();
    e.stopPropagation();
    mode = 'touch';
    markMode();
    fireBtn.id = e.pointerId;
    fireBtn.sx = e.clientX; fireBtn.sy = e.clientY;
    fireBtn.dx = 0; fireBtn.dy = 0;
    fireTap = true;
    dom.fire.classList.add('active');
    try { dom.fire.setPointerCapture(e.pointerId); } catch { /* 실패해도 동작에는 지장 없음 */ }
  });
  dom.fire.addEventListener('pointermove', (e) => {
    if (e.pointerId !== fireBtn.id) return;
    e.preventDefault();
    fireBtn.dx = e.clientX - fireBtn.sx;
    fireBtn.dy = e.clientY - fireBtn.sy;
  });
  const fireEnd = (e) => {
    if (e.pointerId !== fireBtn.id) return;
    fireBtn.id = -1;
    dom.fire.classList.remove('active');
  };
  dom.fire.addEventListener('pointerup', fireEnd);
  dom.fire.addEventListener('pointercancel', fireEnd);
  dom.fire.addEventListener('lostpointercapture', fireEnd);

  // 수류탄 버튼(폰): 누른 채 끌면 방향·거리 조준, 떼면 투척. 거의 안 끌고 떼면 "톡 누르기".
  dom.grenade.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || gren.id !== -1) return;
    e.preventDefault();
    e.stopPropagation();
    gren.id = e.pointerId;
    gren.sx = e.clientX; gren.sy = e.clientY;
    gren.dx = 0; gren.dy = 0;
    dom.grenade.classList.add('active');
    try { dom.grenade.setPointerCapture(e.pointerId); } catch { /* 실패해도 동작에는 지장 없음 */ }
  });
  dom.grenade.addEventListener('pointermove', (e) => {
    if (e.pointerId !== gren.id) return;
    e.preventDefault();
    gren.dx = e.clientX - gren.sx;
    gren.dy = e.clientY - gren.sy;
  });
  dom.grenade.addEventListener('pointerup', (e) => {
    if (e.pointerId !== gren.id) return;
    throwPending = { touch: true, dx: e.clientX - gren.sx, dy: e.clientY - gren.sy };
    gren.id = -1;
    dom.grenade.classList.remove('active');
  });
  const grenadeCancel = (e) => {
    if (e.pointerId !== gren.id) return;
    gren.id = -1; // 취소: 던지지 않는다
    dom.grenade.classList.remove('active');
  };
  dom.grenade.addEventListener('pointercancel', grenadeCancel);
  dom.grenade.addEventListener('lostpointercapture', grenadeCancel);

  // 마우스: 화면 어디서든 조준, 좌클릭 사격(버튼 위는 제외), 우클릭을 누르고 있으면 수류탄 조준·떼면 투척.
  // 두 버튼을 함께 쓸 때(쏘면서 던지기) 브라우저는 두 번째 버튼을 "누름" 사건으로 알려 주지 않으므로,
  // 사건마다 지금 눌린 버튼 묶음(e.buttons)을 읽어 상태를 맞춘다.
  function syncMouseButtons(e, pressedOnUi) {
    const left = (e.buttons & 1) !== 0;
    const right = (e.buttons & 2) !== 0;
    if (left) {
      if (!mouse.down && !leftBlocked) {
        if (pressedOnUi) leftBlocked = true;
        else { mouse.down = true; fireLatch = true; }
      }
    } else {
      mouse.down = false;
      leftBlocked = false;
    }
    if (right && !pcAimMouse) {
      pcAimMouse = true;
    } else if (!right && pcAimMouse) {
      pcAimMouse = false;
      throwPending = { touch: false, dx: 0, dy: 0 };
    }
  }
  function onMouse(e, isDown) {
    if (scope.on && !isDown && (e.movementX || e.movementY)) look(e.movementX, e.movementY);
    if (isDown && e.button === 1) { e.preventDefault(); scopeLatch = true; }
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.seen = true;
    if (mode !== 'mouse') { mode = 'mouse'; markMode(); if (!coarse) showTouchUi(false); }
    syncMouseButtons(e, isDown && !!(e.target.closest && e.target.closest('button')));
  }
  // 터치 직후에는 브라우저가 가짜 마우스 신호(화면 구석 좌표의 "움직임" 등)를 끼워 보내는 일이 있다.
  // 그걸 진짜 마우스로 믿으면 조준이 엉뚱한 곳으로 돌아가므로, 터치가 있은 뒤 잠깐은 마우스 신호를 무시한다.
  const TOUCH_GUARD_MS = 800;
  let lastTouchAt = -Infinity;
  const noteTouch = (e) => { if (e.pointerType !== 'mouse') lastTouchAt = e.timeStamp; };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    window.addEventListener(type, noteTouch, true);
  }
  const realMouse = (e) => e.pointerType === 'mouse' && e.timeStamp - lastTouchAt > TOUCH_GUARD_MS;
  const ghost = { x: 0, y: 0, seen: false };
  window.addEventListener('pointermove', (e) => {
    if (!realMouse(e)) return;
    if (mode === 'touch') {
      // 터치로 쓰는 중: 같은 자리에서 되풀이되는 "움직임"은 가짜일 수 있다. 자리가 실제로 바뀐 때에만 마우스로 넘어간다.
      const moved = ghost.seen && (e.clientX !== ghost.x || e.clientY !== ghost.y);
      ghost.x = e.clientX; ghost.y = e.clientY; ghost.seen = true;
      if (!moved) return;
    }
    onMouse(e, false);
  });
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') {
      if (mode !== 'touch') { mode = 'touch'; markMode(); showTouchUi(true); layout(); }
      return;
    }
    if (realMouse(e)) onMouse(e, true);
  });
  window.addEventListener('pointerup', (e) => {
    if (realMouse(e) && mode === 'mouse') onMouse(e, false);
  });

  // 키보드: 한글 입력 상태여도 되도록 글자가 아니라 키 위치(code)로 읽는다.
  window.addEventListener('keydown', (e) => {
    if (e.code.startsWith('Key')) keys[e.code] = true;
    if (e.code === 'KeyR' && !e.repeat) reloadLatch = true;
    if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) takedownLatch = true;
    if (e.code === 'KeyC' && !e.repeat) climbLatch = true;
    if (e.code === 'KeyV' && !e.repeat) scopeLatch = true;
    if (e.code === 'KeyX' && !e.repeat && scope.on) nextZoom(1);
    if (e.code === 'KeyG' && !e.repeat) pcAimKey = true;
    if (!e.repeat && /^Digit[1-9]$/.test(e.code) && Number(e.code.slice(5)) <= C_WEAPONS) selectLatch = Number(e.code.slice(5)) - 1;
    if (e.code === 'KeyQ' && !e.repeat && !wheel.open) {
      wheel.open = true;
      wheel.touch = false;
      wheel.dirs = RING;
      wheel.x = window.innerWidth / 2;
      wheel.y = window.innerHeight / 2;
      wheel.selected = mouse.seen ? pickSlot(mouse.x - wheel.x, mouse.y - wheel.y) : -1;
    }
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'KeyG' && pcAimKey) {
      pcAimKey = false;
      throwPending = { touch: false, dx: 0, dy: 0 };
    }
    if (e.code === 'KeyQ' && wheel.open && !wheel.touch) closeWheel(true);
  });
  window.addEventListener('blur', () => {
    fireBtn.id = -1; fireTap = false; dom.fire.classList.remove('active');
    for (const k in keys) keys[k] = false;
    mouse.down = false;
    leftBlocked = false;
    reloadHeld = false;
    pcAimMouse = false; // 창을 벗어나면 조준을 취소한다(던지지 않는다)
    pcAimKey = false;
    gren.id = -1;
    wbtn.id = -1;
    closeWheel(false);
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('resize', layout);
  layout();

  // 스틱 값에서 안 민 구간(deadZone)을 빼고 0~1로 다시 편다.
  function shaped(mag, dead) {
    return mag <= dead ? 0 : (mag - dead) / (1 - dead);
  }

  return {
    get mode() { return mode; },
    mouse,
    mouseGround: ground, // 마우스가 가리키는 바닥 지점(조준점 계산용)
    moveStick: move,
    wheel, // 부착물 휠 상태(화면 표시용): { open, touch, x, y, selected, dirs }
    // 시작 화면에서 "잠입 임무"를 골랐을 때: 다음 스텝에 임무를 시작한다.
    requestMission() { missionLatch = true; },
    scope, // 조준경의 시선(yaw·pitch)과 줌 — 화면 쪽이 읽는다
    // 쌓여 있는 한 번짜리 입력을 모두 버린다(시작 화면이 떠 있는 동안 누른 것들).
    flush() {
      reloadLatch = false; fireLatch = false; fireTap = false; fireBtn.id = -1; missionLatch = false; takedownLatch = false; climbLatch = false; scopeLatch = false; restartLatch = false;
      selectLatch = -1; nextLatch = 0; attachLatch = -1; throwPending = null;
      wbtn.id = -1;
      closeWheel(false);
    },

    // 게임 규칙이 쓰는 입력(out)을 채운다. followCam은 마우스 위치를 바닥 좌표로 바꾸는 데 쓴다.
    sample(out, player, followCam, aimHeight) {
      let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
      let mz = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
      if (move.id !== -1 && move.mag > 0) {
        const k = shaped(move.mag, C.moveDeadZone) / move.mag;
        mx += move.x * k;
        mz += move.y * k;
      }
      out.moveX = mx;
      out.moveZ = mz;

      // 조준경: 규칙 쪽 상태(player.scoped)를 따라 켜고 끈다. 켤 때 지금 보는 방향에서 시작한다.
      if (player.scoped !== scope.on) {
        scope.on = !!player.scoped;
        lookId = -1;
        if (scope.on) {
          // 9단계: 옥상에서는 아래를 내려다보는 각도에서 시작한다.
          const onRoof = player.level === 1 && config.roof;
          pitchDown = ((onRoof ? config.roof.scopeDown : SC.pitchMax) * Math.PI) / 180;
          scope.yaw = player.aim; scope.pitch = (((onRoof ? config.roof.scopeStart : SC.startPitch) || 0) * Math.PI) / 180;
          if (mode === 'mouse') { try { const pr = dom.scope.requestPointerLock && dom.scope.requestPointerLock(); if (pr && pr.catch) pr.catch(() => {}); } catch { /* 잠금이 안 돼도 A·D로 돌릴 수 있다 */ } }
        } else if (document.pointerLockElement) { try { document.exitPointerLock(); } catch { /* 무시 */ } }
      }
      if (scope.on) {
        // PC: A·D로 좌우, W·S로 위아래(마우스가 화면 끝에 닿아 더 못 돌릴 때를 위해)
        const turn = ((SC.keyTurn * Math.PI) / 180 / scope.zoom) * STEP;
        const kx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
        const ky = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
        scope.yaw += kx * turn;
        const max = (SC.pitchMax * Math.PI) / 180;
        scope.pitch = Math.max(-pitchDown, Math.min(max, scope.pitch + ky * turn));
      }
      out.scopeToggle = scopeLatch;
      scopeLatch = false;

      out.aiming = false;
      out.manualAim = false; // 손으로 조준하는 중인가(6단계: 자동 조준보다 우선)
      out.aimPitch = 0;
      out.fire = false;
      if (mode === 'touch') {
        // 조준 스틱은 없앴다(4단계 13번). 사격은 "발사" 단추: 누른 채 끌면 그 방향으로 조준한다.
        if (fireBtn.id !== -1 || fireTap) {
          out.fire = true;
          // 단추를 누른 채 끌면 그 방향으로 조준한다. 끌지 않았으면 지금 조준(스틱 또는 보는 방향)대로 쏜다.
          if (Math.hypot(fireBtn.dx, fireBtn.dy) > C.stickRadius * C.aimDeadZone && fireBtn.id !== -1 && !scope.on) {
            out.aiming = true;
            out.manualAim = true;
            out.aimX = fireBtn.dx;
            out.aimZ = fireBtn.dy;
          } else if (!out.aiming) {
            out.aiming = true; // 쏘는 동안에는 이동 방향으로 몸이 돌지 않게 지금 방향을 유지한다
            out.aimX = Math.cos(player.aim);
            out.aimZ = Math.sin(player.aim);
          }
        }
        fireTap = false;
      } else if (mouse.seen) {
        if (!scope.on && followCam.screenToGround(mouse.x, mouse.y, aimHeight, ground)) {
          const dx = ground.x - player.x;
          const dz = ground.z - player.z;
          out.aiming = true; // 마우스는 항상 조준이다(이동 방향을 따라 돌지 않는다)
          out.manualAim = true;
          if (dx * dx + dz * dz > 0.04) {
            out.aimX = dx;
            out.aimZ = dz;
          } else { // 발밑을 가리킬 때는 지금 방향을 유지한다
            out.aimX = Math.cos(player.aim);
            out.aimZ = Math.sin(player.aim);
          }
        }
        out.fire = mouse.down || fireLatch;
      }
      fireLatch = false;
      if (scope.on) { // 조준경을 볼 때는 시선이 곧 조준 방향이다
        out.aiming = true;
        out.aimX = Math.cos(scope.yaw);
        out.aimPitch = scope.pitch;
        out.aimZ = Math.sin(scope.yaw);
      }

      out.reload = !!keys.KeyR || reloadHeld || reloadLatch;
      reloadLatch = false;

      // 수류탄 목표 지점
      const aimX = Math.cos(player.aim);
      const aimZ = Math.sin(player.aim);
      const touchTarget = (dx, dy) => {
        const len = Math.hypot(dx, dy);
        if (len < C.grenadeTapMax) { // 톡 누르기: 지금 조준 방향으로 정해진 거리
          out.grenadeX = player.x + aimX * G.tapRange;
          out.grenadeZ = player.z + aimZ * G.tapRange;
        } else { // 끌기: 끈 방향으로, 끈 길이만큼 멀리
          const d = G.minRange + (Math.min(len, C.grenadeDragFull) / C.grenadeDragFull) * (G.maxRange - G.minRange);
          out.grenadeX = player.x + (dx / len) * d;
          out.grenadeZ = player.z + (dy / len) * d;
        }
      };
      const pcTarget = () => {
        if (mouse.seen && followCam.screenToGround(mouse.x, mouse.y, 0, gpt)) {
          out.grenadeX = gpt.x;
          out.grenadeZ = gpt.z;
        } else {
          out.grenadeX = player.x + aimX * G.tapRange;
          out.grenadeZ = player.z + aimZ * G.tapRange;
        }
      };
      out.startMission = missionLatch;
      out.takedown = takedownLatch;
      out.climb = climbLatch;
      climbLatch = false;
      out.restart = restartLatch;
      missionLatch = false;
      takedownLatch = false;
      restartLatch = false;

      // 3-B: 무기 교체·부착물
      if (wbtn.id !== -1 && !wheel.open) {
        wbtn.held += STEP;
        if (wbtn.held >= C.wheelHold - 1e-9) { // 길게 눌렀다: 버튼 둘레에 휠을 연다
          const r = dom.weapon.getBoundingClientRect();
          wheel.open = true;
          wheel.touch = true;
          wheel.dirs = FAN;
          wheel.x = r.left + r.width / 2;
          wheel.y = r.top + r.height / 2;
          wheel.selected = -1;
        }
      }
      if (wheel.open && !wheel.touch && mouse.seen) wheel.selected = pickSlot(mouse.x - wheel.x, mouse.y - wheel.y);
      out.weaponSelect = selectLatch;
      out.weaponNext = nextLatch;
      out.attachToggle = attachLatch;
      selectLatch = -1;
      nextLatch = 0;
      attachLatch = -1;

      out.grenadeAiming = false;
      out.grenadeThrow = false;
      if (gren.id !== -1) { out.grenadeAiming = true; touchTarget(gren.dx, gren.dy); }
      else if (pcAimMouse || pcAimKey) { out.grenadeAiming = true; pcTarget(); }
      if (throwPending) {
        if (throwPending.touch) touchTarget(throwPending.dx, throwPending.dy);
        else pcTarget();
        out.grenadeThrow = true;
        throwPending = null;
      }
    },
  };
}
