// 모든 수치는 여기에 모은다. 엔진을 옮길 때 이 파일만 그대로 가져가면 된다.
// 근거: design/plan.md

export const CONFIG = {
  sim: {
    step: 1 / 60, // 고정 타임스텝(초)
  },
  player: {
    moveSpeed: 4.0, // m/s
    radius: 0.35,
  },
  weapon: {
    name: 'SMG',
    magazine: 30,
    roundsPerMinute: 600,
    reloadTime: 1.6, // 초
    range: 12, // 유효 사거리(m)
    damage: 10,
    spreadMin: 0.01, // 라디안
    spreadMax: 0.09,
    spreadPerShot: 0.012,
    spreadRecover: 0.12, // 초당 회복량
  },
  tracer: {
    travelTime: 0.06,
    fadeTime: 0.1,
  },
  targets: {
    crateHp: 60,
    crateRespawn: 5,
    boardHp: 30,
    boardRecover: 3,
  },
  limits: {
    debris: 200,
    decals: 150,
    casings: 120,
    particles: 600,
    drawCalls: 150,
  },
};
