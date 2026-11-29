// 3단계 완료 기준(design/plan-stage3.md)을 실제 브라우저에서 확인한다. 지금은 3-A(좀비·체력·웨이브).
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 10번(앞 단계 그대로 통과·콘솔 0건)은 check.cjs가 모아서 판정한다.

const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);

async function runStage3({ browser, url, openGame, aimStick, criterion, check, near, lum, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, 3);
  const block = async (name, kind, scale, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale);
      await install(g.page);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(3단계 ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 3);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // 페이지 안 도우미(3단계용): 좀비 상태 읽기, 한 마리 놓기, 빠르게 여러 프레임 넘기기
  const install = (page) => page.evaluate(async () => {
    const r = window.__range;
    const T = window.__t;
    const zmod = await import('./js/sim/zombies.js');
    const w = r.world;
    T.z = () => ({
      mode: w.game.mode, wave: w.game.wave, alive: w.zombies.alive, queue: w.game.queue.length, hp: w.player.hp,
      px: w.player.x, pz: w.player.z, ammo: w.weapon.ammo, explosions: w.stats.explosions,
      list: w.zombies.list.filter((q) => q.live).map((q) => ({ i: q.index, type: q.type, x: q.x, z: q.z, hp: q.hp, dying: q.dying, r: q.radius })),
      drawn: r.zombiesView.drawn, stains: r.zombiesView.stains, lamp: r.zombiesView.lampOn,
      calls: r.renderer.info.render.calls, particles: r.impacts.particlesLive, debris: r.impacts.debris.used,
      decals: r.impacts.decalCount, craters: r.explosions.cratersShown, casings: r.effects.casings.used,
      waveBtn: getComputedStyle(document.getElementById('btn-wave')).display !== 'none',
      status: getComputedStyle(document.getElementById('wave-status')).display !== 'none' ? document.getElementById('wave-status').textContent : '',
      result: getComputedStyle(document.getElementById('result')).display !== 'none',
      resultTitle: document.getElementById('result-title').textContent,
      healthNum: document.getElementById('health-num').textContent,
      healthBar: document.getElementById('health-bar').style.width,
      hurtFlash: document.getElementById('hurt').classList.contains('flash'),
      crates: w.targets.crates.map((c) => c.hp), cans: w.targets.canisters.map((c) => c.alive), gren: w.grenades.count,
    });
    // 웨이브 진행을 멈추고(더 안 나오게) 지금 있는 좀비를 모두 치운다.
    T.holdWave = () => {
      w.game.queue = ['walker'];
      w.game.spawnLeft = 1e9;
      w.game.restLeft = -1;
      for (const q of w.zombies.list) { q.live = false; q.dying = false; }
      w.zombies.alive = 0;
    };
    T.spawn = (type, x, z) => { const q = zmod.spawnZombie(w, type, x, z); return q ? q.index : -1; };
    T.zombie = (i) => { const q = w.zombies.list[i]; return { live: q.live, dying: q.dying, hp: q.hp, x: q.x, z: q.z, kx: q.kx, kz: q.kz }; };
    // 그려진 좀비의 위치(종류별 인스턴스 행렬에서 읽는다)
    T.drawnAt = (type) => {
      const m = r.zombiesView.meshes[type];
      const a = m.instanceMatrix.array;
      const out = [];
      for (let i = 0; i < m.count; i++) out.push({ x: a[i * 16 + 12], z: a[i * 16 + 14] });
      return out;
    };
    // n프레임을 한 번에 넘기며: 사건 기록, 좀비가 표적에 파고들었는지·서로 겹쳤는지 검사.
    // opts.kill = 살아 있는 좀비를 나오는 족족 잡는다, opts.small = 화면을 작게 그려 빨리 넘긴다, opts.godmode = 사수 체력 유지
    T.runZ = (n, opts = {}) => {
      const size = { w: window.innerWidth, h: window.innerHeight };
      if (opts.small) r.renderer.setSize(96, 54, false);
      const events = [];
      let deepest = 0, closest = 1e9, maxAlive = 0, maxLive = 0, maxDrawn = 0, maxCalls = 0;
      const solids = w.targets.solids;
      for (let f = 0; f < n; f++) {
        if (opts.godmode) w.player.hp = r.config.player.maxHp;
        T.now += 1000 / 60 + 1e-7;
        r.frame(T.now);
        T.frames += 1;
        const ev = w.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          if (e.type === 'shot' || e.type === 'zombieAttack') continue;
          events.push({ f: T.frames, type: e.type, index: e.index, material: e.material, damage: e.damage, hp: e.hp, x: e.x, z: e.z });
        }
        const live = w.zombies.list.filter((q) => q.live && !q.dying);
        maxAlive = Math.max(maxAlive, w.zombies.alive);
        maxLive = Math.max(maxLive, w.zombies.list.filter((q) => q.live).length);
        maxDrawn = Math.max(maxDrawn, r.zombiesView.drawn);
        maxCalls = Math.max(maxCalls, r.renderer.info.render.calls);
        for (let a = 0; a < live.length; a++) {
          const q = live[a];
          for (const s of solids) {
            if (!s.active) continue;
            const cx = Math.max(s.minX, Math.min(q.x, s.maxX)), cz = Math.max(s.minZ, Math.min(q.z, s.maxZ));
            deepest = Math.max(deepest, q.radius - Math.hypot(q.x - cx, q.z - cz));
          }
          for (let b = a + 1; b < live.length; b++) {
            const o = live[b];
            closest = Math.min(closest, Math.hypot(q.x - o.x, q.z - o.z) - q.radius - o.radius);
          }
        }
        if (opts.kill) {
          for (const q of live) {
            zmod.damageZombie(w, q, 9999, 0, 1, 0, false, q.x, 1, q.z);
            events.push({ f: T.frames, type: 'killed', material: q.type });
          }
        }
        if (opts.until && events.some((e) => e.type === opts.until)) break;
      }
      if (opts.small) r.renderer.setSize(size.w, size.h, false);
      r.renderer.getContext().finish();
      return { events, deepest, closest, maxAlive, maxLive, maxDrawn, maxCalls };
    };
  });

  // ════ PC ════
  await block('PC', 'desktop', 1, async (g) => {
    const { page } = g;
    const Z = () => page.evaluate(() => window.__t.z());
    const runZ = async (n, opts) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, o]) => window.__t.runZ(n, o), [n, opts || {}]);
    };
    const aimMouse = async (x, y, z, settle = 40) => {
      let p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(settle);
      p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(4);
    };
    await g.freeze();

    // ── 1: 누르기 전 ──
    C(1, '"웨이브 시작"을 누르기 전에는 좀비가 없고, 1·2단계가 그대로 동작한다');
    await g.run(300);
    let s = await Z();
    check(s.mode === 'practice' && s.alive === 0 && s.list.length === 0 && s.drawn === 0, '5초를 기다려도 좀비가 나오지 않는다', `상태 ${s.mode}, 좀비 ${s.alive}`);
    check(s.waveBtn && s.status === '' && !s.result, '화면 위에 "웨이브 시작" 버튼만 보인다');
    check(s.healthNum === '100' && s.healthBar === '100%', '체력 막대는 가득 차 있다', `${s.healthNum}, ${s.healthBar}`);
    check(s.lamp === false, '출입구 위의 등은 꺼져 있다');

    // ── 2: 누르면 나온다 ──
    C(2, '누르면 출입구에서 좀비가 나와 사수 쪽으로 온다');
    await page.click('#btn-wave');
    const first = await runZ(240, {});
    s = await Z();
    const spawns = first.events.filter((e) => e.type === 'zombieSpawn');
    const doors = [-3.6, 0, 3.6];
    check(s.mode === 'wave' && s.ammo === 30, '버튼을 누르면 웨이브가 시작된다(버튼을 눌러도 총은 나가지 않는다)', `상태 ${s.mode}`);
    check(!s.waveBtn && /^웨이브 1\/5 · 남은 좀비 8$/.test(s.status), '버튼이 "웨이브 1/5 · 남은 좀비 8" 표시로 바뀐다', s.status);
    check(spawns.length === 7 && spawns.every((e) => doors.includes(e.x) && near(e.z, -17.3, 1e-9)), '4초 동안 출입구 3곳에서 7마리가 나온다', `${spawns.length}마리, 출입구 x=${[...new Set(spawns.map((e) => e.x))].join(',')}`);
    check(spawns.slice(1).every((e, i) => e.f - spawns[i].f === 36), '0.6초마다 한 마리씩', `간격 ${spawns.slice(1).map((e, i) => ((e.f - spawns[i].f) / 60).toFixed(1)).join(',')}초`);
    check(s.lamp === true, '출입구 위의 등이 붉게 켜진다');
    const drawn = await page.evaluate(() => window.__t.drawnAt('walker'));
    check(s.drawn === s.list.length && s.list.length === 7 && drawn.every((d) => s.list.some((q) => Math.hypot(q.x - d.x, q.z - d.z) < 0.2)), '나온 좀비가 그 위치에 그려진다', `${s.drawn}마리`);
    const d0 = s.list.map((q) => ({ i: q.i, d: Math.hypot(q.x - s.px, q.z - s.pz) }));
    const walk = await runZ(120, {});
    const s2 = await Z();
    const closer = d0.filter((a) => { const q = s2.list.find((x) => x.i === a.i); return q && Math.hypot(q.x - s2.px, q.z - s2.pz) < a.d - 1.5; }).length;
    check(closer === d0.length, '2초 뒤 모두 사수 쪽으로 다가와 있다', `${closer}/${d0.length}마리가 1.5m 넘게 접근`);
    await g.shot('pc-s3-coming.png');

    // ── 3: 뚫지 않고 돌아오며 겹치지 않는다 ──
    C(3, '좀비는 벽·표적을 뚫지 않고 돌아오며, 좀비끼리 겹치지 않는다');
    const trek = await runZ(720, { godmode: true }); // 12초 더: 표적 사이를 지나 사수에게 닿는다
    const all = { deepest: Math.max(first.deepest, walk.deepest, trek.deepest), closest: Math.min(first.closest, walk.closest, trek.closest) };
    s = await Z();
    const reached = s.list.filter((q) => Math.hypot(q.x - s.px, q.z - s.pz) <= q.r + 0.35 + 0.25 + 0.3).length;
    check(all.deepest < 0.01, '18초 동안 어느 좀비도 상자·방벽·표적판·가스통·벽 안으로 들어가지 않았다', `가장 깊이 파고든 정도 ${(Math.max(0, all.deepest) * 100).toFixed(1)}cm`);
    check(all.closest > -0.08, '좀비끼리 겹치지 않는다(서로 밀어냄)', `가장 가까웠던 틈 ${(all.closest * 100).toFixed(1)}cm`);
    check(reached >= 4 && trek.events.some((e) => e.type === 'playerHit'), '표적 사이를 돌아 사격선의 사수에게 닿아 때린다', `8마리 중 ${reached}마리가 닿을 거리`);
    await g.shot('pc-s3-surrounded.png');

    // ── 4: 총알 ──
    C(4, '총알에 맞으면 체력이 줄고(걷는 좀비 6발), 0이 되면 쓰러져 사라진다');
    await page.evaluate(() => { window.__t.holdWave(); window.__t.place(1.6, 0, 30); window.__range.world.player.hp = 100; });
    const zi = await page.evaluate(() => window.__t.spawn('walker', 1.6, -8));
    const back = await page.evaluate(() => window.__t.spawn('walker', 1.6, -10.5));
    await aimMouse(1.6, 0.8, -6, 20);
    const pCur = (await g.state()).particleCursor;
    await page.mouse.down();
    const fight = await runZ(80, { godmode: true, until: 'zombieDie' });
    await page.mouse.up();
    const zHits = fight.events.filter((e) => e.type === 'zombieHit' && e.index === zi);
    const die = fight.events.find((e) => e.type === 'zombieDie' && e.index === zi);
    const backHp = (await page.evaluate((i) => window.__t.zombie(i), back)).hp;
    check(zHits.map((e) => e.hp).join(',') === '50,40,30,20,10,0', '맞을 때마다 체력이 10씩 줄어 6발에 0', `60 → ${zHits.map((e) => e.hp).join(' → ')}`);
    check(backHp === 60, '총알은 처음 닿은 좀비에서 멈춘다(뒤의 좀비는 그대로)', `뒤 좀비 체력 ${backHp}`);
    const flesh = await page.evaluate(([a, n]) => window.__t.particleColors(a, n), [pCur, 30]);
    const green = flesh.filter((c) => c[1] > c[0] && c[1] > c[2] && c[1] > 0.25).length;
    check(green >= 20, '맞으면 초록빛 파편이 튄다(순한 표현)', `초록 입자 ${green}/30`);
    check(!!die, '체력 0에서 쓰러진다');
    let zs = await page.evaluate((i) => window.__t.zombie(i), zi);
    const stains0 = (await Z()).stains;
    check(zs.dying && zs.live && stains0 >= 1, '쓰러진 좀비는 잠시 누워 있고, 그 자리에 얼룩이 남는다', `얼룩 ${stains0}개`);
    await page.evaluate((i) => { window.__range.world.zombies.list[i].x = 4.8; window.__range.world.zombies.list[i].z = -16; }, back); // 뒤 좀비는 멀리 치워 둔다
    await runZ(130, { godmode: true });
    zs = await page.evaluate((i) => window.__t.zombie(i), zi);
    check(zs.live, '쓰러진 지 2.2초에는 아직 누워 있다');
    await runZ(20, { godmode: true });
    zs = await page.evaluate((i) => window.__t.zombie(i), zi);
    check(!zs.live, '2.4초 뒤 사라진다');

    // ── 5: 폭발 ──
    C(5, '폭발 반경 안의 좀비는 거리에 따라 다치고 밀려난다');
    await page.evaluate(() => { window.__t.holdWave(); window.__t.place(4.8, 0, 30); window.__t.refill(); window.__range.world.player.hp = 100; });
    const brute = await page.evaluate(() => window.__t.spawn('brute', 4.6, -9.5));
    const farZ = await page.evaluate(() => window.__t.spawn('walker', -4.6, -16));
    await aimMouse(4.8, 0, -6, 20);
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    const boomRun = await runZ(140, { godmode: true, until: 'explosion' });
    const ex = boomRun.events.find((e) => e.type === 'explosion');
    const bHit = boomRun.events.find((e) => e.type === 'zombieHit' && e.index === brute);
    const bz = await page.evaluate((i) => window.__t.zombie(i), brute);
    const dB = ex && bHit ? Math.hypot(ex.x - bHit.x, ex.z - bHit.z) : NaN; // 맞은 순간의 좀비 위치 기준
    const want = Math.round(120 * (1 - dB / 3.5));
    check(ex && bHit && dB < 3.5 && bHit.damage === want && bz.hp === 250 - bHit.damage, '반경 안의 좀비는 "중심 120 → 3.5m 끝 0" 규칙대로 다친다', bHit ? `${dB.toFixed(2)}m 거리: 피해 ${bHit.damage}, 체력 250 → ${bz.hp}` : '맞지 않음');
    const farHp = (await page.evaluate((i) => window.__t.zombie(i), farZ)).hp;
    check(farHp === 60, '반경 밖의 좀비는 그대로다', `체력 ${farHp}`);
    const away = ex ? ((bz.x - ex.x) * bz.kx + (bz.z - ex.z) * bz.kz) : 0;
    check(away > 0.2, '폭발 바깥쪽으로 밀려난다', `밀리는 속도 ${Math.hypot(bz.kx, bz.kz).toFixed(2)}m/s`);
    const hpAfterBoom = (await Z()).hp;
    check(hpAfterBoom === 100, '멀리서 던진 수류탄에는 사수가 다치지 않는다(반경 밖)', `체력 ${hpAfterBoom}`);

    // ── 6: 사수 체력 ──
    C(6, '좀비가 닿으면 사수 체력이 줄고 화면이 붉게 번쩍인다. 5초 동안 안 맞으면 회복한다');
    await page.evaluate(() => { window.__t.holdWave(); window.__t.place(1.6, 0, 30); window.__range.world.player.hp = 100; });
    const biter = await page.evaluate(() => window.__t.spawn('walker', 1.6, -1.6));
    await aimMouse(4.5, 0.8, 0, 10); // 다른 쪽을 본다(쏘지 않는다)
    const bite = await runZ(200, { until: 'playerHit' });
    const hitEv = bite.events.find((e) => e.type === 'playerHit');
    s = await Z();
    check(hitEv && hitEv.damage === 10 && s.hp === 90, '걷는 좀비에게 한 대 맞으면 체력이 10 줄어든다', `체력 ${s.hp}`);
    check(s.hurtFlash, '맞는 순간 화면 가장자리가 붉게 번쩍인다');
    await g.run(2);
    s = await Z();
    check(s.healthNum === '90' && s.healthBar === '90%', '체력 막대와 숫자가 줄어든다', `${s.healthNum}, ${s.healthBar}`);
    const more = await runZ(130, {});
    const hits2 = [hitEv, ...more.events.filter((e) => e.type === 'playerHit')];
    check(hits2.length >= 3 && hits2.slice(1).every((e, i) => e.f - hits2[i].f === 60), '붙어 있으면 1초마다 맞는다', `${hits2.length}대, 간격 ${hits2.slice(1).map((e, i) => ((e.f - hits2[i].f) / 60).toFixed(2)).join(',')}초`);
    await g.shot('pc-s3-hurt.png');
    // 좀비를 치우고 회복을 본다
    const lastHit = hits2[hits2.length - 1];
    await page.evaluate((i) => { const w = window.__range.world; w.zombies.list[i].live = false; w.zombies.alive = 0; }, biter);
    const hpLow = (await Z()).hp;
    const f0 = await page.evaluate(() => window.__t.frames);
    await runZ(lastHit.f + 290 - f0, {}); // 마지막으로 맞은 지 4.83초
    const hpWait = (await Z()).hp;
    check(hpWait === hpLow, '맞은 지 4.8초까지는 회복하지 않는다', `체력 ${hpWait}`);
    await runZ(130, {}); // 7초 시점: 5초 뒤부터 초당 10 → 약 +20
    const hpUp = (await Z()).hp;
    check(hpUp > hpLow + 17 && hpUp < hpLow + 23, '5초가 지나면 초당 10씩 회복한다', `체력 ${hpLow} → ${hpUp.toFixed(1)} (2초 동안)`);
    await runZ(600, {});
    s = await Z();
    check(s.hp === 100 && s.healthNum === '100', '가득 차면 멈춘다', `체력 ${s.hp}`);
    // 웨이브 중 자기 폭발
    await page.evaluate(() => { window.__t.holdWave(); window.__t.place(4.8, -6, 30); window.__t.refill(); });
    await aimMouse(4.8, 0, -8, 20);
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    await g.run(20);
    await page.evaluate(() => { const p = window.__range.world.player; p.x = 4.8; p.z = -9.5; p.prevX = 4.8; p.prevZ = -9.5; }); // 수류탄 쪽으로 걸어 들어간 셈
    const self = await runZ(140, { until: 'playerHit' });
    const selfHit = self.events.find((e) => e.type === 'playerHit');
    const selfEx = self.events.find((e) => e.type === 'explosion');
    const dSelf = selfEx ? Math.hypot(selfEx.x - 4.8, selfEx.z + 9.5) : NaN;
    check(selfHit && selfEx && selfHit.damage === Math.round(Math.round(120 * (1 - dSelf / 3.5)) * 0.5), '웨이브 중에는 자기 수류탄에도 다친다(표적이 받는 피해의 절반)', selfHit ? `${dSelf.toFixed(2)}m 거리: 피해 ${selfHit.damage}` : '다치지 않음');

    // ── 7: 패배와 다시 하기 ──
    C(7, '체력이 0이 되면 패배 화면이 뜨고, "다시 하기"로 처음 상태가 된다');
    await page.evaluate(() => {
      window.__t.holdWave(); window.__t.place(1.6, 0, 30);
      for (const [x, z] of [[1.6, -1.3], [0.5, 0.2], [2.7, 0.2], [1.6, 1.3]]) window.__t.spawn('brute', x, z);
    });
    const lose = await runZ(900, { until: 'gameLost' });
    await g.run(3);
    s = await Z();
    check(lose.events.some((e) => e.type === 'gameLost') && s.mode === 'lost' && s.hp === 0, '체력이 0이 되면 패배한다', `체력 ${s.hp}`);
    check(s.result && s.resultTitle === '패배', '패배 화면이 뜬다', s.resultTitle);
    await g.shot('pc-s3-lost.png');
    const before = await Z();
    await page.keyboard.down('KeyD');
    await page.mouse.down();
    await g.run(40);
    await page.mouse.up();
    await page.keyboard.up('KeyD');
    const frozen = await Z();
    check(frozen.px === before.px && frozen.ammo === before.ammo, '패배 화면에서는 이동·사격이 되지 않는다');
    check(frozen.list.every((q) => { const o = before.list.find((b) => b.i === q.i); return o && o.x === q.x && o.z === q.z; }), '좀비도 멈춰 있다');
    const mess = await Z();
    await page.click('#btn-restart');
    await g.run(40);
    s = await Z();
    check(s.mode === 'practice' && !s.result && s.waveBtn, '"다시 하기"를 누르면 결과 화면이 닫히고 "웨이브 시작" 버튼이 다시 보인다');
    check(s.hp === 100 && s.healthNum === '100' && near(s.px, 0, 1e-6) && near(s.pz, 0, 1e-6) && s.ammo === 30 && s.gren === 4, '사수가 처음 자리·체력 100·탄 30발·수류탄 4개로 돌아간다', `체력 ${s.hp}, 탄 ${s.ammo}, 수류탄 ${s.gren}`);
    check(s.alive === 0 && s.list.length === 0 && s.drawn === 0, '좀비가 모두 사라진다');
    check(s.crates.every((h) => h === 60) && s.cans.every((a) => a), '상자·가스통이 처음대로 돌아온다', `상자 ${s.crates.join(',')}`);
    check(s.debris === 0 && s.decals === 0 && s.craters === 0 && s.casings === 0 && s.stains === 0, '바닥의 파편·탄흔·탄피·크레이터·얼룩도 치워진다', `치우기 전: 파편 ${mess.debris}, 탄피 ${mess.casings}, 크레이터 ${mess.craters}, 얼룩 ${mess.stains}`);
    await g.run(120);
    s = await Z();
    check(s.alive === 0 && s.mode === 'practice', '다시 "웨이브 시작"을 누르기 전에는 좀비가 나오지 않는다');

    // ── 8: 웨이브 표와 승리 ──
    C(8, '웨이브마다 표의 수만큼 나오고, 다 잡으면 5초 뒤 다음 웨이브가 온다. 5웨이브를 넘기면 승리 화면이 뜬다');
    await page.click('#btn-wave');
    const game = await runZ(8000, { kill: true, godmode: true, small: true, until: 'gameWon' }); // 나오는 족족 잡는다
    await g.run(3);
    s = await Z();
    const starts = game.events.filter((e) => e.type === 'waveStart' && e.index >= 2); // 2~5웨이브가 시작된 프레임
    const clears = game.events.filter((e) => e.type === 'waveClear');
    const table = [[8, 0, 0], [10, 4, 0], [12, 6, 1], [14, 10, 2], [16, 12, 4]];
    // 나온 좀비를 웨이브 완료 사건으로 나눠 센다.
    const per = [];
    let from = 0;
    for (let wv = 0; wv < 5; wv++) {
      const to = clears[wv] ? clears[wv].f : Infinity;
      const sp = game.events.filter((e) => e.type === 'zombieSpawn' && e.f > from && e.f <= to);
      per.push(['walker', 'runner', 'brute'].map((t) => sp.filter((e) => e.material === t).length));
      from = to;
    }
    check(JSON.stringify(per) === JSON.stringify(table), '웨이브별로 표의 수만큼 나온다(걷는/뛰는/덩치)', per.map((p) => p.join('/')).join(' → '));
    check(per.map((p) => p[0] + p[1] + p[2]).join(',') === '8,14,19,26,32', '합계 8 → 14 → 19 → 26 → 32마리');
    const gaps = starts.map((st, i) => (clears[i] ? st.f - clears[i].f : NaN));
    check(starts.length === 4 && gaps.every((n) => n === 300), '웨이브를 다 잡으면 정확히 5초 뒤 다음 웨이브가 시작된다', `간격 ${gaps.map((n) => (n / 60).toFixed(2)).join(', ')}초`);
    check(game.events.some((e) => e.type === 'gameWon') && s.mode === 'won' && s.result && s.resultTitle === '승리', '5웨이브를 넘기면 승리 화면이 뜬다', s.resultTitle);
    await g.shot('pc-s3-won.png');
    await page.click('#btn-restart');
    await g.run(30);
    check((await Z()).mode === 'practice', '승리 화면에서도 "다시 하기"로 처음 상태가 된다');

    // ── 9: 40마리 상한 + 성능 ──
    C(9, '동시에 살아 있는 좀비는 40마리를 넘지 않는다');
    await page.click('#btn-wave');
    await g.run(2);
    await page.evaluate(() => { const w = window.__range.world; w.game.queue = Array.from({ length: 150 }, (_, i) => (i % 5 === 0 ? 'brute' : i % 2 ? 'runner' : 'walker')); w.game.spawnLeft = 0; });
    const flood = await runZ(2400, { godmode: true, small: true });
    s = await Z();
    check(flood.maxAlive === 40 && flood.maxLive <= 40 && flood.maxDrawn <= 40, '150마리가 대기 중이어도 동시에 40마리까지만 나온다', `동시 최대 ${flood.maxAlive}마리, 대기 ${s.queue}마리`);
    check(flood.deepest < 0.01, '40마리가 몰려도 표적·벽을 뚫지 않는다', `가장 깊이 ${(Math.max(0, flood.deepest) * 100).toFixed(1)}cm`);
    // 최악 장면: 좀비 40 + 연사 + 가스통 연쇄 + 수류탄
    await page.evaluate(() => { window.__t.refill(); window.__range.world.weapon.ammo = 30; for (const k of ['tracer', 'laser', 'shake']) window.__range.settings[k] = true; });
    await page.mouse.move(640, 250);
    await page.mouse.down();
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    await page.evaluate(() => { window.__range.world.targets.canisters[0].explodeAt = 0; });
    let maxCalls = 0, maxParticles = 0, maxDebris = 0, maxTris = 0;
    for (let i = 0; i < 150; i++) {
      await page.evaluate(() => { window.__range.world.player.hp = 100; window.__t.run(1); });
      const st = await g.state();
      maxCalls = Math.max(maxCalls, st.calls);
      maxParticles = Math.max(maxParticles, st.particlesLive);
      maxDebris = Math.max(maxDebris, st.debris);
      maxTris = Math.max(maxTris, st.triangles);
      if (i === 60) await g.shot('pc-s3-perf-worst.png');
    }
    await page.mouse.up();
    // 얼룩 상한: 좀비 150마리가 쓰러진 만큼 얼룩을 남겨 본다.
    const stainStats = await page.evaluate(() => {
      const v = window.__range.zombiesView;
      for (let i = 0; i < 150; i++) v.addStain((i % 10) - 5, -2 - (i % 14), i % 7 === 0 ? 'brute' : 'walker');
      return { stains: v.stains, drawn: v.stainMesh.count, cap: v.stainMesh.instanceMatrix.count };
    });
    await g.run(2);
    const end = { stains: stainStats.stains, drawn: stainStats.drawn, cap: stainStats.cap };
    const lights = await page.evaluate(() => { let p = 0, sh = 0; window.__range.scene.traverse((o) => { if (o.isPointLight) p += 1; if (o.isLight && o.castShadow) sh += 1; }); return { p, sh }; });
    perf.stage3Rows = [
      ['그리기 호출(좀비 40마리 + 연사 + 가스통 연쇄 + 수류탄)', `${maxCalls}`, '150 이하', maxCalls <= 150],
      ['좀비(150마리 대기)', `동시에 최대 ${flood.maxAlive}`, '40', flood.maxAlive <= 40 && flood.maxDrawn <= 40],
      ['좀비 얼룩(150마리 분량)', `${end.stains} (그려진 수 ${end.drawn}, 칸 수 ${end.cap})`, '60', end.stains <= 60 && end.drawn <= 60 && end.cap <= 60],
      ['입자(최악 장면, 동시 최대)', `${maxParticles}`, '600', maxParticles <= 600],
      ['물리 파편(최악 장면)', `${maxDebris}`, '200', maxDebris <= 200],
      ['그림자 없는 조명', `${lights.p}개(총구 1 + 폭발 1)`, '6 이하', lights.p <= 6],
      ['그림자 조명', `${lights.sh}개`, '1개', lights.sh === 1],
    ];
    perf.stage3Triangles = maxTris;
  });

  // ════ 폰(세로 화면, 터치) ════
  await block('폰', 'phone', 1, async (g) => {
    const { page } = g;
    const Z = () => page.evaluate(() => window.__t.z());
    await g.freeze();
    criterion(2, '누르면 출입구에서 좀비가 나와 사수 쪽으로 온다', 3);
    const vis = await page.evaluate(() => {
      const b = document.getElementById('btn-wave').getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return { w: b.width, onTop: top && top.id === 'btn-wave', inside: b.x >= 0 && b.right <= window.innerWidth };
    });
    check(vis.w > 60 && vis.onTop && vis.inside, '폰 화면에서도 "웨이브 시작" 버튼이 보이고 다른 것에 가리지 않는다');
    await page.tap('#btn-wave');
    await g.run(120);
    let s = await Z();
    check(s.mode === 'wave' && s.alive >= 3 && /웨이브 1\/5/.test(s.status), '폰에서 버튼을 누르면 웨이브가 시작된다', s.status);
    // 조준 스틱으로 좀비를 쏜다
    await page.evaluate(() => { window.__t.holdWave(); window.__t.place(1.6, 0, 30); window.__t.spawn('walker', 1.6, -7); });
    await aimStick(g, 0, -1, 1);
    await g.run(120);
    await g.touch('touchEnd', []);
    s = await Z();
    criterion(4, '총알에 맞으면 체력이 줄고(걷는 좀비 6발), 0이 되면 쓰러져 사라진다', 3);
    check(s.list.some((q) => q.dying) || s.list.length === 0, '폰에서 오른쪽 스틱으로 쏴서 좀비를 쓰러뜨릴 수 있다');
    // 패배 → 다시 하기(터치)
    await page.evaluate(() => { window.__t.holdWave(); for (const [x, z] of [[1.6, -1.3], [0.5, 0.2], [2.7, 0.2]]) window.__t.spawn('brute', x, z); });
    for (let i = 0; i < 20 && (await Z()).mode !== 'lost'; i++) await g.run(60);
    await g.run(3);
    s = await Z();
    criterion(7, '체력이 0이 되면 패배 화면이 뜨고, "다시 하기"로 처음 상태가 된다', 3);
    const rb = await page.evaluate(() => {
      const b = document.getElementById('btn-restart').getBoundingClientRect();
      const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return top && top.id === 'btn-restart';
    });
    check(s.result && s.resultTitle === '패배' && rb, '폰에서도 패배 화면이 뜨고 "다시 하기" 버튼을 누를 수 있다');
    await g.shot('phone-s3-lost.png');
    await page.tap('#btn-restart');
    await g.run(30);
    s = await Z();
    check(s.mode === 'practice' && s.hp === 100 && !s.result, '폰에서 "다시 하기"를 누르면 처음 상태가 된다');
  });

  // ════ 폰 세로 화면 스크린샷(보고용, 2배 해상도) ════
  await block('폰 스크린샷', 'phone', 2, async (g) => {
    const { page } = g;
    await g.freeze();
    await g.shot('phone-s3-a-start.png');
    await page.tap('#btn-wave');
    await g.run(400);
    await g.shot('phone-s3-b-coming.png');
    await aimStick(g, 0.12, -1, 1);
    await g.run(150);
    await g.shot('phone-s3-c-shooting.png');
    await g.touch('touchEnd', []);
    await g.run(260);
    await g.shot('phone-s3-d-close.png');
    // 수류탄으로 무리를 날린다
    const btn = await page.evaluate(() => { const b = document.getElementById('btn-grenade').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    await page.evaluate(() => { window.__range.world.player.hp = 100; });
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 3 }]);
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - 14, id: 3 }]);
    await g.run(3);
    await g.touch('touchEnd', []);
    await g.run(124);
    await g.shot('phone-s3-e-grenade.png');
    for (let i = 0; i < 30; i++) {
      await g.run(60);
      if ((await page.evaluate(() => window.__range.world.game.mode)) === 'lost') break;
    }
    await g.run(5);
    await g.shot('phone-s3-f-lost.png');
  });
}

module.exports = { runStage3 };
