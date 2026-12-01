// 진입점: 규칙(js/sim)과 화면(js/render)을 연결하고 게임 루프를 돌린다.
// 규칙은 고정 타임스텝(1/60초)으로 진행하고, 화면은 브라우저 주사율에 맞춰 따로 그린다.
// 3-C: 맵(사격장·거리)을 바꾸면 "한 판에 딸린 것"(세계·장면·효과)을 통째로 새로 만든다.
import { CONFIG } from './config.js';
import { createWorld, createInput as createSimInput, stepWorld, aimLine } from './sim/world.js';
import { resetWorld } from './sim/game.js';
import { configForMap } from './sim/maps.js';
import { createRenderer, buildScene, disposeScene } from './render/scene.js';
import { FollowCamera } from './render/camera.js';
import { createShooter } from './render/shooter.js';
import { createTargetsView } from './render/targets.js';
import { createEffects } from './render/effects.js';
import { createImpacts } from './render/impacts.js';
import { createDamageNumbers } from './render/damage-numbers.js';
import { createExplosionsView } from './render/explosions.js';
import { createZombiesView } from './render/zombies.js';
import { createPost } from './render/post.js';
import { createInput } from './input.js';
import { createUi } from './ui.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');

// ── 맵이 바뀌어도 그대로 쓰는 것: 렌더러, 입력, 화면 표시, 데미지 숫자 ──────────
const renderer = createRenderer(canvas);
// 그리기 호출 수는 한 화면(필터의 여러 번 그리기 포함)을 통째로 센다: 화면마다 직접 0으로 돌린다.
renderer.info.autoReset = false;
// 3-F: 화면 필터(미니어처 흐림·색감). 주소에 ?post=0 을 붙이면 꺼진 채로 연다(완료 기준 점검용).
const post = createPost(renderer, CONFIG);
const damageNumbers = createDamageNumbers(CONFIG, $('dmg-layer'));

// 효과 켜기/끄기(기획서 5번, 3-F에서 "필터" 추가)
const settings = { tracer: true, laser: true, shake: true, post: new URLSearchParams(window.location.search).get('post') !== '0' };

const input = createInput(CONFIG, {
  touch: $('touch'),
  zoneMove: $('zone-move'),
  zoneAim: $('zone-aim'),
  stickMove: $('stick-move'),
  stickAim: $('stick-aim'),
  reload: $('btn-reload'),
  grenade: $('btn-grenade'),
  weapon: $('btn-weapon'),
  wave: $('btn-wave'),
  restart: $('btn-restart'),
});
const simInput = createSimInput();
const ui = createUi(CONFIG, {
  hud: $('hud'),
  weaponName: $('weapon-name'),
  weaponMods: $('weapon-mods'),
  weaponBtnName: $('btn-weapon-name'),
  wheel: $('wheel'),
  wheelSlots: document.querySelectorAll('#wheel .slot'),
  wheelCount: $('wheel-count'),
  toast: $('toast'),
  ammoNow: $('ammo-now'),
  ammoMax: $('ammo-max'),
  reloadText: $('reload-text'),
  reloadBar: $('reload-bar'),
  reloadBtn: $('btn-reload'),
  grenades: $('grenades'),
  grenadePips: $('grenade-pips'),
  grenadeBar: $('grenade-bar'),
  grenadeBtn: $('btn-grenade'),
  grenadeBtnCount: $('btn-grenade-count'),
  health: $('health'),
  healthBar: $('health-bar'),
  healthNum: $('health-num'),
  hurt: $('hurt'),
  waveBtn: $('btn-wave'),
  waveStatus: $('wave-status'),
  result: $('result'),
  resultTitle: $('result-title'),
  resultSub: $('result-sub'),
  crosshair: $('crosshair'),
  fps: $('fps'),
  toggles: document.querySelectorAll('#settings .toggle'),
}, settings);
const cross = { x: 0, z: 0, dist: 1, screenX: 0, screenY: 0, useScreen: false };

