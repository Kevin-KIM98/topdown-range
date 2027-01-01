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
Object.assign(TIME, {
  afternoon: {
    label: '늦은 오후',
    sun: { elevation: 24, azimuth: 78, intensity: 2.7, color: 0xffdcae, follow: 26 },
    sky: 0xd8cbb2, fog: { near: 26, far: 70 },
    hemi: { sky: 0xe6d8c2, ground: 0x4c463e, intensity: 0.8 },
  },
  sunset: {
    label: '노을',
    sun: { elevation: 18, azimuth: -72, intensity: 2.9, color: 0xffa868, follow: 26 },
    sky: 0xe0a98c, fog: { near: 26, far: 70 },
    hemi: { sky: 0xf0c4ae, ground: 0x5a4a48, intensity: 1.25 },
    haze: { near: 8, far: 60 },
  },
  // 안개: 멀리가 뿌옇게 가려지고, 좀비도 멀리 못 본다(시야 9m → 7m)
  fog: {
    label: '안개',
    sun: { elevation: 50, azimuth: 20, intensity: 0.85, color: 0xdfe4e6, follow: 26 },
    sky: 0xb4b9ba, fog: { near: 10, far: 30 },
    hemi: { sky: 0xd3d9db, ground: 0x5a5c58, intensity: 1.45 },
    haze: { near: -2, far: 22 },
    vision: { range: 7 },
  },
  // 밤: 어둡고 푸르스름하다. 가로등 아래만 밝고(바닥에 그린 불빛), 좀비는 가까이 가야 본다(시야 9m → 7m)
  night: {
    label: '밤',
    sun: { elevation: 52, azimuth: -28, intensity: 0.42, color: 0x93a8d8, follow: 26 }, // 달빛
    sky: 0x0b101c, fog: { near: 12, far: 44 },
    hemi: { sky: 0x4a5c84, ground: 0x161a22, intensity: 0.95 },
    haze: { near: 4, far: 44 },
    night: { lamp: 0xffc27a, glow: 0.5, pool: 5.5, torch: 0xcfd8ff, torchPower: 9, torchRange: 10 },
    vision: { range: 7 },
  },
  dawn: {
    label: '새벽',
    sun: { elevation: 11, azimuth: 96, intensity: 2.1, color: 0xffb48c, follow: 26 },
    sky: 0x8fa3c4, fog: { near: 26, far: 70 },
    hemi: { sky: 0x8ea4d2, ground: 0x343a48, intensity: 0.85 },
    haze: { near: 6, far: 56 },
  },
});

