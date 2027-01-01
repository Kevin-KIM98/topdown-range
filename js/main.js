// 진입점: 규칙(js/sim)과 화면(js/render)을 연결하고 게임 루프를 돌린다.
// 규칙은 고정 타임스텝(1/60초)으로 진행하고, 화면은 브라우저 주사율에 맞춰 따로 그린다.
// 3-C: 맵(사격장·거리)을 바꾸면 "한 판에 딸린 것"(세계·장면·효과)을 통째로 새로 만든다.
import { CONFIG } from './config.js';
import { createWorld, createInput as createSimInput, stepWorld, aimLine } from './sim/world.js';
import { resetWorld } from './sim/game.js';
import { configForMap } from './sim/maps.js';
import { stageList, stageIndex, nextStage, isOpen, recordClear, allCleared, totalBest, serializeProgress, parseProgress } from './sim/progress.js';
import { createRenderer, buildScene, disposeScene } from './render/scene.js';
import { FollowCamera, ScopeCamera } from './render/camera.js';
import { createShooter } from './render/shooter.js';
import { createTargetsView } from './render/targets.js';
import { createEffects } from './render/effects.js';
import { createImpacts } from './render/impacts.js';
import { createDamageNumbers } from './render/damage-numbers.js';
import { createExplosionsView } from './render/explosions.js';
import { createZombiesView } from './render/zombies.js';
import { createRoofView } from './render/roof.js';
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
// 6단계: "자동조준"(기본 켬. ?autoaim=0으로 끈다)
const params0 = new URLSearchParams(window.location.search);
const reinforceOn = params0.get('reinforce') !== '0'; // 8단계: 들키면 나오는 증원
const settings = { tracer: true, laser: true, shake: true, post: params0.get('post') !== '0', autoAim: params0.get('autoaim') !== '0' };

const input = createInput(CONFIG, {
  touch: $('touch'),
  zoneMove: $('zone-move'),
  stickMove: $('stick-move'),
  reload: $('btn-reload'),
  grenade: $('btn-grenade'),
  weapon: $('btn-weapon'),
  takedown: $('btn-takedown'),
  climb: $('btn-climb'),
  fire: $('btn-fire'),
  scope: $('scope'),
  scopeBtn: $('btn-scope'),
  zoomBtn: $('btn-zoom'),
  restart: $('btn-restart'),
});
const simInput = createSimInput();
const ui = createUi(CONFIG, {
  hud: $('hud'),
  weaponName: $('weapon-name'),
  weaponMods: $('weapon-mods'),
  weaponBtnName: $('btn-weapon-name'),
  weaponImg: $('weapon-img'),
  weaponBtnImg: $('btn-weapon-img'),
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
  missionBar: $('mission-bar'),
  missionStatus: $('mission-status'),
  exposeBar: $('expose-bar'),
  reinforceTag: $('reinforce-tag'),
  exitArrow: $('exit-arrow'),
  exitDist: $('exit-dist'),
  minimap: $('minimap'),
  takedown: $('btn-takedown'),
  climb: $('btn-climb'),
  climbText: $('climb-text'),
  climbSub: $('climb-sub'),
  veil: $('climb-veil'),
  veilText: $('climb-veil-text'),
  resultStats: $('result-stats'),
  resultStage: $('result-stage'),
  next: $('btn-next'),
  scopeBtn: $('btn-scope'),
  zoomBtn: $('btn-zoom'),
  zoomText: $('zoom-text'),
  result: $('result'),
  resultTitle: $('result-title'),
  resultSub: $('result-sub'),
  crosshair: $('crosshair'),
  fps: $('fps'),
  toggles: document.querySelectorAll('#settings .toggle'),
}, settings);
const cross = { x: 0, z: 0, dist: 1, screenX: 0, screenY: 0, useScreen: false };
// 4단계 13번: 1인칭 저격 모드의 카메라(맵이 바뀌어도 그대로 쓴다)
const scopeCam = new ScopeCamera(CONFIG);
const lastShot = { x: 0, y: 0, z: 0 };
document.documentElement.style.setProperty('--scope-y', `${CONFIG.scope.centerY * 100}%`); // 십자선 자리(카메라 중심과 같은 값)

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
  scopeCam.resize(w, h);
  if (S) S.followCam.resize(w, h);
}
window.addEventListener('resize', resize);

