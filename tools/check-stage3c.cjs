// 거리(3-F) 완료 기준(design/plan-stage3.md F6)을 실제 브라우저에서 확인한다: 네온 거리를 대신한 낮 거리와 화면 필터.
// (3-C의 맵 고르기·이동·사격·웨이브 확인을 그대로 쓰고, 손전등·간판 확인을 낮 빛·꾸밈·필터 확인으로 바꿨다.)
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "5단계" 칸(= 3-F 거리)에 적힌다.
// 7번(앞 단계 그대로 통과·콘솔 0건)은 check.cjs가 모아서 판정한다.

const STAGE = 5;
const NEON = '?start=practice&map=street'; // (이름은 그대로: 3-F부터 거리 맵)
const lumOf = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];

async function runStage3c({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const block = async (name, kind, scale, query, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale, query);
      // 3-G: 재질 그림을 다 받아 바닥·건물을 다시 그린 뒤에 시작한다(도중에 바뀌면 화면 비교가 흔들린다)
      await g.page.waitForFunction(() => { const st = window.__range.stage; return !st.surfaces || st.surfaces.ready; }, null, { timeout: 60000 });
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
      const sun = st.sun;
      const solidKinds = [...new Set(w.targets.solids.map((q) => q.kind))].sort();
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
        sun: sun ? { size: sun.shadow.mapSize.x, hasMap: !!sun.shadow.map, cast: sun.castShadow, elevation: st.sunDir ? Math.asin(st.sunDir.y) * 180 / Math.PI : 90 } : null,
        cam: { tilt: r.config.camera.tiltDeg, viewHalf: r.followCam.viewHalf }, rangeTilt: r.baseConfig.camera.tiltDeg,
        decor: st.decor || null, floorTex: st.floor && st.floor.material.map ? st.floor.material.map.image.width : 0,
        solidKinds, solidCount: w.targets.solids.length, surf: st.surfaces || null,
        post: r.settings.post,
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
    // 화면 띠(위 y0~y1 비율)마다: 이웃 점 사이 밝기 차의 평균(또렷할수록 크다)과 평균 채도(최대-최소)
    T.bands = (bands) => {
      r.frame(T.now); // 같은 순간을 다시 그려서 바로 읽는다(그린 뒤 다른 호출로 넘어가면 화면 버퍼가 비워진다)
      const v = r.renderer.domElement;
      const c = T.canvas2 || (T.canvas2 = document.createElement('canvas'));
      c.width = v.width; c.height = v.height;
      const g2 = c.getContext('2d', { willReadFrequently: true });
      g2.drawImage(v, 0, 0);
      return bands.map(([y0, y1]) => {
        const top = Math.floor(v.height * y0), h = Math.max(2, Math.floor(v.height * (y1 - y0)));
        const d = g2.getImageData(0, top, v.width, h).data;
        const L = (i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        let edge = 0, sat = 0, n = 0;
        for (let y = 0; y < h - 1; y++) {
          for (let x = 0; x < v.width - 1; x++) {
            const i = (y * v.width + x) * 4;
            edge += Math.abs(L(i) - L(i + 4)) + Math.abs(L(i) - L(i + v.width * 4));
            sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
            n += 1;
          }
        }
        return { edge: edge / n, sat: sat / n };
      });
    };
    // 세계 좌표 점 근처(반지름 rad 픽셀)에서 가장 빨간 점(빨강 - 초록·파랑 중 큰 값이 가장 큰 점)
    T.reddest = (x, y, z, rad) => {
      r.frame(T.now);
      const v = r.renderer.domElement;
      const c = T.canvas3 || (T.canvas3 = document.createElement('canvas'));
      c.width = v.width; c.height = v.height;
      const g3 = c.getContext('2d', { willReadFrequently: true });
      g3.drawImage(v, 0, 0);
      const k = v.width / v.clientWidth, o = { x: 0, y: 0 };
      r.followCam.worldToScreen(x, y, z, o);
      const n = rad * 2 + 1;
      const d = g3.getImageData(Math.round(o.x * k) - rad, Math.round(o.y * k) - rad, n, n).data;
      let best = [0, 0, 0], score = -1e9;
      for (let i = 0; i < d.length; i += 4) {
        const sc = d[i] - Math.max(d[i + 1], d[i + 2]);
        if (sc > score) { score = sc; best = [d[i], d[i + 1], d[i + 2]]; }
      }
      return best;
    };
    // 같은 순간을 필터 끔·켬으로 그려, 필터를 끈 화면에서 색이 있는 점(채도 40 넘음)만 골라 두 화면의 평균 채도를 비교한다.
    // (회색 바닥은 "살짝 따뜻하게" 보정 때문에 오히려 색이 생기므로 뺀다.)
    T.satCompare = (y0, y1) => {
      const v = r.renderer.domElement;
      const c = T.canvas4 || (T.canvas4 = document.createElement('canvas'));
      c.width = v.width; c.height = v.height;
      const g4 = c.getContext('2d', { willReadFrequently: true });
      const top = Math.floor(v.height * y0), h = Math.max(2, Math.floor(v.height * (y1 - y0)));
      const grab = (on) => { r.settings.post = on; r.frame(T.now); g4.drawImage(v, 0, 0); return g4.getImageData(0, top, v.width, h).data; };
      const was = r.settings.post;
      const off = grab(false), on = grab(true);
      r.settings.post = was;
      let a = 0, b = 0, n = 0;
      for (let i = 0; i < off.length; i += 4) {
        const so = Math.max(off[i], off[i + 1], off[i + 2]) - Math.min(off[i], off[i + 1], off[i + 2]);
        if (so <= 40) continue;
        a += so; b += Math.max(on[i], on[i + 1], on[i + 2]) - Math.min(on[i], on[i + 1], on[i + 2]); n += 1;
      }
      return { off: n ? a / n : 0, on: n ? b / n : 0, n };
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

  // ════ PC: 거리 ════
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

    C(2, '거리에서 이동·사격·수류탄·가스통 폭발이 사격장과 똑같이 동작한다');
    let s = await S();
    check(s.map === 'street' && s.size.join('×') === '30×30' && s.crates.length === 6 && s.cans.length === 6 && s.barriers === 4 && s.buildings === 4 && s.cars === 3 && s.boards === 0,
      '거리가 열린다: 30m × 30m, 상자 6·가스통 6·방벽 4·건물 4·차 3', `${s.size.join('×')}m, 상자 ${s.crates.length}, 가스통 ${s.cans.length}, 방벽 ${s.barriers}, 건물 ${s.buildings}, 차 ${s.cars}`);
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

    // ── 3. 낮 빛·카메라·꾸밈 ──
    C(3, '거리: 해 하나가 그림자를 길게 드리우고(1024), 손전등·네온 조명이 없다. 카메라는 사격장보다 높고 비스듬하다. 거리 꾸밈이 보이고 아무것도 막지 않는다');
    await g.run(120); // 폭발 연기가 가라앉게
    await stand(0, 0, 0, -1);
    s = await S();
    check(s.lights.shadow === 1 && s.sun && s.sun.cast && s.sun.size === 1024 && s.sun.hasMap, '그림자를 만드는 조명은 해 하나(그림자 지도 1024)', `그림자 조명 ${s.lights.shadow}개, 지도 ${s.sun ? s.sun.size : '-'}`);
    check(s.lights.spot === 0 && s.lights.plain === 2, '손전등·네온 색 조명이 없다(그림자 없는 조명은 총구 1 + 폭발 1)', `스포트 ${s.lights.spot}개, 그림자 없는 조명 ${s.lights.plain}개`);
    check(s.sun.elevation <= 45 && 1 / Math.tan(s.sun.elevation * Math.PI / 180) >= 1, '해가 낮게 떠 있어 그림자가 물체 높이보다 길다', `해 고도 ${s.sun.elevation.toFixed(0)}도 → 1m 물체의 그림자 ${(1 / Math.tan(s.sun.elevation * Math.PI / 180)).toFixed(2)}m`);
    // 왼쪽 위 건물(높이 3.6m)의 그림자: 건물 앞면(z = -6)에서 3m 떨어진 차도는 그늘이고, 그늘 밖 같은 줄은 밝다.
    const shade = { x: -12, y: 0.02, z: -3.0, r: 2 }, sunny = { x: -12, y: 0.02, z: 1.0, r: 2 };
    let o = await g.run(2, [shade, sunny]);
    const shL = lumOf(o.pixels[0].hi), suL = lumOf(o.pixels[1].hi);
    check(shL < suL * 0.6, '건물 그림자가 길게 눕는다: 건물 앞면에서 3m 떨어진 차도까지 그늘이다', `그늘 밝기 ${shL.toFixed(0)}, 해 드는 곳 밝기 ${suL.toFixed(0)}`);
    await g.shot('pc-s3c-c-daylight.png');
    check(s.cam.tilt === 40 && s.cam.tilt > s.rangeTilt, '카메라가 사격장보다 비스듬하다(수직에서 40도, 사격장 28도)', `거리 ${s.cam.tilt}도, 사격장 ${s.rangeTilt}도`);
    const D = s.decor;
    check(D && D.lamps === 4 && D.signs === 2 && D.trees >= 3 && D.tufts >= 50 && D.outer >= 10 && s.floorTex >= 2048, '거리 꾸밈이 있다: 가로등 4·표지판 2·나무·풀포기, 맵 밖 건물, 차선·횡단보도를 그린 바닥(2048)', D ? `가로등 ${D.lamps}, 표지판 ${D.signs}, 나무 ${D.trees}, 풀포기 ${D.tufts}, 맵 밖 건물 ${D.outer}` : '없음');
    check(s.surf && s.surf.ready && s.surf.used, '재질 그림(3-G: 아스팔트·보도블록·벽돌·회벽·옥상 자갈·잔디)을 받아 바닥·건물에 깔았다', s.surf ? `받음 ${s.surf.ready}, 씀 ${s.surf.used}` : '없음');
    // 표지판(빨간 역삼각형)이 화면에 빨갛게 보인다
    await g.run(2);
    const red = await page.evaluate(() => window.__t.reddest(4.7, 2.0, -4.65, 6));
    check(red[0] > 110 && red[0] > red[1] * 1.6 && red[0] > red[2] * 1.6, '표지판이 위에서도 보인다(빨간 판)', `색 ${red.join(',')}`);
    // 꾸밈은 막지 않는다: 판정 물체는 상자·가스통·방벽·블록·벽뿐이고, 가로등 기둥을 지나 걸어갈 수 있고 총알도 지나간다.
    check(s.solidKinds.join() === 'barrier,building,canister,car,crate,wall' && s.solidCount === 6 + 6 + 4 + 7 + 4, '꾸밈(가로등·표지판·나무·풀)은 판정 물체가 아니다', `판정 물체 ${s.solidCount}개: ${s.solidKinds.join(', ')}`);
    await g.place(-4.45, -11.5);
    await page.keyboard.down('KeyS');
    await g.run(60);
    await page.keyboard.up('KeyS');
    s = await S();
    check(near(s.px, -4.45, 0.01) && s.pz > -9.5 + 1, '사수가 가로등 기둥(-4.45, -9.5)을 지나 걸어간다', `(${s.px.toFixed(2)}, ${s.pz.toFixed(2)})`);
    await stand(-4.45, -12.5, 0, 1);
    await page.mouse.down();
    out = await g.run(20);
    await page.mouse.up();
    const poleShots = shotsOf(out.events);
    check(poleShots.length >= 3 && poleShots.every((e) => !e.hit || e.z > -9.0), '총알이 가로등 기둥에 막히지 않는다', `${poleShots.length}발, 가장 가까운 명중점 z = ${poleShots.filter((e) => e.hit).length ? Math.min(...poleShots.filter((e) => e.hit).map((e) => e.z)).toFixed(2) : '없음'}`);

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
    // 건물(x ≤ -6, z ≤ -6: 3-F부터 보도 2m)의 가장 가까운 점까지의 거리가 몸 반지름(0.35m)보다 작으면 파고든 것이다.
    const gap = Math.hypot(s.px - Math.min(s.px, -6), s.pz - Math.min(s.pz, -6));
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
    const onFace = (e) => (near(e.x, -6, 0.01) && e.z <= -6 + 0.01) || (near(e.z, -6, 0.01) && e.x <= -6 + 0.01);
    check(wallShots.length >= 3 && wallShots.every((e) => e.hit && e.material === 'concrete' && onFace(e)), '총알: 건물 겉면에서 멈춘다(건물 안쪽으로 들어가지 않는다)',
      wallShots[0] ? `${wallShots.length}발, 첫 명중점 (${wallShots[0].x.toFixed(2)}, ${wallShots[0].z.toFixed(2)})` : '발사 없음');
    // 좀비: 건물 뒤·차 뒤에 놓고 30초 — 파고들지 않고 돌아서 온다
    await stand(0, 0, 0, -1);
    await page.click('#btn-wave');
    await g.run(2);
    await page.evaluate(() => {
      window.__t.holdWave3c();
      for (const [type, x, z] of [['walker', -5, -12], ['brute', 12, -1], ['runner', -3.2, -12.5], ['walker', 3.6, 13]]) window.__t.spawnAt(type, x, z);
    });
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    const zr = await page.evaluate(() => window.__t.runN(1500, { godmode: true, small: true }));
    check(zr.deepest < 0.03, '좀비: 건물·차·방벽에 파고들지 않는다', `가장 깊이 겹친 정도 ${Math.max(0, zr.deepest).toFixed(3)}m`);
    check(zr.nearest < 0.4, '좀비: 건물과 차를 돌아서 사수에게 닿는다', `사수와 가장 가까웠던 거리 ${zr.nearest.toFixed(2)}m`);
  });

  // ════ PC: 거리 웨이브(네 끝에서 나오고 5웨이브 진행) + 성능 ════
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

    C(6, '거리에서 "웨이브 시작"을 누르면 네 끝에서 좀비가 나와 5웨이브가 진행된다');
    let s = await S();
    check(s.waveBtn && s.mode === 'practice' && s.alive === 0, '거리에서도 누르기 전에는 좀비가 없다', `상태 ${s.mode}`);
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
    check(s.map === 'street' && s.mode === 'practice' && s.alive === 0 && near(s.px, 0, 1e-9) && near(s.pz, 0, 1e-9), '"다시 하기"를 누르면 거리의 처음 상태가 된다(교차로 한가운데)', `(${s.px}, ${s.pz}), 상태 ${s.mode}`);

    // ── 성능: 좀비 40마리 + 연사 + 가스통 연쇄 + 수류탄(거리) ──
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
      ['그리기 호출(거리: 좀비 40마리 + 연사 + 가스통 6개 연쇄 + 수류탄)', `${worst.maxCalls}`, '150 이하', worst.maxCalls <= 150],
      ['좀비(거리, 동시)', `${worst.maxAlive} (그려진 수 ${worst.maxDrawn})`, '40', worst.maxAlive <= 40 && worst.maxDrawn <= 40],
      ['그림자 조명(거리)', `${s.lights.shadow}개(해), ${s.sun.size}`, '1개, 1024', s.lights.shadow === 1 && s.sun.size === 1024],
      ['그림자 없는 조명(거리)', `${s.lights.plain}개(총구 1 + 폭발 1)`, '6 이하', s.lights.plain <= 6],
    ];
    perf.stage3cPathMs = pathMs;
  });

  // ════ 폰: 거리 ════
  await block('폰', 'phone', 2, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();
    await g.run(20);

    C(2, '거리에서 이동·사격·수류탄·가스통 폭발이 사격장과 똑같이 동작한다');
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

    C(6, '거리에서 "웨이브 시작"을 누르면 네 끝에서 좀비가 나와 5웨이브가 진행된다');
    // (그래픽 카드 없는 이 서버에서는 몰아서 그린 수백 장이 다 처리될 때까지 누르기가 밀린다: 처리를 기다린 뒤 누른다)
    await page.evaluate(() => window.__range.renderer.getContext().finish());
    await page.tap('#btn-wave', { timeout: 90000 });
    await aimStick(g, 0, -1, 0.5);
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    const r = await page.evaluate(() => window.__t.runN(540, { godmode: true }));
    s = await S();
    check(s.mode === 'wave' && r.events.filter((e) => e.type === 'zombieSpawn').length === 8 && /웨이브 1\/5/.test(s.status), '폰: "웨이브 시작"을 누르면 거리에서 웨이브가 시작된다', s.status);
    await g.shot('phone-s3c-c-wave.png');
    await aimStick(g, 0, -1, 1);
    await g.run(25);
    await g.shot('phone-s3c-d-wave-fire.png');
    await g.touch('touchEnd', []);
  });

  // ════ 화면 필터(폰, 두 맵): 미니어처 흐림·색감, 설정으로 끄기 ════
  await block('필터', 'phone', 1, `${NEON}&post=1`, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();
    await page.tap('.toggle[data-key=shake]');
    await g.run(30);
    C(4, '화면 필터: 위·아래는 흐리고 가운데는 또렷하다. 설정에서 끄면 필터 없는 화면이 된다. 두 맵 모두 적용된다');
    // 한 맵에서: 필터 켬(A) → 끔(B) → 다시 켬(C)으로 같은 장면을 그려 띠마다 비교한다.
    const measure = async (bands) => {
      const one = async () => { const o = await g.run(1); const calls = await page.evaluate(() => window.__range.renderer.info.render.calls); return { b: await page.evaluate((bb) => window.__t.bands(bb), bands), calls }; };
      const A = await one();
      await page.tap('.toggle[data-key=post]');
      const B = await one();
      const off = (await S()).post;
      await page.tap('.toggle[data-key=post]');
      const C2 = await one();
      return { A, B, C: C2, off, on: (await S()).post };
    };
    const rt = (a, b) => a / Math.max(1e-6, b);
    // 거리: 위 5~12%, 가운데 46~56%, 아래 90~97%
    let m = await measure([[0.05, 0.12], [0.46, 0.56], [0.9, 0.97]]);
    await g.shot('phone-s3c-f-filter-street.png');
    let [top, mid, bot] = [0, 1, 2].map((i) => ({ on: m.A.b[i], off: m.B.b[i] }));
    check(m.on && rt(top.on.edge, top.off.edge) < 0.6 && rt(bot.on.edge, bot.off.edge) < 0.6, '거리: 필터를 켜면 화면 위·아래가 흐려진다',
      `또렷함(켬/끔) 위 ${top.on.edge.toFixed(1)}/${top.off.edge.toFixed(1)}, 아래 ${bot.on.edge.toFixed(1)}/${bot.off.edge.toFixed(1)}`);
    check(rt(mid.on.edge, mid.off.edge) > 0.85, '거리: 가운데(사수 주변)는 또렷하게 남는다', `또렷함(켬/끔) ${mid.on.edge.toFixed(1)}/${mid.off.edge.toFixed(1)}`);
    const sc = await page.evaluate(() => window.__t.satCompare(0.3, 0.75));
    check(sc.n > 500 && rt(sc.on, sc.off) < 0.95, '거리: 색이 있는 물체(방벽·차·잔디 등)의 색이 조금 바랜다(채도가 낮아진다)', `채도(켬/끔) ${sc.on.toFixed(1)}/${sc.off.toFixed(1)}, 색 있는 점 ${sc.n}개`);
    check(m.off === false && m.A.calls - m.B.calls === 3 && Math.abs(rt(m.C.b[0].edge, m.A.b[0].edge) - 1) < 0.02, '설정의 "필터" 단추로 끄면 필터 없이 그리고(그리기 3번 줄어든다), 다시 켜면 돌아온다',
      `그리기 호출 켬 ${m.A.calls} · 끔 ${m.B.calls}`);
    // 사격장: 위쪽 표적을 가리지 않게 맨 가장자리만 살짝 흐리다.
    await page.evaluate(() => window.__range.selectMap('range'));
    await g.run(30);
    m = await measure([[0.0, 0.04], [0.46, 0.56], [0.97, 1.0]]);
    await g.shot('phone-s3c-g-filter-range.png');
    [top, mid, bot] = [0, 1, 2].map((i) => ({ on: m.A.b[i], off: m.B.b[i] }));
    check((await S()).map === 'range' && rt(top.on.edge, top.off.edge) < 0.9 && rt(mid.on.edge, mid.off.edge) > 0.9 && rt(mid.on.sat, mid.off.sat) < 0.95,
      '사격장에도 필터가 적용된다(맨 위 가장자리만 살짝 흐리고 가운데는 또렷, 색은 조금 바램)',
      `또렷함(켬/끔) 위 ${top.on.edge.toFixed(1)}/${top.off.edge.toFixed(1)}, 가운데 ${mid.on.edge.toFixed(1)}/${mid.off.edge.toFixed(1)} · 채도 ${mid.on.sat.toFixed(1)}/${mid.off.sat.toFixed(1)}`);
    // 폰 세로 화면: 설정 단추 4개와 메인 단추가 겹치지 않고 화면 안에 있다
    const fit = await page.evaluate(() => {
      const rects = [...document.querySelectorAll('#settings .toggle, #btn-menu')].map((e) => e.getBoundingClientRect());
      let overlap = false;
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap = true;
      }
      return { overlap, minX: Math.min(...rects.map((q) => q.left)), maxX: Math.max(...rects.map((q) => q.right)), w: window.innerWidth, n: rects.length };
    });
    check(fit.n === 5 && !fit.overlap && fit.minX >= 0 && fit.maxX <= fit.w, '폰 세로 화면: 설정 단추 4개(필터 포함)와 메인 단추가 겹치지 않고 화면 안에 있다', `${fit.minX.toFixed(0)}~${fit.maxX.toFixed(0)} / ${fit.w}`);
    await page.setViewportSize({ width: 320, height: 568 });
    await g.run(3);
    const fit2 = await page.evaluate(() => {
      const rects = [...document.querySelectorAll('#settings .toggle, #btn-menu')].map((e) => e.getBoundingClientRect());
      let overlap = false;
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap = true;
      }
      return { overlap, minX: Math.min(...rects.map((q) => q.left)), maxX: Math.max(...rects.map((q) => q.right)), w: window.innerWidth };
    });
    check(!fit2.overlap && fit2.minX >= 0 && fit2.maxX <= fit2.w, '작은 폰(320×568)에서도 설정 단추와 메인 단추가 겹치지 않는다', `${fit2.minX.toFixed(0)}~${fit2.maxX.toFixed(0)} / ${fit2.w}`);
  });

  // ════ 시작 화면의 맵 고르기(PC) ════
  await block('맵 고르기 PC', 'desktop', 1, '', async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.c());
    await g.freeze();

    C(1, '시작 화면의 맵 고르기로 사격장과 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
    let s = await S();
    const chip = (st, id) => st.chips.find((c) => c.map === id);
    check(s.menu && s.map === 'range' && s.chips.length === 2 && chip(s, 'range').on && !chip(s, 'street').on, '시작 화면에 맵 고르기(사격장·거리)가 있고, 처음에는 사격장이 골라져 있다', `맵 ${s.map}`);
    const rangeWorld = s.worldId;
    await page.click('.map[data-map=range]');
    await g.run(2);
    check((await S()).worldId === rangeWorld, '이미 고른 맵을 다시 눌러도 아무 일도 없다');
    await page.click('.map[data-map=street]');
    await g.run(3);
    s = await S();
    const memNeon = s.mem;
    check(s.menu && s.map === 'street' && chip(s, 'street').on && !chip(s, 'range').on && s.size.join('×') === '30×30' && s.lights.spot === 0 && s.sun && s.sun.size === 1024,
      '"거리"를 누르면 시작 화면 뒤로 거리가 깔린다(낮, 해 그림자)', `맵 ${s.map}, ${s.size.join('×')}m`);
    await g.shot('pc-s3c-menu-street.png');
    await page.click('#btn-play-practice');
    await g.run(30);
    s = await S();
    check(!s.menu && s.map === 'street' && s.mode === 'practice' && near(s.px, 0, 1e-9) && near(s.pz, 0, 1e-9) && s.ammo === 30 && s.crates.every(Boolean), '"연습"을 누르면 거리의 처음 상태로 시작한다(교차로 한가운데, 상자·탄 그대로)', `(${s.px}, ${s.pz}), 탄 ${s.ammo}`);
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
    check(messy.shots > 5 && messy.casings > 0 && messy.gren === 3 && messy.craters === 1 && messy.px > 1, '(준비) 거리에서 쏘고 움직이고 수류탄을 던졌다', `발사 ${messy.shots}, 탄피 ${messy.casings}, 크레이터 ${messy.craters}`);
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
    // 다시 거리: 아까 어지럽힌 흔적이 남아 있지 않다
    await page.click('#btn-menu');
    await g.run(3);
    await page.click('.map[data-map=street]');
    await g.run(3);
    await page.click('#btn-play-wave');
    await g.run(5);
    s = await S();
    check(s.map === 'street' && s.mode === 'wave' && s.wave === 1 && s.decals === 0 && s.casings === 0 && s.craters === 0 && s.gren === 4 && s.crates.every(Boolean) && near(s.px, 0, 1e-9),
      '다시 거리를 골라 "웨이브 도전"을 누르면 처음 상태에서 웨이브 1이 시작된다', `상태 ${s.mode}, 탄흔 ${s.decals}, 크레이터 ${s.craters}`);
    // 맵을 여러 번 오가도 그래픽 자원이 쌓이지 않는다(앞 맵의 것을 치운다)
    await page.click('#btn-menu'); await g.run(2);
    for (let i = 0; i < 3; i++) { // 시작 화면에서 맵 버튼만 번갈아 누른다
      await page.click('.map[data-map=range]'); await g.run(2);
      await page.click('.map[data-map=street]'); await g.run(2);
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

    C(1, '시작 화면의 맵 고르기로 사격장과 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
    let s = await S();
    const fit = await page.evaluate(() => window.__t.menuFit3c());
    check(fit.minX >= 0 && fit.minY >= 0 && fit.maxX <= fit.w && fit.maxY <= fit.h && s.chips.every((c) => c.h >= 44 && c.w >= 120),
      '폰 세로 화면: 맵 고르기를 넣어도 시작 화면이 한 화면에 들어오고, 맵 버튼이 누르기에 충분히 크다',
      `내용 ${Math.round(fit.minY)}~${Math.round(fit.maxY)} / 화면 높이 ${fit.h}, 맵 버튼 ${s.chips.map((c) => `${Math.round(c.w)}×${Math.round(c.h)}`).join(', ')}`);
    await g.shot('phone-s3c-0-menu.png');
    await page.tap('.map[data-map=street]');
    await g.run(3);
    s = await S();
    check(s.map === 'street' && s.chips.find((c) => c.map === 'street').on, '폰: "거리"를 누르면 거리가 골라진다', `맵 ${s.map}`);
    await g.shot('phone-s3c-1-menu-street.png');
    await page.tap('#btn-play-wave');
    await g.run(120);
    s = await S();
    check(!s.menu && s.map === 'street' && s.mode === 'wave' && s.touchShown, '폰: 이어서 "웨이브 도전"을 누르면 거리에서 웨이브가 시작된다', `상태 ${s.mode}`);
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
  C(1, '시작 화면의 맵 고르기로 사격장과 거리를 오갈 수 있고, 바꾸면 처음 상태로 시작한다');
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
