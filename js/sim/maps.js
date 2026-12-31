// 맵(3-C): 맵마다 다른 것(크기, 놓이는 것, 좀비가 나오는 자리, 사수 시작 위치)을 수치 묶음에 바꿔 끼운다.
// 규칙 코드는 config.arena·targets·canister·mission만 보면 되므로, 맵이 달라도 같은 규칙이 그대로 돈다.

// 블록 모양별 재질(탄흔·파편 색). 여기 없는 모양(건물·가게·담)은 콘크리트.
const BLOCK_MATERIAL = { yard: 'wood', stall: 'wood', tent: 'wood', fence: 'wood', bench: 'wood', pile: 'wood', container: 'metal', warehouse: 'metal', play: 'metal', machine: 'metal', tank: 'metal' };

// base(CONFIG)에서 id 맵용 수치 묶음을 만든다. 사격장('range')은 base 그대로다.
export function configForMap(base, id) {
  const M = base.maps[id];
  if (!M) throw new Error(`없는 맵: ${id}`);
  if (!M.arena) return base;
  const car = M.car;
  const blocks = [
    // 마당(산울타리)·가판대·천막은 나무, 컨테이너·창고는 금속 재질로 맞는다. 모양(style)은 그림 쪽에서만 쓴다.
    ...M.buildings.map((b) => ({ kind: 'building', material: BLOCK_MATERIAL[b.style] || 'concrete', style: b.style || 'tall', x: b.x, z: b.z, w: b.w, d: b.d, height: b.height, color: b.color, face: b.face })),
    // 차는 놓인 방향에 따라 가로·세로 크기가 바뀐다.
    ...(M.cars || []).map((c) => ({
      kind: 'car', material: 'metal', x: c.x, z: c.z, height: car.height, along: c.along, color: c.color,
      w: c.along === 'x' ? car.length : car.width, d: c.along === 'x' ? car.width : car.length,
    })),
  ];
  return {
    ...base,
    mapId: id,
    arena: M.arena,
    camera: { ...base.camera, ...(M.camera || {}) }, // 3-F: 맵마다 카메라 각도·거리가 다를 수 있다
    player: { ...base.player, startX: M.start.x, startZ: M.start.z },
    targets: { ...base.targets, zones: [], destructible: !!M.destructible, layout: { crates: M.crates || [], boards: [], barriers: M.barriers || [], blocks } },
    canister: { ...base.canister, positions: M.canisters || [] },
    zombie: { ...base.zombie, pathCell: M.pathCell || base.zombie.pathCell },
    roofSite: M.roof || null, // 9단계: 저격 건물({ x, z, door: [변, 치우침], ladder: [변, 치우침] })
    mission: M.mission || null, // 4단계: 잠입 임무(탈출 지점·좀비 배치). 없는 맵에서는 임무를 시작해도 좀비가 없다
    // 5단계: 안개·밤 스테이지는 좀비가 보는 거리가 짧다(맵의 vision에 적힌 값만 바꿔 끼운다)
    stealth: M.vision ? { ...base.stealth, vision: { ...base.stealth.vision, ...M.vision } } : base.stealth,
  };
}
