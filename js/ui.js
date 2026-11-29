// 화면 표시: 무기 이름·탄수·재장전 표시(왼쪽 아래), 조준점, 효과 켜기/끄기와 프레임 표시(오른쪽 위).
// 값이 바뀔 때만 화면 요소를 고친다.
import { reloadProgress } from './sim/weapon.js';
import { rechargeProgress } from './sim/grenades.js';
import { zombiesLeft } from './sim/game.js';

export function createUi(config, dom, settings) {
  const WS = config.weapons;
  // 3-B: 무기 이름·탄창 크기·부착물 표시는 든 무기와 부착물이 바뀔 때만 고친다.
  let shownWeapon = -1; // 무기 번호 × 16 + 부착물 비트
  let shownMag = -1;
  let shownWheel = ''; // 휠 표시 상태를 한 줄로 적은 것(바뀌었는지 비교용)
  let toastLeft = 0;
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

  // 3-A: 체력·웨이브·결과 화면
  let shownHp = -1;
  let shownMode = '';
  let shownWaveText = '';
  let hurtTimer = 0;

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

    // 잠깐 떴다 사라지는 안내(예: "부착물은 2개까지")
    toast(text) {
      dom.toast.textContent = text;
      dom.toast.classList.remove('hidden');
      toastLeft = 1.1;
    },

    // 좀비에게 맞았을 때: 화면 가장자리가 붉게 번쩍인다.
    hurt() {
      dom.hurt.classList.add('flash');
      hurtTimer = 0.06;
    },

    // 화면을 그릴 때마다 호출.
    // cross: { x, z, dist, screenX, screenY, useScreen } — 조준점이 놓일 곳
    // wheel: 부착물 휠 상태(input.wheel)
    frame(dt, world, followCam, cross, wheel) {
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
        dom.reloadText.textContent = state === 'switching' ? '무기 교체 중' : state === 'reloading' ? '재장전 중' : state === 'empty' ? '탄 없음 · 재장전' : '';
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
      // 웨이브 버튼·진행 표시·결과 화면
      const game = world.game;
      if (game.mode !== shownMode) {
        shownMode = game.mode;
        dom.waveBtn.classList.toggle('hidden', game.mode !== 'practice');
        dom.waveStatus.classList.toggle('hidden', game.mode !== 'wave');
        const over = game.mode === 'won' || game.mode === 'lost';
        dom.result.classList.toggle('hidden', !over);
        dom.crosshair.classList.toggle('hidden', over); // 결과 화면에서는 조준점을 숨긴다
        dom.result.classList.toggle('won', game.mode === 'won');
        dom.result.classList.toggle('lost', game.mode === 'lost');
        if (over) {
          dom.resultTitle.textContent = game.mode === 'won' ? '승리' : '패배';
          dom.resultSub.textContent = game.mode === 'won'
            ? `${game.totalWaves}웨이브를 모두 막았습니다`
            : `웨이브 ${game.wave}/${game.totalWaves}에서 쓰러졌습니다`;
        }
      }
      if (game.mode === 'wave') {
        const text = game.restLeft >= 0
          ? `웨이브 ${game.wave}/${game.totalWaves} 완료 · 다음까지 ${Math.ceil(game.restLeft)}초`
          : `웨이브 ${game.wave}/${game.totalWaves} · 남은 좀비 ${zombiesLeft(world)}`;
        if (text !== shownWaveText) {
          shownWaveText = text;
          dom.waveStatus.textContent = text;
        }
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
      const y = config.player.muzzleHeight;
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
