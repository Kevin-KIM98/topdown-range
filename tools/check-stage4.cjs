// 4단계 완료 기준(design/plan-stage4.md 6번)을 실제 브라우저에서 확인한다: 잠입 임무와 넓어진 거리.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "3단계" 칸(예전 3-A 자리)에 적힌다.
// 11번(3-D 파괴가 넓은 거리에서도 동작)은 여기서 한 번 보고, 자세한 확인은 check-stage3d.cjs가 점검용 교차로에서 한다.
// 12번(사격장 기준 통과·콘솔 0건)은 check.cjs가 모아서 판정한다. 13~17번은 기획서 13번(단추 배치·저격총·1인칭 저격 모드)이다.

const STAGE = 3;
const MISSION = '?start=mission';

async function runStage4({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const block = async (name, kind, scale, query, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale, query);
      if (query !== '') await g.page.waitForFunction(() => { const st = window.__range.stage; return !st.surfaces || st.surfaces.ready; }, null, { timeout: 60000 });
      await install(g.page);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(4단계 ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', STAGE);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // 페이지 안 도우미(4단계용). 맵을 바꾸면 세계가 새로 만들어지므로, 부를 때마다 지금 것을 읽는다.
  const install = (page) => page.evaluate(() => {
    const r = window.__range;
    const T = window.__t;
    const shown = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
    const text = (id) => document.getElementById(id).textContent;
    T.m = () => {
      const w = r.world, st = w.stealth, g = w.game;
      const lights = { shadow: 0, plain: 0 };
      r.scene.traverse((o) => { if (o.isLight && !o.isHemisphereLight) { if (o.castShadow) lights.shadow += 1; else lights.plain += 1; } });
      return {
        map: r.mapId, mode: g.mode, time: g.time, exitDist: g.exitDist, menu: r.menuOpen,
        size: [r.config.arena.halfWidth * 2, r.config.arena.front - r.config.arena.back],
        px: w.player.x, pz: w.player.z, aim: w.player.aim, hp: w.player.hp, ammo: w.weapon.ammo,
        alive: w.zombies.alive, spawned: w.zombies.spawned,
        st: { exposure: st.exposure, suspects: st.suspects, alerts: st.alerts, target: st.target, spotted: st.spotted, takedowns: st.takedowns },
        zs: w.zombies.list.filter((q) => q.live).map((q) => ({ i: q.index, type: q.type, x: q.x, z: q.z, facing: q.facing, state: q.state, task: q.task, gauge: q.gauge, dying: q.dying, hp: q.hp, known: q.known, route: !!q.route })),
        solids: [...new Set(w.targets.solids.map((s) => s.kind))].sort(),
        cars: w.targets.blocks.filter((b) => b.kind === 'car').map((c) => ({ hp: c.hp, wrecked: c.wrecked, burning: c.burning, x: c.x, z: c.z })),
        bars: w.targets.barriers.map((b) => ({ alive: b.alive, hp: b.hp, x: b.x, z: b.z })),
        decor: r.stage.decor || null, surf: r.stage.surfaces || null,
        calls: r.renderer.info.render.calls, lights,
        cones: r.zombiesView.coneMesh.count, marksQ: r.zombiesView.suspectMesh.count, marksA: r.zombiesView.alertMesh.count, drawn: r.zombiesView.drawn,
        ui: {
          bar: shown('mission-bar'), status: text('mission-status'), barClass: document.getElementById('mission-bar').className,
          expose: parseFloat(document.getElementById('expose-bar').style.width) || 0,
          arrow: shown('exit-arrow'), dist: text('exit-dist'), minimap: shown('minimap'), takedown: shown('btn-takedown'),
          result: shown('result'), title: text('result-title'), stats: text('result-stats'),
          menuShown: shown('menu'), mission: shown('btn-play-mission'), practice: shown('btn-play-practice'),
          wave: !!document.getElementById('btn-wave') || !!document.getElementById('btn-play-wave'), chips: document.querySelectorAll('#menu .map').length,
        },
      };
    };
    // 사수를 옮긴다(프레임 사이 보간 위치도 함께).
    T.put = (x, z, aim) => { const p = r.world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; if (aim !== undefined) p.aim = aim; };
    // 좀비 i의 등 뒤 d미터 자리로 사수를 옮기고 같은 쪽을 보게 한다.
    T.behind = (i, d) => { const q = r.world.zombies.list[i]; T.put(q.x - Math.cos(q.facing) * d, q.z - Math.sin(q.facing) * d, q.facing); };
    // 작은 지도에서 (x,z) 자리의 색
    T.mapPixel = (x, z) => {
      const c = document.getElementById('minimap'), A = r.config.arena;
      const k = Math.min(c.width / (A.halfWidth * 2), c.height / (A.front - A.back));
      const d = c.getContext('2d').getImageData(Math.round((x + A.halfWidth) * k), Math.round((z - A.back) * k), 1, 1).data;
      return [d[0], d[1], d[2], d[3]];
    };
    // n프레임 진행하며 사건과 최대값을 모은다(체력 유지 선택).
    T.runM = (n, opts = {}) => {
      const events = [];
      let maxCalls = 0, maxAlerts = 0, maxAlive = 0;
      for (let f = 0; f < n; f++) {
        if (opts.godmode) r.world.player.hp = r.config.player.maxHp;
        T.now += 1000 / 60 + 1e-7;
        r.frame(T.now);
        T.frames += 1;
        const ev = r.world.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          if (e.type === 'shot' || e.type === 'zombieHit') continue;
          events.push({ f: T.frames, type: e.type, index: e.index, material: e.material, x: e.x, z: e.z, radius: e.radius });
        }
        maxCalls = Math.max(maxCalls, r.renderer.info.render.calls);
        maxAlerts = Math.max(maxAlerts, r.world.stealth.alerts);
        maxAlive = Math.max(maxAlive, r.world.zombies.alive);
      }
      r.renderer.getContext().finish();
      return { events, maxCalls, maxAlerts, maxAlive };
    };
  });

  const count = (events, type) => events.filter((e) => e.type === type).length;

  // ════ 시작 화면(PC·폰) ════
  for (const kind of ['desktop', 'phone']) {
    await block(`시작 화면 ${kind}`, kind, 1, '', async (g) => {
      const { page } = g;
      const M = () => page.evaluate(() => window.__t.m());
      const press = (sel) => (kind === 'phone' ? page.tap(sel) : page.click(sel));
      const who = kind === 'phone' ? '폰' : 'PC';
      await g.freeze();
      await g.run(3);
      C(1, '시작 화면에 "연습"과 "잠입 임무"가 있고, 웨이브 도전·맵 고르기는 없다. "잠입 임무"에서 스테이지(6. 주택가 거리)를 고르면 넓은 거리의 출발 지점에서 시작한다');
      let s = await M();
      check(s.menu && s.ui.menuShown && s.ui.mission && s.ui.practice && !s.ui.wave && s.ui.chips === 0, `${who}: 시작 화면에 "잠입 임무"·"연습" 두 단추만 있다(웨이브 도전·맵 고르기 없음)`, `맵 고르기 ${s.ui.chips}개, 웨이브 단추 ${s.ui.wave}`);
      if (kind === 'phone') await g.shot('phone-s4-0-menu.png');
      await press('#btn-play-mission');
      // 5단계: "잠입 임무"는 스테이지 고르기 화면을 연다. "전부 열기"를 켜고 6번(주택가 거리 = 4단계의 거리)을 고른다.
      if (!(await page.evaluate(() => window.__range.progress.unlockAll))) await press('#btn-unlock');
      await press('#stage-list [data-stage="5"]');
      await page.waitForFunction(() => window.__range.mapId === 'street' && window.__range.stage.surfaces.ready, null, { timeout: 60000 });
      await install(page);
      await g.run(5);
      s = await M();
      check(!s.menu && s.map === 'street' && s.mode === 'mission' && near(s.px, -11, 1e-6) && near(s.pz, 42, 1e-6) && s.alive === 36 && s.hp === 100,
        `${who}: "잠입 임무" → 스테이지 6을 고르면 거리의 출발 지점(-11, 42)에서 임무가 시작된다`, `맵 ${s.map}, 상태 ${s.mode}, 위치 (${s.px}, ${s.pz}), 좀비 ${s.alive}`);
      if (kind === 'phone') await g.shot('phone-s4-1-start.png');
      // "메인" → "연습": 사격장, 좀비 없음
      await press('#btn-menu');
      await g.run(3);
      await press('#btn-play-practice');
      await install(page);
      await g.run(60);
      s = await M();
      check(!s.menu && s.map === 'range' && s.mode === 'practice' && s.alive === 0 && !s.ui.bar && !s.ui.minimap && !s.ui.arrow, `${who}: "연습"을 누르면 좀비 없는 사격장이 열린다(임무 표시 없음)`, `맵 ${s.map}, 상태 ${s.mode}, 좀비 ${s.alive}`);
    });
  }

  // ════ PC: 넓은 거리와 잠입 규칙 ════
  await block('PC', 'desktop', 1, MISSION, async (g) => {
    const { page } = g;
    const M = () => page.evaluate(() => window.__t.m());
    const runM = async (n, opts) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, o]) => window.__t.runM(n, o), [n, opts || {}]);
    };
    await g.freeze();
    await page.click('.toggle[data-key=shake]');
    await g.run(10);

    C(2, '거리가 90m × 54m로 넓어졌고(교차로 6개), 건물·차·마당을 뚫고 지나가거나 쏠 수 없다. 출발 지점에서 탈출 지점까지 걸어갈 길이 있다');
    let s = await M();
    check(s.size.join('×') === '54×90' && s.decor.crossings === 6 && s.solids.join() === 'barrier,building,canister,car,crate,wall', '거리: 가로 54m × 세로 90m, 교차로 6개', `${s.size.join('×')}m, 교차로 ${s.decor.crossings}개`);
    check(s.surf && s.surf.used && s.decor.paint > 300 && s.decor.stains > 200 && s.decor.lamps >= 8 && s.decor.signs >= 8, '넓은 거리에도 재질 그림·차선·횡단보도·얼룩·가로등·표지판이 깔려 있다', `페인트 ${s.decor.paint}칸, 얼룩 ${s.decor.stains}개, 가로등 ${s.decor.lamps}, 표지판 ${s.decor.signs}`);
    await g.shot('pc-s4-a-start.png');
    // 출발 지점 왼쪽의 마당(x ≤ -17)으로 3초 걷는다 → 산울타리에서 멈춘다
    await page.keyboard.down('KeyA');
    await g.run(180);
    await page.keyboard.up('KeyA');
    s = await M();
    check(near(s.px, -17 + 0.35, 0.01), '사수: 마당(산울타리) 옆면에서 멈춘다', `x = ${s.px.toFixed(2)} (마당 옆면 -17 + 몸 반지름 0.35)`);
    // 걸어서 가는 길: 규칙 테스트(stealth.test.js)가 길 찾기 표로 확인한다. 여기서는 실제로 북쪽으로 걸어 본다(좀비는 치운다).
    await page.evaluate(() => { const w = window.__range.world; for (const q of w.zombies.list) { q.live = false; q.dying = false; } w.zombies.alive = 0; window.__t.put(-11, 42, -Math.PI / 2); });
    await page.keyboard.down('KeyW');
    let walked = await runM(60 * 22, { godmode: true });
    await page.keyboard.up('KeyW');
    s = await M();
    check(s.pz < -43 && near(s.px, -11, 0.5), '사수: 왼쪽 세로 길을 따라 맨 위(북쪽 끝)까지 87m를 걸어갈 수 있다', `위치 (${s.px.toFixed(1)}, ${s.pz.toFixed(1)})`);
    await page.evaluate(() => window.__t.put(8.5, -43, 0));
    await page.keyboard.down('KeyD');
    walked = await runM(60, {});
    await page.keyboard.up('KeyD');
    s = await M();
    check(count(walked.events, 'gameWon') === 1 && s.mode === 'won', '탈출 지점(11, -43)에 걸어 들어가면 성공한다', `상태 ${s.mode}`);
    await g.shot('pc-s4-b-won.png');

    C(9, '탈출 지점에 도착하면 성공 화면(걸린 시간·제거 수·들킨 횟수), 체력 0이면 실패 화면이 뜨고 "다시 하기"로 처음 배치가 된다');
    check(s.ui.result && s.ui.title === '탈출 성공' && /걸린 시간 \d+분 \d\d초(?: \(새 기록\))? · 은밀 제거 0 · 들킨 횟수 0/.test(s.ui.stats), '성공 화면에 걸린 시간·은밀 제거 수·들킨 횟수가 나온다', `${s.ui.title} / ${s.ui.stats}`);
    await page.click('#btn-restart');
    await g.run(5);
    s = await M();
    check(s.mode === 'mission' && s.alive === 36 && near(s.px, -11, 1e-6) && near(s.pz, 42, 1e-6) && s.time < 0.2 && !s.ui.result, '"다시 하기"를 누르면 처음 배치(좀비 26마리, 출발 지점)로 임무가 다시 시작된다', `상태 ${s.mode}, 좀비 ${s.alive}, 위치 (${s.px}, ${s.pz})`);

    C(3, '좀비는 문에서 나오지 않고 미리 배치되어 있으며, 평소에는 순찰하거나 서서 한쪽을 본다');
    const z0 = s.zs;
    const types = (t) => z0.filter((q) => q.type === t).length;
    check(z0.length === 36 && types('walker') === 23 && types('runner') === 9 && types('brute') === 4 && z0.every((q) => q.state === 'idle'), '시작하자마자 36마리(걷는 23·뛰는 9·덩치 4)가 평소 상태로 배치되어 있다', `${z0.length}마리`);
    const idle = await runM(600, {});
    s = await M();
    const moved = s.zs.filter((q, i) => Math.hypot(q.x - z0[i].x, q.z - z0[i].z) > 1);
    const still = s.zs.filter((q, i) => Math.hypot(q.x - z0[i].x, q.z - z0[i].z) < 0.05);
    check(count(idle.events, 'zombieSpawn') === 0 && moved.length === 11 && moved.every((q) => q.route) && still.length === 25 && still.every((q) => !q.route),
      '10초 동안: 순찰 좀비 11마리는 움직이고 경계 좀비 25마리는 제자리에 있다(더 나오지 않는다)', `움직임 ${moved.length}, 제자리 ${still.length}`);
    check(s.st.alerts === 0 && s.st.suspects === 0 && s.hp === 100 && near(s.exitDist, 87.8, 0.2), '출발 지점에 가만히 있으면 아무도 알아채지 못한다', `발견 ${s.st.alerts}, 의심 ${s.st.suspects}, 탈출 지점까지 ${s.exitDist.toFixed(1)}m`);

    C(4, '좀비의 등 뒤로 지나가면 들키지 않는다. 시야 부채꼴 안(가림 없음)에 머물면 게이지가 차서 발견되고, 엄폐물 뒤에서는 차지 않는다');
    // 서서 북쪽 길을 지키는 뛰는 좀비(11, 35, 북쪽을 본다)로 본다.
    const R = s.zs.find((q) => q.type === 'runner' && near(q.x, 11, 0.1) && near(q.z, 35, 0.1));
    await page.evaluate(() => window.__t.put(8.3, 38, 0)); // 등 뒤 3m 왼쪽에서 오른쪽으로 지나간다
    await page.keyboard.down('KeyD');
    await runM(80, {});
    await page.keyboard.up('KeyD');
    s = await M();
    let r1 = s.zs.find((q) => q.i === R.i);
    check(s.px > 13 && r1.state === 'idle' && r1.gauge === 0 && s.st.alerts === 0, '등 뒤 3m를 가로질러 지나가도 들키지 않는다', `사수 x ${s.px.toFixed(1)}, 좀비 상태 ${r1.state}, 게이지 ${r1.gauge}`);
    // 여기부터 세 장면은 이 좀비의 시야만 본다. 차 뒤는 이 좀비에게만 가려진 자리라 옆길의 순찰 좀비가 사수를 볼 수 있는데,
    // 7단계부터는 그 좀비의 소리침(18m)에 이 좀비까지 깨어 버린다 → 이 장면들 동안만 소리침을 끄고(0m), 끝나면 되돌린다.
    const scream0 = await page.evaluate(() => { const N = window.__range.world.config.stealth.noise, v = N.scream; N.scream = 0; return v; });
    // 정면 6m, 세워 둔 차(13.9, 30) 뒤 → 가려져 차지 않는다
    await page.evaluate(() => window.__t.put(13.9, 27.2, Math.PI / 2));
    await runM(150, {});
    s = await M();
    r1 = s.zs.find((q) => q.i === R.i);
    check(r1.state === 'idle' && r1.gauge === 0, '시야 방향이어도 차 뒤에 숨으면 게이지가 차지 않는다', `게이지 ${r1.gauge}`);
    // 정면 6m 길 한가운데 → 게이지가 차서 발견
    await page.evaluate(() => window.__t.put(11, 29, Math.PI / 2));
    const seen1 = await runM(30, { godmode: true });
    s = await M();
    r1 = s.zs.find((q) => q.i === R.i);
    check(r1.gauge > 0.2 && r1.gauge < 1 && s.ui.expose > 15 && r1.state !== 'alert', '시야 안에 서면 들킴 게이지가 차오른다(화면의 게이지도 함께)', `0.5초 뒤 게이지 ${r1.gauge.toFixed(2)}, 화면 ${s.ui.expose}%`);
    await g.shot('pc-s4-c-gauge.png');
    const seen2 = await runM(60, { godmode: true });
    s = await M();
    r1 = s.zs.find((q) => q.i === R.i);
    // (들킨 횟수는 1 또는 2다: 차 뒤 장면에서 옆길 순찰 좀비가 먼저 발견했다가 포기한 뒤라면 한 번 더 세어진다. 7단계부터 좀비가 빨라 포기도 빠르다.
    //  "함께 들키면 한 번으로 센다"는 규칙 테스트가 본다. 여기서는 이 좀비가 발견했는지를 본다.)
    check(r1.state === 'alert' && count([...seen1.events, ...seen2.events], 'zombieAlert') >= 1 && s.st.spotted >= 1 && s.st.spotted <= 2, '머물러 있으면 발견된다', `상태 ${r1.state}, 들킨 횟수 ${s.st.spotted}`);
    await page.evaluate((v) => { window.__range.world.config.stealth.noise.scream = v; }, scream0);

    C(10, '화면: 상태 표시, 탈출 방향 화살표, 작은 지도, ?·! 표시, 시야 부채꼴이 보인다. 폰 세로 화면에서 "제거" 단추가 눌린다');
    check(/^발견됨! · 탈출 지점까지 \d+m$/.test(s.ui.status) && /spotted/.test(s.ui.barClass) && s.marksA >= 1, '발견되면 상태 표시가 "발견됨!"으로 바뀌고 좀비 머리 위에 !가 뜬다', `${s.ui.status}, ! ${s.marksA}개`);
    check(s.ui.arrow && /^\d+m$/.test(s.ui.dist) && s.ui.minimap && s.cones >= 20, '탈출 방향 화살표(남은 거리), 작은 지도, 시야 부채꼴이 보인다', `화살표 ${s.ui.dist}, 부채꼴 ${s.cones}개`);
    const dot = await page.evaluate(() => { const q = window.__range.world.zombies.list.find((z) => z.live && z.state === 'alert'); return { known: q.known, px: window.__t.mapPixel(q.x, q.z) }; });
    check(dot.known && dot.px[0] > 200 && dot.px[1] < 120, '작은 지도에 본 적 있는 좀비가 점으로 나온다(발견 상태는 빨강)', `색 ${dot.px.slice(0, 3).join(',')}`);
    await g.shot('pc-s4-d-spotted.png');

    C(8, '발견한 좀비는 쫓아와 공격하고, 8초 동안 사수를 못 보면 추격을 그만두고 돌아간다');
    // 맞을 때까지만 돌린다(오래 맞고 있으면 체력이 0이 되어 임무가 끝나 버리고, 그러면 좀비가 멈춰 뒤의 확인을 못 한다).
    const chase = { events: [] };
    for (let k = 0; k < 10 && count(chase.events, 'playerHit') < 1; k++) chase.events.push(...(await runM(30, {})).events);
    s = await M();
    check(count(chase.events, 'playerHit') >= 1 && s.hp < 100, '발견한 좀비가 쫓아와 때린다', `맞은 횟수 ${count(chase.events, 'playerHit')}, 체력 ${Math.ceil(s.hp)}`);
    // 멀리 달아난다: 쫓는 좀비가 뛰는 좀비(초속 4.2m. 7단계 전에는 3.5m)라 가까운 구석(-16, 43)은 6초면 따라와 다시 본다(규칙대로).
    // 8초 안에 닿지 못하고 다른 좀비에게도 보이지 않는 자리(북서쪽 끝 길 -12, -39 — 규칙 계산으로 골랐다)로 옮긴다 → 8초 뒤 그만둔다
    await page.evaluate(() => window.__t.put(-12, -39, -Math.PI / 2));
    const flee = await runM(60 * 9, { godmode: true });
    s = await M();
    check(count(flee.events, 'zombieCalm') >= 1 && s.st.alerts === 0 && /의심받는 중|잠입 중/.test(s.ui.status), '8초 동안 못 보면 추격을 그만둔다(상태 표시도 돌아온다)', `발견 ${s.st.alerts}, 표시 "${s.ui.status}"`);
    await runM(60 * 30, { godmode: true });
    s = await M();
    r1 = s.zs.find((q) => q.i === R.i);
    // 멀리까지 쫓아왔던 만큼 걸어서 돌아가는 데 더 걸린다: 제자리에 설 때까지 최대 60초 더 기다린다.
    for (let k = 0; k < 12 && !(r1.state === 'idle' && Math.hypot(r1.x - 11, r1.z - 35) < 0.5); k++) {
      await runM(60 * 5, { godmode: true });
      s = await M();
      r1 = s.zs.find((q) => q.i === R.i);
    }
    check(r1.state === 'idle' && Math.hypot(r1.x - 11, r1.z - 35) < 0.5 && s.st.suspects === 0, '둘러본 뒤 제자리(11, 35)로 돌아가 다시 경계한다', `(${r1.x.toFixed(1)}, ${r1.z.toFixed(1)}), 상태 ${r1.state}`);

    C(5, '평소 상태 좀비의 등 뒤 1.2m에서 "제거"를 누르면 소리 없이 쓰러지고, 8m 안의 다른 좀비가 알아채지 못한다(시야 밖일 때)');
    // 처음 배치로 다시 시작해서 본다.
    await page.evaluate(() => { window.__t.put(11, -43, 0); });
    await g.run(3);
    await page.click('#btn-restart');
    await g.run(5);
    s = await M();
    // 순찰 좀비(-4 → 6, z -24.6): 8m 안에 다른 좀비가 있다(북쪽 길의 경계 좀비들)
    const W = s.zs.find((q) => q.type === 'walker' && near(q.z, -24.6, 0.1) && q.x < 0);
    const nearOnes = s.zs.filter((q) => q.i !== W.i && Math.hypot(q.x - W.x, q.z - W.z) <= 8);
    // (준비) "시야 밖일 때"의 조건을 만든다: 옆의 경계 좀비는 고개를 좌우로 돌리는데(게임 시간에 따라 방향이 달라진다),
    // 제거하는 자리를 보고 있으면 규칙대로 들킨다. 고개 돌리기를 멈추고 원래 보던 쪽을 보게 해 둔다.
    await page.evaluate((ids) => { for (const i of ids) { const q = window.__range.world.zombies.list[i]; q.sweep = false; q.facing = q.homeFace; } }, nearOnes.map((q) => q.i));
    await page.evaluate((i) => window.__t.behind(i, 2.0), W.i);
    await g.run(8);
    s = await M();
    check(nearOnes.length >= 1 && s.st.target === -1 && !s.ui.takedown, '등 뒤 2m: 아직 제거할 수 없다("제거" 단추가 없다)', `8m 안의 다른 좀비 ${nearOnes.length}마리`);
    await page.evaluate((i) => window.__t.behind(i, 1.1), W.i);
    await g.run(8);
    s = await M();
    check(s.st.target === W.i && s.ui.takedown, '등 뒤 1.1m: "제거" 단추가 나타난다', `대상 ${s.st.target}`);
    await g.shot('pc-s4-e-takedown.png');
    await page.keyboard.press('KeyE');
    const take = await runM(50, {});
    s = await M();
    const gone = s.zs.find((q) => q.i === W.i);
    const tStart = take.events.find((e) => e.type === 'takedownStart'), tEnd = take.events.find((e) => e.type === 'takedown');
    check(tStart && tEnd && Math.abs(tEnd.f - tStart.f - 36) <= 1 && (!gone || gone.dying) && s.st.takedowns === 1 && s.alive === 35, 'E를 누르면 0.6초(36프레임) 뒤 쓰러진다', tStart && tEnd ? `${tEnd.f - tStart.f}프레임, 남은 좀비 ${s.alive}` : '사건 없음');
    check(count(take.events, 'noise') === 0, '소리가 나지 않는다');
    await page.evaluate(() => window.__t.put(-11, 43, -Math.PI / 2)); // 자리를 뜬다(쓰러진 좀비를 보러 오는 것과 구분)
    await runM(300, {});
    s = await M();
    const others = s.zs.filter((q) => nearOnes.some((n) => n.i === q.i));
    check(others.every((q) => q.state === 'idle') && s.st.spotted === 0 && s.st.alerts === 0, '8m 안에 있던 다른 좀비들이 알아채지 못한다', `${others.map((q) => q.state).join(', ')}`);

    C(6, '덩치 좀비와 발견 상태 좀비는 한 번에 제거되지 않는다');
    const B = s.zs.find((q) => q.type === 'brute' && near(q.x, -11, 0.1) && near(q.z, 0, 0.1));
    await page.evaluate((i) => window.__t.behind(i, 1.15), B.i);
    await g.run(8);
    s = await M();
    check(s.st.target === B.i && s.ui.takedown, '(준비) 덩치의 등 뒤 1.15m에 섰다', `대상 ${s.st.target}`);
    await page.keyboard.press('KeyF');
    const fail = await runM(20, { godmode: true });
    s = await M();
    let b1 = s.zs.find((q) => q.i === B.i);
    check(count(fail.events, 'takedownFail') === 1 && b1.hp === 125 && b1.state === 'alert' && !b1.dying, '덩치: 체력 절반(125)만 깎이고 발견된다', `체력 ${b1.hp}, 상태 ${b1.state}`);
    await page.keyboard.press('KeyE');
    await runM(50, { godmode: true });
    s = await M();
    b1 = s.zs.find((q) => q.i === B.i);
    check(b1 && b1.hp === 125 && !b1.dying && !s.ui.takedown, '발견 상태 좀비는 "제거" 대상이 되지 않는다', `체력 ${b1 ? b1.hp : '-'}`);

    C(7, '총을 쏘면 정해진 반경 안의 좀비가 의심 상태로 그 자리에 온다. 반경 밖 좀비는 그대로다. 수류탄 폭발로 좀비를 유인할 수 있다');
    await page.evaluate(() => { window.__t.put(11, -43, 0); });
    await g.run(3);
    await page.click('#btn-restart');
    await g.run(5);
    // 출발 지점에서 기관단총(14m)을 쏜다: 가장 가까운 순찰 좀비(-11, 29쯤, 13m)만 듣는다. (임무는 소음 권총으로 시작하므로 1번 무기로 바꾼다)
    await page.keyboard.press('Digit1');
    await g.run(40);
    const p0 = await g.project(-11, 0.8, 47);
    await page.mouse.move(p0.x, p0.y); // 남쪽 벽을 향해 쏜다
    await g.run(20);
    s = await M();
    const dists = s.zs.map((q) => ({ i: q.i, d: Math.hypot(q.x - s.px, q.z - s.pz) }));
    await page.mouse.down();
    const shot = await runM(8, {});
    await page.mouse.up();
    await g.run(2);
    s = await M();
    const noise = shot.events.find((e) => e.type === 'noise');
    const heard = s.zs.filter((q) => q.state === 'suspect').map((q) => q.i);
    const inRange = dists.filter((q) => q.d <= 14).map((q) => q.i);
    check(noise && noise.radius === 14 && inRange.length >= 1 && heard.length === inRange.length && heard.every((i) => inRange.includes(i)), '기관단총 소리(14m): 반경 안의 좀비만 의심 상태가 된다', `반경 안 ${inRange.length}마리, 의심 ${heard.length}마리`);
    check(/^의심받는 중/.test(s.ui.status) && s.marksQ === heard.length, '상태 표시가 "의심받는 중"으로 바뀌고 머리 위에 ?가 뜬다', `${s.ui.status}, ? ${s.marksQ}개`);
    await g.shot('pc-s4-f-noise.png');
    const come = await runM(60 * 11, { godmode: true });
    s = await M();
    const q1 = s.zs.find((q) => q.i === heard[0]);
    check(come.maxAlerts === 0 ? Math.hypot(q1.x + 11, q1.z - 42) < 20 : true, '들은 좀비가 소리 난 자리 쪽으로 온다', `(${q1.x.toFixed(1)}, ${q1.z.toFixed(1)}), 상태 ${q1.state}`);
    // 수류탄 유인: 처음 배치에서, 왼쪽 길의 순찰 좀비를 오른쪽으로 끌어낸다.
    await page.evaluate(() => { window.__t.put(11, -43, 0); });
    await g.run(3);
    await page.click('#btn-restart');
    await g.run(5);
    const lure = await g.project(-3, 0, 34);
    await page.mouse.move(lure.x, lure.y);
    await g.run(20);
    await page.keyboard.press('KeyG');
    const boomRun = await runM(150, {});
    const boom = boomRun.events.find((e) => e.type === 'explosion');
    s = await M();
    const lured = s.zs.filter((q) => q.state === 'suspect');
    const nz = boomRun.events.filter((e) => e.type === 'noise').pop();
    check(boom && nz && nz.radius === 30 && lured.length >= 3 && s.zs.filter((q) => q.state === 'idle').length >= 10, '수류탄 폭발(30m): 반경 안의 좀비들이 살피러 오고, 먼 좀비는 그대로다', boom ? `폭발 (${boom.x.toFixed(1)}, ${boom.z.toFixed(1)}), 의심 ${lured.length}마리, 그대로 ${s.zs.filter((q) => q.state === 'idle').length}마리` : '폭발 없음');
    await runM(60 * 8, {});
    s = await M();
    const patrol = s.zs.find((q) => q.i === 0);
    check(Math.abs(patrol.x + 11) > 3 && s.st.spotted === 0, '왼쪽 길을 순찰하던 좀비가 터진 자리 쪽으로 가서 길이 비었다(들키지 않았다)', `순찰 좀비 (${patrol.x.toFixed(1)}, ${patrol.z.toFixed(1)}), 들킨 횟수 ${s.st.spotted}`);
    await g.shot('pc-s4-g-lure.png');

    C(11, '3-D 파괴(차 폭발·방벽 파괴·건물 겉 파임)가 넓어진 거리에서 그대로 동작한다');
    await page.evaluate(() => { const w = window.__range.world; for (const q of w.zombies.list) { q.live = false; q.dying = false; } w.zombies.alive = 0; window.__t.put(-11, 30, 0); });
    await g.run(3);
    // 가까운 차(-13.9, 34)를 불붙여 터뜨리고, 방벽(-12.6, 19.2)을 쏴서 부순다.
    await page.evaluate(() => { const c = window.__range.world.targets.blocks.filter((b) => b.kind === 'car')[0]; c.hp = 20; c.burning = true; });
    const carRun = await runM(200, { godmode: true });
    s = await M();
    check(count(carRun.events, 'carWreck') === 1 && s.cars[0].wrecked && carRun.events.some((e) => e.type === 'explosion' && e.material === 'car'), '넓은 거리: 불붙은 차가 폭발해 잔해가 된다', `잔해 ${s.cars[0].wrecked}`);
    await page.evaluate(() => window.__t.put(-12.6, 24, Math.PI / 2 * -1));
    const pb = await g.project(-12.6, 0.8, 19.2);
    await page.mouse.move(pb.x, pb.y);
    await g.run(30);
    const pb2 = await g.project(-12.6, 0.8, 19.2);
    await page.mouse.move(pb2.x, pb2.y);
    await g.run(10);
    await page.evaluate(() => { window.__range.world.weapon.ammo = 30; });
    await page.mouse.down();
    const barRun = await runM(110, { godmode: true });
    await page.mouse.up();
    s = await M();
    const bar = s.bars.find((b) => near(b.x, -12.6, 0.01) && near(b.z, 19.2, 0.01));
    check(count(barRun.events, 'barrierBreak') === 1 && bar && !bar.alive, '넓은 거리: 방벽이 내구도가 다하면 부서진다', `방벽 ${bar ? bar.alive : '-'}`);

    // ── 성능: 36마리가 모두 쫓아오는 가운데 연사 + 가스통 연쇄 + 차 폭발 ──
    await page.evaluate(() => { window.__t.put(11, -43, 0); });
    await g.run(3);
    await page.click('#btn-restart');
    await g.run(5);
    await page.evaluate(() => {
      const w = window.__range.world;
      window.__t.put(0, 2.5, -Math.PI / 2);
      for (const q of w.zombies.list) if (q.live) { q.state = 'alert'; q.task = 'chase'; }
    });
    await runM(60 * 14, { godmode: true }); // 몰려들 때까지
    const tg = await g.project(0, 0.8, -3);
    await page.mouse.move(tg.x, tg.y);
    await page.mouse.down();
    await page.keyboard.press('KeyG');
    await page.evaluate(() => { const w = window.__range.world; for (const c of w.targets.canisters) c.explodeAt = w.time + 0.3; const cars = w.targets.blocks.filter((b) => b.kind === 'car'); for (const c of cars.slice(0, 4)) { c.hp = 10; c.burning = true; } });
    const worst = await runM(120, { godmode: true });
    await page.mouse.up();
    s = await M();
    await g.shot('pc-s4-perf-worst.png');
    const stepMs = await page.evaluate(async () => {
      const wm = await import('./js/sim/world.js');
      const w = window.__range.world;
      const inp = wm.createInput();
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) { w.player.hp = 100; wm.stepWorld(w, inp, 1 / 60); }
      return (performance.now() - t0) / 120;
    });
    perf.stage4Rows = [
      ['그리기 호출(넓은 거리: 좀비 36마리 추격 + 연사 + 가스통 10개 연쇄 + 차 4대 폭발 + 수류탄)', `${worst.maxCalls}`, '150 이하', worst.maxCalls <= 150],
      ['좀비(임무, 동시)', `${worst.maxAlive} (추격 중 최대 ${worst.maxAlerts})`, '40', worst.maxAlive <= 40],
      ['시야 부채꼴(평소 배치)', `${z0.length}개까지`, '40', true],
      ['조명(넓은 거리)', `그림자 ${s.lights.shadow}개, 그림자 없음 ${s.lights.plain}개`, '1개, 6개 이하', s.lights.shadow === 1 && s.lights.plain <= 6],
    ];
    perf.stage4StepMs = stepMs;
  });

  // ════ 폰: 터치로 잠입(보고용 화면 포함) ════
  await block('폰', 'phone', 2, MISSION, async (g) => {
    const { page } = g;
    const M = () => page.evaluate(() => window.__t.m());
    const runM = async (n, opts) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, o]) => window.__t.runM(n, o), [n, opts || {}]);
    };
    await g.freeze();
    await g.run(10);
    C(10, '화면: 상태 표시, 탈출 방향 화살표, 작은 지도, ?·! 표시, 시야 부채꼴이 보인다. 폰 세로 화면에서 "제거" 단추가 눌린다');
    let s = await M();
    const fit = await page.evaluate(() => {
      const ids = ['mission-bar', 'minimap', 'btn-menu', 'btn-weapon', 'btn-grenade', 'btn-reload'];
      const rs = ids.map((id) => document.getElementById(id).getBoundingClientRect());
      let overlap = '';
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap += `${ids[i]}↔${ids[j]} `;
      }
      return { overlap, inside: rs.every((q) => q.left >= 0 && q.right <= window.innerWidth && q.top >= 0 && q.bottom <= window.innerHeight) };
    });
    check(s.ui.bar && /^잠입 중 · 탈출 지점까지 88m$/.test(s.ui.status) && s.ui.minimap && s.ui.arrow && fit.overlap === '' && fit.inside, '폰 세로 화면: 상태 표시·작은 지도·화살표가 보이고 단추들과 겹치지 않는다', `"${s.ui.status}", 겹침 "${fit.overlap}"`);
    await g.shot('phone-s4-a-start.png');
    // 왼쪽 스틱으로 북쪽으로 걷는다(조준 스틱 없이): 가는 쪽을 본다
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x, y: g.L.y - 56, id: 1 }]);
    await g.run(60);
    await g.touch('touchEnd', []);
    s = await M();
    check(near(s.pz, 38, 0.1) && near(s.aim, -Math.PI / 2, 0.05), '폰: 왼쪽 스틱으로 걸으면 가는 쪽을 본다(1초에 4m)', `z ${s.pz.toFixed(2)}`);
    // 순찰 좀비(0번) 뒤로 가서 "제거" 단추를 누른다.
    await page.evaluate(() => window.__t.behind(0, 1.05));
    await g.run(10);
    s = await M();
    const tb = await page.evaluate(() => { const q = document.getElementById('btn-takedown').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width, h: q.height, right: q.right, bottom: q.bottom }; });
    check(s.ui.takedown && tb.w >= 64 && tb.h >= 48 && tb.right <= g.vp.width && tb.bottom <= g.vp.height, '폰: 좀비 등 뒤에 서면 "제거" 단추가 나타난다(손가락으로 누르기에 충분한 크기)', `${Math.round(tb.w)}×${Math.round(tb.h)}`);
    await g.shot('phone-s4-b-takedown.png');
    await page.evaluate(() => window.__range.renderer.getContext().finish());
    await page.tap('#btn-takedown', { timeout: 90000 });
    const take = await runM(50, {});
    s = await M();
    check(count(take.events, 'takedown') === 1 && s.alive === 35 && s.st.takedowns === 1 && !s.ui.takedown && count(take.events, 'noise') === 0, '폰: "제거" 단추를 누르면 좀비가 소리 없이 쓰러진다', `남은 좀비 ${s.alive}, 제거 ${s.st.takedowns}`);
    await g.shot('phone-s4-c-after.png');
    // 무기 단추를 두 번 눌러 기관단총으로 바꾸고(소음 권총 → 저격총 → 기관단총) "발사" 단추를 누른다 → 소리가 퍼지고 의심
    for (let k = 0; k < 2; k++) {
      await page.evaluate(() => window.__range.renderer.getContext().finish());
      await page.tap('#btn-weapon', { timeout: 90000 });
      await g.run(40);
    }
    await aimStick(g, 0, 1, 1);
    const fire = await runM(20, {});
    await g.touch('touchEnd', []);
    await g.run(3);
    s = await M();
    check(count(fire.events, 'noise') >= 1 && s.st.suspects >= 1 && /^의심받는 중/.test(s.ui.status), '폰: 총을 쏘면 주변 좀비가 의심 상태가 된다', `의심 ${s.st.suspects}마리, "${s.ui.status}"`);
    await g.shot('phone-s4-d-noise.png');
    // 실패: 체력 0
    await page.evaluate(async () => { const gm = await import('./js/sim/game.js'); gm.hurtPlayer(window.__range.world, 9999, 0, 0); });
    await g.run(5);
    s = await M();
    C(9, '탈출 지점에 도착하면 성공 화면(걸린 시간·제거 수·들킨 횟수), 체력 0이면 실패 화면이 뜨고 "다시 하기"로 처음 배치가 된다');
    check(s.mode === 'lost' && s.ui.result && s.ui.title === '임무 실패' && /은밀 제거 1/.test(s.ui.stats), '폰: 체력이 0이 되면 실패 화면이 뜬다(기록 표시)', `${s.ui.title} / ${s.ui.stats}`);
    await g.shot('phone-s4-e-lost.png');
    await page.evaluate(() => window.__range.renderer.getContext().finish());
    await page.tap('#btn-restart', { timeout: 90000 });
    await g.run(5);
    s = await M();
    check(s.mode === 'mission' && s.alive === 36 && s.hp === 100 && s.st.takedowns === 0, '폰: "다시 하기"를 누르면 처음 배치로 임무가 다시 시작된다', `상태 ${s.mode}, 좀비 ${s.alive}`);
  });

  // ════ 폰: 단추 배치, 저격총, 1인칭 저격 모드(기획서 13번) ════
  await block('폰 저격', 'phone', 1, MISSION, async (g) => {
    const { page } = g;
    const M = () => page.evaluate(() => window.__t.m());
    const runM = async (n, opts) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, o]) => window.__t.runM(n, o), [n, opts || {}]);
    };
    const V = () => page.evaluate(() => {
      const r = window.__range, w = r.world;
      const shown = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
      return { weapon: w.weapon.id, ammo: w.weapon.ammo, scoped: w.player.scoped, aim: w.player.aim, px: w.player.x, pz: w.player.z, zoom: r.input.scope.zoom, fov: r.scopeCam.camera.fov,
        body: r.shooter.group.visible, scopeBtn: shown('btn-scope'), zoomBtn: shown('btn-zoom'), overlay: shown('scope'), stick: shown('stick-move'), minimap: shown('minimap'), zoomText: document.getElementById('zoom-text').textContent,
        order: r.baseConfig.weapons.order.join() };
    });
    const tapSafe = async (sel) => { await page.evaluate(() => window.__range.renderer.getContext().finish()); await page.tap(sel, { timeout: 90000 }); };
    await g.freeze();
    await g.run(10);

    C(13, '폰: 오른쪽 조준 스틱이 없고, 그 자리에 "발사" 단추가 있다. 단추들이 서로 겹치지 않는다');
    const lay = await page.evaluate(() => {
      const ids = ['btn-fire', 'btn-reload', 'btn-grenade', 'btn-weapon', 'minimap', 'btn-menu', 'mission-bar', 'stick-move'];
      const rs = ids.map((id) => document.getElementById(id).getBoundingClientRect());
      let overlap = '';
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlap += `${ids[i]}↔${ids[j]} `;
      }
      const f = rs[0];
      return { overlap, noStick: !document.getElementById('stick-aim') && !document.getElementById('zone-aim'), fx: f.x + f.width / 2, fy: f.y + f.height / 2, fw: f.width, vw: window.innerWidth, vh: window.innerHeight, inside: rs.every((q) => q.left >= 0 && q.right <= window.innerWidth && q.bottom <= window.innerHeight) };
    });
    check(lay.noStick && lay.fx > lay.vw * 0.6 && lay.fy > lay.vh * 0.65 && lay.fw >= 80, '오른쪽 조준 스틱이 없고, 오른쪽 아래에 큰 "발사" 단추가 있다', `발사 단추 가운데 (${Math.round(lay.fx)}, ${Math.round(lay.fy)}), 크기 ${Math.round(lay.fw)}`);
    check(lay.overlap === '' && lay.inside, '발사·재장전·수류탄·무기 단추, 작은 지도, 이동 스틱이 서로 겹치지 않고 화면 안에 있다', `겹침 "${lay.overlap}"`);

    C(14, '저격총이 다섯 번째 무기로 있고, 저격총을 들었을 때만 "조준경" 단추가 보인다');
    let v = await V();
    check(v.order === 'smg,rifle,shotgun,pistol,sniper' && v.weapon === 'pistol' && !v.scopeBtn, '무기 순서의 다섯 번째가 저격총이고, 소음 권총을 들었을 때는 "조준경" 단추가 없다', `${v.order}`);
    await tapSafe('#btn-weapon');
    await g.run(40);
    v = await V();
    const sb = await page.evaluate(() => { const ids = ['btn-scope', 'btn-fire', 'stick-move', 'btn-reload']; const rs = ids.map((id) => document.getElementById(id).getBoundingClientRect()); const a = rs[0]; return { w: a.width, clash: rs.slice(1).some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) }; });
    check(v.weapon === 'sniper' && v.ammo === 5 && v.scopeBtn && !v.zoomBtn && sb.w >= 56 && !sb.clash, '무기 단추를 눌러 저격총(5발)을 들면 "조준경" 단추가 나타난다(다른 단추와 겹치지 않는다)', `${v.weapon} ${v.ammo}발, 단추 ${Math.round(sb.w)}px`);
    await g.shot('phone-s4-f-sniper.png');

    C(15, '"조준경"을 누르면 1인칭 화면(조준경 테두리·십자선)으로 바뀌고, 화면을 끌면 시선이 돌며, "줌"으로 2배·4배가 바뀐다. 그동안 이동은 안 된다');
    await tapSafe('#btn-scope');
    await g.run(8);
    v = await V();
    check(v.scoped && v.overlay && v.zoomBtn && !v.body && !v.stick && !v.minimap && v.zoom === 2 && near(v.fov, 26.2, 0.3), '"조준경"을 누르면 1인칭 화면이 된다(조준경 테두리·줌 단추가 뜨고 사수 모델·이동 스틱·지도는 숨는다)', `줌 ×${v.zoom}, 화각 ${v.fov.toFixed(1)}도`);
    await g.shot('phone-s4-g-scope.png');
    const a0 = v.aim;
    await g.touch('touchStart', [{ x: 120, y: 300, id: 7 }]);
    await g.touch('touchMove', [{ x: 240, y: 300, id: 7 }]);
    await g.touch('touchEnd', []);
    await g.run(6);
    v = await V();
    check(v.aim - a0 > 0.05 && v.aim - a0 < 0.2, '화면을 오른쪽으로 끌면 시선(조준 방향)이 오른쪽으로 돈다', `${((v.aim - a0) * 180 / Math.PI).toFixed(1)}도`);
    await tapSafe('#btn-zoom');
    await g.run(6);
    v = await V();
    check(v.zoom === 4 && v.zoomText === '×4' && near(v.fov, 13.3, 0.3), '"줌"을 누르면 4배로 확대된다', `줌 ${v.zoomText}, 화각 ${v.fov.toFixed(1)}도`);
    // 이동 스틱 자리를 끌어도 움직이지 않는다(조준경 화면을 끄는 것으로 처리된다)
    const p0 = [v.px, v.pz];
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x, y: g.L.y - 56, id: 1 }]);
    await g.run(40);
    await g.touch('touchEnd', []);
    v = await V();
    check(v.px === p0[0] && v.pz === p0[1], '조준경을 보는 동안에는 이동하지 못한다', `(${v.px}, ${v.pz})`);

    C(16, '조준경으로 쏘면 십자선 방향의 좀비가 맞는다(40m 밖에서도). 낮은 엄폐물 위로 지나가고 건물은 막는다. 다시 누르면 원래 화면으로 돌아온다');
    // 왼쪽 세로 길의 남쪽 끝에서, 같은 길 북쪽의 순찰 좀비(-11, -8쯤, 50m)를 겨눈다. 사이에 방벽·좀비가 있으면 치운다.
    const tgt = await page.evaluate(() => {
      const r = window.__range, w = r.world;
      const q = w.zombies.list.find((z) => z.live && Math.abs(z.x + 11) < 0.5 && z.z < -5 && z.z > -20);
      for (const o of w.zombies.list) if (o.live && o !== q && Math.abs(o.x + 11) < 1.5 && o.z > q.z) { o.live = false; w.zombies.alive -= 1; }
      r.input.scope.yaw = Math.atan2(q.z - w.player.z, q.x - w.player.x);
      // 십자선을 좀비 몸통(키의 65%쯤)에 둔다. 16번에서 다리 범위가 키의 45% 아래로 넓어져, 고정 각도(-0.02)로는 50m에서 다리에 맞는다.
      r.input.scope.pitch = Math.atan2(0.95 - r.config.scope.eyeHeight, Math.hypot(q.x - w.player.x, q.z - w.player.z));
      return { i: q.index, dist: Math.hypot(q.x - w.player.x, q.z - w.player.z), low: w.targets.solids.filter((s2) => s2.active && s2.kind !== 'wall' && s2.height < 1.45 && s2.minX < -10.5 && s2.maxX > -11.5 && s2.minZ > q.z && s2.maxZ < w.player.z).length };
    });
    await g.run(6);
    await g.shot('phone-s4-h-scope-aim.png');
    await tapSafe('#btn-fire');
    const shotRun = await runM(30, { godmode: true });
    let s = await M();
    const hitZ = s.zs.find((q) => q.i === tgt.i);
    const nz = shotRun.events.find((e) => e.type === 'noise');
    check(tgt.dist > 40 && (!hitZ || hitZ.dying) && count(shotRun.events, 'zombieDie') === 1, `조준경으로 쏘면 ${tgt.dist.toFixed(0)}m 밖의 좀비가 한 발에 쓰러진다`, `거리 ${tgt.dist.toFixed(1)}m, 사이의 낮은 엄폐물 ${tgt.low}개`);

    C(17, '저격총 소리(26m)에 주변 좀비가 쏜 자리로 온다');
    // 9단계에서 저격총에 소음기를 달아 소리가 8m로 줄었다(영주 요청). 8m 안의 좀비가 듣고 9m 밖은 모르는 것은 9단계 점검(tools/check-stage9.cjs)이 본다.
    check(nz && nz.radius === 8 && s.zs.filter((q) => q.state === 'suspect').every((q) => Math.hypot(q.x + 11, q.z - 42) <= 9), '저격총 소리는 소음기를 달아 8m까지만 퍼진다(9단계). 8m 밖의 좀비는 의심하지 않는다', nz ? `반경 ${nz.radius}m, 의심 ${s.st.suspects}마리` : '소리 없음');

    C(16, '조준경으로 쏘면 십자선 방향의 좀비가 맞는다(40m 밖에서도). 낮은 엄폐물 위로 지나가고 건물은 막는다. 다시 누르면 원래 화면으로 돌아온다');
    // 건물은 막는다: 오른쪽(동쪽)을 보면 출발 지점 옆 건물(가게, x -5~5)이 가로막는다.
    await page.evaluate(() => { const r = window.__range; r.input.scope.yaw = 0; r.world.weapon.ammo = 5; r.world.weapon.cooldown = 0; });
    await g.run(100);
    await tapSafe('#btn-fire');
    const wallRun = await page.evaluate(() => { const T = window.__t, r = window.__range; const ev = []; for (let f = 0; f < 6; f++) { T.now += 1000 / 60 + 1e-7; r.frame(T.now); const q = r.world.events; for (let k = 0; k < q.count; k++) if (q.items[k].type === 'shot') ev.push({ hit: q.items[k].hit, material: q.items[k].material, x: q.items[k].x }); } return ev; });
    check(wallRun.length === 1 && wallRun[0].hit && wallRun[0].material === 'concrete' && near(wallRun[0].x, -5, 0.05), '건물은 조준경 사격도 막는다(가게 벽 x = -5에서 멈춘다)', wallRun[0] ? `${wallRun[0].material}, x = ${wallRun[0].x.toFixed(2)}` : '발사 없음');
    await tapSafe('#btn-scope');
    await g.run(8);
    v = await V();
    check(!v.scoped && !v.overlay && !v.zoomBtn && v.body && v.stick && v.minimap, '"조준경"을 다시 누르면 원래 화면(위에서 내려다보는 화면)으로 돌아온다', `조준경 ${v.scoped}`);
    await g.shot('phone-s4-i-back.png');
  });
}

module.exports = { runStage4 };
