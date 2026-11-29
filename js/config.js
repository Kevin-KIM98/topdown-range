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
  },
  weapon: {
    name: 'SMG',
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
