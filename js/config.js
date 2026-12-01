// 모든 수치는 여기에 모은다. 엔진을 옮길 때 이 파일만 그대로 가져가면 된다.
// 근거: design/plan.md
//
// 좌표 규칙: 바닥은 x-z 평면, 위쪽이 +y. 사수는 z=0 사격선에서 시작하고
// 표적은 -z 방향(화면 위쪽)으로 5m·10m·15m 선에 놓인다. 길이 단위는 미터, 시간은 초.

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
    fireThreshold: 0.9, // 오른쪽 스틱을 이만큼(0~1) 밀면 사격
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
      // pushScale: 밀리는 정도(덩치는 총알에 밀리지 않는다 → 총알 쪽은 staggers=false로 막고, 폭발에만 조금 밀린다)
      walker: { hp: 60, speed: 1.5, damage: 10, attackInterval: 1.0, radius: 0.35, staggers: true, pushScale: 1 },
      runner: { hp: 40, speed: 3.5, damage: 8, attackInterval: 0.8, radius: 0.30, staggers: true, pushScale: 1 },
      brute: { hp: 250, speed: 1.0, damage: 25, attackInterval: 1.5, radius: 0.55, staggers: false, pushScale: 0.4 },
    },
    attackReach: 0.25, // 몸이 맞닿고 이 거리 이내면 공격
    attackWindup: 0.35, // 때리기 전 뜸(초)
    attackSlack: 0.1, // 뜸이 끝났을 때 이만큼 더 멀어져 있어도 맞는다
    staggerTime: 0.12, // 총알에 맞고 멈칫하는 시간
    bulletPush: 1.5, // 총알에 밀리는 속도(m/s) — 약 0.15m 밀린다
    blastPush: 9, // 폭발 중심에서 밀리는 속도(m/s)
    fallTime: 0.4, // 쓰러지는 시간
    corpseTime: 2.0, // 쓰러진 뒤 사라지기까지
    height: 1.7, // 명중 높이 계산용
    stainSize: 1.1, // 쓰러진 자리에 남는 얼룩 크기(m)
    // 길 찾기: 사격장을 이 크기의 칸으로 나눠 사수까지의 길을 계산한다
    pathCell: 0.25,
    pathMargin: 0.04, // 표적에서 몸 반지름 + 이만큼 떨어진 칸만 지나간다
    pathInterval: 0.2, // 길을 다시 계산하는 간격(초)
  },
  // 3-B: 무기 3종과 부착물. 무기 한 자루의 실제 수치 = common + types[무기] 에 단 부착물의 배율을 곱한 것.
  weapons: {
    order: ['smg', 'rifle', 'shotgun'],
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
    },
    types: {
      // 기관단총: 처음부터 레이저 조준기가 달려 있어 첫 발 퍼짐이 0.02 × 0.5 = 0.01이 된다(1·2단계와 같은 손맛).
      smg: {
        name: '기관단총', magazine: 30, roundsPerMinute: 600, reloadTime: 1.6, range: 12, damage: 10,
        spreadMin: 0.02, spreadMax: 0.09, spreadPerShot: 0.012, spreadRecover: 0.12, spreadRecoverDelay: 0.15,
        attachments: ['laser'],
      },
      rifle: {
        name: '돌격소총', magazine: 25, roundsPerMinute: 420, reloadTime: 2.1, range: 18, damage: 20,
        spreadMin: 0.004, spreadMax: 0.05, spreadPerShot: 0.009, spreadRecover: 0.1, spreadRecoverDelay: 0.2,
        shake: 1.4, flash: 1.25,
        attachments: [],
      },
      // 산탄총: 한 번에 8알, 알마다 ±0.11로 흩어진다. 연사해도 퍼짐은 커지지 않는다.
      shotgun: {
        name: '산탄총', magazine: 6, roundsPerMinute: 75, reloadTime: 0.5, shellReload: true, range: 8, damage: 9, pellets: 8,
        spreadMin: 0.11, spreadMax: 0.11, spreadPerShot: 0, spreadRecover: 0, spreadRecoverDelay: 0,
        hitSpanMin: 0.9, push: 0.5, shake: 3, flash: 2,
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
  waves: {
    list: [
      { walker: 8, runner: 0, brute: 0 },
      { walker: 10, runner: 4, brute: 0 },
      { walker: 12, runner: 6, brute: 1 },
      { walker: 14, runner: 10, brute: 2 },
      { walker: 16, runner: 12, brute: 4 },
    ],
    spawnInterval: 0.6, // 좀비가 나오는 간격(초)
    restTime: 5, // 웨이브 사이 쉬는 시간(초)
    // 표적 너머 벽의 출입구 3곳(좀비가 나오는 자리)
    doors: [{ x: -3.6, z: -17.3 }, { x: 0, z: -17.3 }, { x: 3.6, z: -17.3 }],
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
  // 'range'(사격장)는 위의 arena·targets·canister·waves 그대로다.
  // 다른 맵은 여기 적힌 배치로 그 값들을 바꿔 끼운다(js/sim/maps.js의 configForMap).
  mapId: 'range',
  maps: {
    order: ['range', 'street'],
    // 사격장은 위쪽 멀리에 표적이 있어 흐림을 화면 가장자리에만 살짝 준다.
    range: { name: '사격장', desc: '낮 · 표적 연습', post: { focus: 0.5, sharp: 0.38, fade: 0.16, blur: 5 } },
    // 거리(3-F, 네온 거리를 대신함): 30m × 30m 낮 교차로. 네 모서리 블록, 가운데가 트여 있고 좀비는 거리의 네 끝에서 나온다.
    // 좌표: 가운데가 (0,0), 화면 위쪽이 -z. 세로 차도는 x -4~4, 가로 차도는 z -4~4, 그 바깥 2m가 보도(4~6), 블록은 6~15.
    street: {
      name: '거리',
      desc: '낮 · 교차로',
      destructible: true, // 3-D: 차·방벽이 부서지고 건물 겉이 파인다
      arena: { halfWidth: 15, back: -15, front: 15, wallThickness: 0.4, wallHeight: 2.6, frontWallHeight: 1.2, lines: [] },
      start: { x: 0, z: 0 },
      road: 4, // 차도 반폭(m)
      sidewalk: 2, // 보도 폭(m)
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
      // 좀비가 나오는 자리: 거리의 네 끝. side = 문이 달린 벽
      doors: [
        { x: 0, z: -14.3, side: 'back' },
        { x: 0, z: 14.3, side: 'front' },
        { x: -14.3, z: 0, side: 'left' },
        { x: 14.3, z: 0, side: 'right' },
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