// 3-E(시험): 주인공 3D 모델. 주소에 ?hero=0 을 붙이면 도형 사수로 연다(완료 기준 점검은 도형 사수 기준으로 돈다).
const useHero = new URLSearchParams(window.location.search).get('hero') !== '0';

// ── 한 판에 딸린 것(맵마다 새로 만든다) ─────────────────────────────────
// S = { mapId, config, stage, scene, world, followCam, shooter, targetsView, effects, impacts, explosions, zombiesView }
let S = null;

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  post.resize();
  if (S) S.followCam.resize(w, h);
}
window.addEventListener('resize', resize);

function buildSession(mapId) {
  if (S) disposeScene(S.scene, renderer); // 앞 맵의 도형·재질·그림을 치운다
  const config = configForMap(CONFIG, mapId);
  const stage = buildScene(config, renderer);
  const scene = stage.scene;
  const world = createWorld(config);
  const followCam = new FollowCamera(config);
  const shooter = createShooter(config, { hero: useHero });
  scene.add(shooter.group);
  S = {
    mapId,
    config,
    stage,
    scene,
    world,
    followCam,
    shooter,
    targetsView: createTargetsView(config, world.targets, scene),
    effects: createEffects(config, scene),
    impacts: createImpacts(config, scene, world.targets.solids),
    explosions: createExplosionsView(config, scene, world),
    zombiesView: createZombiesView(config, scene, world),
  };
  post.setLook({ ...CONFIG.post, ...(CONFIG.maps[mapId].post || {}) });
  resize();
}

// 규칙 쪽에서 일어난 일을 효과로 바꾼다.
function handleEvents() {
  const { world, effects, impacts, targetsView, explosions, zombiesView, followCam } = S;
  const player = world.player;
  const ev = world.events;
  const aimX = Math.cos(player.aim);
  const aimZ = Math.sin(player.aim);
  const breakable = !!world.targets.destruction; // 3-D: 파괴가 켜진 맵인가
  for (let i = 0; i < ev.count; i++) {
    const e = ev.items[i];
    switch (e.type) {
      case 'shot': {
        // 산탄총은 알마다 사건이 온다: 궤적·명중 효과는 알마다, 흔들림·밀림은 첫 알에만(무기별 세기).
        const st = world.weapon.cfg;
        effects.onShot(e, aimX, aimZ, settings, st);
        if (e.hit) {
          // 3-D(거리): 건물·끝 벽은 맞은 자리가 파이고 조각이 떨어진다. 창문은 깨져 어두워진다.
          const solid = breakable && e.index >= 0 ? world.targets.solids[e.index] : null;
          const chunky = !!solid && (solid.kind === 'building' || solid.kind === 'wall');
          impacts.onHit(e, chunky);
          if (chunky && solid.kind === 'building' && targetsView.breakWindowAt(e.x, e.y, e.z)) impacts.onGlass(e.x, e.y, e.z);
        }
        if (e.pellet === 0) {
          const k = st.shake ?? 1;
          followCam.addShake(CONFIG.camera.shakePerShot * k);
          followCam.addKick(aimX, aimZ, CONFIG.camera.kickPerShot * k);
        }
        break;
      }
      case 'attachDenied':
        ui.toast(`부착물은 ${CONFIG.weapons.maxAttachments}개까지 달 수 있습니다`);
        break;
      case 'crateHit':
        impacts.onCrateHit(e);
        targetsView.punchCrate(e.index);
        break;
      case 'crateBreak':
        impacts.onCrateBreak(e);
        followCam.addShake(CONFIG.camera.shakeOnBreak);
        break;
      case 'boardHit':
        damageNumbers.spawn(e.x, e.y, e.z, e.damage, e.hp <= 0);
        targetsView.punchBoard(e.index);
        break;
      case 'canisterHit':
        targetsView.punchCanister(e.index);
        break;
      // 3-D: 거리의 차·방벽
      case 'carHit':
        impacts.onCarHit(e);
        targetsView.punchCar(e.index);
        break;
      case 'barrierHit':
        impacts.onBarrierHit(e);
        targetsView.punchBarrier(e.index);
        break;
      case 'barrierBreak': {
        const barrier = world.targets.barriers[e.index];
        impacts.onBarrierBreak(e, barrier);
        impacts.clearDecalsOf(barrier.solid.id);
        followCam.addShake(CONFIG.camera.shakeOnBreak);
        break;
      }
      // 3-A: 좀비·체력
      case 'zombieHit':
        impacts.onFleshHit(e);
        break;
      case 'zombieDie':
        impacts.onZombieDie(e);
        zombiesView.addStain(e.x, e.z, e.material);
        break;
      case 'playerHit':
        ui.hurt();
        followCam.addShake(CONFIG.camera.shakeOnHurt);
        break;
      case 'reset':
        // "다시 하기": 바닥에 남은 것들을 모두 치운다.
        effects.reset();
        impacts.reset();
        explosions.reset();
        zombiesView.reset();
        targetsView.resetDecor();
        break;
      case 'explosion': {
        // 폭풍: 바닥에 있던 파편·탄피가 먼저 밀려나고, 그 뒤에 새 흙덩이가 튄다.
        const X = CONFIG.explosion;
        impacts.debris.blast(e.x, e.z, e.radius, X.blastSpeed, X.blastLift);
        effects.casings.blast(e.x, e.z, e.radius, X.blastSpeed, X.blastLift);
        impacts.onExplosion(e);
        explosions.onExplosion(e);
        followCam.addShake(X.shake);
        break;
      }
      default:
        break;
    }
  }
}