function buildSession(mapId) {
  if (S) disposeScene(S.scene, renderer); // 앞 맵의 도형·재질·그림을 치운다
  const config = configForMap(CONFIG, mapId);
  const stage = buildScene(config, renderer);
  const scene = stage.scene;
  const world = createWorld(config);
  world.reinforce.enabled = reinforceOn && !!config.reinforce.enabled; // 8단계: ?reinforce=0으로 끈다(다른 단계 점검용)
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
    zombiesView: createZombiesView(config, scene, world, { model: useHero }),
    roofView: createRoofView(config, scene, world.roof), // 9단계: 저격 건물의 문·계단실·사다리·난간
  };
  S.zombiesView.setCamera(followCam.camera);
  post.setLook({ ...CONFIG.post, ...(CONFIG.maps[mapId].post || {}) });
  resize();
}

// 규칙 쪽에서 일어난 일을 효과로 바꾼다.
function handleEvents() {
  const { world } = S;
  const player = world.player;
  const ev = world.events;
  const aimX = Math.cos(player.aim);
  const aimZ = Math.sin(player.aim);
  const breakable = !!world.targets.destruction; // 3-D: 파괴가 켜진 맵인가
  for (let i = 0; i < ev.count; i++) {
    const e = ev.items[i];
    // 효과 하나가 잘못돼도 나머지 사건과 이번 화면은 그대로 처리한다(오류는 콘솔에 남긴다).
    try { handleEvent(e, world, aimX, aimZ, breakable); } catch (err) { console.error(`사건 처리 오류(${e.type}):`, err); }
  }
}

