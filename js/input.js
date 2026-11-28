// 입력: 폰은 가상 스틱 2개 + 재장전 버튼, PC는 WASD + 마우스 + R.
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

  // 마우스: 화면 어디서든 조준, 좌클릭 사격(버튼 위는 제외)
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.seen = true;
    if (mode !== 'mouse') { mode = 'mouse'; markMode(); if (!coarse) showTouchUi(false); }
  });
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') {
      if (mode !== 'touch') { mode = 'touch'; markMode(); showTouchUi(true); layout(); }
      return;
    }
    if (e.button !== 0 || (e.target.closest && e.target.closest('button'))) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.seen = true;
    mouse.down = true;
    fireLatch = true;
    mode = 'mouse';
    markMode();
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0) mouse.down = false;
  });

  // 키보드: 한글 입력 상태여도 되도록 글자가 아니라 키 위치(code)로 읽는다.
  window.addEventListener('keydown', (e) => {
    if (e.code.startsWith('Key')) keys[e.code] = true;
    if (e.code === 'KeyR' && !e.repeat) reloadLatch = true;
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    mouse.down = false;
    reloadHeld = false;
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
    },
  };
}
