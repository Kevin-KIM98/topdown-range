// 화면 표시: 무기 이름·탄수·재장전 표시(왼쪽 아래), 조준점, 효과 켜기/끄기와 프레임 표시(오른쪽 위).
// 값이 바뀔 때만 화면 요소를 고친다.
import { reloadProgress } from './sim/weapon.js';
import { rechargeProgress } from './sim/grenades.js';

export function createUi(config, dom, settings) {
  const WS = config.weapons;
  // 3-B: 무기 이름·탄창 크기·부착물 표시는 든 무기와 부착물이 바뀔 때만 고친다.
  let shownWeapon = -1; // 무기 번호 × 16 + 부착물 비트
  let shownMag = -1;
  let shownWheel = ''; // 휠 표시 상태를 한 줄로 적은 것(바뀌었는지 비교용)
  let toastLeft = 0;
  let scopeHitLeft = 0; // 조준경 명중 표시가 떠 있을 남은 시간
  const scopeEl = document.getElementById('scope');
  const slotEls = Array.from(dom.wheelSlots);

  // 효과 켜기/끄기 버튼
  for (const btn of dom.toggles) {
    const key = btn.dataset.key;
    const paint = () => {
      btn.classList.toggle('on', settings[key]);
      btn.setAttribute('aria-pressed', String(settings[key]));
    };
    btn.addEventListener('click', () => {
      settings[key] = !settings[key];
      paint();
    });
    paint();
  }

  // 수류탄 개수 표시: 개수만큼 동그라미를 만들어 둔다.
  const G = config.grenade;
  const pips = [];
  for (let i = 0; i < G.max; i++) {
    const pip = document.createElement('i');
    dom.grenadePips.appendChild(pip);
    pips.push(pip);
  }
  let shownGrenades = -1;
  let shownCharge = -1;

  // 체력·임무 상태·결과 화면
  let shownHp = -1;
  let shownMode = '';
  let shownStatus = '';
  let shownLevel = '';
  let shownMood = '';
  let shownReinforce = false;
  let shownExpose = -1;
  let shownTakedown = null;
  let shownClimb = null; // 9단계: 오르내리기 단추에 지금 적힌 것
  let shownVeil = null;
  const CLIMB = { up: ['올라가기', '옥상'], down: ['내려가기', '계단'], ladderUp: ['사다리', '오르기'], ladderDown: ['사다리', '내려가기'] };
  let shownArrow = '';
  for (const img of [dom.weaponImg, dom.weaponBtnImg]) if (img) img.addEventListener('error', () => img.classList.add('broken'));
  let shownScope = ''; // 조준경 단추·화면 상태(바뀌었는지 비교용)
  let hurtTimer = 0;
  const exitPt = { x: 0, y: 0 };

  // ── 작은 지도(4단계): 길·블록은 맵을 열 때 한 번 그려 두고, 내 위치·탈출 지점·본 적 있는 좀비만 다시 그린다 ──
  const map = dom.minimap.getContext('2d');
  const mapBase = document.createElement('canvas');
  let mapFor = null; // 지금 지도가 그려 둔 맵(수치 묶음)
  let mapTime = 0;
  let mapScale = 1;
  let stageInfo = null;
  function drawMapBase(cfg) {
    const A = cfg.arena, M = cfg.maps[cfg.mapId];
    const W = A.halfWidth * 2, H = A.front - A.back;
    mapScale = Math.min(dom.minimap.width / W, dom.minimap.height / H);
    mapBase.width = dom.minimap.width; mapBase.height = dom.minimap.height;
    const c = mapBase.getContext('2d');
    const X = (x) => (x + A.halfWidth) * mapScale, Z = (z) => (z - A.back) * mapScale;
    const GC = { grass: '#4d6a3d', cobble: '#5d5952', pavers: '#8a6450', dirt: '#8f7a5c', concrete: '#77797a', gravel: '#7a756b', site: '#7d6f5a', parking: '#3a3c40', asphalt: '#34363a', sidewalk: '#6f6c66', planks: '#6e5f4e' };
    c.fillStyle = GC[(M.ground && M.ground.island) || 'sidewalk'] || '#6f6c66'; // 보도·빈 터(5단계: 장소마다 바닥이 다르다)
    c.fillRect(0, 0, W * mapScale, H * mapScale);
    if (M.ground) for (const L of M.lots || []) {
      c.fillStyle = GC[L.style] || '#6f6c66';
      c.fillRect(X(L.x - L.w / 2), Z(L.z - L.d / 2), L.w * mapScale, L.d * mapScale);
    }
    c.fillStyle = '#34363a'; // 차도
    for (const rx of M.roadsX || []) c.fillRect(X(rx - M.road), 0, M.road * 2 * mapScale, H * mapScale);
    for (const rz of M.roadsZ || []) c.fillRect(0, Z(rz - M.road), W * mapScale, M.road * 2 * mapScale);
    for (const b of M.buildings || []) {
      c.fillStyle = b.style === 'yard' ? '#3f5a30' : b.style === 'container' || b.style === 'warehouse' || b.style === 'tank' || b.style === 'machine' ? '#8c97a0'
        : b.style === 'stall' || b.style === 'tent' ? '#c9b48e' : b.style === 'pile' || b.style === 'mound' ? '#8a7a5e' : '#a39c90';
      c.fillRect(X(b.x - b.w / 2), Z(b.z - b.d / 2), b.w * mapScale, b.d * mapScale);
    }
    // 9단계: 저격 건물은 초록 테두리로 표시한다.
    if (M.roof) {
      const rb = (M.buildings || []).find((o) => o.x === M.roof.x && o.z === M.roof.z);
      if (rb) {
        c.strokeStyle = '#58ff9a'; c.lineWidth = 2.5;
        c.strokeRect(X(rb.x - rb.w / 2) + 1, Z(rb.z - rb.d / 2) + 1, rb.w * mapScale - 2, rb.d * mapScale - 2);
      }
    }
    c.fillStyle = '#23252a';
    for (const car of M.cars || []) {
      const w = car.along === 'x' ? M.car.length : M.car.width, d = car.along === 'x' ? M.car.width : M.car.length;
      c.fillRect(X(car.x - w / 2), Z(car.z - d / 2), w * mapScale, d * mapScale);
    }
  }
  function drawMap(world) {
    const cfg = world.config, A = cfg.arena;
    const X = (x) => (x + A.halfWidth) * mapScale, Z = (z) => (z - A.back) * mapScale;
    map.clearRect(0, 0, dom.minimap.width, dom.minimap.height);
    map.drawImage(mapBase, 0, 0);
    if (cfg.mission) {
      const E = cfg.mission.exit;
      map.fillStyle = '#53e07f';
      map.beginPath(); map.arc(X(E.x), Z(E.z), 7, 0, Math.PI * 2); map.fill();
      map.strokeStyle = '#0c2a14'; map.lineWidth = 2; map.stroke();
    }
    // 9단계: 저격 건물의 문(네모)과 사다리(줄 세 개)
    const rf = world.roof;
    if (rf) {
      map.fillStyle = '#58ff9a'; map.strokeStyle = '#0c2a14'; map.lineWidth = 1.5;
      map.fillRect(X(rf.door.x) - 4, Z(rf.door.z) - 4, 8, 8); map.strokeRect(X(rf.door.x) - 4, Z(rf.door.z) - 4, 8, 8);
      const lx = X(rf.ladderBase.x), lz = Z(rf.ladderBase.z);
      map.strokeStyle = '#ffd24a'; map.lineWidth = 2;
      map.beginPath();
      for (const o of [-3.5, 0, 3.5]) { map.moveTo(lx - 4, lz + o); map.lineTo(lx + 4, lz + o); }
      map.stroke();
    }
    // 좀비: 본 적 있는 것만(평소 흰색, 의심 노랑, 발견 빨강). 계단을 오르내리는 중인 좀비는 그리지 않는다.
    for (const q of world.zombies.list) {
      if (!q.live || q.dying || !q.known || q.inside > 0) continue;
      map.fillStyle = q.state === 'alert' ? '#ff4a3a' : q.state === 'suspect' ? '#ffd23a' : '#e9e9e9';
      map.beginPath(); map.arc(X(q.x), Z(q.z), q.type === 'brute' ? 5 : 3.5, 0, Math.PI * 2); map.fill();
    }
    // 나: 바라보는 쪽을 가리키는 세모
    const p = world.player;
    map.save();
    map.translate(X(p.x), Z(p.z));
    map.rotate(p.aim);
    map.fillStyle = '#5fc8ff';
    map.strokeStyle = '#06202e'; map.lineWidth = 1.5;
    map.beginPath(); map.moveTo(9, 0); map.lineTo(-6, 6); map.lineTo(-3, 0); map.lineTo(-6, -6); map.closePath();
    map.fill(); map.stroke();
    map.restore();
  }
  const clock = (sec) => `${Math.floor(sec / 60)}분 ${String(Math.floor(sec % 60)).padStart(2, '0')}초`;

  let shownAmmo = -1;
  let shownState = '';
  let shownBar = -1;
  let shownGap = -1;
  let fpsFrames = 0;
  let fpsTime = 0;
  let fps = 0;
  const a = { x: 0, y: 0 };
  const b = { x: 0, y: 0 };

  return {
    get fps() { return fps; },
    // 결과 화면에 스테이지 정보를 더한다: fn(mode) → { label, next, pending, newBest, allDone, total } 또는 null
    setStageInfo(fn) { stageInfo = fn; },

    // 잠깐 떴다 사라지는 안내(예: "부착물은 2개까지")
    toast(text) {
      dom.toast.textContent = text;
      dom.toast.classList.remove('hidden');
      toastLeft = 1.1;
    },

    // 조준경으로 좀비를 맞혔을 때: 조준점 둘레에 명중 표시가 잠깐 뜬다(kill = 쓰러뜨림: 붉게).
    scopeHit(kill) {
      scopeHitLeft = 0.25;
      scopeEl.classList.add('hit');
      scopeEl.classList.toggle('kill', !!kill);
    },

    // 좀비에게 맞았을 때: 화면 가장자리가 붉게 번쩍인다.
    hurt() {
      dom.hurt.classList.add('flash');
      hurtTimer = 0.06;
    },

    // 화면을 그릴 때마다 호출.
    // cross: { x, z, dist, screenX, screenY, useScreen } — 조준점이 놓일 곳
    // wheel: 부착물 휠 상태(input.wheel)
    // scope: 조준경의 시선과 줌(input.scope)
    frame(dt, world, followCam, cross, wheel, scope) {
      const w = world.weapon;
      const ar = world.arsenal;

      // 무기 이름·부착물·탄창 크기
      let bits = 0;
      for (let i = 0; i < WS.wheel.length; i++) if (w.has[WS.wheel[i]]) bits |= 1 << i;
      const sig = ar.current * 16 + bits;
      if (sig !== shownWeapon) {
        shownWeapon = sig;
        dom.weaponName.textContent = w.cfg.name;
        dom.weaponBtnName.textContent = w.cfg.name;
        // 무기 실사 그림(4단계 14번). 그림이 없거나 못 불러오면 이름만 보인다.
        for (const img of [dom.weaponImg, dom.weaponBtnImg]) {
          if (!img) continue;
          img.classList.remove('broken');
          if (w.cfg.icon) img.src = w.cfg.icon;
          img.classList.toggle('none', !w.cfg.icon);
        }
        const names = WS.wheel.filter((k) => w.has[k]).map((k) => WS.attachments[k].name);
        dom.weaponMods.textContent = names.length ? names.join(' · ') : '부착물 없음';
        dom.weaponMods.classList.toggle('none', names.length === 0);
        dom.wheelCount.textContent = `${w.attachCount}/${WS.maxAttachments}`;
        slotEls.forEach((el, i) => el.classList.toggle('on', (bits & (1 << i)) !== 0));
        dom.wheel.classList.toggle('full', w.attachCount >= WS.maxAttachments);
      }
      if (w.cfg.magazine !== shownMag) {
        shownMag = w.cfg.magazine;
        dom.ammoMax.textContent = `/${shownMag}`;
      }
      // 부착물 휠: 열림·위치·고른 칸
      const wheelKey = wheel && wheel.open ? `${wheel.touch ? 't' : 'm'}${Math.round(wheel.x)},${Math.round(wheel.y)},${wheel.selected}` : '';
      if (wheelKey !== shownWheel) {
        shownWheel = wheelKey;
        dom.wheel.classList.toggle('hidden', wheelKey === '');
        if (wheelKey !== '') {
          dom.wheel.classList.toggle('touch', wheel.touch);
          dom.wheel.style.transform = `translate(${Math.round(wheel.x)}px, ${Math.round(wheel.y)}px)`;
          const r = config.input.wheelRadius;
          slotEls.forEach((el, i) => {
            const sel = i === wheel.selected;
            const k = sel ? 1.12 : 1;
            el.style.transform = `translate(${Math.round(wheel.dirs[i][0] * r)}px, ${Math.round(wheel.dirs[i][1] * r)}px) scale(${k})`;
            el.classList.toggle('sel', sel);
          });
        }
      }
      if (scopeHitLeft > 0) {
        scopeHitLeft -= dt;
        if (scopeHitLeft <= 0 || !world.player.scoped) { scopeHitLeft = 0; scopeEl.classList.remove('hit'); }
      }
      if (toastLeft > 0) {
        toastLeft -= dt;
        if (toastLeft <= 0) dom.toast.classList.add('hidden');
      }

      // 탄수
      if (w.ammo !== shownAmmo) {
        shownAmmo = w.ammo;
        dom.ammoNow.textContent = String(w.ammo);
      }
      // 재장전 표시
      const state = ar.switchLeft > 0 ? 'switching' : w.reloading ? 'reloading' : w.ammo === 0 ? 'empty' : '';
      if (state !== shownState) {
        shownState = state;
        dom.hud.classList.toggle('reloading', state === 'reloading');
        dom.hud.classList.toggle('empty', state === 'empty');
        dom.reloadText.textContent = state === 'switching' ? '무기 교체 중' : state === 'reloading' ? '재장전 중' : state === 'empty' ? '탄 없음 · 발사를 누르면 재장전' : '';
        dom.reloadBtn.classList.toggle('need', state === 'empty');
      }
      if (state === 'reloading') {
        const pct = Math.round(reloadProgress(w) * 100);
        if (pct !== shownBar) {
          shownBar = pct;
          dom.reloadBar.style.width = `${pct}%`;
        }
      } else if (shownBar !== 0) {
        shownBar = 0;
        dom.reloadBar.style.width = '0%';
      }

      // 체력 막대
      const hp = Math.ceil(world.player.hp);
      if (hp !== shownHp) {
        shownHp = hp;
        dom.healthBar.style.width = `${(hp / config.player.maxHp) * 100}%`;
        dom.healthNum.textContent = String(hp);
        dom.health.classList.toggle('low', hp <= config.player.maxHp * 0.3);
      }
      if (hurtTimer > 0) {
        hurtTimer -= dt;
        if (hurtTimer <= 0) dom.hurt.classList.remove('flash'); // 번쩍인 뒤 천천히 사라진다
      }
      // 임무 상태·결과 화면
      const game = world.game;
      const st = world.stealth;
      const mission = game.mode === 'mission';
      if (game.mode !== shownMode) {
        shownMode = game.mode;
        dom.missionBar.classList.toggle('hidden', !mission);
        const over = game.mode === 'won' || game.mode === 'lost';
        dom.result.classList.toggle('hidden', !over);
        dom.crosshair.classList.toggle('hidden', over); // 결과 화면에서는 조준점을 숨긴다
        dom.result.classList.toggle('won', game.mode === 'won');
        dom.result.classList.toggle('lost', game.mode === 'lost');
        if (over) {
          const won = game.mode === 'won';
          // 5단계: 스테이지 임무면 main.js가 알려 준 것(스테이지 이름·새 기록·다음 스테이지)을 함께 보여 준다.
          const stage = stageInfo ? stageInfo(game.mode) : null;
          const allDone = won && stage && stage.allDone;
          dom.result.classList.toggle('all-clear', !!allDone);
          dom.resultStage.textContent = stage ? stage.label : '';
          dom.resultTitle.textContent = allDone ? '모든 스테이지 완료' : won ? '탈출 성공' : '임무 실패';
          dom.resultSub.textContent = allDone ? `스테이지 10개를 모두 빠져나왔습니다 · 가장 빠른 기록의 합 ${clock(stage.total)}`
            : won ? (stage && stage.pending ? '퇴로를 확보했습니다 · 다음 스테이지는 준비 중입니다' : '퇴로를 확보하고 빠져나왔습니다')
              : `탈출 지점까지 ${Math.round(game.exitDist)}m를 남기고 쓰러졌습니다`;
          dom.resultStats.textContent = `걸린 시간 ${clock(game.time)}${won && stage && stage.newBest ? ' (새 기록)' : ''} · 은밀 제거 ${st.takedowns} · 들킨 횟수 ${st.spotted} · 쓰러뜨린 좀비 ${world.zombies.killed}`;
          dom.next.classList.toggle('hidden', !(won && stage && stage.next));
        }
      }
      if (mission) {
        const level = st.alerts > 0 ? 'spotted' : st.suspects > 0 ? 'suspect' : '';
        // 6단계: 쫓기다가 시야를 끊으면 "놓침 · 숨는 중", 가까운 좀비가 모두 은폐물에 막혀 있으면 "숨음"
        const lost = level === 'spotted' && st.chasers === 0;
        // (작은 지도와 겹치지 않게 글 길이는 예전과 비슷하게 둔다)
        const hiding = level === '' && st.hidden;
        const head = lost ? '놓침' : level === 'spotted' ? '발견됨!' : level === 'suspect' ? '의심받는 중' : hiding ? '숨음' : '잠입 중';
        // 9단계: 옥상에 있으면 "옥상"을 앞에 붙인다. 고침 9-1: 옥상에서는 아래에서 보이지 않으므로 "가장자리" 표시는 없앴다(safe를 끄면 다시 나온다).
        const P = world.player;
        const up = world.roof && P.level === 1 && !(P.climb > 0);
        const where = !up ? '' : !world.roof.cfg.safe && Math.min(P.x - world.roof.solid.minX, world.roof.solid.maxX - P.x, P.z - world.roof.solid.minZ, world.roof.solid.maxZ - P.z) <= world.roof.cfg.edge ? '옥상 가장자리 · ' : '옥상 · ';
        // 고침 9-2: 좀비가 문 앞에서 기다리는 동안에는 몇 초 뒤 돌아가는지 보여 준다.
        const wait = up && lost && !world.roof.cfg.zombieClimbs ? Math.max(1, Math.ceil(world.roof.cfg.giveUpTime - world.roof.upFor)) : 0;
        const text = up ? `${where}${head}${wait ? ` · ${wait}초 뒤 돌아감` : ''}` : `${head} · 탈출 지점까지 ${Math.round(game.exitDist)}m`;
        if (text !== shownStatus) { shownStatus = text; dom.missionStatus.textContent = text; }
        if (level !== shownLevel) {
          shownLevel = level;
          dom.missionBar.classList.toggle('suspect', level === 'suspect');
          dom.missionBar.classList.toggle('spotted', level === 'spotted');
        }
        // 8단계: 숨어 있던 좀비가 나오는 동안 "증원 중"
        const more = !!(world.reinforce && world.reinforce.active);
        if (more !== shownReinforce) { shownReinforce = more; dom.reinforceTag.classList.toggle('hidden', !more); }
        const mood = lost ? 'lost' : hiding ? 'hiding' : '';
        if (mood !== shownMood) {
          shownMood = mood;
          dom.missionBar.classList.toggle('lost', mood === 'lost');
          dom.missionBar.classList.toggle('hiding', mood === 'hiding');
        }
        const pct = Math.round(Math.min(1, st.exposure) * 100);
        if (pct !== shownExpose) { shownExpose = pct; dom.exposeBar.style.width = `${pct}%`; }
      }
      // 조준경(4단계 13번): 저격총을 들었을 때만 단추가 보이고, 보는 동안에는 조준경 화면·줌 단추가 뜬다.
      const scoped = world.player.scoped;
      const scopeKey = `${w.cfg.scope && !(game.mode === 'won' || game.mode === 'lost') ? 1 : 0}${scoped ? 1 : 0}${scope ? scope.zoom : 0}`;
      if (scopeKey !== shownScope) {
        shownScope = scopeKey;
        dom.scopeBtn.classList.toggle('hidden', scopeKey[0] !== '1');
        dom.scopeBtn.classList.toggle('on', scoped);
        dom.zoomBtn.classList.toggle('hidden', !scoped);
        if (scope) dom.zoomText.textContent = `×${scope.zoom}`;
        document.body.classList.toggle('scoped', scoped);
      }
      // 9단계: 오르내리기 단추(문·계단실·사다리 앞에서만)와, 계단을 오르내리는 동안의 가림막
      const act = mission && world.roof && !scoped ? world.roof.action : '';
      if (act !== shownClimb) {
        shownClimb = act;
        if (dom.climb) {
          dom.climb.classList.toggle('hidden', act === '');
          if (act) { dom.climbText.textContent = CLIMB[act][0]; dom.climbSub.textContent = CLIMB[act][1]; }
        }
      }
      const veil = mission && world.player.inside > 0 ? (world.player.climbTo === 1 ? '계단을 올라가는 중…' : '계단을 내려가는 중…') : '';
      if (veil !== shownVeil) {
        shownVeil = veil;
        if (dom.veil) { dom.veil.classList.toggle('on', veil !== ''); if (veil) dom.veilText.textContent = veil; }
      }
      // 은밀 제거 단추: 제거할 수 있을 때만
      const canTake = mission && st.target >= 0;
      if (canTake !== shownTakedown) { shownTakedown = canTake; dom.takedown.classList.toggle('hidden', !canTake); }
      // 탈출 방향 화살표: 탈출 지점이 화면 밖이면 화면 가장자리에서 그쪽을 가리킨다.
      let arrow = '';
      if (mission && world.config.mission && !scoped) {
        const E = world.config.mission.exit;
        followCam.worldToScreen(E.x, 0, E.z, exitPt);
        const W = followCam.width, H = followCam.height, m = 46;
        if (exitPt.x < m || exitPt.x > W - m || exitPt.y < m + 70 || exitPt.y > H - m) {
          const cx = W / 2, cy = H / 2;
          const dx = exitPt.x - cx, dy = exitPt.y - cy;
          const k = Math.min((W / 2 - m) / Math.max(1e-6, Math.abs(dx)), (H / 2 - m - 40) / Math.max(1e-6, Math.abs(dy)));
          let ax2 = Math.round(cx + dx * k);
          const ay2 = Math.round(cy + dy * k + 20);
          // 오른쪽 위의 작은 지도와 겹치면 지도 왼쪽으로 비킨다.
          if (ay2 < 200 && ax2 > W - 112) ax2 = W - 112;
          const deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);
          arrow = `${ax2},${ay2},${deg},${Math.round(game.exitDist)}`;
          if (arrow !== shownArrow) {
            dom.exitArrow.style.transform = `translate(${ax2}px, ${ay2}px)`;
            dom.exitArrow.firstElementChild.style.transform = `rotate(${deg}deg)`;
            dom.exitDist.textContent = `${Math.round(game.exitDist)}m`;
          }
        }
      }
      if (arrow !== shownArrow) {
        if ((arrow === '') !== (shownArrow === '')) dom.exitArrow.classList.toggle('hidden', arrow === '');
        shownArrow = arrow;
      }
      // 작은 지도: 길이 있는 맵에서만, 0.12초마다 다시 그린다.
      const hasMap = !!world.config.maps[world.config.mapId].roadsX;
      if (mapFor !== world.config) {
        mapFor = world.config;
        dom.minimap.classList.toggle('hidden', !hasMap);
        if (hasMap) drawMapBase(world.config);
        mapTime = 1;
      }
      if (hasMap) {
        mapTime += dt;
        if (mapTime >= 0.12) { mapTime = 0; drawMap(world); }
      }

      // 수류탄: 개수와 다음 충전까지의 진행
      const g = world.grenades;
      if (g.count !== shownGrenades) {
        shownGrenades = g.count;
        pips.forEach((pip, i) => pip.classList.toggle('on', i < g.count));
        dom.grenades.classList.toggle('full', g.count >= G.max);
        dom.grenadeBtnCount.textContent = String(g.count);
        dom.grenadeBtn.classList.toggle('empty', g.count === 0);
      }
      const charge = g.count >= G.max ? 100 : Math.round(rechargeProgress(g, G) * 100);
      if (charge !== shownCharge) {
        shownCharge = charge;
        dom.grenadeBar.style.width = `${charge}%`;
      }

      // 조준점: 지금 퍼짐만큼 벌어진다(조준한 거리에서 탄이 흩어지는 폭을 화면 픽셀로 환산).
      const y = config.player.muzzleHeight + (world.player.y || 0); // 9단계: 옥상에서는 그만큼 높다
      followCam.worldToScreen(cross.x, y, cross.z, a);
      const side = Math.tan(w.spread) * Math.max(0.5, cross.dist);
      // 조준 방향에 수직인 쪽으로 side만큼 떨어진 점
      const ax = Math.cos(world.player.aim);
      const az = Math.sin(world.player.aim);
      followCam.worldToScreen(cross.x - az * side, y, cross.z + ax * side, b);
      const gap = Math.max(4, Math.round(Math.hypot(b.x - a.x, b.y - a.y)));
      const sx = cross.useScreen ? cross.screenX : a.x;
      const sy = cross.useScreen ? cross.screenY : a.y;
      dom.crosshair.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      if (gap !== shownGap) {
        shownGap = gap;
        dom.crosshair.style.setProperty('--gap', `${gap}px`);
      }

      // 초당 프레임(0.5초마다 갱신)
      fpsFrames += 1;
      fpsTime += dt;
      if (fpsTime >= 0.5) {
        fps = Math.round(fpsFrames / fpsTime);
        dom.fps.textContent = `${fps} FPS`;
        fpsFrames = 0;
        fpsTime = 0;
      }
    },
  };
}