// 컨테이너 한 줄(항구): z = 줄 가운데, gaps = 지나가는 틈의 가운데 x들(틈 폭 4m). 6m·12m짜리를 섞어 맵 폭(±27m)을 채운다.
// tall = 2단으로 쌓인 칸 번호들(그 줄 안에서 왼쪽부터 0, 1, 2…).
function containerRow(z, gaps, seed, tall = []) {
  const out = [];
  const W = 27;
  let x = -W, n = 0;
  for (const [a, b] of [...gaps.map((g) => [g - 2, g + 2]), [W, W]]) {
    while (a - x >= 6 - 1e-6) {
      const len = a - x >= 12 && (seed + n) % 3 !== 0 ? 12 : 6;
      out.push({ x: x + len / 2, z, w: len - 0.2, d: 2.6, height: tall.includes(n) ? 5.2 : 2.6, style: 'container' });
      x += len; n += 1;
    }
    x = b;
  }
  return out;
}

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
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    // 카메라가 남쪽에서 북쪽을 보므로 북쪽 벽은 가려진다: 문은 남쪽 벽, 사다리는 동·서·남쪽 벽에 둔다.
    roof: { x: -10, z: 13, door: ['s', 0], ladder: ['e', 2] }, // 고침 9-1: 출발 자리 옆 가게(문까지 4m)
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
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 2.5, z: 1.5, face: -73 },
        { type: 'walker', x: 3.5, z: 2.5, face: -33 },
        { type: 'walker', x: 2.5, z: 3.5, face: -77 },
        { type: 'walker', x: 1.5, z: 2.5, face: -44 },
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
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 8.5, z: 19, door: ['s', 1], ladder: ['w', 0] }, // 고침 9-1: 입구 오른쪽 가게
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
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -10, z: 20.5, face: -164 },
        { type: 'runner', x: -11.1, z: 21.1, face: -128 },
        { type: 'walker', x: -12.1, z: 20.2, face: -157 },
        { type: 'walker', x: -11.6, z: 19, face: -150 },
        { type: 'walker', x: -10.2, z: 19.1, face: -132 },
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
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 13.5, z: 28.75, door: ['w', 0], ladder: ['e', 0] }, // 고침 9-1: 출발 자리 옆에 새로 지은 관리소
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
      // 관리소(고침 9-1: 저격 건물. 출발 자리 동쪽, 화단 아래)
      { x: 13.5, z: 28.75, w: 6, d: 4.5, height: 3.0, style: 'shop' },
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
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -6.2, z: 10.2, face: 68 },
        { type: 'walker', x: -6.2, z: 8.8, face: 72 },
        { type: 'walker', x: -4.8, z: 8.8, face: 64 },
        { type: 'walker', x: -4.8, z: 10.2, face: 65 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -18.2, z: -19.1, face: 60 },
        { type: 'walker', x: -16.6, z: -18.8, face: 51 },
        { type: 'walker', x: -17.7, z: -17.6, face: 82 },
      ],
    },
    surfaces: { files: files('grass', 'pavers', 'dirt', 'brick', 'plaster', 'gravel', 'planks'), tile: TILE },
    lamps: [{ x: -3, z: 24, arm: '+x' }, { x: 3, z: -24, arm: '-x' }, { x: -16, z: -3, arm: '+z' }, { x: 16, z: 3, arm: '-z' }, { x: 7, z: 7, arm: '-x' }, { x: -7, z: -7, arm: '+x' }],
    signs: [],
    ...time('overcast'),
  },
  // ── 4. 학교(늦은 오후, 48 × 70, 좀비 16 = 걷는 11 + 뛰는 3 + 덩치 2): 넓은 운동장(숨을 곳 없음)과 교사 사이 통로 ──
  // 남쪽 교문 → 운동장(x -22~6, z 4~28) → 본관(z -12~-2) → 안뜰 → 뒤 건물(z -30~-20) → 북서쪽 뒷문(탈출).
  // 길은 셋: 서쪽 담 옆 통로(폭 4m), 안뜰을 가로지르는 길, 동쪽 주차 통로(x 8~14).
  school: {
    name: '학교',
    desc: '늦은 오후 · 넓은 운동장',
    destructible: true,
    arena: ARENA(48, 70),
    start: { x: -3, z: 32.5 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 17, z: 18, door: ['s', -5], ladder: ['w', -4] }, // 고침 9-1: 체육관
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'sidewalk', curb: false, paint: false },
    buildings: [
      { x: -6, z: -7, w: 28, d: 10, height: 3.8, style: 'tall' }, // 본관
      { x: -6, z: -25, w: 28, d: 10, height: 3.6, style: 'tall' }, // 뒤 건물
      { x: 19, z: -18, w: 10, d: 24, height: 3.4, style: 'tall' }, // 동쪽 별관
      { x: 17, z: 18, w: 14, d: 20, height: 4.2, style: 'warehouse', color: 0xb9ab95, face: '-x' }, // 체육관
      { x: 21, z: 1, w: 6, d: 4, height: 2.6, style: 'shop' }, // 창고
      // 교문 담(가운데가 교문)
      { x: -14, z: 29.5, w: 16, d: 0.3, height: 1.9, style: 'wall' },
      { x: 10, z: 29.5, w: 20, d: 0.3, height: 1.9, style: 'wall' },
      // 운동장 북쪽 담(본관 앞 길과 나눈다)
      { x: -17, z: 2, w: 10, d: 0.3, height: 1.2, style: 'wall' },
      { x: -1, z: 2, w: 10, d: 0.3, height: 1.2, style: 'wall' },
      // 구령대와 축구 골대
      { x: -8, z: 5, w: 5, d: 1.6, height: 1.0, style: 'wall', color: 0xb3ada2 },
      { x: -20.5, z: 16, w: 1.2, d: 4, height: 2.2, style: 'play', color: 0xe6e6e6 },
      { x: 4.5, z: 16, w: 1.2, d: 4, height: 2.2, style: 'play', color: 0xe6e6e6 },
      // 운동장 옆 벤치, 자전거 보관대 울타리
      { x: 7, z: 12, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: 7, z: 23, w: 0.6, d: 1.8, height: 0.9, style: 'bench' },
      { x: 11, z: -1, w: 0.2, d: 5, height: 1.4, style: 'fence' },
      // 안뜰 화단
      { x: -12, z: -16, w: 6, d: 3, height: 1.2, style: 'yard' },
      { x: 0, z: -16, w: 6, d: 3, height: 1.2, style: 'yard' },
      { x: -6, z: -12.9, w: 1.8, d: 0.6, height: 0.9, style: 'bench' },
    ],
    lots: [
      { x: -8, z: 16, w: 28, d: 24, style: 'dirt', round: 1.2 }, // 운동장
      { x: -6, z: -16, w: 28, d: 8, style: 'concrete' }, // 안뜰
      { x: 11, z: -18, w: 6, d: 24, style: 'parking', bays: false }, // 동쪽 주차 통로
      { x: 0, z: -32.5, w: 48, d: 5, style: 'concrete' }, // 뒷길
    ],
    car: CAR,
    cars: [{ x: 11, z: -26, along: 'z', color: 0x6b7b8c }, { x: 22.6, z: 31.5, along: 'z', color: 0xd9c25a }],
    crates: [
      { x: -1.5, z: 27.5 }, { x: -1.5, z: 26.6 }, { x: -21, z: 5.5 }, { x: -12.5, z: 26.5 },
      { x: 8.5, z: 4.5 }, { x: 8.5, z: 5.4 }, { x: 16.5, z: 3.2 }, { x: 16.5, z: 2.3 },
      { x: -13, z: -1.3 }, { x: 5.5, z: -1.3 },
      { x: -18.5, z: -13.2 }, { x: 5, z: -13.5 }, { x: 5.9, z: -13.5 },
      { x: -23.4, z: -14 }, { x: -20.6, z: -27 },
      { x: 12.8, z: -16 }, { x: 12.8, z: -16.9 },
      { x: 6, z: -31 }, { x: -6, z: -31 },
    ],
    canisters: [{ x: 17.4, z: 0.4 }, { x: 9.4, z: 8.6 }, { x: 13.4, z: -29 }, { x: -19.4, z: -31 }],
    barriers: [{ x: -9, z: 27 }, { x: -9, z: 1.2 }, { x: 11, z: -8.5 }, { x: -22, z: -0.5 }, { x: 16, z: -32.5, rot: true }],
    mission: {
      exit: { x: -21.5, z: -32.5, radius: 1.5 },
      zombies: [
        // 운동장(탁 트여 있다)
        { type: 'walker', x: -16, z: 24, face: 0, route: [[-16, 24], [0, 24]] },
        { type: 'walker', x: 2, z: 10, face: 90, route: [[2, 10], [2, 22]] },
        { type: 'walker', x: -18, z: 9, face: 0, route: [[-18, 9], [-4, 9]] },
        { type: 'runner', x: -8, z: 16, face: 90 },
        { type: 'brute', x: 4, z: 5.8, face: 180 },
        // 체육관 옆 통로
        { type: 'walker', x: 8, z: 26, face: -90, route: [[8.4, 26], [8.4, 10.5]] },
        // 본관 앞 길
        { type: 'walker', x: -19, z: 0, face: 0, route: [[-19, 0], [-10.5, 0]] },
        { type: 'walker', x: 2, z: 0, face: 180, sweep: true },
        // 창고 둘레
        { type: 'runner', x: 13.5, z: 3.6, face: 180 },
        { type: 'walker', x: 12.5, z: -4.3, face: 0, route: [[12.5, -4.3], [22, -4.3]] },
        // 동쪽 주차 통로
        { type: 'brute', x: 11, z: -12, face: 90 },
        { type: 'walker', x: 9.2, z: -28, face: 90, route: [[9.2, -28], [9.2, -14.5]] },
        // 안뜰
        { type: 'walker', x: -17, z: -18.8, face: 0, route: [[-17, -18.8], [3.5, -18.8]] },
        { type: 'runner', x: 6.5, z: -16.5, face: 180 },
        // 서쪽 통로, 뒷길
        { type: 'walker', x: -22, z: -4, face: -90, route: [[-22, -4], [-22, -24]] },
        { type: 'walker', x: 13, z: -33.8, face: 180, route: [[13, -33.8], [-12, -33.8]] },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -14.8, z: 16.7, face: -44 },
        { type: 'walker', x: -16.2, z: 16.7, face: -24 },
        { type: 'walker', x: -16.2, z: 15.3, face: -16 },
        { type: 'walker', x: -14.8, z: 15.3, face: -19 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -21.9, z: 8, face: 157 },
        { type: 'walker', x: -23, z: 7.1, face: 166 },
        { type: 'walker', x: -22.1, z: 6, face: 132 },
        { type: 'walker', x: -21, z: 6.9, face: 127 },
      ],
    },
    surfaces: { files: files('sidewalk', 'dirt', 'concrete', 'asphalt', 'brick', 'plaster', 'gravel', 'grass', 'planks', 'container'), tile: TILE },
    lamps: [{ x: -5.6, z: 28.6, arm: '+z' }, { x: 6.6, z: 3.2, arm: '-x' }, { x: -20.4, z: -15.5, arm: '+x' }, { x: 13.6, z: -5, arm: '-x' }, { x: 9, z: -30.6, arm: '-z' }],
    signs: [],
    ...time('afternoon'),
  },

  // ── 5. 주차장·정비소(노을, 50 × 70, 좀비 18 = 걷는 12 + 뛰는 4 + 덩치 2): 차 사이로 숨지만 터지면 연쇄 폭발 ──
  // 남쪽 넓은 주차장(차 네 줄) → 울타리(z -8) → 정비소 마당 → 정비소와 사무실 사이 통로 → 북동쪽 뒷문(탈출).
  garage: {
    name: '주차장·정비소',
    desc: '노을 · 줄지어 선 차',
    destructible: true,
    arena: ARENA(50, 70),
    start: { x: -22, z: 32.5 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: -11.5, z: 31, door: ['w', -1.5], ladder: ['e', 1] }, // 고침 9-1: 관리동(요금소를 키웠다)
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'concrete', curb: false, paint: false },
    buildings: [
      { x: -13, z: -21, w: 20, d: 18, height: 4.4, style: 'warehouse', color: 0x9aa7ae, face: '+z' }, // 정비소
      { x: 8, z: -18, w: 10, d: 12, height: 2.8, style: 'shop' }, // 사무실
      { x: 20.5, z: -19, w: 2.6, d: 6, height: 2.6, style: 'container', color: 0x2f6f9f },
      { x: 20.5, z: -26, w: 2.6, d: 6, height: 2.6, style: 'container', color: 0xb5482f },
      { x: -11.5, z: 31, w: 6, d: 5, height: 3.0, style: 'shop' }, // 요금소·관리동(고침 9-1: 저격 건물로 키웠다. 2.4 × 2.4 → 6 × 5m)
      // 주차장과 정비소 마당 사이 울타리(틈 두 곳)
      { x: -15, z: -8, w: 16, d: 0.2, height: 1.7, style: 'fence' },
      { x: 12, z: -8, w: 18, d: 0.2, height: 1.7, style: 'fence' },
      // 폐타이어·부품 더미
      { x: -1.2, z: -14, w: 1.6, d: 3, height: 1.2, style: 'pile', color: 0x3a3c40 },
      { x: 15, z: -11, w: 3, d: 1.6, height: 1.2, style: 'pile' },
      { x: -22.6, z: -10.5, w: 1.6, d: 3, height: 1.5, style: 'pile' },
    ],
    lots: [
      { x: 0, z: 12, w: 46, d: 38, style: 'parking', bays: false }, // 주차장
      { x: 0, z: -21, w: 6, d: 18, style: 'asphalt' }, // 정비소와 사무실 사이 통로
    ],
    // 주차 칸 줄 네 개(칸 너비 2.9m, 길이 4.6m)
    bays: [
      { z: 24, x0: -21.75, x1: 21.75, pitch: 2.9, depth: 4.6 },
      { z: 14.2, x0: -21.75, x1: 21.75, pitch: 2.9, depth: 4.6 },
      { z: 9.6, x0: -21.75, x1: 21.75, pitch: 2.9, depth: 4.6 },
      { z: -1, x0: -21.75, x1: 21.75, pitch: 2.9, depth: 4.6 },
    ],
    car: CAR,
    cars: [
      // 줄 A(z 24)
      { x: -17.4, z: 24, along: 'z', color: 0x8c2c27 }, { x: -14.5, z: 24, along: 'z', color: 0xc9cbc8 }, { x: -5.8, z: 24, along: 'z', color: 0x3c5674 },
      { x: 2.9, z: 24, along: 'z', color: 0x5d6b73 }, { x: 5.8, z: 24, along: 'z', color: 0x2b2d31 }, { x: 14.5, z: 24, along: 'z', color: 0xb9b4a6 }, { x: 20.3, z: 24, along: 'z', color: 0x7a4b3a },
      // 줄 B(z 14.2)·C(z 9.6): 등을 맞대고 선 두 줄
      { x: -20.3, z: 14.2, along: 'z', color: 0x3c5674 }, { x: -11.6, z: 14.2, along: 'z', color: 0xd9c25a }, { x: -8.7, z: 14.2, along: 'z', color: 0x8c2c27 },
      { x: 0, z: 14.2, along: 'z', color: 0xc9cbc8 }, { x: 8.7, z: 14.2, along: 'z', color: 0x2b2d31 }, { x: 17.4, z: 14.2, along: 'z', color: 0x5d6b73 },
      { x: -17.4, z: 9.6, along: 'z', color: 0xb9b4a6 }, { x: -5.8, z: 9.6, along: 'z', color: 0x7a4b3a }, { x: 2.9, z: 9.6, along: 'z', color: 0x3f6b4a },
      { x: 11.6, z: 9.6, along: 'z', color: 0x8c2c27 }, { x: 14.5, z: 9.6, along: 'z', color: 0xc9cbc8 },
      // 줄 D(z -1)
      { x: -14.5, z: -1, along: 'z', color: 0x2b2d31 }, { x: -2.9, z: -1, along: 'z', color: 0x3c5674 }, { x: 5.8, z: -1, along: 'z', color: 0xd9c25a }, { x: 17.4, z: -1, along: 'z', color: 0x5d6b73 },
      // 정비소 마당의 고장 난 차
      { x: -8, z: -10.3, along: 'x', color: 0x6b6258 },
    ],
    crates: [
      { x: -7.4, z: 29.8 }, { x: -24, z: 20 }, { x: 24, z: 28 }, { x: 24, z: 27.1 },
      { x: -2.9, z: 9.6 }, { x: 8.7, z: 9.6 }, { x: -11.6, z: -1 }, { x: 11.6, z: -1 },
      { x: 1.8, z: -12.3 }, { x: -2.2, z: -28.5 }, { x: 2.2, z: -24 },
      { x: 14.5, z: -22 }, { x: 14.5, z: -22.9 }, { x: 23.6, z: -12 }, { x: -6, z: -32.5 }, { x: 10, z: -31 },
    ],
    canisters: [
      { x: -18, z: -11.2 }, { x: -17.4, z: -11.2 }, { x: -18, z: -10.6 }, // 정비소 앞 가스통 더미
      { x: 2.6, z: -11.5 }, { x: 13.6, z: -18 }, { x: 24.3, z: 5 }, { x: -24.3, z: 5 },
    ],
    barriers: [{ x: -16, z: 31.5 }, { x: 0, z: 19 }, { x: -2, z: -6.5 }, { x: 22.5, z: -7, rot: true }, { x: 15.5, z: -31, rot: true }, { x: -1.5, z: -20 }],
    mission: {
      exit: { x: 22, z: -32.5, radius: 1.5 },
      zombies: [
        // 남쪽 들머리와 줄 A 둘레
        { type: 'walker', x: -6, z: 29, face: 0, route: [[-6, 29], [14, 29]] },
        { type: 'walker', x: 21.5, z: 30.5, face: 180, sweep: true },
        // A–B 사이 찻길(z 19)
        { type: 'walker', x: -19, z: 19, face: 0, route: [[-19, 19.3], [-4, 19.3]] },
        { type: 'walker', x: 18, z: 19, face: 180, route: [[18, 19.3], [4, 19.3]] },
        { type: 'runner', x: 11.6, z: 24, face: -90 },
        // C–D 사이 찻길(z 4.3)
        { type: 'walker', x: -20, z: 4.3, face: 0, route: [[-20, 4.3], [-6, 4.3]] },
        { type: 'walker', x: 6, z: 4.3, face: 0, route: [[6, 4.3], [20, 4.3]] },
        { type: 'brute', x: 0, z: 4.5, face: 90 },
        { type: 'runner', x: -11.6, z: 9.6, face: 90 },
        // 차 사이
        { type: 'walker', x: 5.8, z: 14.2, face: -90, sweep: true },
        { type: 'walker', x: 8.7, z: -1, face: 90, sweep: true },
        // 울타리 앞 길(z -5.5)
        { type: 'walker', x: -18, z: -5.5, face: 0, route: [[-18, -5.5], [14, -5.5]] },
        // 정비소 마당
        { type: 'walker', x: 8, z: -10.2, face: 180, route: [[8, -10.2], [-2, -10.2]] },
        { type: 'brute', x: -13, z: -10.4, face: 90 },
        { type: 'runner', x: 18, z: -14, face: 180 },
        // 통로와 뒷길
        { type: 'walker', x: 0.8, z: -16, face: -90, route: [[0.8, -16.5], [0.8, -28]] },
        { type: 'walker', x: 16, z: -27, face: 90, route: [[15.8, -28], [15.8, -14]] },
        { type: 'runner', x: 4, z: -32.5, face: 0 },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -4.1, z: 14.5, face: -133 },
        { type: 'runner', x: -2.8, z: 14.6, face: -115 },
        { type: 'walker', x: -2.4, z: 15.9, face: -138 },
        { type: 'walker', x: -3.6, z: 16.6, face: -108 },
        { type: 'walker', x: -4.6, z: 15.8, face: -118 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 18.8, z: -6.2, face: -109 },
        { type: 'walker', x: 20.2, z: -6.2, face: -149 },
        { type: 'walker', x: 20.2, z: -4.8, face: -153 },
        { type: 'walker', x: 18.8, z: -4.8, face: -122 },
      ],
    },
    surfaces: { files: files('concrete', 'asphalt', 'brick', 'plaster', 'gravel', 'grass', 'planks', 'container'), tile: TILE },
    lamps: [{ x: -23, z: 19, arm: '+x' }, { x: 23, z: 19, arm: '-x' }, { x: -23, z: 4.3, arm: '+x' }, { x: 23, z: 4.3, arm: '-x' }, { x: -2.6, z: -11.6, arm: '+z' }, { x: 13.6, z: -30.4, arm: '-z' }],
    signs: [],
    trees: [],
    ...time('sunset'),
  },

  // ── 7. 공사장(안개, 50 × 80, 좀비 22 = 걷는 13 + 뛰는 4 + 덩치 5): 방벽·자재 더미·빈 터. 서로 멀리 못 본다 ──
  // 남쪽 들머리(현장 사무실) → 자재 야적장 → 가운데 터 파기 자리(흙더미·굴착기) → 짓다 만 건물(기둥 숲) → 북쪽 뒷문(탈출).
  site: {
    name: '공사장',
    desc: '안개 · 자재 더미와 기둥',
    destructible: true,
    arena: ARENA(50, 80),
    start: { x: 20, z: 37 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 12, z: 26.6, door: ['e', 0], ladder: ['w', 0] }, // 고침 9-1: 출발 자리 옆 2단 컨테이너(높이 5.2m)
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'site', curb: false, paint: false },
    outer: 'none',
    buildings: [
      // 현장 사무실(컨테이너 둘, 하나는 2단)
      { x: 12, z: 30, w: 6, d: 2.6, height: 2.6, style: 'container', color: 0xd3d5d6 },
      { x: 12, z: 26.6, w: 6, d: 2.6, height: 5.2, style: 'container', color: 0x2f6f9f },
      { x: -20, z: 33, w: 6, d: 2.6, height: 2.6, style: 'container', color: 0xc9a23a },
      // 가림막 울타리(z 20): 들머리와 야적장을 나눈다
      { x: -13, z: 20, w: 20, d: 0.2, height: 1.9, style: 'fence' },
      { x: 13, z: 20, w: 16, d: 0.2, height: 1.9, style: 'fence' },
      // 자재 더미(야적장, z 4~18)
      { x: -18, z: 15, w: 4, d: 1.6, height: 1.2, style: 'pile' },
      { x: -18, z: 11.5, w: 4, d: 1.6, height: 0.9, style: 'pile' },
      { x: -9, z: 13, w: 1.6, d: 4, height: 1.5, style: 'pile' },
      { x: 2, z: 15.5, w: 4, d: 1.6, height: 1.2, style: 'pile' },
      { x: 9, z: 11, w: 1.6, d: 4, height: 1.2, style: 'pile' },
      { x: 17, z: 14, w: 4, d: 1.6, height: 1.5, style: 'pile' },
      { x: -3, z: 7, w: 4, d: 1.6, height: 0.9, style: 'pile' },
      { x: 19, z: 7, w: 1.6, d: 4, height: 1.2, style: 'pile' },
      // 가운데 터 파기 자리(z -8~2): 흙더미와 장비
      { x: -15, z: -3, w: 5, d: 5, height: 2.2, style: 'mound' },
      { x: -5, z: -5.5, w: 4, d: 4, height: 1.8, style: 'mound' },
      { x: 12, z: -2, w: 5, d: 5, height: 2.4, style: 'mound' },
      { x: 21, z: -6, w: 3.5, d: 3.5, height: 1.6, style: 'mound' },
      { x: 3.5, z: -1.5, w: 5, d: 2.6, height: 2.4, style: 'machine' },
      { x: -21.5, z: 4, w: 2.6, d: 5, height: 2.4, style: 'machine', color: 0xc6772a },
      // 짓다 만 건물(x -18~6, z -32~-14): 콘크리트 기둥이 5m 간격으로 서 있다
      ...[-18, -12, -6, 0, 6].flatMap((x) => [-32, -26, -20, -14].map((z) => ({ x, z, w: 0.7, d: 0.7, height: 3.2, style: 'wall', color: 0x9b9a95 }))),
      // 건물 옆 벽 일부(먼저 올린 벽)
      { x: -6, z: -32.6, w: 12, d: 0.3, height: 2.4, style: 'wall', color: 0x9b9a95 },
      { x: 6.5, z: -23, w: 0.3, d: 6, height: 2.4, style: 'wall', color: 0x9b9a95 },
      { x: -18.5, z: -17, w: 0.3, d: 6, height: 2.4, style: 'wall', color: 0x9b9a95 },
      // 동쪽 자재 창고와 컨테이너
      { x: 18, z: -22, w: 8, d: 6, height: 3.2, style: 'warehouse', color: 0x8d979c, face: '-x' },
      { x: 14, z: -32, w: 6, d: 2.6, height: 2.6, style: 'container', color: 0xb5482f },
    ],
    lots: [
      { x: -6, z: -23, w: 26, d: 20, style: 'concrete' }, // 짓다 만 건물의 바닥판
      { x: 2, z: -3, w: 40, d: 12, style: 'dirt', round: 3 }, // 터 파기 자리
      { x: 12, z: 30, w: 22, d: 14, style: 'gravel' }, // 현장 사무실 앞
    ],
    car: CAR,
    cars: [{ x: 3, z: 32, along: 'x', color: 0xd9c25a }, { x: 22, z: -13, along: 'z', color: 0x5d6b73 }],
    crates: [
      { x: 16.5, z: 33 }, { x: 16.5, z: 33.9 }, { x: -5, z: 22.5 }, { x: 4.4, z: 18.5 },
      { x: -13, z: 8 }, { x: -13, z: 8.9 }, { x: 13.5, z: 17 }, { x: -22.5, z: 12 },
      { x: -9, z: 0 }, { x: 5.5, z: -7.5 }, { x: 17, z: 1.5 },
      { x: -15, z: -23 }, { x: -10.6, z: -27.5 }, { x: -3, z: -18.7 }, { x: 3, z: -23 }, { x: 3, z: -23.9 },
      { x: 12.5, z: -17.5 }, { x: 10, z: -29 }, { x: -22.5, z: -27 },
    ],
    canisters: [{ x: 8.4, z: 28.4 }, { x: 13.4, z: -19.4 }, { x: 13.4, z: -20 }, { x: -21.5, z: -9.5 }, { x: 5, z: 11 }],
    barriers: [
      { x: -2, z: 20 }, { x: 0, z: 20 }, { x: 2, z: 20 }, // 가림막의 틈을 반쯤 막은 방벽
      { x: 22, z: 23, rot: true }, { x: -8, z: 23.5 }, { x: -12, z: 4 }, { x: 6, z: 4.5 }, { x: 15, z: 5.5, rot: true },
      { x: -10, z: -11 }, { x: 0, z: -11 }, { x: 10, z: -11.5 }, { x: 9, z: -26, rot: true }, { x: -21.5, z: -20, rot: true }, { x: 20, z: -35 },
    ],
    mission: {
      exit: { x: -21, z: -37, radius: 1.5 },
      zombies: [
        // 들머리
        { type: 'walker', x: 6, z: 27, face: 180, route: [[6, 26.5], [-12, 26.5]] },
        { type: 'walker', x: -16, z: 29.5, face: 0, sweep: true },
        { type: 'brute', x: 4.5, z: 22.3, face: 90 },
        // 야적장
        { type: 'walker', x: -14, z: 17.5, face: 0, route: [[-22, 17.8], [-5, 17.8]] },
        { type: 'walker', x: 6, z: 13.5, face: -90, route: [[5.8, 17.5], [5.8, 7.5]] },
        { type: 'runner', x: -6, z: 10.5, face: 90 },
        { type: 'walker', x: 13, z: 8.5, face: 0, sweep: true },
        { type: 'brute', x: 22, z: 11, face: 180 },
        // 터 파기 자리
        { type: 'walker', x: -10, z: 2.2, face: 0, route: [[-18, 2.6], [-2, 2.6]] },
        { type: 'walker', x: 8, z: -3, face: -90, route: [[8, 1], [8, -8]] },
        { type: 'brute', x: -10, z: -6, face: 90 },
        { type: 'runner', x: 17, z: -7, face: 180 },
        { type: 'walker', x: 0, z: -9, face: 0, route: [[-20, -9.5], [18, -9.5]] },
        // 짓다 만 건물(기둥 사이)
        { type: 'walker', x: -15, z: -17, face: 0, route: [[-15, -17], [3, -17]] },
        { type: 'walker', x: -9, z: -29, face: -90, route: [[-9, -29.5], [-9, -22.5]] },
        { type: 'brute', x: -3, z: -23, face: 90 },
        { type: 'runner', x: 3, z: -29, face: 180 },
        { type: 'walker', x: -15, z: -29, face: 0, sweep: true },
        // 동쪽 창고 둘레
        { type: 'walker', x: 11, z: -15, face: 90, route: [[10.5, -15.5], [10.5, -27.5]] },
        { type: 'brute', x: 19, z: -29, face: 180 },
        // 북쪽 뒷길
        { type: 'runner', x: 4, z: -36.5, face: 180 },
        { type: 'walker', x: -10, z: -36.5, face: 0, route: [[-14, -36.5], [10, -36.5]] },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 19, z: 21.4, face: -87 },
        { type: 'runner', x: 20.3, z: 20.9, face: -101 },
        { type: 'walker', x: 21.1, z: 21.9, face: -79 },
        { type: 'walker', x: 20.4, z: 23.1, face: -74 },
        { type: 'walker', x: 19.1, z: 22.7, face: -73 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -13.4, z: -25.3, face: 158 },
        { type: 'runner', x: -13.8, z: -24.1, face: 168 },
        { type: 'walker', x: -15.2, z: -24.1, face: 170 },
        { type: 'walker', x: -15.6, z: -25.4, face: 168 },
        { type: 'walker', x: -14.5, z: -26.1, face: 156 },
      ],
    },
    surfaces: { files: files('gravel', 'concrete', 'dirt', 'planks', 'container', 'brick', 'plaster', 'grass'), tile: TILE },
    lamps: [{ x: 24, z: 21, arm: '-x' }, { x: -24, z: 6, arm: '+x' }, { x: 24, z: -10, arm: '-x' }, { x: -24, z: -34, arm: '+x' }],
    signs: [],
    trees: [],
    ...time('fog'),
  },
  // ── 8. 병원 앞(밤, 50 × 80, 좀비 24 = 걷는 15 + 뛰는 6 + 덩치 3): 천막·구급차·방벽으로 막힌 길 ──
  // 남쪽 큰길(x 0)을 따라 올라가 가로 길(z 2)을 건너면 병원 앞마당이다. 진료 천막 사이를 지나 병원 서쪽 옆길 끝이 탈출 지점.
  hospital: {
    name: '병원 앞',
    desc: '밤 · 천막과 구급차',
    destructible: true,
    arena: ARENA(50, 80),
    start: { x: 0, z: 38.5 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 14.5, z: 31, door: ['s', -5], ladder: ['w', -2] }, // 고침 9-1: 입구 오른쪽 상가
    road: 4, sidewalk: 2, roadsX: [0], roadsZ: [2],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'sidewalk' },
    buildings: [
      { x: 0, z: -34, w: 36, d: 12, height: 4.2, style: 'tall' }, // 병원
      { x: -14.5, z: 16, w: 15, d: 12, height: 3.4, style: 'tall' },
      { x: -14.5, z: 31, w: 15, d: 10, height: 2.8, style: 'shop' },
      { x: 14.5, z: 15, w: 15, d: 10, height: 3.4, style: 'tall' },
      { x: 14.5, z: 31, w: 15, d: 10, height: 2.8, style: 'shop' },
      // 앞마당 울타리(가운데가 검문소)
      { x: -16.5, z: -4.5, w: 17, d: 0.2, height: 1.7, style: 'fence' },
      { x: 16.5, z: -4.5, w: 17, d: 0.2, height: 1.7, style: 'fence' },
      // 진료 천막
      { x: -15, z: -23, w: 3, d: 3, height: 2.6, style: 'tent' }, { x: -9, z: -23, w: 3, d: 3, height: 2.6, style: 'tent' },
      { x: 9, z: -23, w: 3, d: 3, height: 2.6, style: 'tent' }, { x: 15, z: -23, w: 3, d: 3, height: 2.6, style: 'tent' },
      { x: -12, z: -16, w: 3, d: 3, height: 2.6, style: 'tent' }, { x: 12, z: -16, w: 3, d: 3, height: 2.6, style: 'tent' },
      { x: -16, z: -10, w: 3, d: 3, height: 2.6, style: 'tent' }, { x: -9, z: -10, w: 3, d: 3, height: 2.6, style: 'tent' }, { x: 9, z: -10, w: 3, d: 3, height: 2.6, style: 'tent' },
    ],
    lots: [
      { x: -14.5, z: -16, w: 21, d: 21, style: 'concrete' }, { x: 14.5, z: -16, w: 21, d: 21, style: 'concrete' }, // 앞마당
    ],
    car: CAR,
    cars: [
      { x: -2, z: 28, along: 'z', color: 0x5d6b73 }, { x: 2, z: 16, along: 'z', color: 0x7a4b3a },
      { x: -12, z: 0.2, along: 'x', color: 0x3c5674 }, { x: 10, z: 3.8, along: 'x', color: 0x8c2c27 }, { x: 19, z: -0.6, along: 'x', color: 0xb9b4a6 },
      // 구급차(흰 차)
      { x: 0, z: -24.5, along: 'z', color: 0xe9ecee }, { x: -2.2, z: -14, along: 'z', color: 0xe9ecee }, { x: 17, z: -12, along: 'z', color: 0xe9ecee },
    ],
    crates: [
      { x: -5, z: 34 }, { x: 5, z: 26 }, { x: 5, z: 25.1 }, { x: -5, z: 12 },
      { x: -10, z: 25.3 }, { x: 18, z: 24.4 }, { x: 18, z: 25.3 }, { x: -22.5, z: 24 }, { x: 22.5, z: 22 },
      { x: -20, z: 7.2 }, { x: 6, z: 7.2 }, { x: -14, z: -6 }, { x: 14, z: -6 }, { x: 14.9, z: -6 },
      { x: -6, z: -18 }, { x: 6.5, z: -16.5 }, { x: 6.5, z: -15.6 }, { x: 19.5, z: -17 }, { x: -18, z: -17.2 },
      { x: -4.9, z: -25.4 }, { x: 16.4, z: -25.4 }, { x: 22, z: -30 }, { x: -23.8, z: -30 },
    ],
    canisters: [{ x: -6.5, z: 20 }, { x: 14.6, z: 20.6 }, { x: 23.5, z: 5 }, { x: -13.6, z: -12.5 }, { x: 4.6, z: -21 }, { x: 19.2, z: -27 }],
    barriers: [
      { x: -6, z: -4.5 }, { x: -4.2, z: -4.5 }, { x: 4.2, z: -4.5 }, { x: 6, z: -4.5 }, // 검문소
      { x: 0, z: 9.5 }, { x: -2.5, z: 20, rot: true }, { x: 3, z: 33 },
      { x: 2.5, z: -11, rot: true }, { x: -6, z: -22.5, rot: true }, { x: 6, z: -22.5, rot: true }, { x: 20.5, z: -8.5 }, { x: -20.5, z: -27.2 },
    ],
    mission: {
      exit: { x: -21.5, z: -38, radius: 1.5 },
      zombies: [
        // 남쪽 큰길과 골목
        { type: 'walker', x: 0.5, z: 31, face: -90, route: [[0.5, 31], [0.5, 22]] },
        { type: 'walker', x: -20, z: 23, face: 0, route: [[-20, 23], [-8, 23]] },
        { type: 'runner', x: 10.5, z: 21.6, face: 180 },
        { type: 'walker', x: -24.1, z: 12, face: 90, route: [[-24.1, 12], [-24.1, 34]] },
        { type: 'walker', x: 24.1, z: 34, face: -90, route: [[24.1, 34], [24.1, 12]] },
        { type: 'walker', x: 5, z: 13, face: 90, sweep: true },
        // 가로 길
        { type: 'walker', x: -22, z: 3.5, face: 0, route: [[-22, 3.5], [-7, 3.5]] },
        { type: 'walker', x: 7, z: 1.6, face: 0, route: [[7, 1.6], [22, 1.6]] },
        { type: 'brute', x: 0, z: 2, face: 90 },
        { type: 'runner', x: -8, z: 5, face: 0 },
        // 검문소
        { type: 'walker', x: 0, z: -7, face: 90, sweep: true },
        // 앞마당
        { type: 'walker', x: -18, z: -19.5, face: 0, route: [[-18, -19.5], [-7.5, -19.5]] },
        { type: 'walker', x: 7.5, z: -19.5, face: 0, route: [[7.5, -19.5], [19, -19.5]] },
        { type: 'runner', x: -12.5, z: -13, face: 90 },
        { type: 'runner', x: 12, z: -13, face: 90 },
        { type: 'brute', x: 0, z: -19, face: 90 },
        { type: 'walker', x: -16, z: -27.1, face: 0, route: [[-16, -27.1], [-6.5, -27.1]] },
        { type: 'walker', x: 4, z: -27.1, face: 0, route: [[4, -27.1], [14.5, -27.1]] },
        { type: 'walker', x: -21, z: -7, face: -90, route: [[-21, -7], [-21, -24]] },
        { type: 'walker', x: 21.5, z: -24, face: 90, route: [[21.5, -24], [21.5, -10]] },
        { type: 'brute', x: 4.5, z: -8, face: 90 },
        { type: 'runner', x: -6, z: -13.5, face: 180 },
        // 병원 옆길
        { type: 'runner', x: -21.5, z: -31, face: 90 },
        { type: 'walker', x: 21.5, z: -35, face: 90, sweep: true },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -6.3, z: 16.2, face: 166 },
        { type: 'walker', x: -6.2, z: 14.7, face: 172 },
        { type: 'walker', x: -4.7, z: 14.8, face: -178 },
        { type: 'walker', x: -4.8, z: 16.3, face: -178 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -9.3, z: -7.5, face: 70 },
        { type: 'walker', x: -8.5, z: -6.3, face: 58 },
        { type: 'walker', x: -9.7, z: -5.5, face: 93 },
        { type: 'walker', x: -10.5, z: -6.7, face: 91 },
        // 7단계 무리 3: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: -17.5, z: -16, face: -176 },
        { type: 'walker', x: -16.5, z: -17, face: 170 },
        { type: 'walker', x: -15.5, z: -16, face: -173 },
        { type: 'walker', x: -16.5, z: -15, face: 146 },
      ],
    },
    surfaces: { files: files('asphalt', 'sidewalk', 'concrete', 'brick', 'plaster', 'gravel', 'grass', 'planks'), tile: TILE },
    lamps: [
      { x: -4.5, z: 33, arm: '+x' }, { x: 4.5, z: 21, arm: '-x' }, { x: -4.5, z: 9.5, arm: '+x' }, { x: -15, z: -2.6, arm: '+z' }, { x: 15, z: 6.6, arm: '-z' },
      { x: 4.5, z: -12.5, arm: '-x' }, { x: -4.5, z: -21, arm: '+x' }, { x: 18.6, z: -27.4, arm: '+x' }, { x: -18.6, z: -27.4, arm: '-x' },
    ],
    signs: [],
    trees: [],
    ...time('night'),
  },

  // ── 9. 공장 지대(밤, 54 × 86, 좀비 28 = 걷는 16 + 뛰는 8 + 덩치 4): 큰 창고 건물과 가스통 더미 ──
  // 십자로 난 길(x 0, z 0)이 창고 네 채를 나눈다. 북동쪽 저장 탱크 뒤가 탈출 지점.
  factory: {
    name: '공장 지대',
    desc: '밤 · 큰 창고와 가스통',
    destructible: true,
    arena: ARENA(54, 86),
    start: { x: 0, z: 41 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: 17, z: 26, door: ['s', -5], ladder: ['w', -4] }, // 고침 9-1: 남동쪽 창고
    road: 4, sidewalk: 2, roadsX: [0], roadsZ: [0],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'concrete', curb: true },
    buildings: [
      { x: -17, z: -27, w: 16, d: 18, height: 4.6, style: 'warehouse', color: 0x8f9aa1, face: '+x' },
      { x: 16.5, z: -19, w: 15, d: 14, height: 3.8, style: 'warehouse', color: 0xa39a8a, face: '-x' },
      { x: -16, z: 18, w: 16, d: 16, height: 4.6, style: 'warehouse', color: 0x9aa7ae, face: '+x' },
      { x: 17, z: 26, w: 14, d: 22, height: 4.8, style: 'warehouse', color: 0x8d979c, face: '-x' },
      // 컨테이너
      { x: -20, z: -10, w: 6, d: 2.6, height: 2.6, style: 'container' },
      { x: -12.5, z: -10, w: 6, d: 2.6, height: 2.6, style: 'container' },
      { x: -20, z: 33, w: 6, d: 2.6, height: 2.6, style: 'container' },
      { x: -13, z: 33, w: 6, d: 2.6, height: 5.2, style: 'container' },
      // 저장 탱크와 배관
      { x: 11, z: -35, w: 4, d: 4, height: 3.6, style: 'tank' },
      { x: 16.5, z: -35, w: 4, d: 4, height: 3.6, style: 'tank' },
      { x: 22, z: -35, w: 4, d: 4, height: 3.6, style: 'tank', color: 0xb9a06a },
      { x: 16.5, z: -31.5, w: 14, d: 0.4, height: 0.7, style: 'wall', color: 0x8b6f47 },
      // 하역장의 자재 더미
      { x: 12, z: 8, w: 3, d: 1.6, height: 1.2, style: 'pile' },
      { x: 21, z: 12.5, w: 3, d: 1.6, height: 1.5, style: 'pile' },
      { x: -22, z: 6.8, w: 3, d: 1.6, height: 1.2, style: 'pile' },
      { x: 12.5, z: -6.8, w: 3, d: 1.6, height: 1.2, style: 'pile' },
    ],
    lots: [],
    car: CAR,
    cars: [
      { x: -2.2, z: 26, along: 'z', color: 0x5d6b73 }, { x: 2.2, z: -14, along: 'z', color: 0x7a4b3a },
      { x: -12, z: -2.2, along: 'x', color: 0xc9cbc8 }, { x: 18, z: 2.2, along: 'x', color: 0x3c5674 },
    ],
    crates: [
      { x: 5, z: 36 }, { x: -5, z: 30 }, { x: -5, z: 29.1 }, { x: 8.4, z: 13 }, { x: -6.6, z: 9 }, { x: -6.6, z: 8.1 },
      { x: -25.8, z: 34 }, { x: 25.8, z: 16 }, { x: 16.5, z: 13.2 }, { x: 5, z: 5.2 }, { x: -5, z: -5.2 },
      { x: -18, z: -16.5 }, { x: -17.1, z: -16.5 }, { x: -6.6, z: -22 }, { x: 5.2, z: -30 }, { x: 5.2, z: -30.9 },
      { x: 20, z: -7 }, { x: 25.8, z: -24 }, { x: 13, z: -27.3 }, { x: -12, z: -39.3 }, { x: 4.8, z: -41.5 },
    ],
    // 가스통 더미 넷(네 개씩): 터지면 연달아 터진다
    canisters: [
      { x: -16.55, z: -13.3 }, { x: -15.95, z: -13.3 }, { x: -16.55, z: -12.7 }, { x: -15.95, z: -12.7 },
      { x: 8.2, z: -30.6 }, { x: 8.8, z: -30.6 }, { x: 8.2, z: -31.2 }, { x: 8.8, z: -31.2 },
      { x: 16, z: 7 }, { x: 16.6, z: 7 }, { x: 16, z: 7.6 }, { x: 16.6, z: 7.6 },
      { x: -9, z: 28.6 }, { x: -8.4, z: 28.6 }, { x: -9, z: 28 }, { x: -8.4, z: 28 },
    ],
    barriers: [
      { x: 0, z: 14 }, { x: -2, z: 6.5 }, { x: 8, z: 0.5, rot: true }, { x: -8.5, z: -1, rot: true }, { x: 0, z: -7.5 },
      { x: 1.5, z: -30 }, { x: -24, z: -7 }, { x: 22, z: -9.8 }, { x: 25.5, z: -33.5 }, { x: 7.5, z: 38, rot: true },
    ],
    mission: {
      exit: { x: 24.5, z: -41, radius: 1.5 },
      zombies: [
        // 남쪽 길과 창고 둘레
        { type: 'walker', x: 0.8, z: 35, face: -90, route: [[0.8, 35], [0.8, 22]] },
        { type: 'runner', x: -2, z: 11, face: 90 },
        { type: 'walker', x: 2.5, z: 8, face: 90, sweep: true },
        { type: 'walker', x: -24, z: 30, face: 0, route: [[-24, 29.6], [-11, 29.6]] },
        { type: 'walker', x: -25.6, z: 12, face: 90, route: [[-25.6, 12], [-25.6, 27]] },
        { type: 'runner', x: -16, z: 38, face: 0 },
        { type: 'walker', x: 7.6, z: 16, face: 90, route: [[7.6, 16], [7.6, 36]] },
        { type: 'walker', x: 10, z: 10.6, face: 0, route: [[10, 10.6], [24, 10.6]] },
        { type: 'brute', x: 19, z: 7.4, face: 180 },
        { type: 'runner', x: 25.6, z: 30, face: 90 },
        // 가로 길
        { type: 'walker', x: -24, z: 0.8, face: 0, route: [[-24, 0.8], [-7, 0.8]] },
        { type: 'walker', x: 7, z: -0.8, face: 0, route: [[7, -0.8], [24, -0.8]] },
        { type: 'brute', x: 0, z: 0, face: 90 },
        { type: 'runner', x: -20, z: 3.2, face: 0 },
        // 북서쪽 마당과 창고
        { type: 'walker', x: -24, z: -14.8, face: 0, route: [[-24, -15.2], [-9, -15.2]] },
        { type: 'runner', x: -7.5, z: -12, face: 90 },
        { type: 'walker', x: -26, z: -36, face: 90, route: [[-26, -36], [-26, -20]] },
        { type: 'walker', x: -24, z: -41, face: 0, route: [[-24, -41], [-8, -41]] },
        // 북쪽 길
        { type: 'walker', x: -0.8, z: -8.6, face: -90, route: [[-0.8, -9], [-0.8, -34]] },
        { type: 'runner', x: 2.4, z: -24, face: 90 },
        { type: 'brute', x: 0, z: -38, face: 90 },
        // 북동쪽(탱크 둘레)
        { type: 'walker', x: 7.5, z: -12, face: -90, route: [[7.5, -12], [7.5, -27]] },
        { type: 'walker', x: 9, z: -9.2, face: 0, route: [[9, -9.2], [19, -9.2]] },
        { type: 'runner', x: 25.6, z: -19, face: 90 },
        { type: 'walker', x: 15, z: -30.3, face: 0, route: [[15, -30.3], [23, -30.3]] },
        { type: 'runner', x: 6.8, z: -36, face: 0 },
        { type: 'walker', x: 8, z: -40.5, face: 0, route: [[8, -40.5], [19, -40.5]] },
        { type: 'brute', x: 25.5, z: -29.5, face: 90 },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 4.7, z: 24.7, face: -155 },
        { type: 'walker', x: 4.8, z: 26.2, face: 179 },
        { type: 'walker', x: 3.3, z: 26.3, face: -172 },
        { type: 'walker', x: 3.2, z: 24.8, face: -177 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 3.3, z: -16.8, face: 20 },
        { type: 'walker', x: 3.3, z: -18.2, face: -13 },
        { type: 'walker', x: 4.7, z: -18.2, face: -5 },
        { type: 'walker', x: 4.7, z: -16.8, face: 13 },
        // 7단계 무리 3: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 3, z: -32.3, face: -111 },
        { type: 'walker', x: 4.3, z: -32, face: -111 },
        { type: 'walker', x: 4, z: -30.7, face: -99 },
        { type: 'walker', x: 2.7, z: -31, face: -72 },
      ],
    },
    surfaces: { files: files('asphalt', 'concrete', 'container', 'planks', 'gravel', 'grass', 'brick', 'plaster'), tile: TILE },
    lamps: [
      { x: -4.5, z: 32, arm: '+x' }, { x: 4.5, z: 18, arm: '-x' }, { x: -4.6, z: 5, arm: '+x' }, { x: 14, z: -4.6, arm: '+z' }, { x: -15, z: 4.6, arm: '-z' },
      { x: 4.5, z: -10, arm: '-x' }, { x: -4.5, z: -24, arm: '+x' }, { x: 4.5, z: -37, arm: '-x' }, { x: 24.4, z: -39, arm: '-z' }, { x: -8.4, z: 10.5, arm: '+x' },
    ],
    signs: [],
    trees: [],
    ...time('night'),
  },

  // ── 10. 항구 컨테이너 야적장(새벽, 54 × 90, 좀비 32 = 걷는 18 + 뛰는 8 + 덩치 6): 컨테이너가 만든 미로 ──
  // 컨테이너 줄 아홉 개(8m 간격) 사이의 통로를 지그재그로 올라간다. 줄마다 틈(폭 4m)이 두세 곳. 탈출 지점은 북쪽 부두 끝.
  harbor: {
    name: '항구 컨테이너 야적장',
    desc: '새벽 · 컨테이너 미로',
    destructible: true,
    arena: ARENA(54, 90),
    start: { x: 0, z: 42 },
    // 9단계: 저격 건물(문으로 올라가고 사다리로도 오르내린다). door·ladder = [변(n·s·w·e), 건물 가운데에서 변을 따라 치우친 거리]
    roof: { x: -18, z: 41.5, door: ['e', 0], ladder: ['w', 0] }, // 고침 9-1: 남서쪽 사무소
    road: 4, sidewalk: 2, roadsX: [], roadsZ: [],
    pathCell: 0.5,
    camera: CAMERA,
    ground: { island: 'concrete', curb: false, paint: false },
    outer: 'none',
    buildings: [
      ...containerRow(34, [-18, 8], 0),
      ...containerRow(26, [-4, 20], 1),
      ...containerRow(18, [-20, 6], 2),
      ...containerRow(10, [-8, 16], 0),
      ...containerRow(2, [-22, 2, 22], 1),
      ...containerRow(-6, [-12, 12], 2),
      ...containerRow(-14, [-2, 22], 0),
      ...containerRow(-22, [-18, 8], 1),
      ...containerRow(-30, [-6, 18], 2, [0, 4]),
      // 정문 사무실, 부두의 크레인 다리·계선주·지게차
      { x: -18, z: 41.5, w: 6, d: 4, height: 2.8, style: 'shop' },
      { x: -12, z: -35, w: 1, d: 1, height: 4.6, style: 'wall', color: 0xb5482f }, { x: -12, z: -41, w: 1, d: 1, height: 4.6, style: 'wall', color: 0xb5482f },
      { x: 6, z: -35, w: 1, d: 1, height: 4.6, style: 'wall', color: 0xb5482f }, { x: 6, z: -41, w: 1, d: 1, height: 4.6, style: 'wall', color: 0xb5482f },
      ...[-24, -16, -8, 0, 8, 16].map((x) => ({ x, z: -44.2, w: 0.5, d: 0.5, height: 0.6, style: 'wall', color: 0x3b3d40 })),
      { x: 15, z: -36.5, w: 2.6, d: 1.5, height: 2.0, style: 'machine' },
      { x: -22, z: -34.5, w: 1.5, d: 2.6, height: 2.0, style: 'machine', color: 0xc6772a },
      { x: -4, z: -38, w: 3, d: 1.6, height: 1.2, style: 'pile' },
    ],
    lots: [
      { x: 0, z: -41.5, w: 54, d: 7, style: 'planks' }, // 부두(나무 판자)
    ],
    car: CAR,
    cars: [{ x: 14, z: 41, along: 'x', color: 0x3c5674 }, { x: 24, z: -34, along: 'z', color: 0xb9b4a6 }],
    crates: [
      { x: -8, z: 37.5 }, { x: 6, z: 44 }, { x: 25.6, z: 39.4 },
      { x: -14, z: 32.1 }, { x: 12, z: 27.9 }, { x: -25, z: 27.9 },
      { x: 6, z: 24.1 }, { x: -18, z: 19.9 }, { x: 22, z: 24.1 },
      { x: -12, z: 16.1 }, { x: 4, z: 11.9 }, { x: 18, z: 16.1 },
      { x: -22, z: 8.1 }, { x: 0, z: 3.9 }, { x: 14, z: 8.1 },
      { x: -16, z: 0.1 }, { x: 8, z: -4.1 }, { x: 25, z: -4.1 },
      { x: -6, z: -7.9 }, { x: 16, z: -12.1 }, { x: -25, z: -12.1 },
      { x: -14, z: -15.9 }, { x: 4, z: -20.1 }, { x: 14, z: -15.9 },
      { x: -18, z: -23.9 }, { x: 6, z: -28.1 }, { x: 22, z: -23.9 },
      { x: -16, z: -33 }, { x: 0, z: -39 }, { x: 19, z: -40 },
    ],
    canisters: [{ x: -20.8, z: 39 }, { x: 25.6, z: 30 }, { x: -25.6, z: 14 }, { x: 25.6, z: -10 }, { x: -25.6, z: -26 }, { x: 10, z: -33.2 }, { x: 10.6, z: -33.2 }],
    barriers: [{ x: -4, z: 38 }, { x: 1.5, z: 30, rot: true }, { x: -20, z: 14, rot: true }, { x: 2, z: -2, rot: true }, { x: -2, z: -18, rot: true }, { x: 18, z: -33.5 }, { x: -6, z: -33.5 }],
    mission: {
      exit: { x: 22, z: -42.5, radius: 1.5 },
      zombies: [
        // 정문 안
        { type: 'walker', x: 10, z: 37.5, face: 0, route: [[10, 37.5], [22, 37.5]] },
        { type: 'runner', x: -22, z: 37.2, face: 180 },
        // 통로 1(z 30)
        { type: 'walker', x: -22, z: 30, face: 0, route: [[-22, 30], [-8, 30]] },
        { type: 'walker', x: 4, z: 30, face: 0, route: [[4, 30], [18, 30]] },
        { type: 'runner', x: 24, z: 30, face: 180 },
        // 통로 2(z 22)
        { type: 'walker', x: -12, z: 22, face: 0, route: [[-12, 22], [2, 22]] },
        { type: 'brute', x: 14, z: 22, face: 180 },
        { type: 'walker', x: -24, z: 22, face: 0, sweep: true },
        // 통로 3(z 14)
        { type: 'walker', x: -6, z: 14, face: 180, route: [[-6, 14], [-17, 14]] },
        { type: 'runner', x: 0, z: 14, face: 90 },
        { type: 'walker', x: 10, z: 14, face: 0, route: [[10, 14], [24, 14]] },
        // 통로 4(z 6)
        { type: 'brute', x: -14, z: 6, face: 0 },
        { type: 'walker', x: -6, z: 6, face: 0, route: [[-6, 6], [8, 6]] },
        { type: 'runner', x: 20, z: 6, face: 180 },
        { type: 'walker', x: -24.5, z: 5.4, face: 0, sweep: true },
        // 통로 5(z -2)
        { type: 'walker', x: -24, z: -2, face: 0, route: [[-24, -2], [-10, -2]] },
        { type: 'walker', x: 4.5, z: -2, face: 0, route: [[4.5, -2], [16, -2]] },
        { type: 'runner', x: 22, z: -1.2, face: 180 },
        // 통로 6(z -10)
        { type: 'brute', x: 0, z: -10, face: 90 },
        { type: 'walker', x: -22, z: -10, face: 0, route: [[-22, -10], [-8, -10]] },
        { type: 'walker', x: 8, z: -10, face: 0, route: [[8, -10], [22, -10]] },
        // 통로 7(z -18)
        { type: 'runner', x: -10, z: -18, face: 0 },
        { type: 'walker', x: 0.5, z: -18, face: 0, route: [[0.5, -18], [12, -18]] },
        { type: 'walker', x: 20, z: -18, face: 180, sweep: true },
        // 통로 8(z -26)
        { type: 'brute', x: -12, z: -26, face: 0 },
        { type: 'walker', x: 0, z: -26, face: 0, route: [[0, -26], [14, -26]] },
        { type: 'runner', x: -24, z: -26, face: 0 },
        // 부두
        { type: 'brute', x: -17, z: -36.5, face: 0 },
        { type: 'brute', x: 10.5, z: -37.5, face: 180 },
        { type: 'walker', x: -22, z: -42.6, face: 0, route: [[-22, -42.6], [-6, -42.6]] },
        { type: 'runner', x: 0, z: -35, face: 90 },
        { type: 'walker', x: 8.5, z: -42, face: 0, route: [[8.5, -42], [16, -42]] },
        // 7단계 무리 1: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 4.3, z: 18.7, face: -89 },
        { type: 'walker', x: 4.3, z: 17.3, face: -56 },
        { type: 'walker', x: 5.7, z: 17.3, face: -67 },
        { type: 'walker', x: 5.7, z: 18.7, face: -102 },
        // 7단계 무리 2: 들키면 한꺼번에 몰려온다
        { type: 'runner', x: 20.4, z: -26.2, face: -56 },
        { type: 'walker', x: 20.2, z: -27.6, face: -80 },
        { type: 'walker', x: 21.6, z: -27.8, face: -60 },
        { type: 'walker', x: 21.8, z: -26.4, face: -71 },
      ],
    },
    surfaces: { files: files('concrete', 'container', 'planks', 'brick', 'plaster', 'gravel', 'grass'), tile: TILE },
    lamps: [{ x: -26.4, z: 30, arm: '+x' }, { x: 26.4, z: 14, arm: '-x' }, { x: -26.4, z: -2, arm: '+x' }, { x: 26.4, z: -18, arm: '-x' }, { x: -26.4, z: -36, arm: '+x' }, { x: 26.4, z: -38, arm: '-x' }],
    signs: [],
    trees: [],
    ...time('dawn'),
  },
};