function handleEvent(e, world, aimX, aimZ, breakable) {
  const { effects, impacts, targetsView, explosions, zombiesView, followCam, shooter } = S;
  {
    switch (e.type) {
      case 'shot': {
        // 산탄총은 알마다 사건이 온다: 궤적·명중 효과는 알마다, 흔들림·밀림은 첫 알에만(무기별 세기).
        const st = world.weapon.cfg;
        // 실사 총 모델은 총구가 조금 더 앞에 있다: 화염·궤적의 시작점을 거기에 맞춘다(조준경 화면에서는 눈앞에서 나가므로 그대로).
        lastShot.x = e.x; lastShot.y = e.y; lastShot.z = e.z; // 마지막 탄이 닿은 곳(점검용)
        const ahead = world.player.scoped ? 0 : shooter.muzzleAhead(world.weapon.id);
        if (ahead) { e.ox += aimX * ahead; e.oz += aimZ * ahead; }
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
          if (world.player.scoped) scopeCam.addKick(k / 3.2); // 조준경 화면이 위로 튄다(저격총 세기 3.2를 1로)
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
        if (world.player.scoped) ui.scopeHit(e.hp <= 0 || e.zone === 'head'); // 조준경: 맞았다는 표시(쓰러뜨리면 붉게)
        // 15번: 맞은 부위와 피해를 그 자리에 띄운다.
        if (e.zone) damageNumbers.spawn(e.x, e.y, e.z, `${CONFIG.hitZones[e.zone].name} ${Math.round(e.damage)}`, e.hp <= 0 || e.zone === 'head');
        break;
      case 'zombieDie': {
        // 9단계: 옥상에서 쓰러진 좀비는 효과도 옥상 높이에서 난다.
        const zy = roofY(world, e.index);
        impacts.onZombieDie(e, zy);
        zombiesView.addStain(e.x, e.z, e.material, zy);
        break;
      }
      // 9단계: 옥상
      case 'zombieStairs':
        impacts.onEmerge(e, roofY(world, e.index)); // 좀비가 계단에서 나온다: 문 앞에 먼지
        followCam.addShake(0.15);
        break;
      case 'climbEnd':
        if (e.index === 1 && !roofTipShown) { roofTipShown = true; ui.toast('옥상: 아래 좀비는 위를 못 봅니다 · 저격총 조준경으로 쏘세요'); }
        break;
      case 'grenadeBlocked':
        ui.toast('옥상에서는 수류탄을 던질 수 없습니다');
        break;
      case 'zombieSpawn':
        // 8단계: 증원으로 나온 좀비는 나온 자리에 먼지가 인다(처음부터 서 있는 좀비는 아니다).
        if (world.zombies.list[e.index].reinforced) impacts.onEmerge(e);
        break;
      case 'reinforce':
        if (e.total === e.count) ui.toast('숨어 있던 좀비가 나옵니다');
        break;
      case 'gameWon':
        onStageCleared();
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
        // 임무 중이었으면 처음 배치로 임무를 다시 시작한다.
        if (missionWanted && !menuOpen) input.requestMission();
        break;
      // 4단계: 잠입
      case 'noise':
        zombiesView.addNoise(e.x, e.z, e.radius);
        break;
      case 'zombieAlert':
        followCam.addShake(0.25);
        break;
      case 'takedownFail':
        ui.toast('덩치는 한 번에 제거되지 않습니다');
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

let roofTipShown = false; // 옥상 안내는 한 번만 띄운다
const roofY = (world, index) => (world.roof && index >= 0 && world.zombies.list[index] && world.zombies.list[index].level === 1 ? world.roof.height : 0);

// ── 시작 화면(메인): 떠 있는 동안 게임은 멈춰 있다 ─────────────────────
// "연습"은 사격장, "잠입 임무"는 거리에서 한다(맵은 모드가 정한다).
// 주소에 ?start=practice 또는 ?start=mission 을 붙이면 시작 화면을 건너뛴다.
// ?map=street·crossing 을 붙이면 그 맵으로 연다(점검 스크립트용: 좀비 없는 거리, 점검용 작은 교차로).
let menuOpen = false;
let missionWanted = false; // 잠입 임무로 들어왔는가("다시 하기"를 누르면 임무를 다시 시작한다)
// 맵을 고른다: 다른 맵이면 한 판을 통째로 새로 만든다(처음 상태로 시작).
function selectMap(mapId) {
  if (!CONFIG.maps[mapId] || mapId === 'order') return;
  if (mapId !== S.mapId) buildSession(mapId);
  input.flush();
}
function openMenu() {
  // 하던 판을 정리하고(처음 상태) 시작 화면을 띄운다.
  menuOpen = true;
  missionWanted = false;
  document.body.classList.remove('stages-open');
  S.world.events.clear();
  resetWorld(S.world);
  handleEvents();
  input.flush();
  document.body.classList.add('menu-open');
}
// mode: 'practice'(연습) | 'mission'(잠입 임무). mapId를 주면 그 맵에서 한다(점검용).
function startGame(mode, mapId) {
  selectMap(mapId || (mode === 'mission' ? 'street' : 'range'));
  input.flush();
  menuOpen = false;
  missionWanted = mode === 'mission';
  document.body.classList.remove('menu-open');
  if (missionWanted) input.requestMission();
}

// ── 5단계: 스테이지 진행 ────────────────────────────────────────────
// 진행(어디까지 깼는지·가장 빠른 기록)은 브라우저에 저장한다. 저장이 막힌 곳(폰 확인용 페이지 등)에서는 열어 둔 동안만 기억한다.
const STAGES = stageList(CONFIG);
const SAVE_KEY = 'topdown-range.stages.v1';
let canSave = true;
function loadProgress() {
  try { return parseProgress(window.localStorage.getItem(SAVE_KEY), STAGES.length); }
  catch { canSave = false; return parseProgress(null, STAGES.length); }
}
function saveProgress() {
  if (!canSave) return;
  try { window.localStorage.setItem(SAVE_KEY, serializeProgress(progress)); }
  catch { canSave = false; }
}
const progress = loadProgress();
try { window.localStorage.setItem(`${SAVE_KEY}.probe`, '1'); window.localStorage.removeItem(`${SAVE_KEY}.probe`); } catch { canSave = false; }
const clockText = (sec) => `${Math.floor(sec / 60)}분 ${String(Math.floor(sec % 60)).padStart(2, '0')}초`;
let lastClear = null; // 방금 깬 스테이지의 결과(결과 화면에 보여 준다)

function renderStages() {
  const list = $('stage-list');
  list.textContent = '';
  const upTo = Math.min(progress.cleared, STAGES.length - 1); // "이어 하기"가 가는 곳(모두 깼으면 마지막)
  for (const st of STAGES) {
    const open = st.ready && isOpen(progress, st.index);
    const best = progress.best[st.index];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `stage${best !== undefined ? ' cleared' : ''}${st.index === upTo && open && best === undefined ? ' next' : ''}`;
    btn.dataset.stage = String(st.index);
    btn.disabled = !open;
    const title = document.createElement('b');
    const num = document.createElement('i');
    num.textContent = String(st.index + 1);
    title.append(num, st.name);
    const sub = document.createElement('span');
    sub.textContent = !st.ready ? '준비 중' : !open ? '잠김' : best !== undefined ? `${st.time} · 기록 ${clockText(best)}` : st.time;
    btn.append(title, sub);
    btn.addEventListener('click', () => startStage(st.index));
    list.append(btn);
  }
  const target = STAGES[upTo];
  const cont = $('btn-continue');
  cont.textContent = progress.cleared > 0 ? `이어 하기 · ${upTo + 1}. ${target.name}` : `시작 · 1. ${STAGES[0].name}`;
  cont.disabled = !(target.ready && isOpen(progress, upTo));
  $('btn-unlock').classList.toggle('on', progress.unlockAll);
  $('stage-note').textContent = canSave ? '진행과 기록은 이 기기의 브라우저에 저장됩니다.' : '이 페이지에서는 저장이 되지 않아, 열어 둔 동안만 진행을 기억합니다. 뒤쪽 스테이지는 "전부 열기"로 확인하세요.';
}
function openStages() {
  if (!menuOpen) openMenu();
  renderStages();
  document.body.classList.add('stages-open');
}
function closeStages() { document.body.classList.remove('stages-open'); }
function startStage(index) {
  const st = STAGES[index];
  if (!st || !st.ready || !isOpen(progress, index)) return;
  closeStages();
  startGame('mission', st.id);
  ui.toast(`스테이지 ${index + 1} · ${st.name}`);
}
// 탈출 성공: 기록을 남기고 다음 스테이지를 연다.
function onStageCleared() {
  const index = stageIndex(CONFIG, S.mapId);
  if (index < 0 || !missionWanted) { lastClear = null; return; }
  const newBest = recordClear(progress, index, S.world.game.time);
  saveProgress();
  const next = nextStage(CONFIG, S.mapId);
  lastClear = {
    index, newBest, next,
    pending: !next && index + 1 < STAGES.length, // 다음 스테이지가 아직 만들어지지 않았다
    allDone: index === STAGES.length - 1 && allCleared(progress, STAGES.length),
    total: totalBest(progress),
  };
}
ui.setStageInfo((mode) => {
  const index = stageIndex(CONFIG, S.mapId);
  if (index < 0 || !missionWanted) return null;
  const label = `스테이지 ${index + 1} · ${STAGES[index].name}`;
  return mode === 'won' && lastClear && lastClear.index === index ? { label, ...lastClear } : { label };
});

$('btn-play-practice').addEventListener('click', () => startGame('practice'));
$('btn-play-mission').addEventListener('click', openStages);
$('btn-menu').addEventListener('click', openMenu);
$('btn-result-menu').addEventListener('click', openMenu);
$('btn-stages-back').addEventListener('click', closeStages);
$('btn-continue').addEventListener('click', () => startStage(Math.min(progress.cleared, STAGES.length - 1)));
$('btn-unlock').addEventListener('click', () => { progress.unlockAll = !progress.unlockAll; saveProgress(); renderStages(); });
$('btn-next').addEventListener('click', () => {
  const next = nextStage(CONFIG, S.mapId);
  if (next) startStage(stageIndex(CONFIG, next));
});

const params = new URLSearchParams(window.location.search);
const mapParam = CONFIG.maps[params.get('map')] && params.get('map') !== 'order' ? params.get('map') : null;
const startParam = params.get('start');
buildSession(mapParam || (startParam === 'mission' ? 'street' : 'range'));
if (startParam === 'practice' || startParam === 'mission') startGame(startParam, mapParam || undefined);
else openMenu();

const laserEnd = { x: 0, z: 0, dist: 0, hit: false };
const STEP = CONFIG.sim.step;
let last = performance.now();
let acc = 0;

function frame(now) {
  const { world, stage, followCam, shooter, targetsView, effects, impacts, explosions, zombiesView, roofView } = S;
  const player = world.player;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;

  let steps = 0;
  if (menuOpen) acc = 0; // 시작 화면: 시간이 가지 않는다
  while (acc >= STEP && steps < CONFIG.sim.maxStepsPerFrame) {
    input.sample(simInput, player, followCam, CONFIG.player.muzzleHeight + player.y);
    simInput.autoAim = settings.autoAim; // 6단계: 자동 조준(손 조준·저격총·조준경일 때는 규칙 쪽에서 뺀다)
    stepWorld(world, simInput, STEP);
    handleEvents();
    effects.step(STEP);
    impacts.stepLeaks(world.targets.canisters, STEP);
    impacts.stepCars(world.targets, STEP);
    impacts.step(STEP);
    explosions.step(STEP);
    scopeCam.step(STEP);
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
  const py = player.y; // 9단계: 옥상·사다리 위의 높이
  shooter.update(px, pz, player.aim, effects.recoil, world.weapon, world.arsenal.switchLeft / CONFIG.weapons.switchTime, py);
  targetsView.update(dt);
  aimLine(world, laserEnd);
  // 9단계: 옥상에서 조준경 없이 겨누면 탄이 허공으로 간다. 조준선·조준점은 옥상 둘레(8m)까지만 그린다.
  if (player.level === 1 && !player.scoped && !laserEnd.hit && laserEnd.dist > 8) {
    laserEnd.dist = 8;
    laserEnd.x = px + Math.cos(player.aim) * (8 + CONFIG.player.muzzleForward);
    laserEnd.z = pz + Math.sin(player.aim) * (8 + CONFIG.player.muzzleForward);
  }
  const mf = CONFIG.player.muzzleForward - effects.recoil;
  effects.frame(px + aimX * mf, pz + aimZ * mf, aimX, aimZ, laserEnd.dist, laserEnd.hit, settings, world.weapon.cfg.laser);
  impacts.frame();
  explosions.frame(simInput.grenadeAiming, simInput.grenadeX, simInput.grenadeZ, px, pz, player.aim);
  zombiesView.frame(a);
  // 조준경(1인칭 저격 모드): 사수의 눈높이에서 시선 방향을 본다. 사수 모델은 감춘다.
  const scoped = player.scoped;
  if (scoped) scopeCam.update(px, pz, input.scope.yaw, input.scope.pitch, input.scope.zoom, py);
  const view = scoped ? scopeCam : followCam;
  shooter.group.visible = !scoped && !(player.inside > 0); // 계단을 오르내리는 동안에는 건물 안이라 보이지 않는다
  roofView.frame(world.time);
  zombiesView.setCamera(view.camera);
  stage.frame(px, pz, aimX, aimZ, scoped ? 34 : followCam.dist, dt); // 거리: 해 그림자 범위가 사수를 따라가고, 안개를 카메라 거리에 맞춘다
  // 계단을 오르내리는 동안(화면이 어두운 2초)에는 카메라가 먼저 도착 층의 높이로 옮겨 간다.
  followCam.update(dt, px, pz, aimX, aimZ, settings.shake, player.inside > 0 && world.roof ? (player.climbTo === 1 ? world.roof.height : 0) : py);
  damageNumbers.frame(dt, view);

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
  ui.frame(dt, world, view, cross, input.wheel, input.scope);
  renderer.info.reset();
  // 조준경 화면에서는 미니어처 흐림 필터를 쓰지 않는다(멀리 있는 것이 또렷해야 한다).
  if (scoped) renderer.render(S.scene, scopeCam.camera);
  else if (settings.post) post.render(S.scene, followCam.camera);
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
  scopeCam, lastShot,
  get shooter() { return S.shooter; },
  get targetsView() { return S.targetsView; },
  get effects() { return S.effects; },
  get impacts() { return S.impacts; },
  get explosions() { return S.explosions; },
  get zombiesView() { return S.zombiesView; },
  get roofView() { return S.roofView; },
  get menuOpen() { return menuOpen; },
  get missionWanted() { return missionWanted; },
  openMenu, startGame, selectMap,
  // 5단계: 스테이지 진행(점검용)
  progress, stages: STAGES, openStages, startStage,
  get canSave() { return canSave; },
  get lastClear() { return lastClear; },
};
