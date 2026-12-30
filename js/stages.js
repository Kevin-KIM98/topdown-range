// 5단계: 스테이지 맵 자료(design/plan-stage5.md). js/config.js의 maps에 그대로 끼워 넣는다(수치가 많아 파일만 나눴다).
// 좌표: 가운데가 (0,0), 화면 위쪽(북)이 -z, 오른쪽(동)이 +x. 길이는 미터. 출발은 아래쪽(남), 탈출은 위쪽(북).
// 막는 것: buildings(모양 style에 따라 건물·가게·마당·담·울타리·가판대·천막·컨테이너·창고·벤치·놀이 기구), cars, crates, barriers, canisters.
// 그림만: lots(바닥 조각), ground(바닥 종류), lamps·signs·trees, 해·하늘·안개.
// 좀비: face = 보는 쪽(도, 0 = 동, 90 = 남, 180 = 서, -90 = 북), route = 오가는 길, sweep = 서서 좌우로 살핌.

// 순서(config.stages). 6번은 4단계의 거리 맵 그대로다. 아직 안 만든 스테이지는 고르기 화면에 "준비 중"으로 나온다.
export const STAGE_ORDER = ['alley', 'market', 'park', 'school', 'garage', 'street', 'site', 'hospital', 'factory', 'harbor'];

// 아직 만들지 않은 스테이지가 고르기 화면에 "준비 중"으로 나올 때 쓰는 이름·시간대(기획서 2번 표).
export const STAGE_PLAN = {
  alley: ['뒷골목', '낮'], market: ['시장 골목', '낮'], park: ['공원', '흐린 낮'], school: ['학교', '늦은 오후'], garage: ['주차장·정비소', '노을'],
  street: ['주택가 거리', '낮'], site: ['공사장', '안개'], hospital: ['병원 앞', '밤'], factory: ['공장 지대', '밤'], harbor: ['항구 컨테이너 야적장', '새벽'],
};

const TEX = 'assets/textures/';
const files = (...names) => Object.fromEntries(names.map((n) => [n, `${TEX}${n}.jpg`]));
const TILE = { asphalt: 4, sidewalk: 2, brick: 2.4, plaster: 3, gravel: 2.5, grass: 3, concrete: 5, dirt: 5, cobble: 3, pavers: 3, planks: 2.4, container: 2.4 };
const ARENA = (w, d) => ({ halfWidth: w / 2, back: -d / 2, front: d / 2, wallThickness: 0.4, wallHeight: 2.6, frontWallHeight: 1.2, lines: [] });
const CAMERA = { fov: 36, tiltDeg: 40, minHalfWidth: 6.5, minHalfHeight: 9, lead: 2.2 };
const CAR = { length: 4.2, width: 1.8, height: 1.4 };

// 시간대(기획서 2번 표): 해의 높이·색, 하늘, 안개. vision이 있으면 좀비 시야가 바뀐다.
const TIME = {
  day: {
    label: '낮',
    sun: { elevation: 38, azimuth: 30, intensity: 2.8, color: 0xfff1de, follow: 26 },
    sky: 0xc9d0d6, fog: { near: 26, far: 70 },
    hemi: { sky: 0xd6e0ec, ground: 0x4a4740, intensity: 0.85 },
  },
  overcast: {
    label: '흐린 낮',
    sun: { elevation: 58, azimuth: -20, intensity: 1.15, color: 0xe6e9ee, follow: 26 },
    sky: 0xa9b0b6, fog: { near: 26, far: 70 },
    hemi: { sky: 0xcfd6dd, ground: 0x55574f, intensity: 1.35 },
    haze: { near: 6, far: 52 },
  },
};
const time = (id) => { const { label, ...look } = TIME[id]; return { ...look, place: { time: label } }; };

