// 3단계 3-B 완료 기준(design/plan-stage3.md B4)과 시작 화면 기준(M3)을 실제 브라우저에서 확인한다.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "4단계" 칸(= 3-B)에 적힌다.
// 기준 번호: 1~7 = B4의 일곱 줄, 8~12 = M3의 다섯 줄. 7번(앞 단계 그대로 통과·콘솔 0건)은 check.cjs가 모아서 판정한다.

const STAGE = 4;

async function runStage3b({ browser, url, openGame, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const block = async (name, kind, scale, query, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale, query);
      await install(g.page);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(3-B ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', STAGE);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // 페이지 안 도우미(3-B용)
  const install = (page) => page.evaluate(async () => {
    const r = window.__range;
    const T = window.__t;
    const wm = await import('./js/sim/world.js');
    const am = await import('./js/sim/arsenal.js');
    const gm = await import('./js/sim/game.js');
    const w = r.world;
    const WS = r.config.weapons;
    const text = (id) => document.getElementById(id).textContent;
    const shown = (id) => { const e = document.getElementById(id); return getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
    const line = { x: 0, z: 0, dist: 0, hit: false };
    T.b = () => {
      const ar = w.arsenal, cur = w.weapon;
      const slots = [...document.querySelectorAll('#wheel .slot')];
      return {
        id: cur.id, index: ar.current, ammo: cur.ammo, mag: cur.cfg.magazine, range: cur.cfg.range,
        spread: cur.spread, spreadMin: cur.cfg.spreadMin, spreadMax: cur.cfg.spreadMax, reloading: cur.reloading, sw: ar.switchLeft,
        n: cur.attachCount, has: WS.wheel.filter((k) => cur.has[k]), ammos: ar.slots.map((s) => s.ammo), counts: ar.slots.map((s) => s.attachCount),
        name: text('weapon-name'), mods: text('weapon-mods'), hudAmmo: text('ammo'), btnName: text('btn-weapon-name'), reloadText: text('reload-text'),
        guns: WS.order.map((id) => r.shooter.parts[id].base.visible),
        parts: WS.wheel.map((k) => r.shooter.parts[cur.id][k].visible),
        wheel: {
          open: r.input.wheel.open, touch: r.input.wheel.touch, sel: r.input.wheel.selected, shown: shown('wheel'),
          x: r.input.wheel.x, y: r.input.wheel.y, count: text('wheel-count'),
          hub: getComputedStyle(document.querySelector('#wheel .hub')).display !== 'none',
          on: slots.map((e) => e.classList.contains('on')), selEl: slots.findIndex((e) => e.classList.contains('sel')),
          full: document.getElementById('wheel').classList.contains('full'),
          rects: slots.map((e) => { const q = e.getBoundingClientRect(); return { l: q.left, t: q.top, r: q.right, b: q.bottom }; }),
        },
        toast: shown('toast') ? text('toast') : '',
        laser: r.effects.laserVisible, tracers: r.effects.tracersLive, flashScale: r.effects.flashScale, trauma: r.followCam.trauma,
        shots: w.stats.shots, time: w.time, px: w.player.x, pz: w.player.z, hp: w.player.hp, mode: w.game.mode, map: r.mapId, alive: w.zombies.alive,
        menu: r.menuOpen, menuShown: shown('menu'), hudShown: shown('hud'), resultShown: shown('result'), touchShown: shown('touch'),
        howTouch: shown('howto-touch'), howMouse: shown('howto-mouse'),
        calls: r.renderer.info.render.calls, decals: r.impacts.decalCount, casings: r.effects.casings.used, debris: r.impacts.debris.used,
        particles: r.impacts.particlesLive, dmg: r.damageNumbers.live, gren: w.grenades.count, craters: w.craters.ring.used,
        aimDist: wm.aimLine(w, line).dist, aimHit: line.hit,
      };
    };
    // 바로 그 무기를 든 상태로 만든다(교체 시간 없이). 점검 준비용.
    T.arm = (index) => { am.switchWeapon(w, index); w.arsenal.switchLeft = 0; };
    T.attach = (key) => am.toggleAttachment(w, key);
    T.lose = () => gm.hurtPlayer(w, 9999, 0, 0);
    // 총 모양이 무기마다 다른가: 총 도형의 길이(앞뒤)·폭
    T.gunSizes = () => WS.order.map((id) => {
      const geo = r.shooter.parts[id].base.geometry;
      geo.computeBoundingBox();
      const bb = geo.boundingBox;
      return { id, len: bb.max.x - bb.min.x, wid: bb.max.z - bb.min.z };
    });
    // 탄을 계속 채워 주면서 n프레임 연사(풀 상한 확인용). 가장 많았던 값을 돌려준다.
    T.spam = (n) => {
      const max = { calls: 0, tracers: 0, particles: 0, debris: 0, decals: 0, casings: 0, dmg: 0 };
      for (let i = 0; i < n; i++) {
        w.weapon.ammo = w.weapon.cfg.magazine;
        T.now += 1000 / 60 + 1e-7;
        r.frame(T.now);
        T.frames += 1;
        max.calls = Math.max(max.calls, r.renderer.info.render.calls);
        max.tracers = Math.max(max.tracers, r.effects.tracersLive);
        max.particles = Math.max(max.particles, r.impacts.particlesLive);
        max.debris = Math.max(max.debris, r.impacts.debris.used);
        max.decals = Math.max(max.decals, r.impacts.decalCount);
        max.casings = Math.max(max.casings, r.effects.casings.used);
        max.dmg = Math.max(max.dmg, r.damageNumbers.live);
      }
      r.renderer.getContext().finish();
      return max;
    };
    // 시작 화면의 글자·버튼이 화면 안에 다 들어오는가
    T.menuFit = () => {
      const m = document.getElementById('menu');
      const els = [...m.querySelectorAll('.kicker, h1, .lead, .mode, .howto li, .ver')].filter((e) => e.getClientRects().length);
      let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, clipped = 0;
      for (const e of els) {
        const q = e.getBoundingClientRect();
        minX = Math.min(minX, q.left); minY = Math.min(minY, q.top); maxX = Math.max(maxX, q.right); maxY = Math.max(maxY, q.bottom);
        if (e.scrollWidth > e.clientWidth + 1) clipped += 1;
      }
      return { minX, minY, maxX, maxY, clipped, n: els.length, w: window.innerWidth, h: window.innerHeight };
    };
  });

  const WEAPONS = [
    { i: 0, id: 'smg', name: '기관단총', mag: 30, range: 12, damage: 10 },
    { i: 1, id: 'rifle', name: '돌격소총', mag: 25, range: 18, damage: 20 },
    { i: 2, id: 'shotgun', name: '산탄총', mag: 6, range: 8, damage: 9 },
  ];
  // 총 모양: 든 무기의 총 도형만 보인다(무기는 5종: 4단계에서 소음 권총·저격총이 늘었다)
  const onlyGun = (s, i) => s.guns.length >= 3 && s.guns.every((v, k) => v === (k === i));
  const pulls = (events) => new Set(events.filter((e) => e.type === 'shot').map((e) => e.f)).size; // 방아쇠를 당긴 횟수(산탄총은 한 번에 8알)
  const shotsOf = (events) => events.filter((e) => e.type === 'shot');

  // ════ PC: 무기·부착물 ════
  await block('PC', 'desktop', 1, '?start=practice', async (g) => {
    const { page } = g;
    const B = () => page.evaluate(() => window.__t.b());
    const cx = g.vp.width / 2, cy = g.vp.height / 2;
    const aimMouse = async (x, y, z, settle = 40) => {
      let p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(settle);
      p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(4);
    };
    const fresh = async () => { // 실제 "메인 → 연습 사격장" 경로로 처음 상태를 만든다
      await page.evaluate(() => { window.__range.openMenu(); window.__range.startGame('practice', window.__range.mapId); }); // 4단계부터 맵을 안 주면 사격장으로 간다
      await g.run(2);
    };
    // Q 휠을 열고 (dx,dy) 쪽을 가리킨 뒤 뗀다. 가리키는 동안의 상태를 돌려준다.
    const wheelPick = async (dx, dy) => {
      await page.keyboard.down('KeyQ');
      await g.run(2);
      await page.mouse.move(cx + dx, cy + dy);
      await g.run(2);
      const mid = await B();
      await page.keyboard.up('KeyQ');
      await g.run(2);
      return mid;
    };
    await g.freeze();
    await aimMouse(0, 0.8, -4);

    // ── 1. 무기 교체 ──
    C(1, '폰에서 무기 버튼, PC에서 1·2·3 키로 무기가 바뀌고 화면의 무기 이름·탄수·총 모양이 바뀐다');
    let s = await B();
    check(s.id === 'smg' && s.name === '기관단총' && s.hudAmmo === '30/30' && onlyGun(s, 0), '처음에는 기관단총을 들고 있다(이름·탄수·총 모양)', `${s.name} ${s.hudAmmo}`);
    await page.keyboard.press('Digit2');
    await page.mouse.down();
    let out = await g.run(40);
    await page.mouse.up();
    const sw = out.events.find((e) => e.type === 'weaponSwitch');
    const first = shotsOf(out.events)[0];
    s = await B();
    check(s.id === 'rifle' && s.name === '돌격소총' && /^\d+\/25$/.test(s.hudAmmo) && onlyGun(s, 1), 'PC: 2를 누르면 돌격소총(이름·탄수 /25·총 모양)', `${s.name} ${s.hudAmmo}`);
    check(sw && first && first.f - sw.f === 24, '교체에 0.4초(24프레임)가 걸리고 그동안은 쏠 수 없다', sw && first ? `교체 뒤 ${first.f - sw.f}프레임째 첫 발` : '사건 없음');
    await page.keyboard.press('Digit1');
    await g.run(3);
    s = await B();
    check(s.reloadText === '무기 교체 중' && s.sw > 0, '교체하는 동안 화면에 "무기 교체 중"이 뜬다', s.reloadText);
    await g.run(30);
    await page.keyboard.press('Digit3');
    await g.run(30);
    s = await B();
    check(s.id === 'shotgun' && s.name === '산탄총' && s.hudAmmo === '6/6' && onlyGun(s, 2), 'PC: 3을 누르면 산탄총(이름·탄수 6/6·총 모양)', `${s.name} ${s.hudAmmo}`);
    await g.shot('pc-s3b-shotgun.png');
    await page.keyboard.press('Digit1');
    await g.run(30);
    s = await B();
    check(s.id === 'smg' && s.hudAmmo === '30/30', 'PC: 1을 누르면 기관단총으로 돌아온다', `${s.name} ${s.hudAmmo}`);
    await page.waitForTimeout(200);
    await page.mouse.wheel(0, 100);
    await g.run(30);
    const afterDown = (await B()).id;
    await page.waitForTimeout(200);
    await page.mouse.wheel(0, -100);
    await g.run(30);
    const afterUp = (await B()).id;
    check(afterDown === 'rifle' && afterUp === 'smg', 'PC: 마우스 휠로도 다음·이전 무기로 바뀐다', `아래로 → ${afterDown}, 위로 → ${afterUp}`);
    const sizes = await page.evaluate(() => window.__t.gunSizes());
    check(Math.abs(sizes[0].len - sizes[1].len) > 0.05 && Math.abs(sizes[1].len - sizes[2].len) > 0.02 && Math.abs(sizes[0].len - sizes[2].len) > 0.05, '총 모양(길이)이 무기마다 다르다',
      sizes.map((q) => `${q.id} ${q.len.toFixed(2)}m`).join(', '));

    // ── 2. 무기별 수치 ──
    C(2, '무기마다 탄창·연사·피해·사거리가 표와 같다(산탄총은 한 번에 8알)');
    const RATE = { smg: [120, 20], rifle: [180, 21], shotgun: [180, 4] }; // [프레임 수, 그동안 당겨지는 횟수]
    const seen = {};
    for (const W of WEAPONS) {
      await fresh();
      await page.evaluate((i) => window.__t.arm(i), W.i);
      // 가리는 표적이 없는 오른쪽 끝 줄에서 정면으로: 사거리와 연사 속도
      await g.place(4.9, 2);
      await aimMouse(4.9, 0.8, -8);
      s = await B();
      check(s.mag === W.mag && s.hudAmmo === `${W.mag}/${W.mag}` && near(s.range, W.range, 1e-9), `${W.name}: 탄창 ${W.mag}발, 사거리 ${W.range}m`, `탄창 ${s.hudAmmo}, 사거리 ${s.range}m`);
      check(near(s.aimDist, W.range, 0.01) && !s.aimHit, `${W.name}: 조준선이 총구에서 ${W.range}m까지 간다`, `${s.aimDist.toFixed(2)}m`);
      const [frames, want] = RATE[W.id];
      await page.mouse.down();
      out = await g.run(frames);
      await page.mouse.up();
      const n = pulls(out.events);
      check(n === want, `${W.name}: 연사 속도가 표와 같다(${(frames / 60).toFixed(0)}초 동안 ${want}번)`, `${n}번`);
      // 퍼져서 옆 벽에 맞는 탄도 있으므로, 아무 데도 맞지 않은 탄이 간 거리와 전체 탄 중 가장 멀리 간 거리를 본다.
      const all = shotsOf(out.events).map((e) => ({ hit: e.hit, d: Math.hypot(e.x - e.ox, e.z - e.oz) }));
      const missed = all.filter((q) => !q.hit);
      const reach = Math.max(...all.map((q) => q.d));
      check(missed.length > 0 && missed.every((q) => near(q.d, W.range, 0.02)) && reach <= W.range + 0.02, `${W.name}: 아무 데도 맞지 않은 탄은 ${W.range}m에서 사라진다(그보다 멀리 가는 탄은 없다)`,
        `빗나간 탄 ${missed.length}발 모두 ${W.range}m, 가장 멀리 간 탄 ${reach.toFixed(2)}m`);
      // 탄창: 빌 때까지 당겨서 세어 본다
      await g.run(30);
      await page.evaluate(() => { const w = window.__range.world.weapon; w.ammo = w.cfg.magazine; });
      await page.mouse.down();
      // 탄이 떨어질 때까지만 누른다(빈 탄창에서 계속 누르면 자동으로 재장전해 다시 나가므로 — 4단계 15번).
      out = { events: [] };
      for (let k = 0; k < 60; k++) {
        out.events.push(...(await g.run(10)).events);
        if ((await B()).ammo === 0) break;
      }
      await page.mouse.up();
      s = await B();
      check(pulls(out.events) === W.mag && s.ammo === 0, `${W.name}: ${W.mag}번 쏘면 탄이 떨어진다`, `${pulls(out.events)}번, 남은 탄 ${s.ammo}`);
      seen[W.id] = { empty: s };
      // 피해: 5m 표적판(내구도 30)
      await fresh();
      await page.evaluate((i) => window.__t.arm(i), W.i);
      await g.place(0, 0);
      await aimMouse(0, 0.8, -4);
      await page.mouse.down();
      out = await g.run(1);
      await page.mouse.up();
      const hits = out.events.filter((e) => e.type === 'boardHit');
      const st = await B();
      seen[W.id].shot = { shots: shotsOf(out.events).length, hits, st };
      if (W.id === 'shotgun') {
        check(shotsOf(out.events).length === 8 && st.ammo === 5, '산탄총: 한 번 당기면 8알이 나가고 탄은 1발 줄어든다', `${shotsOf(out.events).length}알, 탄 ${st.ammo}/6`);
        check(hits.length >= 3 && hits.every((e) => e.damage === 9), '산탄총: 알 하나의 피해는 9(여러 알이 한꺼번에 맞는다)', `표적판에 맞은 알 ${hits.length}개, 피해 ${hits.map((e) => e.damage).join('·')}`);
        const angles = shotsOf(out.events).map((e) => Math.atan2(e.x - e.ox, -(e.z - e.oz)));
        check(angles.every((a) => Math.abs(a) <= 0.11 + 0.002) && Math.max(...angles) - Math.min(...angles) > 0.02, '산탄총: 알마다 ±0.11 안에서 흩어진다', `각도 ${Math.min(...angles).toFixed(3)} ~ ${Math.max(...angles).toFixed(3)}`);
        check(st.tracers >= 7, '산탄총: 궤적이 한 번에 여러 줄(8줄) 보인다', `보이는 궤적 ${st.tracers}줄`);
        await g.run(2);
        await g.shot('pc-s3b-shotgun-fire.png');
      } else {
        check(hits.length === 1 && hits[0].damage === W.damage, `${W.name}: 한 발 피해 ${W.damage}`, hits.length ? `피해 ${hits[0].damage}, 표적판 내구도 30 → ${hits[0].hp}` : '명중 없음');
      }
    }
    const fs = (id) => seen[id].shot.st;
    check(fs('shotgun').flashScale > 1.5 && fs('smg').flashScale < 1.35, '산탄총의 총구 화염이 기관단총보다 크다', `산탄총 ${fs('shotgun').flashScale.toFixed(2)}배, 기관단총 ${fs('smg').flashScale.toFixed(2)}배`);
    check(fs('shotgun').trauma > fs('rifle').trauma + 0.2 && fs('rifle').trauma > fs('smg').trauma, '화면 흔들림: 산탄총 > 돌격소총 > 기관단총', `${fs('shotgun').trauma.toFixed(2)} > ${fs('rifle').trauma.toFixed(2)} > ${fs('smg').trauma.toFixed(2)}`);
    // 재장전 시간: 돌격소총 2.1초, 산탄총 한 발씩 0.5초
    await fresh();
    await page.evaluate(() => { window.__t.arm(1); window.__range.world.weapon.ammo = 3; });
    await page.keyboard.press('KeyR');
    out = await g.run(140);
    const rs = out.events.find((e) => e.type === 'reloadStart');
    const rd = out.events.find((e) => e.type === 'reloadDone');
    check(rs && rd && rd.f - rs.f === 126 && (await B()).ammo === 25, '돌격소총: 재장전 2.1초(126프레임) 뒤 25발', rs && rd ? `${rd.f - rs.f}프레임` : '사건 없음');
    await page.evaluate(() => { window.__t.arm(2); window.__range.world.weapon.ammo = 0; });
    await page.keyboard.press('KeyR');
    const ammoAt = [];
    await g.run(1);
    for (let k = 0; k < 6; k++) { await g.run(30); ammoAt.push((await B()).ammo); }
    check(ammoAt.join() === '1,2,3,4,5,6', '산탄총: 한 발씩 0.5초마다 장전된다', `0.5초마다 탄 수 ${ammoAt.join(' → ')}`);
    // 탄을 2발 남겨 둔다: 1발이면 쏘고 나서 탄창이 비어, 누르고 있는 동안 자동 재장전(4단계 15번)이 바로 다시 시작된다.
    await page.evaluate(() => { window.__range.world.weapon.ammo = 2; });
    await page.keyboard.press('KeyR');
    await g.run(10);
    const midReload = await B();
    await page.mouse.down();
    out = await g.run(2);
    await page.mouse.up();
    check(midReload.reloading && shotsOf(out.events).length === 8 && !(await B()).reloading, '산탄총: 장전 중에도 탄이 있으면 쏠 수 있다(장전은 멈춘다)', `장전 중 사격 ${shotsOf(out.events).length}알`);

    // ── 3. 탄수 기억 ──
    C(3, '무기를 바꿔도 각 무기의 남은 탄수가 기억된다');
    await fresh();
    await g.place(4.9, 2);
    await aimMouse(4.9, 0.8, -8);
    await page.mouse.down(); await g.run(37); await page.mouse.up(); // 기관단총 7발
    await g.run(2);
    const a1 = await B();
    await page.keyboard.press('Digit2'); await g.run(30);
    await page.mouse.down(); await g.run(30); await page.mouse.up(); // 돌격소총 4발
    await g.run(2);
    const a2 = await B();
    await page.keyboard.press('Digit3'); await g.run(30);
    await page.mouse.down(); await g.run(5); await page.mouse.up(); // 산탄총 1번
    await g.run(2);
    const a3 = await B();
    await page.keyboard.press('Digit1'); await g.run(30);
    const a4 = await B();
    await page.keyboard.press('Digit2'); await g.run(30);
    const a5 = await B();
    check(a1.ammo === 23 && a2.ammo === 21 && a3.ammo === 5, '기관단총 7발, 돌격소총 4발, 산탄총 1번을 쏘았다', `${a1.ammo}/30, ${a2.ammo}/25, ${a3.ammo}/6`);
    check(a4.id === 'smg' && a4.ammo === 23 && a4.hudAmmo === '23/30', '기관단총으로 돌아오면 23발이 남아 있다(화면 표시도)', a4.hudAmmo);
    check(a5.id === 'rifle' && a5.ammo === 21 && a5.hudAmmo === '21/25' && a5.ammos.join() === '23,21,5,12,5', '돌격소총은 21발, 산탄총은 5발 그대로', `${a5.hudAmmo} · 세 무기 ${a5.ammos.join('/')}`);

    // ── 4. 부착물 휠 ──
    C(4, '휠을 열어 칸을 고르면 부착물이 달리고, 다시 고르면 떼어진다. 2개를 넘겨 달 수 없다');
    await fresh();
    await page.keyboard.press('Digit2');
    await g.run(30);
    await page.keyboard.down('KeyQ');
    await g.run(2);
    s = await B();
    check(s.wheel.open && s.wheel.shown && !s.wheel.touch && s.wheel.hub && near(s.wheel.x, cx, 1) && near(s.wheel.y, cy, 1) && s.wheel.count === '0/2',
      'PC: Q를 누르고 있으면 화면 가운데에 휠이 열린다(가운데에 "0/2")', `열림 ${s.wheel.shown}, 위치 (${s.wheel.x}, ${s.wheel.y}), ${s.wheel.count}`);
    await page.mouse.move(cx + 112, cy);
    await page.keyboard.down('KeyW');
    await g.run(20);
    await page.keyboard.up('KeyW');
    const open = await B();
    check(open.wheel.sel === 1 && open.wheel.selEl === 1, '마우스로 가리킨 칸(오른쪽 = 손잡이)이 강조된다', `고른 칸 ${open.wheel.sel}`);
    check(open.time > s.time + 0.3 && open.pz < s.pz - 0.5, '휠이 열려 있는 동안에도 게임은 멈추지 않는다(시간이 가고 이동도 된다)', `시간 +${(open.time - s.time).toFixed(2)}초, 이동 ${(s.pz - open.pz).toFixed(2)}m`);
    await g.shot('pc-s3b-wheel.png');
    await page.keyboard.up('KeyQ');
    await g.run(2);
    s = await B();
    check(!s.wheel.open && !s.wheel.shown && s.has.join() === 'grip' && s.mods === '손잡이' && s.parts.join() === 'false,true,false,false',
      'Q를 떼면 휠이 닫히고 손잡이가 달린다(화면 표시·총 모양에도)', `부착물 ${s.mods}`);
    let mid = await wheelPick(112, 0);
    s = await B();
    check(mid.wheel.on[1] === true && s.has.length === 0 && s.mods === '부착물 없음' && s.parts.every((v) => !v), '같은 칸을 다시 고르면 떼어진다', `부착물 ${s.mods}`);
    await wheelPick(0, -112); // 확장 탄창
    await wheelPick(0, 112); // 긴 총열
    s = await B();
    check(s.has.join() === 'mag,barrel' && s.n === 2 && s.mag === 38 && near(s.range, 22.5, 1e-9), '확장 탄창과 긴 총열 2개를 달았다', `${s.mods} · 탄창 ${s.mag}, 사거리 ${s.range}m`);
    mid = await wheelPick(-112, 0); // 레이저: 3개째
    s = await B();
    check(mid.wheel.full && mid.wheel.count === '2/2' && s.has.join() === 'mag,barrel' && s.n === 2, '2개가 달린 상태에서 3개째는 달리지 않는다', `부착물 ${s.mods} (${s.n}개)`);
    check(/2개까지/.test(s.toast), '달 수 없다는 안내가 뜬다', s.toast || '안내 없음');
    await g.shot('pc-s3b-denied.png');
    await wheelPick(0, 0);
    s = await B();
    check(s.has.join() === 'mag,barrel', '칸을 고르지 않고(가운데에서) 떼면 아무 일도 없다', s.mods);
    await wheelPick(0, 112);
    await wheelPick(-112, 0);
    s = await B();
    check(s.has.join() === 'mag,laser', '하나를 떼면 다른 것을 달 수 있다', s.mods);
    await page.keyboard.press('Digit1');
    await g.run(30);
    s = await B();
    check(s.id === 'smg' && s.has.join() === 'laser' && s.counts.join() === '1,2,0,0,0', '부착물은 무기마다 따로 기억한다', `기관단총 ${s.mods} · 무기별 개수 ${s.counts.join('/')}`);

    // ── 5. 부착물 효과 ──
    C(5, '부착물 효과가 표와 같다(확장 탄창·손잡이·긴 총열·레이저 조준기)');
    // 확장 탄창: 기관단총 30 → 45
    await fresh();
    await g.place(4.9, 2);
    await aimMouse(4.9, 0.8, -8);
    await page.evaluate(() => window.__t.attach('mag'));
    await g.run(2);
    s = await B();
    const before = s.hudAmmo;
    await page.keyboard.press('KeyR');
    await g.run(100);
    s = await B();
    await page.mouse.down();
    out = await g.run(300);
    await page.mouse.up();
    check(before === '30/45' && s.hudAmmo === '45/45' && pulls(out.events) === 45, '확장 탄창: 기관단총 30 → 45발(재장전하면 45발이 차고, 45발이 나간다)', `달자마자 ${before} → 재장전 뒤 ${s.hudAmmo} → ${pulls(out.events)}발 발사`);
    const mags = [];
    for (const W of WEAPONS) { await fresh(); mags.push(await page.evaluate((i) => { window.__t.arm(i); window.__t.attach('mag'); return window.__range.world.weapon.cfg.magazine; }, W.i)); }
    check(mags.join() === '45,38,9', '확장 탄창: 무기별로 45 · 38 · 9발', mags.join(' · '));
    // 긴 총열: 조준선 길이
    const reachOf = [];
    for (const W of WEAPONS) {
      await fresh();
      await page.evaluate((i) => { window.__t.arm(i); window.__t.attach('barrel'); }, W.i);
      await g.place(4.9, 3.5);
      await aimMouse(4.9, 0.8, -8, 30);
      s = await B();
      reachOf.push({ range: s.range, dist: s.aimDist, hit: s.aimHit });
    }
    check(near(reachOf[0].range, 15, 1e-9) && near(reachOf[1].range, 22.5, 1e-9) && near(reachOf[2].range, 10, 1e-9), '긴 총열: 사거리 12 → 15m, 18 → 22.5m, 8 → 10m', reachOf.map((q) => `${q.range}m`).join(' · '));
    check(near(reachOf[0].dist, 15, 0.01) && near(reachOf[2].dist, 10, 0.01) && reachOf[1].hit && reachOf[1].dist > 20,
      '긴 총열: 조준선도 그만큼 길어진다(돌격소총 22.5m는 사격장 끝 벽에 닿는다)', `기관단총 ${reachOf[0].dist.toFixed(2)}m, 산탄총 ${reachOf[2].dist.toFixed(2)}m, 돌격소총 ${reachOf[1].dist.toFixed(2)}m(벽)`);
    // 손잡이: 연사 최대 퍼짐, 흔들림
    const gripRun = async (withGrip) => {
      await fresh();
      await g.place(4.9, 2);
      await aimMouse(4.9, 0.8, -8);
      if (withGrip) await page.evaluate(() => window.__t.attach('grip'));
      await page.mouse.down();
      await g.run(1);
      const one = await B();
      await g.run(149);
      const end = await B();
      await page.mouse.up();
      await g.run(30);
      return { trauma: one.trauma, spread: end.spread, max: end.spreadMax };
    };
    const g0 = await gripRun(false);
    const g1 = await gripRun(true);
    check(near(g0.spread, 0.09, 1e-6) && near(g1.spread, 0.09 * 0.65, 1e-6), '손잡이: 연사할 때 최대 퍼짐 −35%(0.09 → 0.0585)', `${g0.spread.toFixed(4)} → ${g1.spread.toFixed(4)}`);
    // 흔들림 값은 한 프레임 사이에 조금 줄어든 뒤라서(초당 3.2), 줄어든 만큼을 되돌려 한 발이 더한 양을 비교한다.
    const decay = await page.evaluate(() => window.__range.config.camera.shakeDecay / 60);
    const add0 = g0.trauma + decay, add1 = g1.trauma + decay;
    check(near(add1 / add0, 0.7, 0.01), '손잡이: 화면 흔들림 −30%', `한 발이 더하는 흔들림 ${add0.toFixed(3)} → ${add1.toFixed(3)} (${Math.round((add1 / add0) * 100)}%)`);
    // 레이저 조준기: 첫 발 퍼짐
    await fresh();
    await page.evaluate(() => window.__t.arm(1));
    await g.run(2);
    const l0 = await B();
    await page.evaluate(() => window.__t.attach('laser'));
    await g.run(2);
    const l1 = await B();
    check(near(l0.spread, 0.004, 1e-9) && near(l1.spread, 0.002, 1e-9), '레이저 조준기: 첫 발 퍼짐 −50%(돌격소총 0.004 → 0.002)', `${l0.spread} → ${l1.spread}`);
    await fresh();
    const m0 = await B();
    await page.evaluate(() => window.__t.attach('laser'));
    await g.run(2);
    const m1 = await B();
    check(near(m0.spread, 0.01, 1e-9) && near(m1.spread, 0.02, 1e-9), '기관단총은 처음부터 달려 있어 0.01이고, 떼면 0.02가 된다', `${m0.spread} → ${m1.spread}`);

    // ── 6. 레이저 조준선 ──
    C(6, '레이저 조준선은 레이저 조준기를 단 무기에서만 보인다');
    await fresh();
    await g.place(4.9, 2);
    await aimMouse(4.9, 0.8, -8);
    const probe = [{ x: 4.9, y: 0.83, z: -2, r: 3 }];
    const look = async () => { const o = await g.run(2, probe); const st = await B(); return { on: st.laser, px: o.pixels[0].hi, mods: st.mods, id: st.id }; };
    const red = (p) => p[0] > 170 && p[0] - p[1] > 60;
    const smgOn = await look();
    check(smgOn.on && red(smgOn.px), '기관단총(조준기 달림): 붉은 조준선이 보인다', `조준선 ${smgOn.on}, 화면 색 ${smgOn.px.join(',')}`);
    await page.keyboard.press('Digit2'); await g.run(30);
    const rifleOff = await look();
    check(!rifleOff.on && !red(rifleOff.px), '돌격소총(조준기 없음): 조준선이 보이지 않는다', `조준선 ${rifleOff.on}, 화면 색 ${rifleOff.px.join(',')}`);
    await g.shot('pc-s3b-no-laser.png');
    await page.keyboard.press('Digit3'); await g.run(30);
    const shotgunOff = await look();
    check(!shotgunOff.on && !red(shotgunOff.px), '산탄총(조준기 없음): 조준선이 보이지 않는다', `조준선 ${shotgunOff.on}`);
    await page.keyboard.press('Digit2'); await g.run(30);
    await wheelPick(-112, 0);
    await aimMouse(4.9, 0.8, -8);
    const rifleOn = await look();
    check(rifleOn.on && red(rifleOn.px) && rifleOn.mods === '레이저 조준기', '돌격소총에 조준기를 달면 조준선이 보인다', `조준선 ${rifleOn.on}, 화면 색 ${rifleOn.px.join(',')}`);
    await page.keyboard.press('Digit1'); await g.run(30);
    await wheelPick(-112, 0);
    await aimMouse(4.9, 0.8, -8);
    const smgOff = await look();
    check(!smgOff.on && !red(smgOff.px) && smgOff.mods === '부착물 없음', '기관단총에서 조준기를 떼면 조준선이 사라진다', `조준선 ${smgOff.on}, 화면 색 ${smgOff.px.join(',')}`);
    await page.keyboard.press('Digit2'); await g.run(30);
    await page.click('.toggle[data-key=laser]');
    const toggledOff = await look();
    await page.click('.toggle[data-key=laser]');
    await aimMouse(4.9, 0.8, -8);
    const toggledOn = await look();
    check(!toggledOff.on && toggledOn.on, '조준기를 달았어도 설정의 "레이저" 버튼으로 끄고 켤 수 있다', `끔 ${toggledOff.on} → 켬 ${toggledOn.on}`);

    // ── 성능 상한: 산탄총 연사(탄을 계속 채우며 10초) + 휠 열림 ──
    await fresh();
    await page.evaluate(() => { window.__t.arm(2); for (const k of ['mag', 'grip']) window.__t.attach(k); });
    await g.place(3.2, 0);
    await aimMouse(3.2, 0.8, -4);
    await page.keyboard.down('KeyQ');
    await page.mouse.down();
    await g.run(2);
    const max = await page.evaluate(() => window.__t.spam(600));
    await page.mouse.up();
    await page.keyboard.up('KeyQ');
    const L = { drawCalls: 150, tracers: 24, particles: 600, debris: 200, decals: 150, casings: 120, dmg: 12 };
    perf.stage3bRows = [
      ['그리기 호출(산탄총 연사 + 부착물 2개 + 휠 열림)', `${max.calls}`, `${L.drawCalls} 이하`, max.calls <= L.drawCalls],
      ['궤적(산탄총 10초 연사)', `${max.tracers}`, `${L.tracers}`, max.tracers <= L.tracers],
      ['입자 · 파편 · 탄흔 · 탄피(산탄총 10초 연사)', `${max.particles} · ${max.debris} · ${max.decals} · ${max.casings}`, `${L.particles} · ${L.debris} · ${L.decals} · ${L.casings}`,
        max.particles <= L.particles && max.debris <= L.debris && max.decals <= L.decals && max.casings <= L.casings],
    ];
  });

  // ════ 폰: 무기 버튼·휠 ════
  await block('폰', 'phone', 1, '?start=practice', async (g) => {
    const { page } = g;
    const B = () => page.evaluate(() => window.__t.b());
    await g.freeze();
    await g.run(10);
    const btn = await page.evaluate(() => { const q = document.getElementById('btn-weapon').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, l: q.left, t: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height }; });

    C(1, '폰에서 무기 버튼, PC에서 1·2·3 키로 무기가 바뀌고 화면의 무기 이름·탄수·총 모양이 바뀐다');
    let s = await B();
    check(s.touchShown && btn.w >= 60 && btn.h >= 40 && btn.r <= g.vp.width && btn.l >= 0 && s.btnName === '기관단총', '폰 화면에 무기 버튼이 보인다(지금 든 무기 이름이 적혀 있다)', `버튼 ${Math.round(btn.w)}×${Math.round(btn.h)}, "${s.btnName}"`);
    await g.shot('phone-s3b-a-smg.png');
    // 톡 누르기(0.1초) → 다음 무기
    const tap = async () => {
      await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 5 }]);
      await g.run(6);
      const mid = await B();
      await g.touch('touchEnd', []);
      await g.run(30);
      return mid;
    };
    let mid = await tap();
    s = await B();
    check(!mid.wheel.open && s.id === 'rifle' && s.name === '돌격소총' && s.btnName === '돌격소총' && s.hudAmmo === '25/25' && onlyGun(s, 1),
      '폰: 무기 버튼을 톡 누르면 다음 무기(돌격소총)로 바뀐다 — 이름·탄수·총 모양', `${s.name} ${s.hudAmmo}`);
    await g.shot('phone-s3b-b-rifle.png');
    await tap();
    const third = (await B()).id;
    await tap();
    const fourth = (await B()).id;
    await tap();
    const fifth = (await B()).id;
    await tap();
    const back = (await B()).id;
    check(third === 'shotgun' && fourth === 'pistol' && fifth === 'sniper' && back === 'smg', '폰: 계속 누르면 산탄총 → 소음 권총 → 저격총 → 기관단총 순서로 돈다', `${third} → ${fourth} → ${fifth} → ${back}`);

    C(4, '휠을 열어 칸을 고르면 부착물이 달리고, 다시 고르면 떼어진다. 2개를 넘겨 달 수 없다');
    await tap(); // 돌격소총(부착물 없음)
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 5 }]);
    await g.run(17);
    const early = await B();
    await g.run(1);
    s = await B();
    check(!early.wheel.open && s.wheel.open && s.wheel.shown && s.wheel.touch, '폰: 무기 버튼을 0.3초 누르고 있으면 휠이 열린다', `0.28초 ${early.wheel.open ? '열림' : '닫힘'} → 0.30초 ${s.wheel.open ? '열림' : '닫힘'}`);
    check(near(s.wheel.x, btn.x, 1) && near(s.wheel.y, btn.y, 1) && s.wheel.rects.every((q) => q.l >= 0 && q.t >= 0 && q.r <= g.vp.width && q.b <= g.vp.height),
      '휠은 버튼 둘레에 열리고, 4칸이 모두 화면 안에 있다', s.wheel.rects.map((q) => `(${Math.round(q.l)},${Math.round(q.t)})`).join(' '));
    // 위쪽 칸(확장 탄창)으로 끌기 + 그동안 왼쪽 스틱으로 이동
    const R = 112;
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - R, id: 5 }]);
    await g.touch('touchStart', [{ x: btn.x, y: btn.y - R, id: 5 }, { x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - R, id: 5 }, { x: g.L.x + 56, y: g.L.y, id: 1 }]);
    await g.run(15);
    const drag = await B();
    check(drag.wheel.sel === 0 && drag.wheel.selEl === 0, '칸 쪽으로 끌면 그 칸(위 = 확장 탄창)이 강조된다', `고른 칸 ${drag.wheel.sel}`);
    check(drag.px > s.px + 0.5 && drag.time > s.time, '휠이 열려 있는 동안에도 왼쪽 스틱으로 이동할 수 있다', `x ${s.px.toFixed(2)} → ${drag.px.toFixed(2)}`);
    await g.shot('phone-s3b-c-wheel.png');
    await g.touch('touchEnd', []);
    await g.run(5);
    s = await B();
    check(!s.wheel.open && s.id === 'rifle' && s.has.join() === 'mag' && s.mods === '확장 탄창' && s.hudAmmo === '25/38', '손을 떼면 확장 탄창이 달리고(무기는 그대로) 휠이 닫힌다', `${s.name} · ${s.mods} · ${s.hudAmmo}`);
    // 길게 눌렀다가 끌지 않고 떼기 → 아무 일 없음
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 5 }]);
    await g.run(25);
    await g.touch('touchEnd', []);
    await g.run(5);
    s = await B();
    check(s.id === 'rifle' && s.has.join() === 'mag', '길게 눌렀다가 끌지 않고 떼면 무기도 부착물도 그대로다', `${s.name} · ${s.mods}`);
    // 왼쪽 칸(긴 총열) 달고, 왼쪽 위(손잡이)는 3개째라 거절
    const pick = async (dx, dy) => {
      await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 5 }]);
      await g.run(20);
      await g.touch('touchMove', [{ x: btn.x + dx, y: btn.y + dy, id: 5 }]);
      await g.run(3);
      await g.touch('touchEnd', []);
      await g.run(5);
    };
    await pick(-R, 0);
    const two = await B();
    await pick(-R * 0.7, -R * 0.7);
    const three = await B();
    check(two.has.join() === 'mag,barrel' && three.has.join() === 'mag,barrel' && /2개까지/.test(three.toast), '폰에서도 2개까지만 달린다(3개째는 안내가 뜬다)', `${three.mods} · "${three.toast}"`);
    await g.shot('phone-s3b-d-full.png');
    await pick(0, -R);
    s = await B();
    check(s.has.join() === 'barrel' && s.hudAmmo === '25/25', '달린 칸을 다시 고르면 떼어진다', `${s.mods} · ${s.hudAmmo}`);

    // 보고용: 산탄총을 쏘는 장면
    await tap();
    await g.place(0, 0);
    await g.run(30);
    { // 사격은 "발사" 단추를 누른 채 위로 끌어서 한다(4단계)
      const fb = await page.evaluate(() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
      await g.touch('touchStart', [{ x: fb.x, y: fb.y, id: 2 }]);
      await g.touch('touchMove', [{ x: fb.x, y: fb.y - 56, id: 2 }]);
    }
    await g.run(3);
    await g.shot('phone-s3b-e-shotgun.png');
    await g.touch('touchEnd', []);
  });

  // ════ 시작 화면(PC) ════
  await block('시작 화면 PC', 'desktop', 1, '', async (g) => {
    const { page } = g;
    const B = () => page.evaluate(() => window.__t.b());
    await g.freeze();

    C(8, '접속하면 시작 화면이 먼저 뜨고, 그동안 게임은 멈춰 있다(좀비·시간이 가지 않고 조작도 안 먹는다)');
    let s = await B();
    check(s.menu && s.menuShown && !s.hudShown, '접속하면 시작 화면이 떠 있다(게임 화면의 표시는 감춰진다)', `시작 화면 ${s.menuShown}, 탄수 표시 ${s.hudShown}`);
    await g.shot('pc-s3b-menu.png');
    await page.mouse.move(640, 60);
    await page.keyboard.down('KeyW');
    await page.keyboard.press('Digit2');
    await page.keyboard.press('KeyG');
    await g.run(60);
    await page.keyboard.up('KeyW');
    const held = await B();
    check(held.time === 0 && held.px === s.px && held.pz === s.pz && held.ammo === 30 && held.id === 'smg' && held.gren === 4 && held.alive === 0,
      '1초 동안 키를 눌러도 시간이 가지 않고, 이동·무기 교체·수류탄 모두 먹지 않는다', `시간 ${held.time}초, 위치 (${held.px}, ${held.pz}), ${held.id}, 수류탄 ${held.gren}`);

    C(10, '폰에서는 터치 조작법, PC에서는 키보드·마우스 조작법이 보인다');
    check(s.howMouse && !s.howTouch, 'PC: 키보드·마우스 조작법이 보인다', `키보드·마우스 ${s.howMouse}, 터치 ${s.howTouch}`);

    C(9, '"연습"을 누르면 좀비 없는 사격장이, "잠입 임무"에서 스테이지(6. 주택가 거리)를 고르면 거리에서 임무가 시작된다');
    await page.click('#btn-play-practice');
    await g.run(180);
    s = await B();
    check(!s.menu && !s.menuShown && s.hudShown && s.mode === 'practice' && s.alive === 0 && near(s.time, 3, 0.02) && s.id === 'smg' && s.ammo === 30,
      'PC: "연습 사격장" → 시작 화면이 닫히고 좀비 없는 사격장(3초 뒤에도 좀비 0, 눌러 두었던 키는 반영되지 않음)', `상태 ${s.mode}, 좀비 ${s.alive}, 시간 ${s.time.toFixed(2)}초, ${s.id}`);

    C(11, '게임 중 "메인" 버튼과 결과 화면의 "메인으로" 버튼으로 시작 화면에 돌아오고, 다시 들어가면 처음 상태다');
    // 판을 어지럽힌다: 쏘고, 무기를 바꾸고, 부착물을 달고, 수류탄을 던진다
    const p = await g.project(3.2, 0.5, -5);
    await page.mouse.move(p.x, p.y);
    await g.run(30);
    await page.mouse.down(); await g.run(60); await page.mouse.up();
    await page.keyboard.press('KeyG');
    await page.keyboard.press('Digit3');
    await g.run(40);
    await page.evaluate(() => window.__t.attach('grip'));
    await g.run(150);
    const messy = await B();
    await page.click('#btn-menu');
    await g.run(5);
    s = await B();
    check(messy.decals > 0 && messy.casings > 0 && messy.id === 'shotgun' && messy.gren === 3, '(준비) 탄흔·탄피가 남고 산탄총을 든 상태에서 "메인"을 누른다', `탄흔 ${messy.decals}, 탄피 ${messy.casings}, ${messy.id}, 수류탄 ${messy.gren}`);
    check(s.menu && s.menuShown && s.shots === messy.shots, '"메인" 버튼을 누르면 시작 화면이 뜬다(버튼을 눌러도 총은 나가지 않는다)', `시작 화면 ${s.menuShown}, 발사 수 ${messy.shots} → ${s.shots}`);
    check(s.mode === 'practice' && s.id === 'smg' && s.ammos.join() === '30,25,6,12,5' && s.counts.join() === '1,0,0,0,0' && s.decals === 0 && s.casings === 0 && s.gren === 4 && s.craters === 0,
      '하던 판이 정리된다(무기·탄·부착물·수류탄·바닥 흔적 모두 처음대로)', `${s.id} ${s.ammos.join('/')}, 탄흔 ${s.decals}, 탄피 ${s.casings}, 수류탄 ${s.gren}`);

    C(9, '"연습"을 누르면 좀비 없는 사격장이, "잠입 임무"에서 스테이지(6. 주택가 거리)를 고르면 거리에서 임무가 시작된다');
    await page.click('#btn-play-mission');
    // 5단계: "잠입 임무"는 스테이지 고르기 화면을 연다. "전부 열기"를 켜고 6번(주택가 거리 = 4단계의 거리)을 고른다.
    if (!(await page.evaluate(() => window.__range.progress.unlockAll))) await page.click('#btn-unlock');
    await page.click('#stage-list [data-stage="5"]');
    await install(page); // 맵이 거리로 바뀌어 세계가 새로 만들어졌다: 도우미가 새 세계를 보게 다시 건다
    await g.run(3);
    const w0 = await B();
    await g.run(150);
    const w1 = await B();
    check(!w0.menu && w0.mode === 'mission' && w0.map === 'street' && w1.alive === 26, 'PC: "잠입 임무" → 스테이지 6 → 거리에서 임무가 시작되고 좀비 26마리가 배치되어 있다', `상태 ${w0.mode}, 맵 ${w0.map}, 좀비 ${w1.alive}마리`);
    await g.shot('pc-s3b-wave.png');

    C(11, '게임 중 "메인" 버튼과 결과 화면의 "메인으로" 버튼으로 시작 화면에 돌아오고, 다시 들어가면 처음 상태다');
    await page.evaluate(() => window.__t.lose());
    await g.run(5);
    const lost = await B();
    const both = await page.evaluate(() => ['btn-restart', 'btn-result-menu'].map((id) => { const q = document.getElementById(id).getBoundingClientRect(); return q.width > 60 && q.height > 30; }));
    check(lost.mode === 'lost' && lost.resultShown && both[0] && both[1], '실패 화면에 "다시 하기"와 "메인으로" 버튼이 함께 보인다', `결과 화면 ${lost.resultShown}`);
    await g.shot('pc-s3b-lost.png');
    await page.click('#btn-result-menu');
    await g.run(5);
    s = await B();
    check(s.menu && s.menuShown && !s.resultShown && s.mode === 'practice' && s.alive === 0 && s.hp === 100, '"메인으로"를 누르면 결과 화면이 닫히고 시작 화면이 뜬다(좀비도 사라진다)', `시작 화면 ${s.menuShown}, 좀비 ${s.alive}, 체력 ${s.hp}`);
    await page.click('#btn-play-practice');
    await install(page); // 맵이 사격장으로 돌아왔다
    await g.run(120);
    s = await B();
    check(!s.menu && s.mode === 'practice' && s.alive === 0 && s.ammo === 30 && s.hp === 100, '다시 "연습 사격장"에 들어가면 처음 상태다', `상태 ${s.mode}, 좀비 ${s.alive}, 탄 ${s.ammo}`);
  });

  // ════ 시작 화면(폰) ════
  await block('시작 화면 폰', 'phone', 2, '', async (g) => {
    const { page } = g;
    const B = () => page.evaluate(() => window.__t.b());
    await g.freeze();
    await g.run(3);

    C(8, '접속하면 시작 화면이 먼저 뜨고, 그동안 게임은 멈춰 있다(좀비·시간이 가지 않고 조작도 안 먹는다)');
    let s = await B();
    await g.shot('phone-s3b-0-menu.png');
    // 스틱 자리를 눌러 끌어도 아무 일도 없어야 한다
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }, { x: g.R.x, y: g.R.y, id: 2 }]);
    await g.touch('touchMove', [{ x: g.L.x, y: g.L.y - 56, id: 1 }, { x: g.R.x, y: g.R.y - 56, id: 2 }]);
    await g.run(40);
    await g.touch('touchEnd', []);
    const held = await B();
    check(s.menu && s.menuShown && !s.touchShown && held.time === 0 && held.pz === s.pz && held.ammo === 30, '폰: 시작 화면이 떠 있는 동안 스틱 자리를 끌어도 이동·사격이 되지 않는다',
      `시간 ${held.time}초, 위치 변화 ${(held.pz - s.pz).toFixed(2)}m, 탄 ${held.ammo}`);

    C(10, '폰에서는 터치 조작법, PC에서는 키보드·마우스 조작법이 보인다');
    check(s.howTouch && !s.howMouse, '폰: 터치 조작법이 보인다', `터치 ${s.howTouch}, 키보드·마우스 ${s.howMouse}`);

    C(12, '폰 세로 화면에서 글자·버튼이 잘리지 않고 눌린다');
    const fit = await page.evaluate(() => window.__t.menuFit());
    check(fit.minX >= 0 && fit.minY >= 0 && fit.maxX <= fit.w && fit.maxY <= fit.h && fit.clipped === 0, '폰 세로 화면: 제목·버튼·조작법이 모두 화면 안에 있고 글자가 잘리지 않는다',
      `내용 ${Math.round(fit.minX)}~${Math.round(fit.maxX)} × ${Math.round(fit.minY)}~${Math.round(fit.maxY)} / 화면 ${fit.w}×${fit.h}`);
    const sizes = await page.evaluate(() => ['btn-play-practice', 'btn-play-mission'].map((id) => { const q = document.getElementById(id).getBoundingClientRect(); return { w: q.width, h: q.height }; }));
    check(sizes.every((q) => q.h >= 56 && q.w >= 260), '모드 버튼이 손가락으로 누르기에 충분히 크다', sizes.map((q) => `${Math.round(q.w)}×${Math.round(q.h)}`).join(', '));

    C(9, '"연습"을 누르면 좀비 없는 사격장이, "잠입 임무"에서 스테이지(6. 주택가 거리)를 고르면 거리에서 임무가 시작된다');
    await page.tap('#btn-play-mission');
    // 5단계: "잠입 임무"는 스테이지 고르기 화면을 연다. "전부 열기"를 켜고 6번(주택가 거리 = 4단계의 거리)을 고른다.
    if (!(await page.evaluate(() => window.__range.progress.unlockAll))) await page.tap('#btn-unlock');
    await page.tap('#stage-list [data-stage="5"]');
    await install(page); // 맵이 거리로 바뀌었다
    await g.run(150);
    s = await B();
    check(!s.menu && s.touchShown && s.mode === 'mission' && s.map === 'street' && s.alive === 26, '폰: "잠입 임무" → 스테이지 6 → 거리에서 임무가 시작되고 좀비 26마리가 배치되어 있다', `상태 ${s.mode}, 맵 ${s.map}, 좀비 ${s.alive}마리`);
    await g.shot('phone-s3b-f-wave.png');

    C(11, '게임 중 "메인" 버튼과 결과 화면의 "메인으로" 버튼으로 시작 화면에 돌아오고, 다시 들어가면 처음 상태다');
    const mb = await page.evaluate(() => { const q = document.getElementById('btn-menu').getBoundingClientRect(); const f = document.getElementById('fps').getBoundingClientRect(); return { l: q.left, t: q.top, r: q.right, b: q.bottom, fps: f.left }; });
    check(mb.l >= 0 && mb.t >= 0 && mb.r < mb.fps && mb.b - mb.t >= 30, '폰: "메인" 버튼이 왼쪽 위에 있고 다른 버튼과 겹치지 않는다', `버튼 ${Math.round(mb.l)}~${Math.round(mb.r)}, 프레임 표시 ${Math.round(mb.fps)}부터`);
    await page.tap('#btn-menu');
    await g.run(5);
    s = await B();
    check(s.menu && s.menuShown && s.mode === 'practice' && s.alive === 0, '폰: "메인"을 누르면 임무가 정리되고 시작 화면이 뜬다', `상태 ${s.mode}, 좀비 ${s.alive}`);
    await page.tap('#btn-play-practice');
    await install(page); // 맵이 사격장으로 돌아왔다
    await g.run(120);
    s = await B();
    check(!s.menu && s.mode === 'practice' && s.map === 'range' && s.alive === 0, '폰: "연습"을 누르면 좀비 없는 사격장이 열린다', `상태 ${s.mode}, 맵 ${s.map}, 좀비 ${s.alive}`);
    // 실패 → "메인으로"
    await page.evaluate(() => window.__range.input.requestMission());
    await g.run(3);
    await page.evaluate(() => window.__t.lose());
    await g.run(5);
    await g.shot('phone-s3b-g-lost.png');
    const rb = await page.evaluate(() => ['btn-restart', 'btn-result-menu'].map((id) => { const q = document.getElementById(id).getBoundingClientRect(); return { l: q.left, r: q.right, t: q.top, b: q.bottom }; }));
    check(rb.every((q) => q.l >= 0 && q.r <= g.vp.width) && (rb[0].r <= rb[1].l || rb[0].b <= rb[1].t), '폰: 실패 화면의 두 버튼이 화면 안에 겹치지 않고 놓인다', rb.map((q) => `${Math.round(q.l)}~${Math.round(q.r)}`).join(', '));
    await page.tap('#btn-result-menu');
    await g.run(5);
    s = await B();
    check(s.menu && !s.resultShown && s.mode === 'practice', '폰: "메인으로"를 누르면 시작 화면으로 돌아온다', `시작 화면 ${s.menuShown}`);
  });

  // ════ 시작 화면: 다른 화면 크기에서도 잘리지 않는가 ════
  C(12, '폰 세로 화면에서 글자·버튼이 잘리지 않고 눌린다');
  for (const [name, w, h] of [['작은 폰 세로', 320, 568], ['가로로 눕힌 폰', 740, 360]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    try {
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__range && window.__range.ui);
      await page.waitForTimeout(300);
      const fit = await page.evaluate(() => {
        const m = document.getElementById('menu');
        const els = [...m.querySelectorAll('.kicker, h1, .lead, .mode, .howto li, .ver')].filter((e) => e.getClientRects().length);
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

module.exports = { runStage3b };
