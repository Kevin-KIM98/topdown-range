// 입력: 폰은 가상 스틱 2개 + 재장전·수류탄 버튼, PC는 WASD + 마우스 + R + 우클릭/G(수류탄).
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
  const keys = Object.create(null);
  const mouse = { x: 0, y: 0, down: false, seen: false };
  const move = makeStick(dom.stickMove);
  const aim = makeStick(dom.stickAim);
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
  let waveLatch = false;
  let restartLatch = false;
  dom.wave.addEventListener('click', () => { waveLatch = true; });
  dom.restart.addEventListener('click', () => { restartLatch = true; });
  const gpt = { x: 0, z: 0 };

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
    aim.homeX = w - 92; aim.homeY = y;
    for (const s of [move, aim]) {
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
  bindZone(dom.zoneAim, aim);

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
    if (e.code === 'KeyG' && !e.repeat) pcAimKey = true;
  });
  window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
    if (e.code === 'KeyG' && pcAimKey) {
      pcAimKey = false;
      throwPending = { touch: false, dx: 0, dy: 0 };
    }
  });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    mouse.down = false;
    leftBlocked = false;
    reloadHeld = false;
    pcAimMouse = false; // 창을 벗어나면 조준을 취소한다(던지지 않는다)
    pcAimKey = false;
    gren.id = -1;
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
    aimStick: aim,
    moveStick: move,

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

      out.aiming = false;
      out.fire = false;
      if (mode === 'touch') {
        if (aim.id !== -1 && aim.mag > C.aimDeadZone) {
          out.aiming = true;
          out.aimX = aim.x;
          out.aimZ = aim.y;
          out.fire = aim.mag >= C.fireThreshold;
        }
      } else if (mouse.seen) {
        if (followCam.screenToGround(mouse.x, mouse.y, aimHeight, ground)) {
          const dx = ground.x - player.x;
          const dz = ground.z - player.z;
          if (dx * dx + dz * dz > 0.04) { // 발밑을 가리킬 때는 방향을 바꾸지 않는다
            out.aiming = true;
            out.aimX = dx;
            out.aimZ = dz;
          }
        }
        out.fire = mouse.down || fireLatch;
      }
      fireLatch = false;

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
      out.startWaves = waveLatch;
      out.restart = restartLatch;
      waveLatch = false;
      restartLatch = false;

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
