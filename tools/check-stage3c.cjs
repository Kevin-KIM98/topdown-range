// 3단계 3-C 완료 기준(design/plan-stage3.md C3)을 실제 브라우저에서 확인한다: 야간 네온 맵.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "5단계" 칸(= 3-C)에 적힌다.
// 7번(앞 단계 그대로 통과·콘솔 0건)은 check.cjs가 모아서 판정한다.

const STAGE = 5;
const NEON = '?start=practice&map=neon';
const lumOf = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];

async function runStage3c({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const block = async (name, kind, scale, query, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale, query);
      await install(g.page);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(3-C ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', STAGE);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // 페이지 안 도우미(3-C용). 맵을 바꾸면 세계가 새로 만들어지므로, 부를 때마다 지금 것을 읽는다.
  const install = (page) => page.evaluate(async () => {
    const r = window.__range;
    const T = window.__t;
    const zm = await import('./js/sim/zombies.js');
    const pf = await import('./js/sim/pathfield.js');
    const shown = (id) => { const e = document.getElementById(id); return getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
    T.c = () => {
      const w = r.world, st = r.stage, t = w.targets;
      const lights = { shadow: 0, plain: 0, spot: 0, point: 0 };
      r.scene.traverse((o) => {
        if (!o.isLight || o.isHemisphereLight) return;
        if (o.castShadow) lights.shadow += 1; else lights.plain += 1;
        if (o.isSpotLight) lights.spot += 1;
        if (o.isPointLight) lights.point += 1;
      });
      const f = st.flashlight;
      return {
        map: r.mapId, size: [r.config.arena.halfWidth * 2, r.config.arena.front - r.config.arena.back],
        px: w.player.x, pz: w.player.z, aim: w.player.aim, hp: w.player.hp, ammo: w.weapon.ammo, weapon: w.weapon.id,
        mode: w.game.mode, wave: w.game.wave, alive: w.zombies.alive, gren: w.grenades.count,
        shots: w.stats.shots, explosions: w.stats.explosions, time: w.time,
        crates: t.crates.map((c) => c.alive), cans: t.canisters.map((c) => c.alive), boards: t.boards.length, barriers: t.barriers.length,
        buildings: t.blocks.filter((b) => b.kind === 'building').length, cars: t.blocks.filter((b) => b.kind === 'car').length,
        decals: r.impacts.decalCount, casings: r.effects.casings.used, craters: w.craters.ring.used, tracers: r.effects.tracersLive,
        calls: r.renderer.info.render.calls, mem: { geo: r.renderer.info.memory.geometries, tex: r.renderer.info.memory.textures },
        menu: r.menuOpen, menuShown: shown('menu'), touchShown: shown('touch'),
        chips: [...document.querySelectorAll('#menu .map')].map((b) => ({ map: b.dataset.map, on: b.classList.contains('on'), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height })),
        lights,
        flash: f ? { x: f.position.x, y: f.position.y, z: f.position.z, tx: f.target.position.x, tz: f.target.position.z, size: f.shadow.mapSize.x, hasMap: !!f.shadow.map, cast: f.castShadow } : null,
        signs: st.signMesh ? st.signMesh.geometry.index.count / 6 : 0,
        signPlaces: st.signPlaces || [], glowPlaces: st.glowPlaces || [],
        lamp: r.zombiesView.lampOn, drawn: r.zombiesView.drawn,
        resultShown: shown('result'), resultTitle: document.getElementById('result-title').textContent,
        waveBtn: shown('btn-wave'), status: shown('wave-status') ? document.getElementById('wave-status').textContent : '',
        worldId: (w.__id = w.__id || Math.random()),
      };
    };
    T.spawnAt = (type, x, z) => { const q = zm.spawnZombie(r.world, type, x, z); return q ? q.index : -1; };
    // 웨이브 진행을 멈추고(더 안 나오게) 지금 있는 좀비를 모두 치운다.
    T.holdWave3c = () => {
      const w = r.world;
      w.game.queue = ['walker'];
      w.game.spawnLeft = 1e9;
      w.game.restLeft = -1;
      for (const q of w.zombies.list) { q.live = false; q.dying = false; }
      w.zombies.alive = 0;
    };
    // n프레임 진행하며: 사건 기록, 좀비가 건물·차·표적에 파고든 정도, 사수와 가장 가까웠던 거리.
    // opts.kill = 나오는 족족 잡는다, opts.small = 작게 그려 빨리 넘긴다, opts.godmode = 사수 체력 유지, opts.until = 이 사건이 나오면 멈춘다
    T.runN = (n, opts = {}) => {
      const w = r.world;
      const size = { w: window.innerWidth, h: window.innerHeight };
      if (opts.small) r.renderer.setSize(96, 54, false);
      const events = [];
      let deepest = 0, nearest = 1e9, maxAlive = 0, maxCalls = 0, maxDrawn = 0, stop = false;
      for (let f = 0; f < n && !stop; f++) {
        if (opts.godmode) w.player.hp = r.config.player.maxHp;
        T.now += 1000 / 60 + 1e-7;
        r.frame(T.now);
        T.frames += 1;
        const ev = w.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          if (e.type === 'shot' || e.type === 'zombieAttack' || e.type === 'zombieHit') continue;
          events.push({ f: T.frames, type: e.type, index: e.index, material: e.material, x: e.x, z: e.z, wave: w.game.wave });
          if (opts.until && e.type === opts.until) stop = true;
        }
        const live = w.zombies.list.filter((q) => q.live && !q.dying);
        maxAlive = Math.max(maxAlive, w.zombies.alive);
        maxCalls = Math.max(maxCalls, r.renderer.info.render.calls);
        maxDrawn = Math.max(maxDrawn, r.zombiesView.drawn);
        for (const q of live) {
          for (const s of w.targets.solids) {
            if (!s.active) continue;
            const cx = Math.max(s.minX, Math.min(q.x, s.maxX)), cz = Math.max(s.minZ, Math.min(q.z, s.maxZ));
            deepest = Math.max(deepest, q.radius - Math.hypot(q.x - cx, q.z - cz));
          }
          nearest = Math.min(nearest, Math.hypot(q.x - w.player.x, q.z - w.player.z) - q.radius - r.config.player.radius);
        }
        if (opts.kill) for (const q of live) zm.damageZombie(w, q, 9999, 0, 1, 0, false, q.x, 1, q.z);
      }
      if (opts.small) r.renderer.setSize(size.w, size.h, false);
      r.renderer.getContext().finish();
      return { events, deepest, nearest, maxAlive, maxCalls, maxDrawn };
    };
    // 길 찾기 표를 한 번 계산하는 데 걸리는 시간(ms). 이 맵의 덩치 좀비용 표로 잰다.
    T.pathMs = () => {
      const w = r.world;
      const f = pf.createField(r.config, 0.55);
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) pf.computeField(f, w.targets.solids, r.config.arena, (i % 5) - 2, (i % 3) - 1);
      return (performance.now() - t0) / 10;
    };
    T.menuFit3c = () => {
      const m = document.getElementById('menu');
      const els = [...m.querySelectorAll('.kicker, h1, .lead, .map, .mode, .howto li, .ver')].filter((e) => e.getClientRects().length);
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
      for (const e of els) { const q = e.getBoundingClientRect(); minX = Math.min(minX, q.left); minY = Math.min(minY, q.top); maxX = Math.max(maxX, q.right); maxY = Math.max(maxY, q.bottom); }
      return { minX, minY, maxX, maxY, w: window.innerWidth, h: window.innerHeight };
    };
  });

  const shotsOf = (events) => events.filter((e) => e.type === 'shot');

  // ════ PC: 네온 거리 ════
  await block('PC', 'desktop', 1, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    const aimMouse = async (x, y, z, settle = 45) => {
      let p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(settle);
      p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(4);
    };
    // 사수를 (x,z)에 놓고 (ax,az) 쪽을 조준한다.
    // 5m 앞을 마우스로 가리키되, 그 점이 화면 밖이면 사수와 그 점을 잇는 선 위에서 화면 안쪽 점을 가리킨다.
    // 카메라가 조준 방향을 따라 움직이므로 자리 잡을 때까지 몇 번 다시 맞춘다.
    // (가리키는 점이 너무 가까우면 카메라 중심과 겹쳐 조준이 출렁이므로 멀리 가리킨다.)
    const stand = async (x, z, ax, az) => {
      const len = Math.hypot(ax, az);
      await g.place(x, z);
      await g.run(50); // 카메라가 사수 쪽으로 올 때까지
      for (let i = 0; i < 5; i++) {
        const a = await g.project(x, 0.8, z);
        const b = await g.project(x + (ax / len) * 5, 0.8, z + (az / len) * 5);
        let k = 1;
        const fit = (v0, v1, lo, hi) => { if (v1 < lo) k = Math.min(k, (lo - v0) / (v1 - v0)); if (v1 > hi) k = Math.min(k, (hi - v0) / (v1 - v0)); };
        fit(a.x, b.x, 30, g.vp.width - 30);
        fit(a.y, b.y, 80, g.vp.height - 30);
        await page.mouse.move(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
        await g.run(i === 0 ? 50 : 30);
      }
    };
    await g.freeze();
    await page.click('.toggle[data-key=shake]'); // 흔들림을 꺼서 쏘는 동안 조준이 밀리지 않게 한다
    await stand(0, 0, 0, -1);

    C(2, '네온 거리에서 이동·사격·수류탄·가스통 폭발이 사격장과 똑같이 동작한다');
    let s = await S();
    check(s.map === 'neon' && s.size.join('×') === '30×30' && s.crates.length === 6 && s.cans.length === 6 && s.barriers === 4 && s.buildings === 4 && s.cars === 3 && s.boards === 0,
      '네온 거리가 열린다: 30m × 30m, 상자 6·가스통 6·방벽 4·건물 4·차 3', `${s.size.join('×')}m, 상자 ${s.crates.length}, 가스통 ${s.cans.length}, 방벽 ${s.barriers}, 건물 ${s.buildings}, 차 ${s.cars}`);
    await g.shot('pc-s3c-a-start.png');
    // 이동: W를 0.5초 → 위로 2m
    await page.keyboard.down('KeyD');
    await g.run(30);
    await page.keyboard.up('KeyD');
    const moved = await S();
    check(near(moved.px - s.px, 2, 0.05), 'PC: D를 0.5초 누르면 오른쪽으로 2m 움직인다(초속 4m 그대로)', `${(moved.px - s.px).toFixed(2)}m`);
    // 사격: 혼자 놓인 상자(-2.9, 6.5)를 쏜다 — 6발에 부서진다
    await stand(-0.5, 6.5, -1, 0);
    await page.mouse.down();
    let out = await g.run(40);
    await page.mouse.up();
    s = await S();
    check(out.events.filter((e) => e.type === 'crateHit').length === 6 && out.events.filter((e) => e.type === 'crateBreak').length === 1 && s.crates[4] === false,
      '사격: 상자를 6발 쏘면 부서진다(사격장과 같은 내구도)', `맞은 횟수 ${out.events.filter((e) => e.type === 'crateHit').length}, 부서짐 ${out.events.filter((e) => e.type === 'crateBreak').length}`);
    check(s.casings >= 6 && s.ammo === 30 - shotsOf(out.events).length, '탄피가 남고 탄수가 준다', `탄피 ${s.casings}, 탄 ${s.ammo}/30`);
    await page.keyboard.press('KeyR');
    out = await g.run(100);
    check(out.events.some((e) => e.type === 'reloadDone') && (await S()).ammo === 30, '재장전하면 30발로 찬다');
    // 수류탄: 우클릭으로 던진다 → 2초 뒤 폭발, 크레이터
    // (가스통에서 5m 넘게 떨어진 곳으로 던진다)
    await stand(0, 0, 1, 0.6);
    const tgt = await g.project(5.5, 0, 0.8);
    await page.mouse.move(tgt.x, tgt.y);
    await page.mouse.down({ button: 'right' });
    await g.run(5);
    await page.mouse.up({ button: 'right' });
    const fly = await g.runTrack(200, 'explosion');
    s = await S();
    const boom = fly.events.find((e) => e.type === 'explosion');
    const thr = fly.events.find((e) => e.type === 'grenadeThrow');
    check(thr && boom && boom.f - thr.f === 120 && s.gren === 3 && s.craters === 1, '수류탄: 던진 지 2초(120프레임) 뒤 터지고 크레이터가 남는다', thr && boom ? `${boom.f - thr.f}프레임, 크레이터 ${s.craters}` : '사건 없음');
    // 가스통: 위쪽 무리(1.0, -11) — 3발에 터지고 옆 가스통이 0.15초 뒤 따라 터진다
    await stand(1.0, -8, 0, -1);
    await page.mouse.down();
    out = await g.run(60);
    await page.mouse.up();
    const booms = out.events.filter((e) => e.type === 'explosion');
    s = await S();
    check(booms.length === 2 && booms[1].f - booms[0].f === 9 && s.cans.join() === 'false,false,true,true,true,true',
      '가스통: 쏘면 터지고 옆 가스통이 0.15초(9프레임) 뒤 연쇄 폭발한다(멀리 떨어진 무리는 그대로)', booms.length === 2 ? `폭발 2번, 간격 ${booms[1].f - booms[0].f}프레임` : `폭발 ${booms.length}번`);
    await g.run(3);
    await g.shot('pc-s3c-b-canister.png');

    // ── 3. 손전등 ──
    C(3, '손전등이 조준 방향을 비추고, 손전등 밖은 어둡게 보인다');
    await g.run(120); // 폭발 연기가 가라앉게
    s = await S();
    check(s.lights.shadow === 1 && s.lights.spot === 1 && s.flash && s.flash.cast && s.flash.size === 1024, '그림자를 만드는 조명은 손전등 하나(그림자 지도 1024)', `그림자 조명 ${s.lights.shadow}개, 지도 ${s.flash ? s.flash.size : '-'}`);
    // 아래쪽 세로 거리(간판·가로등 빛이 닿지 않는 곳)에서 위를 볼 때와 아래를 볼 때
    const P = { x: 1.2, z: 10.8 };
    const ahead = { x: P.x, y: 0.03, z: P.z - 4, r: 3 };
    const behind = { x: P.x, y: 0.03, z: P.z + 3.4, r: 3 };
    await stand(P.x, P.z, 0, -1);
    let o = await g.run(2, [ahead, behind]);
    s = await S();
    const dirUp = Math.atan2(s.flash.tz - s.flash.z, s.flash.tx - s.flash.x);
    const upA = lumOf(o.pixels[0].hi), upB = lumOf(o.pixels[1].hi);
    check(near(s.aim, -Math.PI / 2, 0.05), '(준비) 사수가 위쪽을 조준하고 있다', `조준 ${(s.aim * 180 / Math.PI).toFixed(1)}도`);
    check(near(dirUp, s.aim, 0.01) && near(Math.hypot(s.flash.x - s.px, s.flash.z - s.pz), 0.75, 0.01), '손전등은 총 앞(0.75m)에서 조준 방향을 향한다', `조준 ${(s.aim * 180 / Math.PI).toFixed(0)}도, 손전등 ${(dirUp * 180 / Math.PI).toFixed(0)}도`);
    check(upA > 70 && upA > upB * 3 && upB < 45, '위를 조준: 앞쪽 4m 바닥은 밝고, 등 뒤 바닥은 어둡다', `앞 밝기 ${upA.toFixed(0)}, 뒤 밝기 ${upB.toFixed(0)}`);
    await g.shot('pc-s3c-c-flashlight.png');
    await stand(P.x, P.z, 0, 1);
    o = await g.run(2, [ahead, behind]);
    s = await S();
    const dirDown = Math.atan2(s.flash.tz - s.flash.z, s.flash.tx - s.flash.x);
    const dnA = lumOf(o.pixels[0].hi), dnB = lumOf(o.pixels[1].hi);
    check(near(dirDown, s.aim, 0.01) && dnB > 70 && dnB > dnA * 3 && dnA < 45, '아래를 조준하면 손전등도 따라 돌아서, 이번에는 아래쪽이 밝고 위쪽이 어둡다', `위 밝기 ${dnA.toFixed(0)}, 아래 밝기 ${dnB.toFixed(0)}`);
    check(s.flash.hasMap, '손전등이 그림자를 만든다(그림자 지도가 그려진다)');

    // ── 4. 네온 간판 ──
    C(4, '네온 간판이 빛나고 근처 바닥에 색 빛이 번진다');
    s = await S();
    check(s.signs === 8 && s.signPlaces.length === 8 && s.glowPlaces.length === 8, '네온 간판 8개', `${s.signs}개`);
    check(s.lights.plain === 6 && s.lights.point === 6, '그림자 없는 조명은 6개(네온 색 조명 4 + 총구 1 + 폭발 1)', `${s.lights.plain}개`);
    // 색마다: 그 색 간판 근처에서(손전등은 다른 쪽을 보게 하고) 간판과 바닥의 색을 읽는다.
    const hue = {
      pink: (p) => p[0] - p[1] > 40 && p[2] > p[1],
      cyan: (p) => p[1] - p[0] > 30 && p[2] - p[0] > 30,
      yellow: (p) => p[0] - p[2] > 40 && p[1] - p[2] > 30,
      purple: (p) => p[2] - p[1] > 30 && p[0] > p[1],
    };
    const NAME = { pink: '분홍', cyan: '청록', yellow: '노랑', purple: '보라' };
    const signs = s.signPlaces.map((q, i) => ({ ...q, glow: s.glowPlaces[i], i }));
    const seenColors = {};
    for (const sign of signs) {
      const roof = sign.glow.z < sign.z; // 지붕 위 간판: 빛이 위쪽(거리)으로 번진다
      // 빛 무늬에서 조금 떨어져, 손전등이 반대쪽을 보게 선다(지붕 간판은 화면 아래쪽에 있어서 가까이 선다).
      await stand(sign.glow.x, sign.glow.z + (roof ? -1.6 : 3), 0, roof ? -1 : 1);
      const px = await g.run(2, [{ x: sign.x, y: sign.y, z: sign.z, r: 6 }, { x: sign.glow.x, y: 0.03, z: sign.glow.z, r: 4 }]);
      const signPx = px.pixels[0].hi, groundPx = px.pixels[1].hi;
      const okSign = lumOf(signPx) > 150;
      const okGround = hue[sign.color](groundPx) && lumOf(groundPx) > 28;
      seenColors[sign.color] = (seenColors[sign.color] || []).concat([{ okSign, okGround, signPx, groundPx }]);
      check(okSign && okGround, `간판 ${sign.i + 1}(${NAME[sign.color]}): 손전등이 닿지 않아도 간판이 밝고, 앞 바닥이 ${NAME[sign.color]}빛으로 물든다`, `간판 색 ${signPx.join(',')} · 바닥 색 ${groundPx.join(',')}`);
      if (sign.i === 0) await g.shot('pc-s3c-d-neon.png');
    }
    check(Object.keys(seenColors).sort().join() === 'cyan,pink,purple,yellow', '간판 색은 분홍·청록·보라·노랑 네 가지');

    // ── 5. 건물·차 ──
    C(5, '건물·차를 뚫고 지나가거나 쏠 수 없다(좀비도 마찬가지)');
    // 건물: 왼쪽 위 건물 모서리 쪽으로 3초 걷는다
    await stand(0, 0, 0, -1);
    await page.keyboard.down('KeyA');
    await page.keyboard.down('KeyW');
    await g.run(240);
    await page.keyboard.up('KeyA');
    await page.keyboard.up('KeyW');
    s = await S();
    // 건물(x ≤ -4, z ≤ -4)의 가장 가까운 점까지의 거리가 몸 반지름(0.35m)보다 작으면 파고든 것이다.
    const gap = Math.hypot(s.px - Math.min(s.px, -4), s.pz - Math.min(s.pz, -4));
    check(gap >= 0.35 - 0.005, '사수: 건물 쪽으로 4초 걸어도 건물 안으로 들어가지 못한다', `위치 (${s.px.toFixed(2)}, ${s.pz.toFixed(2)}), 건물까지 ${gap.toFixed(2)}m(몸 반지름 0.35m)`);
    // 차: 위쪽 차(x -3.8 ~ -2.0) 옆에서 차 쪽으로 걷는다
    await stand(0, -9, -1, 0);
    await page.keyboard.down('KeyA');
    await g.run(120);
    await page.keyboard.up('KeyA');
    s = await S();
    check(near(s.px, -2.0 + 0.35, 0.01), '사수: 차 옆면에서 멈춘다(차를 뚫고 지나가지 못한다)', `x = ${s.px.toFixed(2)} (차 옆면 -2.0 + 몸 반지름 0.35)`);
    // 총알: 차에 맞는다
    await page.mouse.down();
    out = await g.run(20);
    await page.mouse.up();
    const carShots = shotsOf(out.events);
    check(carShots.length >= 3 && carShots.every((e) => e.hit && e.material === 'metal' && near(e.x, -2.0, 0.01)), '총알: 차 옆면에서 멈춘다(쇠 재질로 맞는다)', `${carShots.length}발 모두 x = ${carShots[0] ? carShots[0].x.toFixed(2) : '-'}`);
    // 총알: 건물에 맞는다(교차로 가운데에서 왼쪽 위 건물 쪽으로)
    await stand(0, 0, -0.6, -0.8);
    await page.mouse.down();
    out = await g.run(20);
    await page.mouse.up();
    const wallShots = shotsOf(out.events);
    const onFace = (e) => (near(e.x, -4, 0.01) && e.z <= -4 + 0.01) || (near(e.z, -4, 0.01) && e.x <= -4 + 0.01);
    check(wallShots.length >= 3 && wallShots.every((e) => e.hit && e.material === 'concrete' && onFace(e)), '총알: 건물 겉면에서 멈춘다(건물 안쪽으로 들어가지 않는다)',
      wallShots[0] ? `${wallShots.length}발, 첫 명중점 (${wallShots[0].x.toFixed(2)}, ${wallShots[0].z.toFixed(2)})` : '발사 없음');
    // 좀비: 건물 뒤·차 뒤에 놓고 30초 — 파고들지 않고 돌아서 온다
    await stand(0, 0, 0, -1);
    await page.click('#btn-wave');
    await g.run(2);
    await page.evaluate(() => {
      window.__t.holdWave3c();
      for (const [type, x, z] of [['walker', -6, -12], ['brute', 12, -1], ['runner', -3.2, -12.5], ['walker', 3.6, 13]]) window.__t.spawnAt(type, x, z);
    });
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    const zr = await page.evaluate(() => window.__t.runN(1500, { godmode: true, small: true }));
    check(zr.deepest < 0.03, '좀비: 건물·차·방벽에 파고들지 않는다', `가장 깊이 겹친 정도 ${Math.max(0, zr.deepest).toFixed(3)}m`);
    check(zr.nearest < 0.4, '좀비: 건물과 차를 돌아서 사수에게 닿는다', `사수와 가장 가까웠던 거리 ${zr.nearest.toFixed(2)}m`);
  });

  // ════ PC: 네온 거리 웨이브(네 끝에서 나오고 5웨이브 진행) + 성능 ════
  await block('PC 웨이브', 'desktop', 1, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    const runN = async (n, opts) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, o]) => window.__t.runN(n, o), [n, opts || {}]);
    };
    await g.freeze();
    const p0 = await g.project(0, 0.8, -5);
    await page.mouse.move(p0.x, p0.y);
    await g.run(30);

    C(6, '네온 거리에서 "웨이브 시작"을 누르면 네 끝에서 좀비가 나와 5웨이브가 진행된다');
    let s = await S();
    check(s.waveBtn && s.mode === 'practice' && s.alive === 0, '네온 거리에서도 누르기 전에는 좀비가 없다', `상태 ${s.mode}`);
    await page.click('#btn-wave');
    // 웨이브 1: 잡지 않고 10초 — 어디서 나오는지, 다가오는지
    let r1 = await runN(600, { godmode: true });
    s = await S();
    const spawns = r1.events.filter((e) => e.type === 'zombieSpawn');
    const doors = [[0, -14.3], [0, 14.3], [-14.3, 0], [14.3, 0]];
    const which = (e) => doors.findIndex((d) => Math.abs(d[0] - e.x) < 1e-6 && Math.abs(d[1] - e.z) < 1e-6);
    const used = new Set(spawns.map(which));
    check(s.mode === 'wave' && spawns.length === 8 && spawns.every((e) => which(e) >= 0), '누르면 웨이브 1이 시작되고 8마리가 거리 끝의 출입구에서 나온다', `${spawns.length}마리`);
    check(used.size === 4, '네 끝(위·아래·왼쪽·오른쪽) 모두에서 나온다', `쓴 출입구 ${used.size}곳`);
    check(r1.nearest < 6 && s.lamp, '좀비가 사수 쪽으로 다가오고, 문 위의 등이 붉게 켜진다', `10초 뒤 가장 가까운 좀비까지 ${r1.nearest.toFixed(1)}m`);
    await g.shot('pc-s3c-e-wave.png');
    // 나머지: 나오는 족족 잡으며 5웨이브 끝까지
    const all = await runN(12000, { godmode: true, kill: true, small: true, until: 'gameWon' });
    s = await S();
    const per = [0, 0, 0, 0, 0];
    for (const e of [...r1.events, ...all.events]) if (e.type === 'zombieSpawn') per[e.wave - 1] += 1;
    check(per.join() === '8,14,19,26,32', '웨이브마다 8 → 14 → 19 → 26 → 32마리(사격장과 같은 규칙)', per.join(' → '));
    check(all.events.some((e) => e.type === 'gameWon') && s.mode === 'won' && s.resultShown && s.resultTitle === '승리', '5웨이브를 넘기면 승리 화면이 뜬다', s.resultTitle);
    await page.click('#btn-restart');
    await g.run(5);
    s = await S();
    check(s.map === 'neon' && s.mode === 'practice' && s.alive === 0 && near(s.px, 0, 1e-9) && near(s.pz, 0, 1e-9), '"다시 하기"를 누르면 네온 거리의 처음 상태가 된다(교차로 한가운데)', `(${s.px}, ${s.pz}), 상태 ${s.mode}`);

    // ── 성능: 좀비 40마리 + 연사 + 가스통 연쇄 + 수류탄(네온 거리) ──
    await page.click('#btn-wave');
    await g.run(2);
    await page.evaluate(() => {
      const T = window.__t;
      T.holdWave3c();
      const w = window.__range.world;
      w.game.queue = Array.from({ length: 40 }, (_, i) => (i % 5 === 0 ? 'brute' : i % 2 ? 'runner' : 'walker'));
      w.game.spawnLeft = 0;
    });
    await runN(1500, { godmode: true, small: true }); // 40마리가 다 나와 몰려들 때까지
    const tg = await g.project(0, 0, -6);
    await page.mouse.move(tg.x, tg.y);
    await page.mouse.down();
    await page.keyboard.press('KeyG');
    await page.evaluate(() => { const w = window.__range.world; for (const c of w.targets.canisters) c.explodeAt = w.time + 0.3; });
    const worst = await runN(90, { godmode: true });
    await page.mouse.up();
    s = await S();
    await g.shot('pc-s3c-perf-worst.png');
    const pathMs = await page.evaluate(() => window.__t.pathMs());
    perf.stage3cRows = [
      ['그리기 호출(네온 거리: 좀비 40마리 + 연사 + 가스통 6개 연쇄 + 수류탄)', `${worst.maxCalls}`, '150 이하', worst.maxCalls <= 150],
      ['좀비(네온 거리, 동시)', `${worst.maxAlive} (그려진 수 ${worst.maxDrawn})`, '40', worst.maxAlive <= 40 && worst.maxDrawn <= 40],
      ['그림자 조명(네온 거리)', `${s.lights.shadow}개(손전등), ${s.flash.size}`, '1개, 1024', s.lights.shadow === 1 && s.flash.size === 1024],
      ['그림자 없는 조명(네온 거리)', `${s.lights.plain}개(네온 4 + 총구 1 + 폭발 1)`, '6 이하', s.lights.plain <= 6],
    ];
    perf.stage3cPathMs = pathMs;
  });

  // ════ 폰: 네온 거리 ════
  await block('폰', 'phone', 2, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();
    await g.run(20);

    C(2, '네온 거리에서 이동·사격·수류탄·가스통 폭발이 사격장과 똑같이 동작한다');
    let s = await S();
    await g.shot('phone-s3c-a-start.png');
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x + 56, y: g.L.y, id: 1 }]);
    await g.run(30);
    await g.touch('touchEnd', []);
    const moved = await S();
    check(s.touchShown && near(moved.px - s.px, 2, 0.1), '폰: 왼쪽 스틱으로 이동한다(0.5초에 2m)', `${(moved.px - s.px).toFixed(2)}m`);
    // 오른쪽 스틱을 오른쪽 위로 끝까지: 조준하고 쏜다
    await aimStick(g, 0, -1, 1);
    const out = await g.run(30);
    s = await S();
    await g.touch('touchEnd', []);
    check(shotsOf(out.events).length === 5 && near(s.aim, -Math.PI / 2, 0.01) && s.tracers > 0, '폰: 오른쪽 스틱을 끝까지 밀면 그 방향으로 쏜다(0.5초에 5발)', `${shotsOf(out.events).length}발`);
    await g.shot('phone-s3c-b-fire.png');
    // 수류탄 버튼 톡 → 조준 방향 8m
    await g.run(20);
    const gb = await page.evaluate(() => { const b = document.getElementById('btn-grenade').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    const before = await S();
    await g.touch('touchStart', [{ x: gb.x, y: gb.y, id: 3 }]);
    await g.touch('touchEnd', []);
    const fly = await g.runTrack(200, 'explosion');
    const thr = fly.events.find((e) => e.type === 'grenadeThrow');
    check(thr && fly.events.some((e) => e.type === 'explosion') && near(thr.x, before.px, 0.05) && near(thr.z, before.pz - 8, 0.05), '폰: 수류탄 버튼을 톡 누르면 조준 방향 8m로 던지고 터진다',
      thr ? `목표 (${thr.x.toFixed(2)}, ${thr.z.toFixed(2)})` : '투척 없음');

    C(6, '네온 거리에서 "웨이브 시작"을 누르면 네 끝에서 좀비가 나와 5웨이브가 진행된다');
    await page.tap('#btn-wave');
    await aimStick(g, 0, -1, 0.5);
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    const r = await page.evaluate(() => window.__t.runN(540, { godmode: true }));
    s = await S();
    check(s.mode === 'wave' && r.events.filter((e) => e.type === 'zombieSpawn').length === 8 && /웨이브 1\/5/.test(s.status), '폰: "웨이브 시작"을 누르면 네온 거리에서 웨이브가 시작된다', s.status);
    await g.shot('phone-s3c-c-wave.png');
    await aimStick(g, 0, -1, 1);
    await g.run(25);
    await g.shot('phone-s3c-d-wave-fire.png');
    await g.touch('touchEnd', []);
  });

  // ════ 시작 화면의 맵 고르기(PC) ════
  await block('맵 고르기 PC', 'desktop', 1, '', async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();

    C(1, '시작 화면의 맵 고르기로 사격장과 네온 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
    let s = await S();
    const chip = (st, id) => st.chips.find((c) => c.map === id);
    check(s.menu && s.map === 'range' && s.chips.length === 2 && chip(s, 'range').on && !chip(s, 'neon').on, '시작 화면에 맵 고르기(사격장·네온 거리)가 있고, 처음에는 사격장이 골라져 있다', `맵 ${s.map}`);
    const rangeWorld = s.worldId;
    await page.click('.map[data-map=range]');
    await g.run(2);
    check((await S()).worldId === rangeWorld, '이미 고른 맵을 다시 눌러도 아무 일도 없다');
    await page.click('.map[data-map=neon]');
    await g.run(3);
    s = await S();
    const memNeon = s.mem;
    check(s.menu && s.map === 'neon' && chip(s, 'neon').on && !chip(s, 'range').on && s.size.join('×') === '30×30' && s.lights.spot === 1 && s.signs === 8,
      '"네온 거리"를 누르면 시작 화면 뒤로 네온 거리가 깔린다(밤, 간판 8개, 손전등)', `맵 ${s.map}, ${s.size.join('×')}m`);
    await g.shot('pc-s3c-menu-neon.png');
    await page.click('#btn-play-practice');
    await g.run(30);
    s = await S();
    check(!s.menu && s.map === 'neon' && s.mode === 'practice' && near(s.px, 0, 1e-9) && near(s.pz, 0, 1e-9) && s.ammo === 30 && s.crates.every(Boolean), '"연습"을 누르면 네온 거리의 처음 상태로 시작한다(교차로 한가운데, 상자·탄 그대로)', `(${s.px}, ${s.pz}), 탄 ${s.ammo}`);
    // 어지럽힌다: 쏘고, 움직이고, 수류탄을 던진다
    const p = await g.project(2.9, 0.5, -6.2);
    await page.mouse.move(p.x, p.y);
    await g.run(30);
    await page.mouse.down();
    await page.keyboard.down('KeyD');
    await g.run(60);
    await page.mouse.up();
    await page.keyboard.up('KeyD');
    await page.keyboard.press('KeyG');
    await g.run(170);
    const messy = await S();
    check(messy.shots > 5 && messy.casings > 0 && messy.gren === 3 && messy.craters === 1 && messy.px > 1, '(준비) 네온 거리에서 쏘고 움직이고 수류탄을 던졌다', `발사 ${messy.shots}, 탄피 ${messy.casings}, 크레이터 ${messy.craters}`);
    await page.click('#btn-menu');
    await g.run(3);
    await page.click('.map[data-map=range]');
    await g.run(3);
    s = await S();
    check(s.menu && s.map === 'range' && chip(s, 'range').on && s.boards === 3 && s.crates.length === 4 && s.buildings === 0 && s.lights.spot === 0 && s.lights.shadow === 1,
      '"메인"으로 돌아가 "사격장"을 누르면 사격장으로 바뀐다(표적판 3·상자 4, 낮)', `맵 ${s.map}, 표적판 ${s.boards}, 상자 ${s.crates.length}`);
    await page.click('#btn-play-practice');
    await g.run(30);
    s = await S();
    check(!s.menu && s.map === 'range' && s.ammo === 30 && s.gren === 4 && s.decals === 0 && s.casings === 0 && s.craters === 0 && near(s.px, 0, 1e-9) && near(s.pz, 0, 1e-9),
      '사격장은 처음 상태로 시작한다(탄·수류탄 가득, 바닥 흔적 없음)', `탄 ${s.ammo}, 수류탄 ${s.gren}, 탄흔 ${s.decals}`);
    // 사격장이 예전 그대로 동작하는지: 정면 5m 표적판에 맞는다
    const q = await g.project(0, 0.8, -4);
    await page.mouse.move(q.x, q.y);
    await g.run(30);
    await page.mouse.down();
    const out = await g.run(3);
    await page.mouse.up();
    check(out.events.some((e) => e.type === 'boardHit' && e.damage === 10), '사격장에서는 지금까지처럼 정면 표적판에 맞는다');
    // 다시 네온 거리: 아까 어지럽힌 흔적이 남아 있지 않다
    await page.click('#btn-menu');
    await g.run(3);
    await page.click('.map[data-map=neon]');
    await g.run(3);
    await page.click('#btn-play-wave');
    await g.run(5);
    s = await S();
    check(s.map === 'neon' && s.mode === 'wave' && s.wave === 1 && s.decals === 0 && s.casings === 0 && s.craters === 0 && s.gren === 4 && s.crates.every(Boolean) && near(s.px, 0, 1e-9),
      '다시 네온 거리를 골라 "웨이브 도전"을 누르면 처음 상태에서 웨이브 1이 시작된다', `상태 ${s.mode}, 탄흔 ${s.decals}, 크레이터 ${s.craters}`);
    // 맵을 여러 번 오가도 그래픽 자원이 쌓이지 않는다(앞 맵의 것을 치운다)
    await page.click('#btn-menu'); await g.run(2);
    for (let i = 0; i < 3; i++) { // 시작 화면에서 맵 버튼만 번갈아 누른다
      await page.click('.map[data-map=range]'); await g.run(2);
      await page.click('.map[data-map=neon]'); await g.run(2);
    }
    s = await S();
    check(s.mem.geo <= memNeon.geo + 2 && s.mem.tex <= memNeon.tex + 2, '맵을 여러 번 오가도 그래픽 자원(도형·그림)이 쌓이지 않는다', `도형 ${memNeon.geo} → ${s.mem.geo}, 그림 ${memNeon.tex} → ${s.mem.tex}`);
  });

  // ════ 시작 화면의 맵 고르기(폰) ════
  await block('맵 고르기 폰', 'phone', 2, '', async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();
    await g.run(3);

    C(1, '시작 화면의 맵 고르기로 사격장과 네온 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
    let s = await S();
    const fit = await page.evaluate(() => window.__t.menuFit3c());
    check(fit.minX >= 0 && fit.minY >= 0 && fit.maxX <= fit.w && fit.maxY <= fit.h && s.chips.every((c) => c.h >= 44 && c.w >= 120),
      '폰 세로 화면: 맵 고르기를 넣어도 시작 화면이 한 화면에 들어오고, 맵 버튼이 누르기에 충분히 크다',
      `내용 ${Math.round(fit.minY)}~${Math.round(fit.maxY)} / 화면 높이 ${fit.h}, 맵 버튼 ${s.chips.map((c) => `${Math.round(c.w)}×${Math.round(c.h)}`).join(', ')}`);
    await g.shot('phone-s3c-0-menu.png');
    await page.tap('.map[data-map=neon]');
    await g.run(3);
    s = await S();
    check(s.map === 'neon' && s.chips.find((c) => c.map === 'neon').on, '폰: "네온 거리"를 누르면 네온 거리가 골라진다', `맵 ${s.map}`);
    await g.shot('phone-s3c-1-menu-neon.png');
    await page.tap('#btn-play-wave');
    await g.run(120);
    s = await S();
    check(!s.menu && s.map === 'neon' && s.mode === 'wave' && s.touchShown, '폰: 이어서 "웨이브 도전"을 누르면 네온 거리에서 웨이브가 시작된다', `상태 ${s.mode}`);
    await page.tap('#btn-menu');
    await g.run(3);
    await page.tap('.map[data-map=range]');
    await g.run(3);
    await page.tap('#btn-play-practice');
    await g.run(30);
    s = await S();
    check(s.map === 'range' && s.mode === 'practice' && s.boards === 3 && s.alive === 0, '폰: "메인" → "사격장" → "연습"으로 사격장에 돌아온다', `맵 ${s.map}, 상태 ${s.mode}`);
  });

  // 작은 화면에서도 시작 화면이 잘리지 않는가(맵 고르기가 늘어난 뒤)
  C(1, '시작 화면의 맵 고르기로 사격장과 네온 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
  for (const [name, w, h] of [['작은 폰 세로', 320, 568], ['가로로 눕힌 폰', 740, 360]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    try {
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__range && window.__range.ui);
      await page.waitForTimeout(300);
      const fit = await page.evaluate(() => {
        const m = document.getElementById('menu');
        const els = [...m.querySelectorAll('.kicker, h1, .lead, .map, .mode, .howto li, .ver')].filter((e) => e.getClientRects().length);
        let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
        for (const e of els) { const q = e.getBoundingClientRect(); minX = Math.min(minX, q.left); minY = Math.min(minY, q.top); maxX = Math.max(maxX, q.right); maxY = Math.max(maxY, q.bottom); }
        return { minX, minY, maxX, maxY };
      });
      check(fit.minX >= 0 && fit.minY >= 0 && fit.maxX <= w && fit.maxY <= h, `${name}(${w}×${h})에서도 시작 화면이 한 화면에 들어온다`, `내용 ${Math.round(fit.minX)}~${Math.round(fit.maxX)} × ${Math.round(fit.minY)}~${Math.round(fit.maxY)}`);
    } finally {
      await ctx.close().catch(() => {});
    }
  }
}

module.exports = { runStage3c };
