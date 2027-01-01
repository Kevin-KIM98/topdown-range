// 모든 수치는 여기에 모은다. 엔진을 옮길 때 이 파일만 그대로 가져가면 된다.
// 근거: design/plan.md
//
// 좌표 규칙: 바닥은 x-z 평면, 위쪽이 +y. 사수는 z=0 사격선에서 시작하고
// 표적은 -z 방향(화면 위쪽)으로 5m·10m·15m 선에 놓인다. 길이 단위는 미터, 시간은 초.

import { STAGE_MAPS, STAGE_ORDER, STAGE_PLAN } from './stages.js';

export const CONFIG = {
  sim: {
    step: 1 / 60, // 고정 타임스텝(초)
    maxStepsPerFrame: 5, // 화면이 멈췄다 돌아왔을 때 한 번에 따라잡는 최대 횟수
  },
  arena: {
    halfWidth: 5.5, // 좌우 벽 안쪽 면까지
    back: -18, // 표적 너머 벽 안쪽 면(z)
    front: 4, // 사수 뒤 벽 안쪽 면(z)
    wallThickness: 0.4,
    wallHeight: 2.0,
    frontWallHeight: 1.2, // 카메라 쪽 벽은 낮춰서 사수를 가리지 않게 한다
    lines: [5, 10, 15], // 거리 표시선(m)
  },
  player: {
    moveSpeed: 4.0, // m/s
    radius: 0.35,
    startX: 0,
    startZ: 0,
    muzzleForward: 0.62, // 몸 중심에서 총구까지
    muzzleHeight: 0.8,
    // 3-A: 체력(웨이브 중에만 닳는다)
    maxHp: 100,
    regenDelay: 5, // 이 시간(초) 동안 맞지 않으면 회복 시작
    regenRate: 10, // 초당 회복량
    selfBlastRatio: 0.5, // 자기 폭발에는 표적이 받는 피해의 이 비율만큼 다친다
    faceMoveMin: 0.1, // 조준 입력이 없을 때, 이동 입력이 이만큼(0~1)보다 크면 이동하는 쪽을 바라본다
  },
  // 기관단총의 처음 상태(레이저 조준기를 단 채) 수치. 1·2단계의 기준값이다.
  // 3-B부터 무기별 수치는 아래 weapons에 있고, 이 값은 "기관단총 + 레이저 조준기"를 계산한 결과와 같아야 한다(테스트로 확인).
  weapon: {
    name: '기관단총',
    magazine: 30,
    roundsPerMinute: 600,
    reloadTime: 1.6, // 초
    range: 12, // 유효 사거리(m), 총구 기준
    damage: 10,
    spreadMin: 0.01, // 라디안(좌우 각 한쪽)
    spreadMax: 0.09,
    spreadPerShot: 0.012,
    spreadRecover: 0.12, // 초당 회복량
    spreadRecoverDelay: 0.15, // 마지막 발사 후 이 시간이 지나야 회복 시작
    pitchSpreadRatio: 0.6, // 빗나간 탄의 위아래 퍼짐 = 좌우 퍼짐 × 이 값
    // 명중 높이: 표적 높이의 가운데를 중심으로 위아래로 고르게 퍼진다.
    // 첫 발은 표적 높이의 가운데 50% 안에, 연사로 퍼짐이 최대가 되면 90%(바닥 근처~윗부분)까지 맞는다.
    hitSpanMin: 0.5,
    hitSpanMax: 0.9,
    hitHeightCap: 1.5, // 벽처럼 높은 표적은 이 높이(m)까지만 맞는 범위로 본다
  },
  tracer: {
    travelTime: 0.06,
    fadeTime: 0.1,
    streakLength: 4.5, // 날아가는 빛줄기 길이(m)
    width: 0.055,
    missFadeStart: 0.55, // 사거리 밖으로 나가는 탄은 이 지점(0~1)부터 흐려진다
  },
  targets: {
    crateHp: 60,
    crateRespawn: 5,
    boardHp: 30,
    boardRecover: 3,
    crate: { size: 0.9, height: 0.9 },
    barrier: { width: 1.6, depth: 0.5, height: 1.0 },
    board: { width: 0.7, depth: 0.1, height: 1.5 },
    // 배치: line은 사격선에서의 거리(m), x는 좌우 위치
    layout: {
      crates: [
        { x: -4.1, line: 5 },
        { x: -2.3, line: 5 },
        { x: -3.2, line: 10 },
        { x: -3.2, line: 15 },
      ],
      boards: [
        { x: 0, line: 5 },
        { x: 0, line: 10 },
        { x: 0, line: 15 },
      ],
      barriers: [
        { x: 3.2, line: 5 },
        { x: 3.2, line: 10 },
        { x: 3.2, line: 15 },
      ],
    },
    zones: [
      { name: '상자', x: -3.2 },
      { name: '표적판', x: 0 },
      { name: '방벽', x: 3.2 },
    ],
  },
  input: {
    stickRadius: 56, // 화면 픽셀
    moveDeadZone: 0.15,
    aimDeadZone: 0.2,
    // (4단계: 오른쪽 조준 스틱은 없앴다. 사격은 "발사" 단추 — 누르고 있으면 연사, 끌면 그 방향으로 조준)
    grenadeDragFull: 90, // 수류탄 버튼을 이만큼(픽셀) 끌면 최대 거리
    grenadeTapMax: 12, // 이보다 덜 끌고 떼면 "톡 누르기"로 본다
    wheelHold: 0.3, // 무기 버튼을 이만큼(초) 누르고 있으면 부착물 휠이 열린다
    wheelDeadZone: 36, // 휠 가운데에서 이만큼(픽셀) 벗어나야 칸을 고른 것으로 본다
    wheelRadius: 112, // 휠 가운데에서 칸까지의 거리(픽셀)
  },
  camera: {
    fov: 40,
    tiltDeg: 28, // 수직에서 뒤로 기울인 각도
    minHalfWidth: 4.2, // 세로 화면에서 좌우로 최소 이만큼(m)은 보이게
    minHalfHeight: 7, // 가로 화면에서 위아래로 최소 이만큼(m)
    lead: 2.5, // 조준 방향으로 앞서 보는 거리(m)
    followRate: 6, // 클수록 빨리 따라감
    shakePerShot: 0.22,
    shakeOnBreak: 0.5,
    shakeMax: 0.7,
    shakeDecay: 3.2, // 초당 감소
    shakeOffset: 0.16, // 최대 흔들림(m)
    kickPerShot: 0.05, // 쏠 때 조준 반대쪽으로 밀리는 거리(m)
    shakeOnHurt: 0.5, // 좀비에게 맞았을 때
  },
  effects: {
    tracerPool: 24,
    muzzleFlashTime: 0.05,
    muzzleLightIntensity: 45,
    damageNumberTime: 0.7,
    damageNumbers: 12,
    debrisPerHit: 2,
    debrisOnBreak: 14,
    decalSize: 0.16,
    recoilKick: 0.07, // 총이 뒤로 밀리는 거리(m)
  },
  physics: {
    gravity: 14, // 실제(9.8)보다 살짝 세게: 파편이 빨리 떨어져야 손맛이 난다
    restitution: 0.35, // 바닥 튕김
    impactFriction: 0.7, // 바닥에 부딪힐 때 남는 수평 속도 비율
    groundDrag: 5, // 바닥에서 구를 때 초당 감속률
    sleepSpeed: 0.12, // 이보다 느리면 멈춘 것으로 본다
  },
  // ── 2단계 (design/plan-stage2.md) ─────────────────────────────
  grenade: {
    max: 4, // 소지 개수
    rechargeTime: 5, // 이 시간마다 1개 충전(최대 max)
    fuse: 2.0, // 던진 뒤 폭발까지(초)
    minRange: 2, // 투척 거리(m), 사수 기준
    maxRange: 12,
    tapRange: 8, // 폰에서 버튼을 톡 눌렀을 때 던지는 거리
    throwInterval: 0.6, // 연속 투척 간격(초)
    radius: 3.5, // 폭발 반경(m)
    damage: 120, // 중심 피해. 반경 끝에서 0이 되도록 거리에 비례해 줄어든다
    craterRadius: 1.2,
    flightTimeMin: 0.7, // 최소 거리로 던졌을 때 착지까지 걸리는 시간
    flightTimeMax: 1.2, // 최대 거리일 때
    throwForward: 0.4, // 손을 떠나는 위치(몸 앞)
    throwHeight: 1.1,
    bodyRadius: 0.09,
    restitution: 0.35, // 바닥 튕김
    bounceKeep: 0.55, // 바닥에 튕길 때 남는 수평 속도 비율
    stopBounce: 0.8, // 튕김 속도가 이보다 작으면 구르기 시작
    rollDrag: 3, // 구를 때 초당 감속률
    wallRestitution: 0.4, // 벽·표적 옆면에 부딪혀 튕기는 정도
    arenaMargin: 0.4, // 착지 지점은 벽에서 이만큼 안쪽으로 제한
  },
  canister: {
    hp: 30,
    radius: 3.0,
    damage: 100,
    craterRadius: 1.05,
    chainDelay: 0.15, // 폭발에 휘말린 가스통이 터지기까지(초)
    respawn: 8, // 전부 터진 뒤 다시 채워지기까지(초)
    halfSize: 0.24, // 위에서 본 크기의 절반
    height: 0.9,
    leakMax: 2, // 총알구멍에서 가스가 새는 자리 수(총알 1·2발째. 3발째는 폭발)
    leakRate: 22, // 새는 자리 하나가 초당 뿜는 가스 입자 수(입자 상한 600 안에서 쓴다)
    x: -1.6, // 상자 구역과 표적판 구역 사이 구분선
    lines: [5, 7.5, 10, 12.5, 15, 17], // 사격선에서의 거리(m)
  },
  explosion: {
    blastSpeed: 9, // 폭풍이 중심에서 파편·탄피를 미는 속도(m/s)
    blastLift: 4.5, // 위로 띄우는 속도(m/s)
    clods: 8, // 폭발 한 번에 튀는 흙덩이 수(물리 파편 상한에 포함)
    lightIntensity: 140,
    lightTime: 0.14,
    ringTime: 0.32, // 충격파 고리가 퍼지는 시간
    ringPool: 8,
    shake: 0.66, // 사격(0.22)의 3배
  },
  // ── 3단계 (design/plan-stage3.md) ─────────────────────────────
  zombie: {
    types: {
      // speed: 쫓아올 때, patrol: 순찰할 때, investigate: 살피러 갈 때의 빠르기(m/s)
      // pushScale: 밀리는 정도(덩치는 총알에 밀리지 않는다 → 총알 쪽은 staggers=false로 막고, 폭발에만 조금 밀린다)
      walker: { hp: 80, speed: 2.2, patrol: 0.8, investigate: 1.2, damage: 10, attackInterval: 1.0, radius: 0.35, staggers: true, pushScale: 1 },
      runner: { tall: 0.88, hp: 60, speed: 4.2, patrol: 1.0, investigate: 1.6, damage: 8, attackInterval: 0.8, radius: 0.30, staggers: true, pushScale: 1 },
      brute: { tall: 1.55, hp: 250, speed: 1.0, patrol: 0.6, investigate: 0.8, damage: 25, attackInterval: 1.5, radius: 0.55, staggers: false, pushScale: 0.4 },
    },
    attackReach: 0.25, // 몸이 맞닿고 이 거리 이내면 공격
    attackWindup: 0.35, // 때리기 전 뜸(초)
    attackSlack: 0.1, // 뜸이 끝났을 때 이만큼 더 멀어져 있어도 맞는다
    staggerTime: 0.12, // 총알에 맞고 멈칫하는 시간
    bulletPush: 1.5, // 총알에 밀리는 속도(m/s) — 약 0.15m 밀린다
    blastPush: 9, // 폭발 중심에서 밀리는 속도(m/s)
    fallTime: 0.4, // 쓰러지는 시간
    corpseTime: 2.0, // 쓰러진 뒤 사라지기까지
    height: 1.47, // 걷는 좀비의 키(m, 그려진 모양 그대로). 명중 높이·부위 판정에 쓴다. 종류별 키 = 이 값 × tall
    stainSize: 1.1, // 쓰러진 자리에 남는 얼룩 크기(m)
    // 길 찾기: 사격장을 이 크기의 칸으로 나눠 사수까지의 길을 계산한다
    pathCell: 0.25,
    pathMargin: 0.04, // 표적에서 몸 반지름 + 이만큼 떨어진 칸만 지나간다
    pathInterval: 0.2, // 길을 다시 계산하는 간격(초)
  },
  // 3-B: 무기 3종과 부착물. 무기 한 자루의 실제 수치 = common + types[무기] 에 단 부착물의 배율을 곱한 것.
  weapons: {
    order: ['smg', 'rifle', 'shotgun', 'pistol', 'sniper'],
    missionStart: 'pistol', // 잠입 임무는 이 무기를 든 채로 시작한다(연습은 첫 무기)
    switchTime: 0.4, // 교체에 걸리는 시간(초). 그동안은 쏠 수 없다
    maxAttachments: 2, // 무기 하나에 동시에 달 수 있는 부착물 수
    common: {
      pitchSpreadRatio: 0.6,
      hitSpanMin: 0.5,
      hitSpanMax: 0.9,
      hitHeightCap: 1.5,
      pellets: 1, // 한 번에 나가는 알 수
      shellReload: false, // true면 한 발씩 장전한다(reloadTime = 한 발 넣는 시간)
      push: 1, // 좀비를 미는 정도(zombie.bulletPush에 곱한다)
      shake: 1, // 화면 흔들림·밀림 배율
      flash: 1, // 총구 화염 크기 배율
      sneakDamage: 1, // 들키지 않은 좀비(평소·의심)를 맞혔을 때의 피해 배율
    },
    types: {
      // 기관단총: 처음부터 레이저 조준기가 달려 있어 첫 발 퍼짐이 0.02 × 0.5 = 0.01이 된다(1·2단계와 같은 손맛).
      smg: {
        name: '기관단총', icon: 'assets/weapons/smg.png', magazine: 30, roundsPerMinute: 600, reloadTime: 1.6, range: 12, damage: 10,
        spreadMin: 0.02, spreadMax: 0.09, spreadPerShot: 0.012, spreadRecover: 0.12, spreadRecoverDelay: 0.15,
        attachments: ['laser'],
      },
      rifle: {
        name: '돌격소총', icon: 'assets/weapons/rifle.png', magazine: 25, roundsPerMinute: 420, reloadTime: 2.1, range: 18, damage: 20,
        spreadMin: 0.004, spreadMax: 0.05, spreadPerShot: 0.009, spreadRecover: 0.1, spreadRecoverDelay: 0.2,
        shake: 1.4, flash: 1.25,
        attachments: [],
      },
      // 산탄총: 한 번에 8알, 알마다 ±0.11로 흩어진다. 연사해도 퍼짐은 커지지 않는다.
      shotgun: {
        name: '산탄총', icon: 'assets/weapons/shotgun.png', magazine: 6, roundsPerMinute: 75, reloadTime: 0.5, shellReload: true, range: 8, damage: 9, pellets: 8,
        spreadMin: 0.11, spreadMax: 0.11, spreadPerShot: 0, spreadRecover: 0, spreadRecoverDelay: 0,
        hitSpanMin: 0.9, push: 0.5, shake: 3, flash: 2,
        attachments: [],
      },
      // 소음 권총(4단계): 소리가 4m밖에 안 퍼지고, 들키지 않은 좀비에게는 피해 3배(걷는·뛰는 좀비는 한 발).
      pistol: {
        name: '소음 권총', icon: 'assets/weapons/pistol.png', magazine: 12, roundsPerMinute: 300, reloadTime: 1.3, range: 14, damage: 20,
        spreadMin: 0.006, spreadMax: 0.05, spreadPerShot: 0.014, spreadRecover: 0.14, spreadRecoverDelay: 0.12,
        shake: 0.45, flash: 0.3, push: 0.6, sneakDamage: 3, // 60: 걷는 좀비(체력 80)는 한 발에 죽지 않고 깨어난다, 뛰는 좀비(60)는 한 발. 7단계 2-5에서 체력을 올리며 2 → 3
        attachments: [],
      },
      // 저격총(4단계 13번): 조준경(1인칭)으로 봐야 정확하다. 한 발 쏘고 1.5초. 소리가 크다(stealth.noise.sniper).
      sniper: {
        name: '저격총', icon: 'assets/weapons/sniper.png', magazine: 5, roundsPerMinute: 40, reloadTime: 2.6, range: 120, damage: 150, // 9단계: 사거리 60 → 120m(가장 큰 맵의 대각선 105m보다 길다)
        spreadMin: 0.06, spreadMax: 0.12, spreadPerShot: 0.03, spreadRecover: 0.06, spreadRecoverDelay: 0.3,
        shake: 3.2, flash: 0.6, push: 2, sneakDamage: 2, // 9단계: 소음기를 달아 총구 불꽃이 작다(1.7 → 0.6)
        silenced: true, // 총구에 소음기(그림)
        scope: true, // 조준경을 쓸 수 있다
        scopeSpread: 0.001, // 조준경을 볼 때의 퍼짐(라디안)
        attachments: [],
      },
    },
    // 부착물: 숫자는 곱하는 배율
    attachments: {
      mag: { name: '확장 탄창', short: '탄창', magazine: 1.5 },
      grip: { name: '손잡이', short: '손잡이', spreadMax: 0.65, shake: 0.7 },
      barrel: { name: '긴 총열', short: '총열', range: 1.25 },
      laser: { name: '레이저 조준기', short: '레이저', spreadMin: 0.5 },
    },
    wheel: ['mag', 'grip', 'barrel', 'laser'], // 휠에 놓이는 순서
  },
  // ── 4단계 15번: 저격 부위별 피해와 효과(조준경 사격에만 쓴다) ──
  // 범위는 좀비 키에 대한 비율, 팔의 자리는 걷는 좀비 기준 m(종류별 tall을 곱한다). 그려진 좀비 모양과 같다.
  hitZones: {
    headFrom: 0.82, // 이 위는 머리(실사 모델의 목 높이. 16번에서 모델에 맞춰 0.77 → 0.82)
    headHalf: 0.22, // 머리의 좌우 반폭(m). 이보다 옆은 머리 옆을 스친 것으로 본다(안 맞음)
    legsBelow: 0.45, // 이 아래는 다리(모델의 허벅지 위쪽. 0.34 → 0.45)
    armFrom: 0.6, armTo: 0.82, // 팔이 있는 높이(모델의 어깨·손 높이)
    armNear: [0, 0.15], armFar: [0.45, 0.24], // 앞으로 뻗은 팔: 어깨와 손의 자리(앞쪽 m, 옆쪽 m)
    armThick: 0.1, // 팔의 굵기(판정 반폭 m)
    // damage: 피해 배율, push: 밀리는 세기(zombie.bulletPush에 곱한다), stagger: 멈칫하는 시간(초)
    head: { name: '머리', damage: 3, push: 3.5, stagger: 0 },
    torso: { name: '몸통', damage: 1, push: 2.2, stagger: 0.3 },
    // spin: 맞은 쪽으로 몸이 돌아가는 각도(라디안), attack: 못 쓰게 된 팔 수(0·1·2)에 따른 때리는 피해 배율
    arm: { name: '팔', damage: 0.25, push: 0.6, stagger: 0.4, spin: 1.2, attack: [1, 0.5, 0.2] },
    // slow: 다리를 맞은 뒤의 빠르기 배율
    leg: { name: '다리', damage: 0.25, push: 0.4, stagger: 0.8, slow: 0.4 },
  },
  // ── 4단계 13번: 1인칭 저격 모드(조준경). 저격총을 들었을 때만 쓴다 ──
  scope: {
    centerY: 0.46, // 십자선의 화면 세로 위치(0 = 맨 위, 0.5 = 한가운데). 조준경 그림(css)과 카메라가 함께 쓴다
    eyeHeight: 1.5, // 눈높이(m). 조준경으로 쏜 탄은 이 높이에서 조준점이 가리키는 곳으로 날아간다(낮은 것은 위로 넘기고, 내려다보고 쏘면 그 윗면·바닥에 맞는다)
    startPitch: -2, // 조준경을 켰을 때 보는 위아래 각도(도): 15m 앞 좀비의 가슴 높이
    kick: 1.1, // 쏠 때 조준경 화면이 위로 튀는 각도(도, 줌 1배 기준. 줌이 클수록 작아진다). 보이는 것만 흔들리고 조준은 그대로다
    kickRecover: 9, // 튄 화면이 돌아오는 빠르기(1/초)
    fov: 50, // 줌 1배일 때의 세로 화각(도)
    zooms: [2, 4, 8], // 줌 단계(9단계: 사거리가 늘어 ×8을 더했다)
    pitchMax: 14, // 위아래로 볼 수 있는 각도(도)
    keyTurn: 60, // PC에서 A·D로 돌리는 빠르기(도/초, 줌 1배 기준)
  },
  // ── 4단계: 잠입 규칙(design/plan-stage4.md 3번). 좀비 배치는 맵마다 maps.<맵>.mission 에 있다 ──
  stealth: {
    vision: {
      range: 9, // 좀비가 보는 거리(m)
      halfAngle: 50, // 앞쪽 부채꼴의 반쪽 각도(도)
      nearRange: 3, // 이 거리 안에서는 가장 빨리 들킨다
      nearTime: 0.4, // 가까이에서 들키기까지(초)
      farTime: 1.5, // 시야 끝(9m)에서 들키기까지(초)
      decay: 0.5, // 시야를 벗어나면 초당 줄어드는 들킴 게이지
      suspectAt: 0.5, // 게이지가 이만큼 찼다가 놓치면 그 자리를 살피러 온다
      interval: 0.1, // 좀비 한 마리가 시야를 확인하는 간격(초)
      chaseRange: 14, // 쫓는 중에는 방향과 상관없이 이 거리 안에서 가려지지 않으면 "보고 있다"
      corpseRange: 6, // 쓰러진 좀비를 알아보는 거리
      knownRange: 16, // 사수가 좀비를 "본 적 있다"로 치는 거리(작은 지도에 표시)
    },
    // 소리가 들리는 반경(m)
    noise: { smg: 14, rifle: 18, shotgun: 22, pistol: 4, sniper: 8, explosion: 30, scream: 18 }, // 7단계: 소리침 8 → 18m
    screamChain: 2, // 7단계: 소리침이 번지는 횟수(발견한 좀비가 소리치고, 그 소리에 깬 좀비가 한 번 더 소리친다)
    fightNoise: true, // 7단계: 쫓아오는 좀비가 있을 때 난 총소리·폭발을 들은 좀비는 살피러 오지 않고 바로 쫓아온다
    takedown: {
      range: 1.2, // 좀비와의 거리(중심끼리)가 이 안이고 등 뒤쪽이면 제거할 수 있다
      time: 0.6, // 제거 동작 시간(초)
      bruteDamage: 0.5, // 덩치는 한 번에 제거되지 않고 체력의 이 비율만 깎인다
    },
    lookTime: 3, // 살피러 간 자리에서 둘러보는 시간(초)
    loseTime: 8, // 쫓다가 이 시간(초) 동안 사수를 못 보면 그만둔다
    patrolPause: 2, // 순찰 지점에서 멈춰 서는 시간(초)
    sweepAngle: 40, // 서서 경계하는 좀비가 좌우로 둘러보는 각도(도)
    sweepPeriod: 6, // 한 번 둘러보는 주기(초)
    turnRate: 3.2, // 몸을 돌리는 빠르기(라디안/초)
  },
  // ── 6단계: 자동 조준(design/plan-stage6.md 2번). 방향만 맞춘다. 발사는 단추 ──
  autoAim: {
    keepExtra: 1.0, // 잡은 표적을 놓는 거리 = 무기 사거리 + 이 값(m)
    loseTime: 0.3, // 표적이 가려진 채 이만큼(초) 지나면 놓는다
    switchMargin: 2, // 같은 급(쫓는 좀비끼리·평소 좀비끼리)에서는 이만큼(m) 더 가까워야 표적을 바꾼다
    turnRate: 720, // 몸이 표적 쪽으로 도는 빠르기(도/초). 쏠 때는 바로 맞춘다
    alertFirst: true, // 쫓아오는 좀비를 먼저 잡는다
    exclude: ['sniper'], // 자동 조준을 쓰지 않는 무기(저격총은 손으로 세밀하게 맞춘다)
  },
  // ── 9단계: 옥상 저격(design/plan-stage9.md). 저격 건물의 자리는 맵마다 maps.<맵>.roof 에 있다 ──
  roof: {
    climbTime: 2, // 문(계단)으로 오르내리는 시간(초). 이 동안은 보이지도 맞지도 않는다
    ladderTime: 1.2, // 사다리로 오르내리는 시간(초)
    zombieClimb: 3, // 좀비가 계단을 오르내리는 시간(초). 좀비는 사다리를 타지 못한다
    doorGap: 0.6, // 좀비가 문에 들어서는 간격(초): 한 마리씩
    doorReach: 0.9, // 좀비가 문·계단실에 들어서는 거리(m)
    useRange: 1.2, // 사수가 문·계단실·사다리 앞에서 단추를 누를 수 있는 거리(m)
    safe: true, // 고침 9-1: 옥상에 서 있는 사수는 땅의 좀비에게 새로 들키지 않는다(보이지 않고, 맞은 좀비·소리를 들은 좀비도 쫓아오지 않는다)
    sniperNoise: 0, // 고침 9-1: 옥상에서 쏜 저격총 소리가 땅에서 들리는 거리(m). 땅에서 쏘면 stealth.noise.sniper(8m)
    // 고침 9-2(영주 요청): 좀비는 옥상에 올라오지 못한다. 쫓던 좀비는 문 앞에 몰려 기다리다가 사수가 옥상에 선 지 giveUpTime이 지나면 그만두고 돌아간다.
    zombieClimbs: false, // true면 옛 규칙(문에 닿고 zombieClimb초 뒤 계단실에서 나온다)
    giveUpTime: 6, // 사수가 옥상에 선 뒤 이 시간(초)이 지나면 쫓던 좀비가 모두 그만둔다
    crowd: 2.4, // 문에서 이 거리(m) 안에 들어온 좀비는 문을 보고 서서 기다린다
    edge: 1.5, // 옥상 가장자리: 옥상에 올라온 좀비가 난간에서 이 안에 서 있으면 땅의 사수를 내려다본다(m). safe가 꺼져 있으면 사수에게도 같다
    sightHeight: 2.2, // 위아래로 볼 때 이보다 낮은 것은 가리지 않는다(m)
    parapet: 0.25, // 난간 두께(m). 옥상에서는 이 안쪽에서만 걷는다
    wallGap: 0.7, // 문 앞·사다리 아래 자리: 벽에서 이만큼 떨어진 곳(m)
    stairGap: 0.7, // 계단실 문에서 이만큼 앞이 계단실 앞 자리(m)
    ladderInset: 0.6, // 사다리 위 자리: 난간에서 이만큼 안쪽(m)
    hut: { w: 2.0, d: 1.8, h: 2.1 }, // 계단실(옥상의 작은 방): 문 쪽 난간에 붙는다
    scopeDown: 45, // 옥상에서 조준경으로 내려다볼 수 있는 각도(도)
    scopeStart: -14, // 옥상에서 조준경을 켰을 때 보는 각도(도): 15~20m 앞의 땅
    emergeTime: 0.3, // 좀비가 계단에서 걸어 나오는 시간(초). 그동안은 서 있기만 한다
  },
  // ── 8단계: 들키면 숨어 있던 좀비가 계속 나온다(design/plan-stage8.md). 총수에는 한도가 없다 ──
  reinforce: {
    enabled: true, // ?reinforce=0으로 끈다(다른 단계 점검용)
    firstDelay: 2, // 들킨 뒤 첫 무리까지(초)
    // 스테이지 1~3 / 4~7 / 8~10: 간격(초)과 한 무리의 마리 수("세게" — 영주 선택)
    tiers: [{ interval: 5, size: 3 }, { interval: 4, size: 4 }, { interval: 3, size: 5 }],
    stopAfter: 8, // 아무도 사수를 못 본 채 이만큼(초) 지나면 멈춘다(좀비가 쫓기를 그만두는 시간과 같다)
    retry: 0.5, // 자리가 없어(40마리가 찼다) 못 나왔을 때 다시 보는 간격(초)
    minDist: 10, // 사수에게서 이보다 가까운 자리에서는 나오지 않는다(m)
    maxDist: 28, // 이 안의 자리를 먼저 쓴다(m)
    jitter: 4, // 자리 고르기에 섞는 무작위(m) — 매번 같은 문에서만 나오지 않게
    bruteFromStage: 4, // 이 스테이지부터 덩치가 섞인다
    bruteEvery: 5, // 몇 번째 무리마다 덩치 한 마리
    emergeTime: 0.5, // 벽에서 나오는 시간(초). 이 동안은 움직이지도 때리지도 못한다
    // 나오는 자리: 이보다 높고 굵은 물체(건물·창고·컨테이너)의 벽에서 wallGap만큼 떨어진 곳, 변을 따라 pointStep 간격
    minHeight: 2.2, minSize: 1.6, wallGap: 0.75, pointStep: 3,
    bushHeight: 1.2, bushSize: 4, // 넓은 수풀(공원의 산울타리 마당)도 숨어 있던 자리로 친다
  },
  // ── 4단계 16번: 좀비 실사 모델(시험). 걷는 동작을 자세 12장으로 구운 자료(tools/zombie-model.cjs) ──
  zombieModel: {
    url: 'assets/models/zombie.json',
    texture: 'assets/models/zombie.jpg',
    maxRate: 1.8, // 걸음 동작을 1초에 최대 몇 바퀴까지 돌리나(빨리 달려도 발이 정신없이 구르지 않게)
    stretch: { walker: 1.6, runner: 3, brute: 1.3 }, // 걸음 폭을 늘려 잡는 배율(받은 동작은 종종걸음이라 그대로 쓰면 너무 빨리 돈다. 뛰는 좀비는 큰 걸음으로)
    // 종류별 색(질감에 곱한다): 걷는 = 잿빛 그대로, 뛰는 = 붉게, 덩치 = 보랏빛. 질감이 어두워 위에서 보면 아스팔트에 묻히므로 모두 밝게 올린다
    tint: { walker: [1.75, 1.75, 1.75], runner: [2.3, 1.3, 1.1], brute: [1.25, 1.15, 1.8] },
    glow: 0.22, // 그늘에서도 묻히지 않게 질감 색을 이만큼 스스로 밝힌다
    // 17번: 달리기 동작(같은 모델에 달리기 동작을 입혀 받아 자세 12장으로 구운 것). 질감은 걷는 모델의 것을 같이 쓴다.
    run: {
      url: 'assets/models/zombie-run.json',
      types: ['runner'], // 달리기 자세를 쓰는 종류
      from: 2.2, // 이 빠르기(m/s) 이상으로 움직이면 달리기 자세(쫓아올 때 3.5). 순찰 1.0·살피러 갈 때 1.6은 걷는 자세 — 천천히 가는데 달리기 동작을 쓰면 느린 화면처럼 보인다
      until: 1.0, // 달리다가 이보다 느려진 채
      hold: 0.3, // 이만큼(초) 지나면 걷는 자세로 돌아간다(때리려고 잠깐 멈출 때 자세가 튀지 않게)
      maxRate: 2.4, // 달리기 동작을 1초에 최대 몇 바퀴까지 돌리나
      stretch: 1.25, // 걸음 폭 배율(쫓아오는 빠르기 3.5m/s에서 1초에 2바퀴쯤 — 그대로 쓰면 2.6바퀴로 발이 너무 바쁘다)
      lean: 0.08, // 앞으로 숙이는 정도(동작에 이미 들어 있어 조금만)
    },
  },
  // ── 3-E: 주인공 3D 모델(시험) ──────────────────────────────────
  hero: {
    // 힉스필드로 만든 모델(뼈 24개, 걷는 동작 1개). 자료(.json)와 질감 그림(.jpg)으로 나눠 둔다 — 폰 확인용 페이지가 읽을 수 있는 형식이다.
    url: 'assets/models/hero.json',
    texture: 'assets/models/hero.jpg',
    idleTime: 0, // 서 있을 때 멈춰 두는 동작 시점(초)
    // 걷는 동작을 트는 빠르기. 받은 동작은 아주 느린 걸음(한 주기 3.3초, 초속 0.23m쯤)이라 그대로 틀면 초속 4m로 움직이는 몸과 맞지 않는다.
    // 전속력에서 5배로 틀면 1초에 3걸음쯤(달리는 발걸음 수)이 된다. 천천히 움직일 때도 walkRateMin보다 느려지지 않는다.
    walkRate: 5.0,
    walkRateMin: 2.0,
    gunLift: 0.0, // 두 손 높이에서 총을 더 올리는 정도(m)
  },
  // ── 4단계 14번: 무기 실사 모델(힉스필드). 주인공 모델처럼 자료(.json)와 질감 그림(.jpg)으로 나눠 둔다 ──
  // 파일 안의 모델은 총구 끝이 원점, 총열이 +x, 위가 +y, 길이가 1이 되게 맞춰 두었다(tools/gun-model.cjs). length = 게임에서의 총 길이(m)
  gunModels: {
    // ahead = 규칙의 총구 위치(몸 중심에서 0.62m)보다 총구를 더 앞으로 내는 거리(m). 긴 총은 개머리판이 어깨에 오도록 앞으로 낸다.
    // 총구 화염·궤적도 그만큼 앞에서 나온다(보이는 것만. 탄도 규칙은 그대로다).
    sniper: { url: 'assets/models/sniper.json', texture: 'assets/models/sniper.jpg', length: 1.0, lift: 0, ahead: 0.26 },
  },
  // ── 3-D: 거리 파괴(design/plan-stage3.md 3-D, 3-F부터 네온 거리 대신 거리에 적용) ──
  // maps.<맵>.destructible 이 켜진 맵에서만 적용된다(사격장의 방벽·벽은 부서지지 않는다).
  destruction: {
    car: {
      hp: 200,
      smokeAt: 0.5, // 내구도가 이 비율 아래면 연기가 난다
      burnAt: 0.25, // 이 비율 아래면 불이 붙는다
      burnRate: 12, // 불이 붙으면 초당 이만큼 스스로 닳는다
      radius: 4.5, // 폭발 반경(m)
      damage: 160, // 중심 피해
      craterRadius: 1.5,
      chainDelay: 0.15, // 다른 폭발에 내구도가 다한 차가 터지기까지(초)
      respawn: 15, // 전부 잔해가 된 뒤 새 차로 돌아오기까지(초)
    },
    barrier: { hp: 150, respawn: 10 },
  },
  // ── 3-F: 화면 필터(두 맵 모두). 설정 줄의 "필터" 단추나 주소의 ?post=0 으로 끈다 ──
  post: {
    focus: 0.52, // 또렷한 띠의 가운데(화면 위 0 ~ 아래 1). 사수는 화면 가운데보다 조금 아래에 있다
    sharp: 0.2, // 가운데에서 위·아래로 이만큼은 흐리지 않는다(화면 높이 비율)
    fade: 0.24, // 그 바깥에서 이만큼 지나면 가장 흐려진다
    blur: 7, // 가장 흐릴 때 번지는 정도(CSS 픽셀)
    saturation: 0.8, // 1 = 그대로, 낮을수록 바랜다
    contrast: 1.08,
    tint: [1.02, 1.0, 0.96], // 살짝 따뜻하게
    vignette: 0.32, // 귀퉁이를 어둡게 하는 정도
  },
  // ── 3-C·3-F: 맵 ──────────────────────────────────────────────
  // 'range'(사격장)는 위의 arena·targets·canister 그대로다.
  // 다른 맵은 여기 적힌 배치로 그 값들을 바꿔 끼운다(js/sim/maps.js의 configForMap).
  mapId: 'range',
  // 5단계: 잠입 임무의 스테이지 순서(맵 이름 10개). 맵 자료는 js/stages.js에 있고 아래 maps에 끼워 넣는다. 6번(street)은 4단계의 거리 그대로.
  stages: STAGE_ORDER,
  stagePlan: STAGE_PLAN, // 맵 이름 → [장소 이름, 시간대]
  maps: {
    ...STAGE_MAPS,
    order: ['range', 'street'], // 메뉴에 나오는 맵(crossing은 점검용이라 뺀다)
    // 사격장은 위쪽 멀리에 표적이 있어 흐림을 화면 가장자리에만 살짝 준다.
    range: { name: '사격장', desc: '낮 · 표적 연습', post: { focus: 0.5, sharp: 0.38, fade: 0.16, blur: 5 } },
    // 교차로(3-F의 30m 낮 교차로): 4단계부터 메뉴에서 빠지고 **점검·테스트용으로만** 남는다(?map=crossing).
    // 3-D 파괴 규칙과 거리 그림을 작은 맵에서 확인하는 데 쓴다. 좌표: 가운데가 (0,0), 화면 위쪽이 -z.
    crossing: {
      name: '교차로(점검용)',
      desc: '낮 · 교차로',
      destructible: true, // 3-D: 차·방벽이 부서지고 건물 겉이 파인다
      arena: { halfWidth: 15, back: -15, front: 15, wallThickness: 0.4, wallHeight: 2.6, frontWallHeight: 1.2, lines: [] },
      start: { x: 0, z: 0 },
      road: 4, // 차도 반폭(m)
      sidewalk: 2, // 보도 폭(m)
      roadsX: [0], roadsZ: [0], // 세로 길·가로 길의 가운데 좌표
      // 카메라: 사격장보다 높고 비스듬하게, 더 넓게(세로 화면 좌우 13m)
      camera: { fov: 36, tiltDeg: 40, minHalfWidth: 6.5, minHalfHeight: 9, lead: 2.2 },
      // 블록(벽으로 판정, 파괴 안 됨). 카메라 쪽(아래쪽) 두 블록은 낮게 해서 길을 가리지 않는다.
      // style: 'tall' 높은 건물, 'shop' 낮은 가게, 'yard' 산울타리 친 마당(잔디·나무)
      buildings: [
        { x: -10.5, z: -10.5, w: 9, d: 9, height: 3.6, style: 'tall', color: 0x8a6a58 },
        { x: 10.5, z: -10.5, w: 9, d: 9, height: 3.0, style: 'tall', color: 0x9b9285 },
        { x: -10.5, z: 10.5, w: 9, d: 9, height: 1.2, style: 'yard' },
        { x: 10.5, z: 10.5, w: 9, d: 9, height: 1.5, style: 'shop', color: 0xb8b2a6 },
      ],
      // 세워 둔 차(지나갈 수 없는 장애물, 3-D에서 부서짐). along = 차가 놓인 방향
      car: { length: 4.2, width: 1.8, height: 1.4 },
      cars: [
        { x: -2.9, z: -9.0, along: 'z', color: 0x8c2c27 },
        { x: 9.0, z: -2.9, along: 'x', color: 0x3c5674 },
        { x: 2.9, z: 9.5, along: 'z', color: 0xc9cbc8 },
      ],
      crates: [
        { x: 2.9, z: -6.2 }, { x: 2.9, z: -5.3 },
        { x: -9.5, z: 2.9 }, { x: -8.6, z: 2.9 },
        { x: -2.9, z: 6.5 },
        { x: 7.2, z: 2.9 },
      ],
      // 가스통 6개: 2개씩 세 무리
      canisters: [
        { x: 1.0, z: -11.0 }, { x: 1.55, z: -11.0 },
        { x: -8.2, z: -1.6 }, { x: -8.2, z: -1.05 },
        { x: -1.2, z: 9.0 }, { x: -0.65, z: 9.0 },
      ],
      // 방벽 4개(가운데를 둘러싼 엄폐물). rot = 세로로 놓음
      barriers: [
        { x: 0, z: -3.0 }, { x: 0, z: 3.0 },
        { x: -3.0, z: 0, rot: true }, { x: 3.0, z: 0, rot: true },
      ],
      // ── 여기부터는 그림만(막지 않는다) ──
      // 3-G: 재질 그림(힉스필드, 이음새 없는 1024 그림). tile = 그림 한 장이 덮는 크기(m)
      surfaces: {
        files: {
          asphalt: 'assets/textures/asphalt.jpg', sidewalk: 'assets/textures/sidewalk.jpg', brick: 'assets/textures/brick.jpg',
          plaster: 'assets/textures/plaster.jpg', gravel: 'assets/textures/gravel.jpg', grass: 'assets/textures/grass.jpg',
        },
        tile: { asphalt: 4, sidewalk: 2, brick: 2.4, plaster: 3, gravel: 2.5, grass: 3 },
      },
      // 해: 고도(도)·방위(도, 0 = 화면 위쪽에서 비춤, 90 = 오른쪽). 그림자 지도는 사수 근처 follow(m) 범위를 따라다닌다.
      sun: { elevation: 38, azimuth: 30, intensity: 2.8, color: 0xfff1de, follow: 26 },
      sky: 0xc9d0d6, // 하늘(배경)과 안개 색
      fog: { near: 26, far: 70 },
      hemi: { sky: 0xd6e0ec, ground: 0x4a4740, intensity: 0.85 },
      // 가로등 4개(낮이라 꺼져 있음). arm = 팔을 뻗는 방향(x 또는 z, 부호 포함)
      lamps: [
        { x: -4.45, z: -9.5, arm: '+x' }, { x: 4.45, z: 9.0, arm: '-x' },
        { x: 9.5, z: -4.45, arm: '+z' }, { x: -9.0, z: 4.45, arm: '-z' },
      ],
      // 표지판 2개(지어낸 모양: 빨간 역삼각형 "정지")
      signs: [{ x: 4.7, z: -4.7 }, { x: -4.7, z: 4.7 }],
      // 마당의 나무(동그란 수관). 나머지 나무는 맵 밖에 둔다.
      trees: [
        { x: -12.6, z: 8.4, r: 1.5 }, { x: -8.4, z: 12.8, r: 1.3 }, { x: -12.9, z: 13.0, r: 1.1 },
      ],
    },
    // 거리(4단계): 54m × 90m, 교차로 6개(세로 길 2 × 가로 길 3), 블록 12개. 잠입 임무의 무대.
    // 좌표: 가운데가 (0,0), 화면 위쪽(북)이 -z. 세로 길 x = ±11, 가로 길 z = -25.5·0·25.5.
    // 차도 폭 8m, 그 양옆 2m가 보도. 블록 터는 가로 10m(x -27~-17, -5~5, 17~27) × 세로 13.5m.
    street: {
      name: '주택가 거리',
      desc: '낮 · 교차로 6개',
      place: { time: '낮' },
      destructible: true,
      arena: { halfWidth: 27, back: -45, front: 45, wallThickness: 0.4, wallHeight: 2.6, frontWallHeight: 1.2, lines: [] },
      start: { x: -11, z: 42 },
      // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
      roof: { x: -22, z: 38.25, door: ['e', 3.5], ladder: ['e', -4] }, // 고침 9-1: 출발 자리 옆 집(남쪽·서쪽은 맵 끝이라 문·사다리 모두 동쪽 벽)
      road: 4,
      sidewalk: 2,
      roadsX: [-11, 11], roadsZ: [-25.5, 0, 25.5],
      pathCell: 0.5, // 맵이 넓어 길 찾기 칸을 크게 잡는다(사격장·교차로는 0.25)
      camera: { fov: 36, tiltDeg: 40, minHalfWidth: 6.5, minHalfHeight: 9, lead: 2.2 },
      // 블록(벽으로 판정). 북쪽 줄(A)부터 남쪽 줄(D)까지, 왼쪽에서 오른쪽으로.
      // style: 'tall' 건물, 'shop' 낮은 가게, 'yard' 산울타리 마당. 주차장·공사장은 건물이 없는 빈 터(lots)다.
      buildings: [
        { x: -22, z: -38.25, w: 10, d: 13.5, height: 3.6, style: 'tall' },
        { x: 0, z: -38.25, w: 10, d: 13.5, height: 3.0, style: 'tall' },
        { x: 22, z: -38.25, w: 10, d: 13.5, height: 3.2, style: 'tall' },
        { x: 0, z: -12.75, w: 10, d: 13.5, height: 2.8, style: 'tall' },
        { x: 22, z: -12.75, w: 10, d: 13.5, height: 1.2, style: 'yard' },
        { x: -22, z: 12.75, w: 10, d: 13.5, height: 1.5, style: 'shop' },
        { x: 22, z: 12.75, w: 10, d: 13.5, height: 2.6, style: 'tall' },
        { x: -22, z: 38.25, w: 10, d: 13.5, height: 2.8, style: 'tall' }, // 고침 9-1: 산울타리 마당 → 집(저격 건물)
        { x: 0, z: 38.25, w: 10, d: 13.5, height: 1.5, style: 'shop' },
      ],
      // 빈 터(지나다닐 수 있다): 주차장 2곳, 공사장 1곳. 바닥 그림만 다르다.
      lots: [
        { x: -22, z: -12.75, w: 10, d: 13.5, style: 'parking' },
        { x: 0, z: 12.75, w: 10, d: 13.5, style: 'site' },
        { x: 22, z: 38.25, w: 10, d: 13.5, style: 'parking' },
      ],
      car: { length: 4.2, width: 1.8, height: 1.4 },
      cars: [
        // 길가에 세워 둔 차
        { x: -13.9, z: 34, along: 'z', color: 0x8c2c27 },
        { x: -8.1, z: 12, along: 'z', color: 0x3c5674 },
        { x: -13.9, z: -14, along: 'z', color: 0xc9cbc8 },
        { x: 13.9, z: 30, along: 'z', color: 0x4d5a47 },
        { x: 8.1, z: -10, along: 'z', color: 0x8c2c27 },
        { x: 13.9, z: -36, along: 'z', color: 0x2f3338 },
        { x: 0, z: 28.4, along: 'x', color: 0xb9a24a },
        { x: -22, z: -2.9, along: 'x', color: 0x3c5674 },
        { x: 21, z: 2.9, along: 'x', color: 0xc9cbc8 },
        { x: 0, z: -28.4, along: 'x', color: 0x6b3a2a },
        // 주차장
        { x: -23.5, z: -16.5, along: 'x', color: 0x2f3338 },
        { x: -23.5, z: -9.5, along: 'x', color: 0x8a8f96 },
        { x: 23.5, z: 34.5, along: 'x', color: 0x3c5674 },
        { x: 23.5, z: 41.5, along: 'x', color: 0xc9cbc8 },
      ],
      crates: [
        { x: -8.0, z: 37.2 }, { x: -8.0, z: 36.3 },
        { x: -14.2, z: 20.8 }, { x: 4.6, z: 22.4 }, { x: 5.5, z: 22.4 },
        { x: -3.2, z: 15.5 }, { x: -2.3, z: 15.5 }, { x: 2.6, z: 9.2 },
        { x: 14.2, z: 8.4 }, { x: 14.2, z: 9.3 },
        { x: -6.4, z: 3.2 }, { x: 6.2, z: -3.3 },
        { x: -19.2, z: -13 }, { x: -19.2, z: -12.1 },
        { x: 7.9, z: -21 }, { x: -14.2, z: -30.5 },
        { x: 14.3, z: -31.2 }, { x: 7.8, z: -39.5 },
      ],
      // 가스통 10개: 2개씩 다섯 무리
      canisters: [
        { x: 14.4, z: 21.6 }, { x: 14.4, z: 22.15 },
        { x: 2.2, z: 16.6 }, { x: 2.75, z: 16.6 },
        { x: -14.4, z: 3.0 }, { x: -14.4, z: 3.55 },
        { x: 14.4, z: -22.4 }, { x: 14.4, z: -21.85 },
        { x: -7.7, z: -33 }, { x: -7.7, z: -32.45 },
      ],
      barriers: [
        // 공사장 둘레
        { x: -2.6, z: 7.2 }, { x: 2.6, z: 7.2 }, { x: 0, z: 18.3 },
        { x: -4.2, z: 12.5, rot: true }, { x: 4.2, z: 14.5, rot: true },
        // 길을 반쯤 막은 것
        { x: -12.6, z: 19.2 }, { x: 12.8, z: 5.4 }, { x: 9.2, z: -19.4 },
        { x: -16.5, z: 2.8, rot: true }, { x: 16.4, z: -27.2, rot: true },
        { x: -9.4, z: -22 }, { x: 12.6, z: -39.8 },
      ],
      // ── 잠입 임무(4단계): 탈출 지점과 좀비 배치 ──
      // face = 바라보는 방향(도, 0 = 동쪽(+x), 90 = 남쪽(+z, 화면 아래), -90 = 북쪽, 180 = 서쪽)
      // route = 순찰 지점들(없으면 그 자리에 서서 경계), sweep = 서서 좌우로 둘러본다
      mission: {
        exit: { x: 11, z: -43, radius: 1.5 },
        zombies: [
          // 남쪽(출발 지점 근처)
          { type: 'walker', x: -11, z: 29, face: -90, route: [[-11, 29], [-11, 21]] },
          { type: 'walker', x: -4, z: 25.5, face: 0, sweep: true },
          { type: 'walker', x: 4, z: 24.4, face: 0, route: [[4, 24.4], [16, 24.4]] },
          { type: 'runner', x: 11, z: 35, face: -90 },
          { type: 'walker', x: 20.4, z: 38.2, face: 180, sweep: true },
          // 남쪽 길과 가운데 길 사이
          { type: 'walker', x: -11, z: 15, face: -90, route: [[-11, 15], [-11, 6.5]] },
          { type: 'brute', x: 0, z: 12.5, face: 90 },
          { type: 'walker', x: 1.5, z: 14.4, face: 180 },
          { type: 'walker', x: 11, z: 14, face: 90, sweep: true },
          { type: 'runner', x: 22, z: 25.5, face: 180 },
          // 가운데 길
          { type: 'walker', x: -20, z: 1.2, face: 0, route: [[-20, 1.2], [-3, 1.2]] },
          { type: 'walker', x: 4, z: -1.2, face: 0, route: [[4, -1.2], [19, -1.2]] },
          { type: 'brute', x: -11, z: 0, face: 90 },
          { type: 'walker', x: 11, z: -2.5, face: 0, sweep: true },
          { type: 'brute', x: 23, z: 0.4, face: 180 },
          // 가운데 길과 북쪽 길 사이
          { type: 'walker', x: -20.4, z: -17.5, face: 90, route: [[-20.4, -17.5], [-20.4, -8]] },
          { type: 'walker', x: -11, z: -8, face: -90, route: [[-11, -8], [-11, -18]] },
          { type: 'walker', x: 11, z: -6.5, face: -90, route: [[11, -6.5], [11, -17]] },
          // 북쪽 길
          { type: 'runner', x: -11, z: -25.5, face: 90, sweep: true },
          { type: 'runner', x: -22.5, z: -24.4, face: 0 },
          { type: 'walker', x: -4, z: -24.6, face: 0, route: [[-4, -24.6], [6, -24.6]] },
          { type: 'brute', x: 11, z: -25.5, face: 90 },
          { type: 'walker', x: 16, z: -24.4, face: 0, route: [[16, -24.4], [24, -24.4]] },
          // 탈출 지점 앞
          { type: 'walker', x: 11, z: -32, face: -90, route: [[11, -32], [11, -38.5]] },
          { type: 'walker', x: 8.6, z: -35.5, face: 90, sweep: true },
          { type: 'runner', x: -11, z: -37, face: 90 },
          // 7단계 무리 1: 들키면 한꺼번에 몰려온다
          { type: 'runner', x: -4.6, z: 19.1, face: 93 },
          { type: 'runner', x: -4, z: 18, face: 92 },
          { type: 'walker', x: -2.7, z: 18.2, face: 92 },
          { type: 'walker', x: -2.5, z: 19.6, face: 116 },
          { type: 'walker', x: -3.7, z: 20.1, face: 128 },
          // 7단계 무리 2: 들키면 한꺼번에 몰려온다
          { type: 'runner', x: 6.1, z: -27, face: -58 },
          { type: 'runner', x: 4.7, z: -27.1, face: -98 },
          { type: 'walker', x: 4.4, z: -28.4, face: -90 },
          { type: 'walker', x: 5.6, z: -29.1, face: -92 },
          { type: 'walker', x: 6.6, z: -28.3, face: -86 },
        ],
      },
      // ── 여기부터는 그림만(막지 않는다). 가로등·표지판·나무는 교차로와 마당에 맞춰 자동으로 놓는다 ──
      surfaces: {
        files: {
          asphalt: 'assets/textures/asphalt.jpg', sidewalk: 'assets/textures/sidewalk.jpg', brick: 'assets/textures/brick.jpg',
          plaster: 'assets/textures/plaster.jpg', gravel: 'assets/textures/gravel.jpg', grass: 'assets/textures/grass.jpg',
        },
        tile: { asphalt: 4, sidewalk: 2, brick: 2.4, plaster: 3, gravel: 2.5, grass: 3 },
      },
      sun: { elevation: 38, azimuth: 30, intensity: 2.8, color: 0xfff1de, follow: 26 },
      sky: 0xc9d0d6,
      fog: { near: 26, far: 70 },
      hemi: { sky: 0xd6e0ec, ground: 0x4a4740, intensity: 0.85 },
    },
  },
  limits: {
    debris: 200,
    decals: 150,
    casings: 120,
    particles: 600,
    drawCalls: 150,
    craters: 12,
    grenades: 4, // 동시에 날아가는 수류탄
    zombies: 40, // 동시에 살아 있는 좀비
    stains: 60, // 좀비가 쓰러진 자리의 얼룩
  },
};
