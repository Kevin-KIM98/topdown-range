// 무기 규칙: 탄창, 연사 속도, 재장전, 퍼짐(반동).
// 화면과 무관하다. 수치는 CONFIG.weapon에서 받는다.

const EPS = 1e-9;

export function shotInterval(cfg) {
  return 60 / cfg.roundsPerMinute;
}

export function createWeapon(cfg) {
  return {
    cfg,
    ammo: cfg.magazine,
    cooldown: 0, // 다음 발사까지 남은 시간
    reloading: false,
    reloadLeft: 0,
    spread: cfg.spreadMin, // 현재 퍼짐(라디안)
    sinceShot: Infinity, // 마지막 발사 후 지난 시간
    // 이번 스텝 결과(매 스텝 덮어쓴다)
    shots: 0,
    reloadStarted: false,
    reloadDone: false,
  };
}

export function resetWeapon(w) {
  w.ammo = w.cfg.magazine;
  w.cooldown = 0;
  w.reloading = false;
  w.reloadLeft = 0;
  w.spread = w.cfg.spreadMin;
  w.sinceShot = Infinity;
  w.shots = 0;
}

// 재장전 진행률 0~1 (재장전 중이 아니면 0). 한 발씩 장전하는 무기는 탄창이 찬 정도를 돌려준다.
export function reloadProgress(w) {
  if (!w.reloading) return 0;
  const one = 1 - w.reloadLeft / w.cfg.reloadTime;
  if (w.cfg.shellReload) return Math.min(1, (w.ammo + one) / w.cfg.magazine);
  return one;
}

// 한 발을 쏘기 직전에 호출: 지금 퍼짐을 돌려주고, 다음 탄을 위해 퍼짐을 키운다.
export function consumeSpread(w) {
  const s = w.spread;
  w.spread = Math.min(w.cfg.spreadMax, w.spread + w.cfg.spreadPerShot);
  return s;
}

// dt만큼 진행. trigger=방아쇠를 당기고 있는가, reloadPressed=재장전 입력.
// 이번 스텝에 나간 탄 수를 w.shots에 적고 그 값을 돌려준다.
export function stepWeapon(w, dt, trigger, reloadPressed) {
  const cfg = w.cfg;
  w.shots = 0;
  w.reloadStarted = false;
  w.reloadDone = false;
  w.sinceShot += dt;
  if (w.cooldown > 0) w.cooldown -= dt;

  if (w.reloading && cfg.shellReload && trigger && w.ammo > 0) {
    // 한 발씩 장전하는 무기: 탄이 있으면 사격 입력으로 장전을 멈추고 쏜다.
    w.reloading = false;
    w.reloadLeft = 0;
  }
  if (w.reloading) {
    w.reloadLeft -= dt;
    if (w.reloadLeft <= EPS) {
      if (cfg.shellReload && w.ammo + 1 < cfg.magazine) {
        w.ammo += 1; // 한 발 넣고 다음 발로
        w.reloadLeft += cfg.reloadTime;
      } else {
        w.reloading = false;
        w.reloadLeft = 0;
        w.ammo = cfg.magazine;
        w.reloadDone = true;
      }
    }
  } else if ((reloadPressed && w.ammo < cfg.magazine) || (trigger && w.ammo === 0)) {
    // 재장전 입력, 또는 빈 탄창에서 방아쇠를 당겼을 때(자동 재장전 — 4단계 15번, 영주 결정)
    w.reloading = true;
    w.reloadLeft = cfg.reloadTime;
    w.reloadStarted = true;
  }

  if (trigger && !w.reloading) {
    const interval = shotInterval(cfg);
    while (w.cooldown <= EPS && w.ammo > 0) {
      w.ammo -= 1;
      w.shots += 1;
      w.cooldown += interval;
      w.sinceShot = 0;
    }
  }
  // 쏘지 않는 동안 발사 간격을 "저축"해서 나중에 몰아 쏘는 일이 없게 한다.
  if (w.cooldown < 0) w.cooldown = 0;

  // 멈추면 퍼짐 회복
  if (w.sinceShot > cfg.spreadRecoverDelay) {
    w.spread = Math.max(cfg.spreadMin, w.spread - cfg.spreadRecover * dt);
  }
  return w.shots;
}
