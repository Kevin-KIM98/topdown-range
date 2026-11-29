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
  limits: {
    debris: 200,
    decals: 150,
    casings: 120,
    particles: 600,
    drawCalls: 150,
  },
};