// ── 시작 화면(메인): 떠 있는 동안 게임은 멈춰 있다 ─────────────────────
// 주소에 ?start=practice 또는 ?start=wave 를 붙이면 시작 화면을 건너뛰고, ?map=street 를 붙이면 거리로 연다(점검 스크립트용).
let menuOpen = false;
const mapButtons = document.querySelectorAll('#menu .map');
function paintMapButtons() {
  for (const b of mapButtons) {
    const on = b.dataset.map === S.mapId;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
}
// 맵을 고른다: 다른 맵이면 한 판을 통째로 새로 만든다(처음 상태로 시작).
function selectMap(mapId) {
  if (!CONFIG.maps[mapId]) return;
  if (mapId !== S.mapId) buildSession(mapId);
  input.flush();
  paintMapButtons();
}
function openMenu() {
  // 하던 판을 정리하고(처음 상태) 시작 화면을 띄운다.
  S.world.events.clear();
  resetWorld(S.world);
  handleEvents();
  input.flush();
  menuOpen = true;
  document.body.classList.add('menu-open');
}
function startGame(mode) {
  input.flush();
  menuOpen = false;
  document.body.classList.remove('menu-open');
  if (mode === 'wave') input.requestWave();
}
for (const b of mapButtons) b.addEventListener('click', () => selectMap(b.dataset.map));
$('btn-play-practice').addEventListener('click', () => startGame('practice'));
$('btn-play-wave').addEventListener('click', () => startGame('wave'));
$('btn-menu').addEventListener('click', openMenu);
$('btn-result-menu').addEventListener('click', openMenu);

const params = new URLSearchParams(window.location.search);
buildSession(CONFIG.maps[params.get('map')] ? params.get('map') : 'range');
paintMapButtons();
const startParam = params.get('start');
if (startParam === 'practice' || startParam === 'wave') startGame(startParam);
else openMenu();

const laserEnd = { x: 0, z: 0, dist: 0, hit: false };
const STEP = CONFIG.sim.step;
let last = performance.now();
let acc = 0;

function frame(now) {
  const { world, stage, followCam, shooter, targetsView, effects, impacts, explosions, zombiesView } = S;
  const player = world.player;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;

  let steps = 0;
  if (menuOpen) acc = 0; // 시작 화면: 시간이 가지 않는다
  while (acc >= STEP && steps < CONFIG.sim.maxStepsPerFrame) {
    input.sample(simInput, player, followCam, CONFIG.player.muzzleHeight);
    stepWorld(world, simInput, STEP);
    handleEvents();
    effects.step(STEP);
    impacts.stepLeaks(world.targets.canisters, STEP);
    impacts.stepCars(world.targets, STEP);
    impacts.step(STEP);
    explosions.step(STEP);
    acc -= STEP;
    steps += 1;
  }
  if (steps === CONFIG.sim.maxStepsPerFrame) acc = 0; // 너무 밀렸으면 따라잡기를 포기

  // 스텝 사이를 부드럽게 이어 그린다.
  const a = acc / STEP;
  const px = player.prevX + (player.x - player.prevX) * a;
  const pz = player.prevZ + (player.z - player.prevZ) * a;
  const aimX = Math.cos(player.aim);
  const aimZ = Math.sin(player.aim);
  // 주인공 모델: 움직이는 빠르기와 방향(조준 기준 앞·뒤)에 맞춰 걷는 동작을 튼다. 시작 화면에서는 멈춰 있다.
  const vx = (player.x - player.prevX) / STEP;
  const vz = (player.z - player.prevZ) / STEP;
  const speed = menuOpen ? 0 : Math.hypot(vx, vz);
  shooter.animate(dt, speed, speed > 0 ? (vx * aimX + vz * aimZ) / speed : 0);
  effects.setMuzzleY(shooter.muzzleY);
  shooter.update(px, pz, player.aim, effects.recoil, world.weapon, world.arsenal.switchLeft / CONFIG.weapons.switchTime);
  targetsView.update(dt);
  aimLine(world, laserEnd);
  const mf = CONFIG.player.muzzleForward - effects.recoil;
  effects.frame(px + aimX * mf, pz + aimZ * mf, aimX, aimZ, laserEnd.dist, laserEnd.hit, settings, world.weapon.cfg.laser);
  impacts.frame();
  explosions.frame(simInput.grenadeAiming, simInput.grenadeX, simInput.grenadeZ, px, pz, player.aim);
  zombiesView.frame(a);
  stage.frame(px, pz, aimX, aimZ, followCam.dist); // 거리: 해 그림자 범위가 사수를 따라가고, 안개를 카메라 거리에 맞춘다
  followCam.update(dt, px, pz, aimX, aimZ, settings.shake);
  damageNumbers.frame(dt, followCam);

  // 조준점 위치: PC는 마우스가 가리키는 곳, 폰은 조준선이 닿는 곳
  if (input.mode === 'mouse' && input.mouse.seen) {
    cross.x = input.mouseGround.x;
    cross.z = input.mouseGround.z;
    cross.dist = Math.hypot(cross.x - px, cross.z - pz);
    cross.screenX = input.mouse.x;
    cross.screenY = input.mouse.y;
    cross.useScreen = true;
  } else {
    cross.x = laserEnd.x;
    cross.z = laserEnd.z;
    cross.dist = laserEnd.dist + CONFIG.player.muzzleForward;
    cross.useScreen = false;
  }
  ui.frame(dt, world, followCam, cross, input.wheel);
  renderer.info.reset();
  if (settings.post) post.render(S.scene, followCam.camera);
  else renderer.render(S.scene, followCam.camera);
}
renderer.setAnimationLoop(frame);

// 자동 확인용(완료 기준 점검 스크립트가 읽는다). 맵을 바꾸면 딸린 것들이 새로 만들어지므로 그때그때 지금 것을 돌려준다.
window.__range = {
  renderer, input, damageNumbers, settings, ui, frame, post, baseConfig: CONFIG,
  get config() { return S.config; },
  get mapId() { return S.mapId; },
  get stage() { return S.stage; },
  get world() { return S.world; },
  get scene() { return S.scene; },
  get followCam() { return S.followCam; },
  get shooter() { return S.shooter; },
  get targetsView() { return S.targetsView; },
  get effects() { return S.effects; },
  get impacts() { return S.impacts; },
  get explosions() { return S.explosions; },
  get zombiesView() { return S.zombiesView; },
  get menuOpen() { return menuOpen; },
  openMenu, startGame, selectMap,
};
