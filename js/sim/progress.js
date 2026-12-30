// 스테이지 진행(5단계): 어디까지 깼는지, 스테이지별 가장 빠른 기록. 화면·저장소와 무관하다(저장은 main.js가 글자로 바꿔 맡긴다).

// 스테이지 목록: [{ index, id, ready, name, time }]. ready = 그 맵이 만들어져 있는가(아직 없는 스테이지는 "준비 중").
export function stageList(config) {
  return (config.stages || []).map((id, index) => {
    const M = config.maps[id];
    const plan = (config.stagePlan && config.stagePlan[id]) || [id, ''];
    return { index, id, ready: !!(M && M.mission), name: M ? M.name : plan[0], time: M && M.place ? M.place.time : plan[1] };
  });
}

export function stageIndex(config, mapId) {
  return (config.stages || []).indexOf(mapId);
}

// 다음 스테이지의 맵 이름. 마지막이거나 다음 맵이 아직 없으면 null.
export function nextStage(config, mapId) {
  const i = stageIndex(config, mapId);
  if (i < 0) return null;
  const id = config.stages[i + 1];
  return id && config.maps[id] && config.maps[id].mission ? id : null;
}

export function createProgress() {
  return {
    cleared: 0, // 앞에서부터 이어서 깬 스테이지 수(0이면 1번만 열려 있다)
    best: {}, // 스테이지 번호(0부터) → 가장 빠른 기록(초)
    unlockAll: false, // "전부 열기"(확인용)
  };
}

// i번(0부터) 스테이지를 고를 수 있는가: 깬 것과 그다음 것까지.
export function isOpen(progress, i) {
  return progress.unlockAll || i <= progress.cleared;
}

// i번 스테이지를 time초에 깼다. 새 기록이면 true.
export function recordClear(progress, i, time) {
  if (i < 0) return false;
  // 건너뛰어 깬 것(전부 열기)은 순서 진행으로 치지 않는다: 바로 다음 것을 깼을 때만 늘어난다.
  if (i === progress.cleared) progress.cleared = i + 1;
  const old = progress.best[i];
  if (old === undefined || time < old) { progress.best[i] = time; return true; }
  return false;
}

// 모든 스테이지를 깼는가(count = 스테이지 수).
export function allCleared(progress, count) {
  return count > 0 && progress.cleared >= count;
}

// 가장 빠른 기록의 합(깬 스테이지만).
export function totalBest(progress) {
  return Object.values(progress.best).reduce((s, t) => s + t, 0);
}

export function serializeProgress(progress) {
  return JSON.stringify({ v: 1, cleared: progress.cleared, best: progress.best, unlockAll: progress.unlockAll });
}

// 저장된 글자를 읽는다. 깨졌거나 없으면 처음 상태. count = 스테이지 수(그보다 큰 값은 잘라 낸다).
export function parseProgress(text, count) {
  const p = createProgress();
  if (!text) return p;
  try {
    const d = JSON.parse(text);
    if (!d || d.v !== 1) return p;
    if (Number.isInteger(d.cleared) && d.cleared > 0) p.cleared = Math.min(count, d.cleared);
    if (d.best && typeof d.best === 'object') {
      for (const [k, t] of Object.entries(d.best)) {
        const i = Number(k);
        if (Number.isInteger(i) && i >= 0 && i < count && typeof t === 'number' && t > 0 && Number.isFinite(t)) p.best[i] = t;
      }
    }
    p.unlockAll = d.unlockAll === true;
  } catch { /* 깨진 저장은 버린다 */ }
  return p;
}