export const STAGE_MAPS = {
  // ── 1. 뒷골목(낮, 30 × 50, 걷는 좀비 8): 좁은 골목과 담. 조작을 익히는 곳 ──
  // 골목이 ㄹ자로 꺾인다: 남쪽 골목(z 18~25) → 가운데 골목(z 1~8) → 북쪽 골목(z -17~-10) → 북동쪽 뒷마당(탈출).
  // 건물 사이의 좁은 샛길(폭 4m) 두 곳이 지름길이다.
  alley: {
    name: '뒷골목',
    desc: '낮 · 좁은 골목과 담',
    destructible: true,
    arena: ARENA(30, 50),
    start: { x: -12, z: 22 },
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    camera: CAMERA,
    ground: { island: 'cobble', curb: false, paint: false },
    buildings: [
      { x: -10, z: 13, w: 10, d: 10, height: 2.8, style: 'shop' },
      { x: 3.5, z: 13, w: 9, d: 10, height: 3.0, style: 'tall' },
      { x: -3, z: -4.5, w: 10, d: 11, height: 3.4, style: 'tall' },
      { x: 10.5, z: -4.5, w: 9, d: 11, height: 3.2, style: 'tall' },
      { x: -5.5, z: -21, w: 19, d: 8, height: 3.6, style: 'tall' },
      // 담(막힘): 골목을 반쯤 막아 몸을 숨길 곳을 만든다
      { x: -7.5, z: 20, w: 0.3, d: 4, height: 1.9, style: 'wall' },
      { x: 4, z: 6.2, w: 0.3, d: 3.6, height: 1.9, style: 'wall' },
      { x: -11.5, z: -1.2, w: 3, d: 0.3, height: 1.9, style: 'wall' },
      { x: -4, z: -15.2, w: 0.3, d: 3.6, height: 1.9, style: 'wall' },
      { x: 7.5, z: -17, w: 7, d: 0.3, height: 1.9, style: 'wall' },
      // 판자 울타리
      { x: 11.5, z: 8.2, w: 4, d: 0.2, height: 1.7, style: 'fence' },
      { x: -11, z: 7, w: 0.2, d: 2, height: 1.7, style: 'fence' },
      // 쓰레기 수거함(작은 철제 상자)
      { x: 2, z: 18.7, w: 2.2, d: 1.2, height: 1.3, style: 'container', color: 0x3f6b4a },
      { x: -8.8, z: -11, w: 1.2, d: 2.2, height: 1.3, style: 'container', color: 0x3d5f7a },
      { x: 14.2, z: -3, w: 1.2, d: 2.2, height: 1.3, style: 'container', color: 0x3f6b4a },
    ],
    lots: [
      { x: -3, z: 13, w: 4, d: 10, style: 'concrete' }, // 가게 사이 샛길
      { x: 4, z: -4.5, w: 4, d: 11, style: 'concrete' },
      { x: 9.5, z: -21, w: 11, d: 8, style: 'dirt' }, // 북동쪽 뒷마당(탈출 지점)
    ],
    car: CAR,
    cars: [{ x: 9.5, z: 4.5, along: 'x', color: 0x5d6b73 }],
    crates: [
      { x: -3, z: 23.9 }, { x: -2.1, z: 23.9 }, { x: -2.6, z: 23.0 },
      { x: 9, z: 23.5 },
      { x: -4.4, z: 10.5 }, { x: -1.6, z: 15.5 },
      { x: -6.5, z: 2.0 }, { x: -6.5, z: 2.9 },
      { x: 13.8, z: 12 }, { x: 13.8, z: 12.9 },
      { x: 2.6, z: -7.5 }, { x: 5.4, z: -2.5 },
      { x: -14.2, z: -8 },
      { x: 1, z: -11.2 }, { x: 1.9, z: -11.2 },
      { x: 10, z: -15.5 },
    ],
    canisters: [{ x: 8.6, z: 17.2 }, { x: -14.3, z: 2.2 }, { x: 14.3, z: -11.5 }],
    barriers: [{ x: 0.5, z: 21.5, rot: true }, { x: -1, z: 4.5 }, { x: 7.5, z: -13.5, rot: true }],
    mission: {
      exit: { x: 8.5, z: -21.5, radius: 1.5 },
      zombies: [
        { type: 'walker', x: 6, z: 22, face: 180, route: [[6, 22], [13, 22]] },
        { type: 'walker', x: -3, z: 13, face: 90, sweep: true },
        { type: 'walker', x: 11.5, z: 16, face: -90, route: [[11.5, 16.5], [11.5, 10]] },
        { type: 'walker', x: -11, z: 4.5, face: 0, route: [[-13, 4.5], [-3, 4.5]] },
        { type: 'walker', x: 12, z: 2.2, face: 180, sweep: true },
        { type: 'walker', x: 4, z: -8, face: 90, route: [[4, -8.5], [4, -0.5]] },
        { type: 'walker', x: -12, z: -6, face: -90, route: [[-12, -3], [-12, -9]] },
        { type: 'walker', x: 0, z: -12.6, face: 0, route: [[-7, -12.6], [5.5, -12.6]] },
      ],
    },
    surfaces: { files: files('cobble', 'concrete', 'dirt', 'brick', 'plaster', 'gravel', 'grass', 'planks', 'container'), tile: TILE },
    lamps: [{ x: -14.5, z: 18.6, arm: '+x' }, { x: 14.5, z: 1.6, arm: '-x' }, { x: -14.5, z: -10.4, arm: '+x' }, { x: 14.5, z: -17.6, arm: '-x' }],
    signs: [],
    trees: [],
    ...time('day'),
  },

  // ── 2. 시장 골목(낮, 34 × 60, 좀비 11 = 걷는 9 + 뛰는 2): 가판대·천막·상자가 많아 숨을 곳이 많다 ──
  // 가운데 시장 길(x -5~5)에 가판대가 늘어서 있고, 양옆 가게 뒤로 좁은 뒷길(폭 5m)이 있다. 가게 사이 샛길로 넘나든다.
  market: {
    name: '시장 골목',
    desc: '낮 · 가판대와 천막',
    destructible: true,
    arena: ARENA(34, 60),
    start: { x: 0, z: 27.5 },
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    camera: CAMERA,
    ground: { island: 'cobble', curb: false, paint: false },
    buildings: [
      // 서쪽 가게 줄(x -12~-5)
      { x: -8.5, z: -20, w: 7, d: 12, height: 3.0, style: 'tall' },
      { x: -8.5, z: -4, w: 7, d: 12, height: 2.6, style: 'shop' },
      { x: -8.5, z: 12, w: 7, d: 12, height: 2.8, style: 'shop' },
      // 동쪽 가게 줄(x 5~12): 샛길이 서쪽과 엇갈린다
      { x: 8.5, z: -15, w: 7, d: 14, height: 3.2, style: 'tall' },
      { x: 8.5, z: 3, w: 7, d: 14, height: 2.6, style: 'shop' },
      { x: 8.5, z: 19, w: 7, d: 10, height: 2.8, style: 'shop' },
      // 시장 길의 가판대(가게 앞에 붙은 것과 길 가운데 것)
      { x: -3.4, z: 21, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: 3.4, z: 16, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: -0.2, z: 11.5, w: 3, d: 2, height: 2.3, style: 'stall' },
      { x: -3.4, z: 5.5, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: 3.4, z: 1, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: 0.2, z: -4.5, w: 3, d: 2, height: 2.3, style: 'stall' },
      { x: -3.4, z: -10, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: 3.4, z: -16.5, w: 2.2, d: 3, height: 2.3, style: 'stall' },
      { x: -0.2, z: -21, w: 3, d: 2, height: 2.3, style: 'stall' },
      // 뒷길의 천막(창고처럼 쓰는 자리)
      { x: -14.8, z: 3, w: 3, d: 3, height: 2.6, style: 'tent' },
      { x: 14.8, z: -6, w: 3, d: 3, height: 2.6, style: 'tent', color: 0xd9e2e6 },
      // 북쪽 끝의 울타리: 시장 길에서 탈출 지점이 바로 보이지 않게
      { x: -8, z: -26.2, w: 8, d: 0.2, height: 1.7, style: 'fence' },
    ],
    lots: [
      { x: 0, z: 0, w: 10, d: 60, style: 'pavers' }, // 시장 길
      { x: -8.5, z: -12, w: 7, d: 4, style: 'pavers' }, { x: -8.5, z: 4, w: 7, d: 4, style: 'pavers' }, // 서쪽 샛길
      { x: 8.5, z: -6, w: 7, d: 4, style: 'pavers' }, { x: 8.5, z: 12, w: 7, d: 4, style: 'pavers' }, // 동쪽 샛길
    ],
    car: CAR,
    cars: [{ x: 14.6, z: 20, along: 'z', color: 0xb9b4a6 }, { x: -14.6, z: -17, along: 'z', color: 0x7a4b3a }],
    crates: [
      { x: -4.3, z: 25.5 }, { x: -4.3, z: 26.4 }, { x: 4.3, z: 24.5 },
      { x: 1.6, z: 18 }, { x: -2.2, z: 14.5 }, { x: -2.2, z: 15.4 },
      { x: 2.4, z: 7.5 }, { x: 1.5, z: 7.5 },
      { x: -1.6, z: 0.5 }, { x: 4.3, z: -7.5 }, { x: 4.3, z: -8.4 },
      { x: -1.2, z: -14 }, { x: -0.3, z: -14 },
      { x: 2.2, z: -24.5 }, { x: 3.1, z: -24.5 },
      { x: -13, z: 12 }, { x: -13, z: 12.9 }, { x: -16.3, z: -8 },
      { x: 13, z: 6 }, { x: 16.3, z: -14 }, { x: 16.3, z: -14.9 },
      { x: -8.5, z: 3 }, { x: 8.5, z: -5 },
    ],
    canisters: [{ x: -4.5, z: 17 }, { x: 4.5, z: -1.5 }, { x: -16.4, z: 20 }, { x: 16.4, z: 0 }],
    barriers: [{ x: 0, z: 23.5 }, { x: -14.5, z: -2, rot: false }, { x: 14.5, z: 11 }, { x: 2.1, z: -10.5, rot: true }],
    mission: {
      exit: { x: -14, z: -27.5, radius: 1.5 },
      zombies: [
        // 시장 길
        { type: 'walker', x: 0.8, z: 14.5, face: 90, sweep: true },
        { type: 'walker', x: -0.5, z: 8, face: -90, route: [[-0.8, 8.5], [-0.8, 2]] },
        { type: 'walker', x: 0, z: -1, face: 90, sweep: true },
        { type: 'walker', x: 0.8, z: -8, face: -90, route: [[0.8, -7.5], [0.8, -18]] },
        { type: 'runner', x: 0, z: -24.5, face: 90 },
        // 서쪽 뒷길
        { type: 'walker', x: -14.5, z: 14, face: -90, route: [[-14.5, 16], [-14.5, 6.5]] },
        { type: 'walker', x: -14.5, z: -9, face: 90, route: [[-14.5, -4.5], [-14.5, -13]] },
        // 동쪽 뒷길
        { type: 'walker', x: 14.5, z: 14, face: 90, sweep: true },
        { type: 'walker', x: 14.5, z: -12, face: 90, route: [[14.5, -10], [14.5, -22]] },
        // 샛길
        { type: 'walker', x: -8.5, z: -12, face: 0, sweep: true },
        { type: 'runner', x: 8.5, z: -6.5, face: 180 },
      ],
    },
    surfaces: { files: files('cobble', 'pavers', 'brick', 'plaster', 'gravel', 'grass', 'planks', 'container'), tile: TILE },
    lamps: [{ x: -4.7, z: 28, arm: '+x' }, { x: 4.7, z: 9.5, arm: '-x' }, { x: -4.7, z: -7, arm: '+x' }, { x: 4.7, z: -23, arm: '-x' }],
    signs: [],
    trees: [],
    ...time('day'),
  },

  // ── 3. 공원(흐린 낮, 44 × 64, 좀비 13 = 걷는 10 + 뛰는 2 + 덩치 1): 탁 트여 멀리서 보인다 ──
  // 잔디밭 위로 산책길이 十자로 나 있고 가운데가 분수 광장이다. 숨을 곳은 산울타리 화단·벤치·정자뿐이다.
  park: {
    name: '공원',
    desc: '흐린 낮 · 탁 트인 잔디밭',
    destructible: true,
    arena: ARENA(44, 64),
    start: { x: 0, z: 29.5 },
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'grass', curb: false, paint: false },
    outer: 'trees',
    buildings: [
      // 산울타리 화단(안에 나무)
      { x: -13, z: 22, w: 10, d: 6, height: 1.2, style: 'yard' },
      { x: 13, z: 22, w: 10, d: 6, height: 1.2, style: 'yard' },
      { x: -15.5, z: 6, w: 5, d: 9, height: 1.2, style: 'yard' },
      { x: 9, z: 9, w: 6, d: 5, height: 1.2, style: 'yard' },
      { x: -8, z: -9, w: 6, d: 5, height: 1.2, style: 'yard' },
      { x: 16, z: -6, w: 5, d: 9, height: 1.2, style: 'yard' },
      { x: -14, z: -24, w: 9, d: 6, height: 1.2, style: 'yard' },
      { x: 4, z: -23, w: 7, d: 4, height: 1.2, style: 'yard' },
      // 가운데 분수(낮은 돌 수조)
      { x: 0, z: 0, w: 3.6, d: 3.6, height: 0.8, style: 'wall', color: 0xa7a49b },
      // 정자
      { x: -9, z: 12.5, w: 4, d: 4, height: 3.0, style: 'tent', color: 0x8c5a3c },
      // 관리 창고
      { x: 17.5, z: -27, w: 6, d: 5, height: 2.8, style: 'shop' },
      // 놀이터(동쪽): 놀이 기구
      { x: 13, z: -17, w: 3, d: 2.2, height: 2.2, style: 'play' },
      { x: 17.5, z: -14.5, w: 1.6, d: 3.2, height: 1.8, style: 'play', color: 0x3d7fc4 },
      // 벤치
      { x: -3.4, z: 16, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: 3.4, z: 9, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: -6, z: 3.4, w: 1.8, d: 0.6, height: 0.9, style: 'bench' },
      { x: 7, z: -3.4, w: 1.8, d: 0.6, height: 0.9, style: 'bench' },
      { x: -3.4, z: -12, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: 3.4, z: -18, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: -17, z: -3.4, w: 1.8, d: 0.6, height: 0.9, style: 'bench' },
      { x: 12, z: 3.4, w: 1.8, d: 0.6, height: 0.9, style: 'bench' },
    ],
    lots: [
      { x: 0, z: 0, w: 5, d: 64, style: 'pavers' }, // 남북 산책길
      { x: 0, z: 0, w: 44, d: 5, style: 'pavers' }, // 동서 산책길
      { x: 0, z: 0, w: 12, d: 12, style: 'pavers', round: 3, lift: 0.002 }, // 분수 광장
      { x: 15, z: -16, w: 11, d: 9, style: 'dirt', round: 1.5 }, // 놀이터 흙바닥
      { x: -9, z: 12.5, w: 7, d: 7, style: 'dirt', round: 2 }, // 정자 둘레
    ],
    car: CAR,
    cars: [],
    crates: [
      { x: -2, z: 26.5 }, { x: 2.9, z: 24 }, { x: 13.8, z: -28.5 }, { x: 13.8, z: -27.6 },
      { x: -20.5, z: 14 }, { x: 20.5, z: 1 }, { x: 8, z: -12 }, { x: -11, z: -16 }, { x: -3.2, z: -27 },
    ],
    canisters: [{ x: 13.9, z: -25.2 }, { x: -20.8, z: -10 }],
    barriers: [{ x: 0, z: 20, rot: false }, { x: -10.5, z: -4, rot: true }, { x: 6, z: -8, rot: false }, { x: -6, z: -19, rot: true }],
    mission: {
      exit: { x: -19, z: -29.5, radius: 1.5 },
      zombies: [
        // 남쪽 잔디밭
        { type: 'walker', x: -6, z: 19, face: 0, route: [[-6.5, 18], [6.5, 18]] },
        { type: 'walker', x: -19, z: 14, face: 90, sweep: true },
        { type: 'walker', x: 18, z: 14.5, face: 180, route: [[19, 14.5], [8, 14.5]] },
        // 가운데 광장
        { type: 'walker', x: 3.5, z: 3.5, face: 90, sweep: true },
        { type: 'brute', x: -4, z: -3.5, face: 180 },
        { type: 'walker', x: 12, z: 0, face: 180, route: [[19, 0], [8, 0]] },
        { type: 'walker', x: -11, z: 0, face: 180, route: [[-8, 0], [-20, 0]] },
        // 북쪽
        { type: 'walker', x: 0, z: -12, face: -90, route: [[0, -9], [0, -20]] },
        { type: 'runner', x: 10, z: -22, face: 180 },
        { type: 'walker', x: 15, z: -11.5, face: 90, sweep: true },
        { type: 'walker', x: -14, z: -15, face: 0, route: [[-19, -15], [-5, -15]] },
        { type: 'runner', x: -6, z: -28, face: 0 },
        { type: 'walker', x: -20.3, z: -22, face: 90, sweep: true },
      ],
    },
    surfaces: { files: files('grass', 'pavers', 'dirt', 'brick', 'plaster', 'gravel', 'planks'), tile: TILE },
    lamps: [{ x: -3, z: 24, arm: '+x' }, { x: 3, z: -24, arm: '-x' }, { x: -16, z: -3, arm: '+z' }, { x: 16, z: 3, arm: '-z' }, { x: 7, z: 7, arm: '-x' }, { x: -7, z: -7, arm: '+x' }],
    signs: [],
    ...time('overcast'),
  },
};
