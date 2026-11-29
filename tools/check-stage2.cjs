// 2단계 완료 기준(design/plan-stage2.md 6번)과 성능 상한(7번)을 실제 브라우저에서 확인한다.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 12·13번은 check.cjs가 전체 결과를 모아 판정한다.

const R_BODY = 0.09; // 수류탄 반지름(바닥에 닿았을 때의 높이)
const dist = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity); // 값이 없으면 "아주 멀다"로 본다

async function runStage2({ browser, url, openGame, aimStick, criterion, check, near, lum, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, 2);
  // 한 구간이 오류로 멈춰도 나머지 구간과 결과표는 나오게 한다. 멈춘 구간은 "실패"로 적는다.
  const block = async (name, kind, scale, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(2단계 ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 2);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // ════ PC ════
  await block('PC', 'desktop', 1, async (g) => {
    const { page } = g;
    await g.freeze();
    const explosionsSeen = []; // 이 창에서 일어난 모든 폭발(크레이터 상한 확인용)
    const seenKeys = new Set();
    const note = (events) => {
      for (const e of events) {
        if (e.type !== 'explosion') continue;
        const key = `${e.f}:${e.x}:${e.z}`;
        if (!seenKeys.has(key)) { seenKeys.add(key); explosionsSeen.push(e); }
      }
      return events;
    };
    // 이 창에서 프레임을 넘길 때마다 폭발을 빠짐없이 적는다.
    const rawRun = g.run.bind(g);
    const rawTrack = g.runTrack.bind(g);
    g.run = async (n, probes) => { const r = await rawRun(n, probes); note(r.events); return r; };
    g.runTrack = async (n, stop) => { const r = await rawTrack(n, stop); note(r.events); return r; };
    const aimMouse = async (x, y, z, settle = 50) => {
      let p = await g.project(x, y, z);
      await page.mouse.move(p.x, p.y);
      await g.run(settle);
      p = await g.project(x, y, z); // 카메라가 따라온 뒤 다시 맞춘다
      await page.mouse.move(p.x, p.y);
      await g.run(4);
    };

    // ── 7·8·10·9·11: 가스통 → 연쇄 → 효과 → 크레이터 → 재생성 ──
    const K = { x: -1.6, lines: [5, 7.5, 10, 12.5, 15, 17] };
    await g.place(K.x, 0, 30);
    await aimMouse(K.x, 0.8, -5);
    // 크레이터 자리(가스통 옆 0.6m 바닥)의 폭발 전 밝기
    // (화면에 보이는 5m·7.5m·10m 자리만 잰다 — 그보다 먼 곳은 이 시점에 화면 밖이다.)
    const craterProbes = K.lines.slice(0, 3).map((l) => ({ x: K.x + 0.6, y: 0.02, z: -l, r: 2 }));
    const centerProbe = [{ x: K.x, y: 0.6, z: -5, r: 4 }];
    const before = await g.run(1, [...craterProbes, ...centerProbe]);
    const floorBefore = before.pixels.slice(0, 3).map((p) => lum(p.lo));
    const centerBefore = lum(before.pixels[3].hi);
    const st0 = await g.state();
    const canUp0 = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.canisterMesh, 0));

    // 1·2발째: 한 발씩 쏘고, 맞은 구멍에서 가스가 새는지 본다.
    const hits = [];
    const leakShots = [];
    const readLeak = (cur) => page.evaluate(([from]) => {
      const r = window.__range;
      const c = r.world.targets.canisters[0];
      const mesh = r.impacts.particleMesh;
      const col = mesh.instanceColor.array, mat = mesh.instanceMatrix.array, cap = mesh.count;
      const to = r.impacts.particleCursor;
      const gas = [];
      for (let k = 0, n = (to - from + cap) % cap; k < n; k++) {
        const i = (from + k) % cap;
        const size = Math.hypot(mat[i * 16], mat[i * 16 + 1], mat[i * 16 + 2]);
        gas.push({ r: col[i * 3], g: col[i * 3 + 1], b: col[i * 3 + 2], x: mat[i * 16 + 12], y: mat[i * 16 + 13], z: mat[i * 16 + 14], size });
      }
      return { alive: c.alive, hp: c.hp, leakCount: c.leakCount, leaks: c.leaks.slice(0, c.leakCount).map((l) => ({ ...l })), particles: gas, cursor: to };
    }, [cur]);
    const isGas = (p) => p.r > 0.6 && p.g > 0.68 && p.b > 0.6 && p.g >= p.r && p.r < 1.0;
    for (let shot = 0; shot < 2; shot++) {
      const cur = (await g.state()).particleCursor;
      await page.mouse.down();
      const r1 = await g.run(1);
      await page.mouse.up();
      for (const e of r1.events) if (e.type === 'canisterHit') hits.push(e);
      await g.run(45);
      const info = await readLeak(cur);
      leakShots.push({ ...info, hit: r1.events.find((e) => e.type === 'canisterHit'), leak: r1.events.find((e) => e.type === 'canisterLeak') });
      if (shot === 1) await g.shot('pc-s2-leak.png');
    }
    // 5초 동안 그대로 둔다: 계속 새지만 터지지는 않는다.
    const curLong = (await g.state()).particleCursor;
    const idle = await g.run(300);
    const leakLong = await readLeak(curLong);
    const idleBooms = idle.events.filter((e) => e.type === 'explosion').length;

    // 3발째 → 폭발
    const cursor0b = (await g.state()).particleCursor;
    const debris0 = (await g.state()).debris;
    await page.mouse.down();
    let boomFrame = null;
    let stBoom = null;
    let centerAfter = 0;
    for (let i = 0; i < 40 && !boomFrame; i++) {
      const r1 = await g.run(1, centerProbe);
      note(r1.events);
      for (const e of r1.events) if (e.type === 'canisterHit') hits.push(e);
      const boom = r1.events.find((e) => e.type === 'explosion');
      if (boom) { boomFrame = boom; stBoom = await g.state(); centerAfter = lum(r1.pixels[0].hi); }
    }
    await page.mouse.up();
    const leakAfterBoom = await page.evaluate(() => window.__range.world.targets.canisters.map((c) => c.leakCount));
    const canUp1 = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.canisterMesh, 0));
    const fireColors = await page.evaluate(([a, n]) => window.__t.particleColors(a, n), [cursor0b, (stBoom.particleCursor - cursor0b + 600) % 600]);
    await g.shot('pc-s2-canister-boom.png');

    C(7, '가스통은 총알 3발에 폭발한다');
    check(st0.cans.length === 6 && st0.cans.every((c) => c.alive && c.hp === 30) && canUp0.scale > 0.9, '가스통 6개가 내구도 30으로 서 있다');
    check(hits.map((e) => e.hp).join(',') === '20,10,0', '맞을 때마다 내구도가 10씩 줄어 3발에 0', `30 → ${hits.map((e) => e.hp).join(' → ')}`);
    check(idleBooms === 0 && leakLong.alive && leakLong.hp === 10, '2발 맞은 채로 5초를 둬도 저절로 터지지 않는다', `내구도 ${leakLong.hp}`);
    check(boomFrame && hits.length === 3 && boomFrame.f === hits[2].f && boomFrame.material === 'canister', '3발째와 같은 순간에 폭발한다', boomFrame ? `폭발 반경 ${boomFrame.radius}m` : '폭발 없음');
    check(boomFrame && near(boomFrame.x, K.x, 1e-6) && near(boomFrame.z, -5, 1e-6) && boomFrame.radius === 3, '폭발 위치는 가스통 자리, 반경 3m');
    check(stBoom.cans[0].alive === false && canUp1.scale === 0, '터진 가스통은 화면에서 사라진다', `크기 ${canUp0.scale.toFixed(2)} → ${canUp1.scale}`);

    C(14, '가스통을 맞히면 총알구멍에서 가스가 샌다(터지거나 다시 채워지면 멎는다)');
    const describe = (info) => {
      const gas = info.particles.filter(isGas);
      const shown = gas.filter((p) => p.size > 0);
      const l0 = info.leaks[0];
      // 구멍에서 바깥(면 방향)으로 얼마나 뻗어 있는가
      const out = shown.map((p) => Math.min(...info.leaks.map((l) => (p.x - l.x) * l.nx + (p.z - l.z) * l.nz)));
      return { gas: gas.length, shown: shown.length, minOut: out.length ? Math.min(...out) : 0, maxOut: out.length ? Math.max(...info.leaks.length ? shown.map((p) => Math.max(...info.leaks.map((l) => (p.x - l.x) * l.nx + (p.z - l.z) * l.nz))) : [0]) : 0, l0 };
    };
    const g1 = describe(leakShots[0]);
    const g2 = describe(leakShots[1]);
    const gL = describe(leakLong);
    const s1 = leakShots[0];
    check(s1.leak && s1.hit && s1.leakCount === 1 && near(s1.leaks[0].x, s1.hit.x, 1e-6) && near(s1.leaks[0].y, s1.hit.y, 1e-6) && near(s1.leaks[0].z, s1.hit.z, 1e-6), '1발 맞으면 맞은 자리에 새는 구멍이 하나 생긴다', s1.leaks[0] ? `구멍 높이 ${s1.leaks[0].y.toFixed(2)}m` : '구멍 없음');
    check(g1.gas >= 10 && g1.shown >= 5, '그 구멍에서 옅은 가스 입자가 계속 나온다', `0.75초 동안 ${g1.gas}개`);
    check(g1.shown >= 5 && g1.minOut > -0.1 && g1.maxOut > 0.4 && g1.maxOut < 3, '가스는 구멍 바깥(맞은 면이 향한 쪽)으로 뿜어져 나간다', `구멍에서 ${g1.maxOut.toFixed(2)}m까지 뻗음`);
    check(leakShots[1].leakCount === 2 && g2.gas >= 20, '2발째에 구멍이 하나 더 생겨 두 군데에서 샌다', `구멍 ${leakShots[1].leakCount}개, 가스 ${g2.gas}개`);
    check(gL.gas >= 150, '5초 동안 계속 샌다', `5초 동안 가스 ${gL.gas}개`);
    check(leakAfterBoom.every((n) => n === 0), '터지면 새던 가스도 멎는다');

    // 연쇄
    const chain = await g.run(70);
    note(chain.events);
    const booms = [boomFrame, ...chain.events.filter((e) => e.type === 'explosion')];
    await g.shot('pc-s2-chain.png');
    const gaps = booms.slice(1).map((e, i) => e.f - booms[i].f);
    const stChain = await g.state();

    C(8, '5m 가스통을 터뜨리면 나머지 5개가 0.15초 간격으로 연달아 터진다');
    check(booms.length === 6 && stChain.cans.every((c) => !c.alive), '가스통 6개가 모두 터졌다', `폭발 ${booms.length}회`);
    check(booms.map((e) => (-e.z).toFixed(1)).join(',') === '5.0,7.5,10.0,12.5,15.0,17.0', '가까운 것부터 차례로 터진다', booms.map((e) => `${(-e.z).toFixed(1)}m`).join(' → '));
    check(gaps.length === 5 && gaps.every((n) => n === 9), '폭발 사이 간격이 0.15초(9프레임)', `간격 ${gaps.map((n) => (n / 60).toFixed(2)).join(', ')}초`);
    check(stChain.shots === st0.shots + 3, '총알은 3발만 썼다(나머지는 연쇄로 터졌다)', `${stChain.shots - st0.shots}발`);
    const t0 = await page.evaluate(() => window.__t.targetsHp());
    check(t0.crates[1].alive === false && t0.crates[0].hp < 60 && t0.crates[0].alive, '옆의 상자도 폭발에 부서지거나 깎였다', `상자 내구도 ${t0.crates.map((c) => c.hp).join(',')}`);

    C(10, '폭발 때 화염·연기·흙덩이·충격파가 보이고, 주변에 있던 파편·탄피가 밀려난다');
    const isFire = (c) => c[0] > 2.2 && c[1] < c[0] * 0.75;
    const isSmoke = (c) => Math.max(c[0], c[1], c[2]) < 0.2;
    const isDust = (c) => c[0] > c[1] && c[1] > c[2] && c[0] < 0.6 && c[0] > 0.25;
    const count = (f) => fireColors.filter(f).length;
    check(count(isFire) >= 10 && count(isSmoke) >= 8 && count(isDust) >= 6, '폭발 순간 화염·검은 연기·흙먼지 입자가 생긴다', `화염 ${count(isFire)}, 연기 ${count(isSmoke)}, 흙먼지 ${count(isDust)}개`);
    check(centerAfter - centerBefore > 80, '화면에서도 폭발 자리가 번쩍인다', `밝기 ${centerBefore.toFixed(0)} → ${centerAfter.toFixed(0)}`);
    check(stBoom.ringsLive >= 1 && stBoom.lightOn, '충격파 고리가 퍼지고 순간 조명이 켜진다', `고리 ${stBoom.ringsLive}개`);
    check(stBoom.debris - debris0 >= 8, '흙덩이 8개가 물리 파편으로 튄다(부서진 상자 판자 포함)', `파편 ${debris0} → ${stBoom.debris}`);
    check(stBoom.trauma >= 0.6, '화면이 강하게 흔들린다(사격 한 발 0.22의 약 3배)', `흔들림 세기 ${stBoom.trauma.toFixed(2)}`);

    // 크레이터(연쇄가 끝나고 연기가 걷힌 뒤)
    await g.run(150);
    const afterPix = await g.run(1, craterProbes);
    const floorAfter = afterPix.pixels.map((p) => lum(p.lo));
    const craters = await page.evaluate(() => window.__t.craters());
    await g.shot('pc-s2-craters.png');

    C(9, '폭발 자리에 흙 크레이터가 남고, 12개를 넘으면 오래된 것부터 사라진다');
    const usedC = craters.filter((c) => c.used);
    check(usedC.length === 6 && booms.every((b, i) => near(craters[i].x, b.x, 1e-6) && near(craters[i].z, b.z, 1e-6)), '폭발 6번 → 폭발한 자리마다 크레이터 6개', `${usedC.length}개`);
    check(usedC.every((c) => near(c.mx, c.x, 1e-6) && near(c.mz, c.z, 1e-6) && c.size > 2.5), '크레이터가 그 위치에 그려져 있다', `그려진 크기 ${usedC[0] ? usedC[0].size.toFixed(2) : '-'}m`);
    check(floorAfter.every((v, i) => v < floorBefore[i] - 12), '화면에서도 그 자리 바닥이 어두운 흙으로 바뀌었다', `바닥 밝기 ${floorBefore.map((v) => v.toFixed(0)).join(',')} → ${floorAfter.map((v) => v.toFixed(0)).join(',')}`);
    await g.run(240);
    check((await g.state()).cratersShown === 6, '시간이 지나도 크레이터는 남아 있다');

    // 재생성: 마지막 폭발에서 8초
    const lastBoom = booms[booms.length - 1];
    const wait = await g.run(480);
    note(wait.events);
    const back = wait.events.find((e) => e.type === 'canistersRespawn');
    const stBack = await g.state();
    await g.run(20);
    const canUp2 = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.canisterMesh, 0));

    C(11, '가스통이 전부 터지면 8초 뒤 다시 채워진다');
    check(back && back.f - lastBoom.f === 480, '마지막 폭발에서 정확히 8초 뒤 다시 채워진다', back ? `${((back.f - lastBoom.f) / 60).toFixed(2)}초 뒤` : '다시 채워지지 않음');
    check(stBack.cans.every((c) => c.alive && c.hp === 30) && canUp2.scale > 0.9, '6개 모두 내구도 30으로 화면에 다시 보인다');
    const leakBack = await page.evaluate(() => window.__range.world.targets.canisters.map((c) => c.leakCount));
    criterion(14, '가스통을 맞히면 총알구멍에서 가스가 샌다(터지거나 다시 채워지면 멎는다)', 2);
    check(leakBack.every((n) => n === 0), '다시 채워진 가스통은 새지 않는다');

    // ── 2·3: PC 조준·투척, 포물선·튕김·신관 ──
    // 가스통에서 먼 오른쪽 통로(x=4.8)에서 한다(폭발이 가스통을 건드리지 않게).
    await g.refill();
    await g.place(4.8, 0, 30);
    await aimMouse(4.8, 0, -7);
    const sA = await g.state();
    await page.mouse.down({ button: 'right' });
    await g.run(4);
    const sAim = await g.state();
    await g.shot('pc-s2-preview.png');
    await page.mouse.up({ button: 'right' });
    const fly = await g.runTrack(140, 'explosion');
    note(fly.events);
    const thr = fly.events.find((e) => e.type === 'grenadeThrow');
    const ex = fly.events.find((e) => e.type === 'explosion');
    const sAfter = await g.state();
    const land = fly.track.find((p) => p.y <= R_BODY + 1e-6);
    const landIdx = fly.track.indexOf(land);
    const maxY = Math.max(...fly.track.map((p) => p.y));
    const bounced = fly.track.slice(landIdx + 1).some((p) => p.y > R_BODY + 0.1);
    const midPt = fly.track[Math.floor(landIdx / 2)];

    C(2, 'PC에서 우클릭을 누르고 있으면 미리보기가 보이고, 떼면 마우스가 가리킨 지점으로 날아간다');
    check(sA.preview.visible === false, '평소에는 미리보기가 보이지 않는다');
    check(sAim.preview.visible && sAim.preview.dots && sAim.preview.ring, '우클릭을 누르고 있으면 포물선 점선과 폭발 반경 원이 보인다');
    check(dist(sAim.preview, { x: 4.8, z: -7 }) < 0.15, '미리보기의 착지 지점이 마우스가 가리킨 곳', `(${sAim.preview.x.toFixed(2)}, ${sAim.preview.z.toFixed(2)}) vs 가리킨 곳 (4.80, -7.00)`);
    check(sAim.ammo === sA.ammo && sAim.gren === 4 && sAim.grenLive === 0, '누르고 있는 동안에는 던지지도 쏘지도 않는다');
    check(thr && dist(thr, sAim.preview) < 0.05 && sAfter.gren === 3, '떼면 그 지점을 향해 1개를 던진다', thr ? `목표 (${thr.x.toFixed(2)}, ${thr.z.toFixed(2)})` : '투척 없음');
    check(land && dist(land, thr) < 0.02, '수류탄이 그 지점에 착지한다', land ? `착지 (${land.x.toFixed(2)}, ${land.z.toFixed(2)})` : '착지 없음');
    check(sAfter.preview.visible === false, '던진 뒤에는 미리보기가 사라진다');
    // G 키도 같은 동작
    await g.run(30);
    await aimMouse(4.8, 0, -5, 10);
    await page.keyboard.down('KeyG');
    await g.run(3);
    const sG = await g.state();
    await page.keyboard.up('KeyG');
    const flyG = await g.runTrack(140, 'explosion');
    note(flyG.events);
    const thrG = flyG.events.find((e) => e.type === 'grenadeThrow');
    check(sG.preview.visible && thrG && dist(thrG, { x: 4.8, z: -5 }) < 0.2, 'G 키도 같은 동작: 누르고 있으면 미리보기, 떼면 투척', thrG ? `목표 (${thrG.x.toFixed(2)}, ${thrG.z.toFixed(2)})` : '투척 없음');
    // 쏘면서 던지기
    await g.refill();
    await g.place(4.8, 0, 30);
    await aimMouse(4.8, 0, -7, 20);
    await page.mouse.down();
    await g.run(10);
    await page.mouse.down({ button: 'right' });
    await g.run(6);
    await page.mouse.up({ button: 'right' });
    const both = await g.run(12);
    await page.mouse.up();
    const stBoth = await g.state();
    check(both.events.some((e) => e.type === 'grenadeThrow') && both.events.some((e) => e.type === 'shot') && stBoth.ammo <= 28, '좌클릭으로 쏘는 중에도 우클릭으로 던질 수 있다', `남은 탄 ${stBoth.ammo}, 수류탄 ${stBoth.gren}`);
    note((await g.run(130)).events);

    C(3, '수류탄은 포물선으로 날아가 바닥에서 튕기고, 던진 지 2초에 폭발한다');
    check(maxY > 2 && fly.track[0].y < 1.3 && land, '포물선: 손 높이에서 출발해 위로 솟았다가 바닥에 떨어진다', `출발 ${fly.track[0].y.toFixed(2)}m → 최고 ${maxY.toFixed(2)}m → 바닥`);
    check(bounced, '바닥에 닿은 뒤 다시 튀어 오른다');
    check(midPt && near(midPt.mx, midPt.x, 1e-4) && near(midPt.mz, midPt.z, 1e-4) && near(midPt.my, midPt.y + 0.03, 1e-4), '날아가는 수류탄이 화면에 그 위치로 그려진다');
    check(thr && ex && ex.f - thr.f === 120 && ex.material === 'grenade' && ex.radius === 3.5, '던진 지 정확히 2초 뒤 폭발(반경 3.5m)', ex && thr ? `${((ex.f - thr.f) / 60).toFixed(2)}초 뒤` : '폭발 없음');
    const lastPt = fly.track[fly.track.length - 1];
    check(ex && lastPt && Math.hypot(ex.x - lastPt.x, ex.z - lastPt.z) < 0.2, '폭발은 수류탄이 있던 자리에서 일어난다');

    // ── 4: 벽을 뚫지 않는다 ──
    C(4, '수류탄은 벽을 뚫고 나가지 않는다');
    const A = { half: 5.5, back: -18, front: 4 };
    const wallCases = [
      ['오른쪽 벽', 4.9, -2, 11.5, 0, -2],
      ['왼쪽 벽', -4.9, 1.5, -11.5, 0, 1.5],
      ['사수 뒤 벽', 1.6, 3.2, 1.6, 0, 6.5],
      ['표적 너머 벽', 4.8, -15.5, 4.8, 0, -21], // 가스통에서 먼 오른쪽 통로에서
    ];
    for (const [name, px, pz, tx, ty, tz] of wallCases) {
      await g.refill();
      await g.place(px, pz, 30);
      await aimMouse(tx, ty, tz, 40);
      const mp = await g.project(tx, ty, tz);
      const pointed = await page.evaluate(([x, y]) => window.__t.groundAt(x, y), [mp.x, mp.y]);
      const outside = Math.abs(pointed.x) > A.half || pointed.z < A.back || pointed.z > A.front;
      await page.keyboard.down('KeyG');
      await g.run(2);
      await page.keyboard.up('KeyG');
      const w = await g.runTrack(140, 'explosion');
      note(w.events);
      const inside = w.track.length > 60 && w.track.every((p) => p.x > -A.half && p.x < A.half && p.z > A.back && p.z < A.front && p.y >= R_BODY - 1e-6);
      const edge = w.track.reduce((m, p) => Math.max(m, Math.abs(p.x), 0), 0);
      check(outside && inside, `${name} 너머를 가리키고 던져도 사격장 안에서 튕기다 터진다`, `가리킨 곳 (${pointed.x.toFixed(1)}, ${pointed.z.toFixed(1)}), 가장 멀리 간 x ${edge.toFixed(2)}`);
    }
    // 방벽 옆면에서 튕김: 방벽 바로 앞에 떨어뜨린다
    await g.refill();
    await g.place(3.2, -1, 30);
    await aimMouse(3.2, 0, -4.2, 30);
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    const bw = await g.runTrack(140, 'explosion');
    note(bw.events);
    check(bw.track.length > 60 && bw.track.every((p) => p.z >= -4.75 + R_BODY - 1e-4), '낮게 굴러가는 수류탄은 방벽 옆면에서 튕겨 나온다(뚫지 않는다)', `가장 깊이 간 z ${Math.min(...bw.track.map((p) => p.z)).toFixed(2)} (방벽 앞면 -4.75)`);

    // ── 5: 개수·충전 ──
    C(5, '수류탄 4개를 다 쓰면 던져지지 않고, 5초마다 1개씩 다시 찬다(화면에 개수 표시)');
    await g.run(150);
    await g.refill();
    await g.place(4.8, 0, 30);
    await aimMouse(4.8, 0, -8, 20);
    let s = await g.state();
    check(s.gren === 4 && s.pipsOn === 4 && s.pips === 4 && s.btnCount === '4', '가득 찼을 때 화면에 ●●●● 표시', `켜진 표시 ${s.pipsOn}/${s.pips}, 버튼 숫자 ${s.btnCount}`);
    const tries = [];
    const allEv = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down('KeyG');
      await g.run(1);
      await page.keyboard.up('KeyG');
      const r1 = await g.run(40);
      allEv.push(...r1.events);
      note(r1.events);
      const stI = await g.state();
      tries.push({ thrown: r1.events.filter((e) => e.type === 'grenadeThrow').length, left: stI.gren, pips: stI.pipsOn });
    }
    const throws = allEv.filter((e) => e.type === 'grenadeThrow');
    check(tries.slice(0, 4).every((t, i) => t.thrown === 1 && t.left === 3 - i && t.pips === 3 - i), '던질 때마다 1개씩 줄고 화면 표시도 줄어든다', tries.slice(0, 4).map((t) => `${t.left}개`).join(' → '));
    check(tries[4].thrown === 0 && tries[5].thrown === 0 && throws.length === 4, '4개를 다 쓴 뒤에는 눌러도 던져지지 않는다', `6번 눌러 ${throws.length}개 투척`);
    s = await g.state();
    check(s.gren === 0 && s.pipsOn === 0 && s.btnCount === '0' && s.btnEmpty, '0개일 때 화면 표시도 0(폰 버튼은 흐리게)');
    const rest = await g.run(620);
    allEv.push(...rest.events);
    note(rest.events);
    const charges = allEv.filter((e) => e.type === 'grenadeRecharge');
    check(charges.length >= 2 && charges[0].f - throws[0].f === 300 && charges[1].f - charges[0].f === 300, '처음 던진 뒤 5초에 1개, 다시 5초에 1개 충전', charges.length >= 2 ? `${((charges[0].f - throws[0].f) / 60).toFixed(2)}초, 그 뒤 ${((charges[1].f - charges[0].f) / 60).toFixed(2)}초` : `충전 ${charges.length}회`);
    s = await g.state();
    check(s.gren === charges.length && s.pipsOn === s.gren, '충전된 만큼 화면 표시가 다시 켜진다', `${s.gren}개`);
    await g.run(700);
    s = await g.state();
    check(s.gren === 4 && s.pipsOn === 4, '4개까지만 차고 멈춘다', `${s.gren}개`);

    // ── 10(이어서): 폭풍이 탄피를 민다 ──
    await g.place(4.8, 0, 30);
    await aimMouse(4.8, 0.8, -6, 20);
    await page.mouse.down();
    await g.run(60); // 10발 → 탄피가 사수 오른쪽에 떨어진다
    await page.mouse.up();
    await g.run(200); // 탄피가 멈출 때까지
    const casBefore = await page.evaluate(() => {
      const c = window.__range.effects.casings;
      const out = [];
      for (let i = 0; i < c.used; i++) out.push({ x: c.pos[i * 3], z: c.pos[i * 3 + 2], state: c.state[i] });
      return { list: out, moving: c.moving };
    });
    // 앞으로 나간 뒤 뒤쪽(탄피 쪽)으로 던진다
    await g.place(4.8, -5.5, 30);
    await aimMouse(4.9, 0, -1.2, 40);
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    const bl = await g.runTrack(140, 'explosion');
    note(bl.events);
    const blEx = bl.events.find((e) => e.type === 'explosion');
    const casMid = await page.evaluate(() => window.__range.effects.casings.moving);
    await g.run(240);
    const casAfter = await page.evaluate(() => {
      const c = window.__range.effects.casings;
      const out = [];
      for (let i = 0; i < c.used; i++) out.push({ x: c.pos[i * 3], z: c.pos[i * 3 + 2], state: c.state[i] });
      return { list: out, moving: c.moving };
    });
    const inBlast = casBefore.list.map((c, i) => ({ i, x: c.x, z: c.z, d: Math.hypot(c.x - blEx.x, c.z - blEx.z) })).filter((c) => c.d < 3.3);
    const moved = inBlast.filter((c) => Math.hypot(casAfter.list[c.i].x - c.x, casAfter.list[c.i].z - c.z) > 0.3).length;
    criterion(10, '폭발 때 화염·연기·흙덩이·충격파가 보이고, 주변에 있던 파편·탄피가 밀려난다', 2);
    check(casBefore.moving === 0 && inBlast.length >= 5 && casMid >= 5, '바닥에 멈춰 있던 탄피가 폭발에 다시 날아간다', `반경 안 탄피 ${inBlast.length}개 중 ${casMid}개가 움직임`);
    check(moved >= Math.ceil(inBlast.length * 0.6) && casAfter.moving === 0, '밀려난 탄피는 다른 자리에 다시 멈춘다', `${inBlast.length}개 중 ${moved}개가 30cm 넘게 옮겨짐`);

    // ── 6: 폭발 반경 안의 상자·표적판 ──
    C(6, '폭발 반경 안의 상자는 부서지고 표적판은 쓰러진다. 반경 밖은 영향이 없다');
    await g.run(120);
    // 준비: 표적을 처음 상태로 되돌리고, 수류탄 피해만 따로 보려고 가스통은 치워 둔다.
    await page.evaluate(() => {
      const w = window.__range.world;
      for (const c of w.targets.crates) { c.alive = true; c.hp = 60; c.solid.active = true; }
      w.targets.crateRespawnLeft = -1;
      for (const b of w.targets.boards) { b.down = false; b.hp = 30; b.downLeft = 0; b.solid.active = true; }
      for (const c of w.targets.canisters) { c.alive = false; c.explodeAt = -1; c.solid.active = false; }
      w.targets.canisterRespawnLeft = -1;
    });
    await g.run(30);
    await g.refill();
    await g.place(-3.2, -8.2, 30);
    await aimMouse(-3.2, 0, -13.3, 40);
    const hpBefore = await page.evaluate(() => window.__t.targetsHp());
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    const dm = await g.runTrack(140, 'explosion');
    note(dm.events);
    const dEx = dm.events.find((e) => e.type === 'explosion');
    const hpAfter = await page.evaluate(() => window.__t.targetsHp());
    await g.shot('pc-s2-grenade-damage.png');
    const expected = (hp, d) => Math.max(0, hp - (d < 3.5 ? Math.round(120 * (1 - d / 3.5)) : 0));
    const rows = [];
    let allMatch = true;
    hpBefore.crates.forEach((c, i) => {
      const d = Math.hypot(c.x - dEx.x, c.z - dEx.z);
      const want = c.alive ? expected(c.hp, d) : c.hp;
      if (hpAfter.crates[i].hp !== want) allMatch = false;
      rows.push({ kind: '상자', d, before: c.hp, after: hpAfter.crates[i].hp, was: c.alive, alive: hpAfter.crates[i].alive });
    });
    hpBefore.boards.forEach((b, i) => {
      const d = Math.hypot(b.x - dEx.x, b.z - dEx.z);
      const want = b.down ? b.hp : expected(b.hp, d);
      if (hpAfter.boards[i].hp !== want) allMatch = false;
      rows.push({ kind: '표적판', d, before: b.hp, after: hpAfter.boards[i].hp, was: !b.down, alive: !hpAfter.boards[i].down });
    });
    const text = rows.map((r) => `${r.kind} ${r.d.toFixed(1)}m: ${r.before}→${r.after}`).join(' | ');
    check(allMatch, '모든 상자·표적판의 피해가 "중심 120 → 반경 3.5m 끝 0" 규칙과 일치한다', text);
    const nearCrate = rows.find((r) => r.kind === '상자' && r.was && r.d < 1.75);
    check(nearCrate && nearCrate.after === 0 && !nearCrate.alive, '1.75m 안의 상자는 한 번에 부서진다', nearCrate ? `${nearCrate.d.toFixed(2)}m 거리 상자: ${nearCrate.before} → ${nearCrate.after}` : '해당 상자 없음');
    const outsideRows = rows.filter((r) => r.d >= 3.5);
    check(outsideRows.length >= 3 && outsideRows.every((r) => r.after === r.before), '반경(3.5m) 밖의 표적은 그대로다', `반경 밖 ${outsideRows.length}개`);
    // 표적판: 2.6m 안에서 쓰러지는지 — 5m 표적판 옆에 떨어뜨린다(가스통 연쇄가 끝난 뒤)
    note((await g.run(200)).events);
    await g.run(200); // 표적판이 다시 설 시간
    await g.refill();
    await g.place(1.6, -1, 30);
    await aimMouse(1.2, 0, -3.6, 40);
    const bBefore = await page.evaluate(() => window.__t.targetsHp());
    await page.keyboard.down('KeyG');
    await g.run(2);
    await page.keyboard.up('KeyG');
    const bd = await g.runTrack(140, 'explosion');
    note(bd.events);
    const bEx = bd.events.find((e) => e.type === 'explosion');
    const bAfter = await page.evaluate(() => window.__t.targetsHp());
    const bDist = Math.hypot(bBefore.boards[0].x - bEx.x, bBefore.boards[0].z - bEx.z);
    const numbers = bd.events.filter((e) => e.type === 'boardHit');
    check(!bBefore.boards[0].down && bDist < 2.6 && bAfter.boards[0].down, '2.6m 안의 표적판은 쓰러진다', `${bDist.toFixed(2)}m 거리: 내구도 ${bBefore.boards[0].hp} → ${bAfter.boards[0].hp}`);
    check(numbers.length >= 1 && numbers[0].damage === Math.round(120 * (1 - bDist / 3.5)), '표적판에는 폭발 피해가 숫자로 뜬다', numbers.length ? `${numbers[0].damage}` : '없음');
    note((await g.run(260)).events);

    // ── 9(이어서): 12개 상한 ──
    const cr2 = await page.evaluate(() => window.__t.craters());
    const stC = await g.state();
    criterion(9, '폭발 자리에 흙 크레이터가 남고, 12개를 넘으면 오래된 것부터 사라진다', 2);
    const last12 = explosionsSeen.slice(-12);
    const used2 = cr2.filter((c) => c.used);
    const sameSet = used2.length === 12 && last12.every((e) => used2.some((c) => near(c.x, e.x, 1e-6) && near(c.z, e.z, 1e-6)));
    const first = explosionsSeen[0];
    const firstGone = !last12.includes(first) && !used2.some((c) => near(c.x, first.x, 1e-6) && near(c.z, first.z, 1e-6));
    check(explosionsSeen.length > 12 && stC.cratersUsed === 12 && stC.cratersShown === 12, `폭발이 ${explosionsSeen.length}번 일어났지만 크레이터는 12개`, `${stC.cratersShown}개`);
    check(sameSet && firstGone, '남아 있는 12개는 가장 최근 폭발 12번의 자리이고, 맨 처음 크레이터(5m 가스통 자리)는 사라졌다');
    check(used2.every((c) => near(c.mx, c.x, 1e-6) && near(c.mz, c.z, 1e-6)), '그려진 크레이터 위치도 그 12곳과 같다');

    // ── 성능 상한(2단계 7번): 연사 + 가스통 6개 연쇄 + 상자 4개 동시 파괴 ──
    await g.run(60);
    await page.evaluate(() => {
      const r = window.__range;
      const w = r.world;
      for (const k of ['tracer', 'laser', 'shake']) r.settings[k] = true;
      for (const c of w.targets.canisters) { c.alive = true; c.hp = 30; c.explodeAt = -1; c.solid.active = true; }
      w.targets.canisterRespawnLeft = -1;
      for (const c of w.targets.crates) { c.alive = true; c.hp = 60; c.solid.active = true; }
      w.targets.crateRespawnLeft = -1;
      window.__t.refill();
      w.weapon.ammo = 30;
    });
    await g.place(3.2, 0, 30);
    await aimMouse(3.2, 0.8, -4.75, 30);
    await page.mouse.down();
    await g.run(10);
    let maxCalls = 0, maxParticles = 0, maxDebris = 0, maxTris = 0, maxRings = 0;
    for (let i = 0; i < 75; i++) {
      if (i === 2) {
        await page.evaluate(() => {
          const r = window.__range;
          const w = r.world;
          w.targets.canisters[0].explodeAt = 0; // 5m 가스통 폭발 → 연쇄
          for (const c of w.targets.crates) {
            c.alive = false; c.hp = 0; c.solid.active = false;
            r.impacts.onCrateBreak({ x: c.x, y: 0.45, z: c.z, nx: 0, nz: 1 });
          }
        });
      }
      await g.run(1);
      const st2 = await g.state();
      maxCalls = Math.max(maxCalls, st2.calls);
      maxParticles = Math.max(maxParticles, st2.particlesLive);
      maxDebris = Math.max(maxDebris, st2.debris);
      maxTris = Math.max(maxTris, st2.triangles);
      maxRings = Math.max(maxRings, st2.ringsLive);
      if (i === 30) await g.shot('pc-s2-perf-worst.png');
    }
    await page.mouse.up();
    // 상한 시험: 수류탄을 제한 없이 계속 던져도 동시에 4개, 크레이터 12개, 입자·파편 상한을 넘지 않는다.
    const caps = await page.evaluate(() => {
      const r = window.__range;
      const w = r.world;
      const size = { w: window.innerWidth, h: window.innerHeight };
      r.renderer.setSize(96, 54, false);
      const realSample = r.input.sample;
      let tick = 0;
      r.input.sample = (out) => {
        out.moveX = 0; out.moveZ = 0; out.aiming = true; out.aimX = 0; out.aimZ = -1; out.fire = false; out.reload = false;
        out.grenadeAiming = false; out.grenadeThrow = true;
        out.grenadeX = 4.8 + Math.sin(tick * 0.7) * 0.5; out.grenadeZ = -4 - (tick % 7);
        tick += 1;
      };
      w.player.x = 4.8; w.player.z = 0; w.player.prevX = 4.8; w.player.prevZ = 0;
      let maxLive = 0, maxParticlesLive = 0, thrown0 = w.grenades.thrown, boom0 = w.stats.explosions;
      for (let i = 0; i < 700; i++) {
        w.grenades.count = 4; w.grenades.cooldown = 0; // 개수·간격 제한을 풀어도
        window.__t.run(1);
        maxLive = Math.max(maxLive, w.grenades.active.filter((q) => q.live).length);
        maxParticlesLive = Math.max(maxParticlesLive, r.impacts.particlesLive);
      }
      r.input.sample = realSample;
      r.renderer.setSize(size.w, size.h, false);
      let pointLights = 0, shadowLights = 0;
      r.scene.traverse((o) => { if (o.isPointLight) pointLights += 1; if (o.isLight && o.castShadow) shadowLights += 1; });
      return {
        thrown: w.grenades.thrown - thrown0, explosions: w.stats.explosions - boom0, maxLive, maxParticlesLive,
        craters: w.craters.ring.used, cratersDrawn: r.explosions.cratersShown, craterCap: r.explosions.craterMesh.count,
        debris: r.impacts.debris.used, debrisDrawn: r.impacts.debrisMesh.count,
        particleCap: r.impacts.particleMesh.count, grenadeCap: r.explosions.grenadeMesh.count,
        pointLights, shadowLights,
      };
    });
    await g.run(2);
    const callsAfter = (await g.state()).calls;
    perf.stage2 = { maxCalls, maxParticles, maxDebris, maxTris, maxRings, caps, callsAfter };
    perf.stage2Rows = [
      ['그리기 호출(연사 + 가스통 6개 연쇄 + 상자 4개 동시 파괴)', `${maxCalls}`, '150 이하', maxCalls <= 150],
      ['그리기 호출(수류탄을 계속 던진 뒤)', `${callsAfter}`, '150 이하', callsAfter <= 150],
      ['물리 파편(흙덩이 포함, 최악 장면 / 계속 던진 뒤)', `${maxDebris} / ${caps.debris} (그려진 수 ${caps.debrisDrawn})`, '200', maxDebris <= 200 && caps.debris <= 200 && caps.debrisDrawn <= 200],
      ['입자(화염·연기 포함, 동시에 살아 있던 최대)', `${Math.max(maxParticles, caps.maxParticlesLive)} (칸 수 ${caps.particleCap})`, '600', maxParticles <= 600 && caps.maxParticlesLive <= 600 && caps.particleCap <= 600],
      [`크레이터(폭발 ${caps.explosions}번)`, `${caps.craters} (그려진 수 ${caps.cratersDrawn}, 칸 수 ${caps.craterCap})`, '12', caps.craters <= 12 && caps.cratersDrawn <= 12 && caps.craterCap <= 12],
      [`날아가는 수류탄(제한 없이 ${caps.thrown}개 투척)`, `동시에 최대 ${caps.maxLive} (칸 수 ${caps.grenadeCap})`, '4', caps.maxLive <= 4 && caps.grenadeCap <= 4],
      ['순간 조명', `${caps.pointLights}개(총구 1 + 폭발 1)`, '2개, 그림자 없음', caps.pointLights === 2],
      ['그림자 조명', `${caps.shadowLights}개`, '1개', caps.shadowLights === 1],
    ];
    perf.stage2Triangles = maxTris;
  });

  // ════ 폰(세로 화면, 터치) ════
  await block('폰', 'phone', 1, async (g) => {
    const { page } = g;
    await g.freeze();
    const btn = await page.evaluate(() => { const b = document.getElementById('btn-grenade').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, visible: getComputedStyle(document.getElementById('btn-grenade')).display !== 'none' && b.width > 40 }; });
    await g.place(1.6, 0, 30);
    await g.run(40);

    C(1, '폰에서 수류탄 버튼을 끌면 포물선 미리보기가 보이고, 떼면 그 지점으로 날아간다');
    check(btn.visible, '폰 화면에 수류탄 버튼이 보인다');
    const s0 = await g.state();
    // 위로 60픽셀 끌기 → 정면으로 2 + (60/90)×10 = 8.67m
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 3 }]);
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - 60, id: 3 }]);
    await g.run(4);
    const s1 = await g.state();
    const want1 = { x: 1.6, z: -(2 + (60 / 90) * 10) };
    check(s1.preview.visible && s1.preview.dots && s1.preview.ring, '버튼을 누른 채 끌면 포물선 점선과 폭발 반경 원이 보인다');
    check(dist(s1.preview, want1) < 0.05, '끈 방향(위)으로, 끈 길이만큼 먼 곳을 가리킨다', `(${s1.preview.x.toFixed(2)}, ${s1.preview.z.toFixed(2)}) — 60픽셀 끌기 = 8.67m`);
    // 더 길게, 옆으로
    await g.touch('touchMove', [{ x: btn.x - 90, y: btn.y, id: 3 }]);
    await g.run(3);
    const s2 = await g.state();
    check(dist(s2.preview, { x: -5.5 + 0.4, z: 0 }) < 0.05, '왼쪽으로 끝까지(90픽셀) 끌면 최대 거리 12m — 벽 너머라서 벽 안쪽 0.4m 지점으로 맞춰진다', `(${s2.preview.x.toFixed(2)}, ${s2.preview.z.toFixed(2)})`);
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - 60, id: 3 }]);
    await g.run(3);
    const sHold = await g.state();
    check(sHold.gren === 4 && sHold.grenLive === 0, '누르고 있는 동안에는 아직 던지지 않는다');
    // 조준 중에도 이동이 된다(다른 손가락으로 왼쪽 스틱)
    await g.touch('touchStart', [{ x: btn.x, y: btn.y - 60, id: 3 }, { x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: btn.x, y: btn.y - 60, id: 3 }, { x: g.L.x + 56, y: g.L.y, id: 1 }]);
    await g.run(15);
    const s3 = await g.state();
    check(s3.px > s0.px + 0.7 && s3.preview.visible && near(s3.preview.x, s3.px, 0.1), '수류탄을 조준하는 동안에도 왼쪽 스틱으로 이동할 수 있다(미리보기도 따라온다)', `x ${s0.px.toFixed(2)} → ${s3.px.toFixed(2)}`);
    await g.shot('phone-s2-aim.png');
    // 두 손가락을 함께 뗀다 → 그 순간 사수 위치에서 정면 8.67m로 던져야 한다.
    await g.touch('touchEnd', []);
    const fly = await g.runTrack(140, 'explosion');
    const thr = fly.events.find((e) => e.type === 'grenadeThrow');
    const land = fly.track.find((p) => p.y <= R_BODY + 1e-6);
    const s5 = await g.state();
    const wantZ = thr ? thr.oz + 0.4 - (2 + (60 / 90) * 10) : 0; // 출발점은 몸 앞 0.4m
    check(thr && near(thr.x, thr.ox, 0.02) && near(thr.z, wantZ, 0.02) && s5.gren === 3, '손을 떼면 미리보기가 가리키던 지점(정면 8.67m)으로 던진다', thr ? `사수 (${thr.ox.toFixed(2)}, ${(thr.oz + 0.4).toFixed(2)}) → 목표 (${thr.x.toFixed(2)}, ${thr.z.toFixed(2)})` : '투척 없음');
    check(land && dist(land, thr) < 0.02, '수류탄이 그 지점에 착지한다', land ? `착지 (${land.x.toFixed(2)}, ${land.z.toFixed(2)})` : '착지 없음');
    check(fly.events.some((e) => e.type === 'explosion') && s5.preview.visible === false, '2초 뒤 폭발하고, 미리보기는 사라져 있다');
    check(s5.btnCount === '3' && s5.pipsOn === 3, '버튼 숫자와 개수 표시가 3으로 줄었다', `버튼 ${s5.btnCount}, 표시 ${s5.pipsOn}`);
    // 톡 누르기: 지금 조준 방향(위)으로 8m
    await g.run(40);
    // 터치로 쓰는 중에 브라우저가 끼워 보내는 가짜 마우스 "움직임"(화면 구석 좌표)에 조준이 돌아가면 안 된다.
    const aimBefore = await page.evaluate(() => window.__range.world.player.aim);
    await page.evaluate(() => {
      for (let i = 0; i < 2; i++) window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 0, clientY: 0, bubbles: true }));
    });
    await g.run(3);
    const ghost = await page.evaluate(() => ({ aim: window.__range.world.player.aim, mode: window.__range.input.mode }));
    check(near(ghost.aim, aimBefore, 1e-6) && ghost.mode === 'touch', '터치로 쓰는 중에는 가짜 마우스 신호가 와도 조준이 돌아가지 않는다',
      `조준 ${(aimBefore * 180 / Math.PI).toFixed(1)}도 → ${(ghost.aim * 180 / Math.PI).toFixed(1)}도, 조작 방식 ${ghost.mode}`);
    // (3-E부터 조준하지 않고 이동하면 이동하는 쪽을 바라본다. 앞에서 왼쪽 스틱으로 오른쪽으로 걸었으므로 지금은 오른쪽 벽을 보고 있다.
    //  그대로 던지면 8m 지점이 벽 너머라 벽 안쪽으로 당겨지므로, 왼쪽 스틱으로 앞으로 몇 걸음 걸어 앞을 보게 한 뒤 던진다.)
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x, y: g.L.y - 56, id: 1 }]);
    await g.run(8);
    await g.touch('touchEnd', []);
    await g.run(5);
    const s6 = await g.state();
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 3 }]);
    await g.touch('touchEnd', []);
    const tap = await g.runTrack(140, 'explosion');
    const thrTap = tap.events.find((e) => e.type === 'grenadeThrow');
    const s7 = await g.state();
    check(thrTap && near(s6.aim, -Math.PI / 2, 0.01) && dist(thrTap, { x: s6.px + Math.cos(s6.aim) * 8, z: s6.pz + Math.sin(s6.aim) * 8 }) < 0.05, '끌지 않고 톡 누르면 지금 바라보는 방향(앞)으로 8m 던진다',
      thrTap ? `사수 (${s6.px.toFixed(2)}, ${s6.pz.toFixed(2)}) 조준 ${(s6.aim * 180 / Math.PI).toFixed(0)}도 → 출발 (${thrTap.ox.toFixed(2)}, ${thrTap.oz.toFixed(2)}) 목표 (${thrTap.x.toFixed(2)}, ${thrTap.z.toFixed(2)}), 뒤 조준 ${(s7.aim * 180 / Math.PI).toFixed(0)}도` : '투척 없음');
    // 오른쪽 스틱(사격)과 겹치지 않는다: 수류탄 버튼을 눌러도 탄이 나가지 않는다
    check((await g.state()).ammo === s0.ammo, '수류탄 버튼을 누르는 동안 총은 나가지 않는다(오른쪽 스틱과 따로)');
    await g.run(60);
  });

  // ════ 폰 세로 화면 스크린샷(보고용, 2배 해상도) ════
  await block('폰 스크린샷', 'phone', 2, async (g) => {
    const { page } = g;
    await g.freeze();
    await g.shot('phone-s2-a-start.png');
    // 가스통 연쇄
    await g.place(-1.6, 0, 30);
    await g.run(40);
    await aimStick(g, 0, -1, 1);
    await g.run(15);
    await g.touch('touchEnd', []);
    await g.run(12);
    await g.shot('phone-s2-b-chain.png');
    await g.run(30);
    await g.shot('phone-s2-c-chain2.png');
    await g.run(160);
    await g.shot('phone-s2-d-craters.png');
    // 수류탄 조준 → 투척 → 폭발
    await g.place(3.0, 0, 30);
    await g.run(50);
    const btn = await page.evaluate(() => { const b = document.getElementById('btn-grenade').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    await g.touch('touchStart', [{ x: btn.x, y: btn.y, id: 3 }]);
    await g.touch('touchMove', [{ x: btn.x - 8, y: btn.y - 45, id: 3 }]);
    await g.run(4);
    await g.shot('phone-s2-e-aim.png');
    await g.touch('touchEnd', []);
    await g.run(28);
    await g.shot('phone-s2-f-flying.png');
    await g.run(95);
    await g.shot('phone-s2-g-boom.png');
    await g.run(150);
    await g.shot('phone-s2-h-after.png');
  });
}

module.exports = { runStage2 };
