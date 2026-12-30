// 3단계 3-D 완료 기준(design/plan-stage3.md D5)을 실제 브라우저에서 확인한다: 거리 파괴(차·방벽·건물 겉). 4단계부터는 점검용 작은 교차로(?map=crossing)에서 돈다.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "6단계" 칸(= 3-D)에 적힌다.
// 7번의 뒷부분(앞 단계 그대로 통과·콘솔 0건)은 check.cjs가 모아서 판정한다.

const STAGE = 6;
const NEON = '?start=practice&map=crossing'; // 4단계부터 점검용 작은 교차로에서 돈다(넓은 거리와 같은 규칙·같은 그림 코드)
const blast = (damage, radius, d) => (d >= radius ? 0 : Math.round(damage * (1 - d / radius)));

async function runStage3d({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const block = async (name, kind, scale, query, fn) => {
    let g = null;
    try {
      g = await openGame(browser, url, kind, scale, query);
      // 3-G: 재질 그림을 다 받아 바닥·건물을 다시 그린 뒤에 시작한다(도중에 바뀌면 화면 비교가 흔들린다)
      await g.page.waitForFunction(() => { const st = window.__range.stage; return !st.surfaces || st.surfaces.ready; }, null, { timeout: 60000 });
      await install(g.page);
      await fn(g);
      allLogs.push(...g.logs.map((l) => `(3-D ${name}) ${l}`));
      addReadback(g.readbackNotes.length);
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', STAGE);
      check(false, `${name} 구간`, String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    } finally {
      if (g) await g.ctx.close().catch(() => {});
    }
  };

  // 페이지 안 도우미(3-D용). 부를 때마다 지금 세계를 읽는다.
  const install = (page) => page.evaluate(async () => {
    const r = window.__range;
    const T = window.__t;
    const zm = await import('./js/sim/zombies.js');
    const ex = await import('./js/sim/explosions.js');
    const gm = await import('./js/sim/game.js');
    const shown = (id) => { const e = document.getElementById(id); return getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
    const inst = (mesh, i) => {
      const a = mesh.instanceMatrix.array, o = i * 16;
      const c = mesh.instanceColor ? mesh.instanceColor.array : null;
      return { x: a[o + 12], y: a[o + 13], z: a[o + 14], sy: Math.hypot(a[o + 4], a[o + 5], a[o + 6]), sx: Math.hypot(a[o], a[o + 1], a[o + 2]), color: c ? [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]] : null };
    };
    T.d = () => {
      const w = r.world, t = w.targets, tv = r.targetsView, im = r.impacts;
      const cars = t.blocks.filter((b) => b.kind === 'car');
      const dm = im.decalMesh.instanceMatrix.array;
      const decals = [];
      for (let i = 0; i < im.decalCount; i++) {
        const o = i * 16;
        const size = Math.hypot(dm[o], dm[o + 1], dm[o + 2]);
        if (size > 1e-6) decals.push({ x: dm[o + 12], y: dm[o + 13], z: dm[o + 14], size });
      }
      const lights = { shadow: 0, plain: 0 };
      r.scene.traverse((o) => { if (o.isLight && !o.isHemisphereLight) { if (o.castShadow) lights.shadow += 1; else lights.plain += 1; } });
      return {
        map: r.mapId, destructible: !!t.destruction,
        px: w.player.x, pz: w.player.z, aim: w.player.aim, hp: w.player.hp, ammo: w.weapon.ammo, mode: w.game.mode, alive: w.zombies.alive,
        time: w.time, shots: w.stats.shots, explosions: w.stats.explosions,
        cars: cars.map((c, i) => ({ hp: c.hp, burning: c.burning, wrecked: c.wrecked, active: c.solid.active, x: c.x, z: c.z, view: tv.carMesh ? inst(tv.carMesh, i) : null })),
        bars: t.barriers.map((b, i) => ({ hp: b.hp, alive: b.alive, active: b.solid.active, x: b.x, z: b.z, view: inst(tv.barrierMesh, i) })),
        crates: t.crates.map((c) => ({ hp: c.hp, alive: c.alive })), cans: t.canisters.map((c) => c.alive),
        buildings: t.blocks.filter((b) => b.kind === 'building').every((b) => b.solid.active), walls: t.walls.every((x) => x.solid.active),
        panes: tv.panes.map((p, i) => ({ x: p.x, y: p.y, z: p.z, lit: !p.broken, broken: p.broken, shown: tv.windowMesh ? inst(tv.windowMesh, i).color : null })),
        carRespawn: t.carRespawnLeft, barRespawn: t.barrierRespawnLeft,
        debris: im.debris.used, particles: im.particlesLive, cursor: im.particleCursor, flames: im.flamesLive, flameCount: im.flameMesh.count, decals,
        calls: r.renderer.info.render.calls, lights, menu: r.menuOpen, resultShown: shown('result'),
      };
    };
    T.spawnAt3d = (type, x, z) => { const q = zm.spawnZombie(r.world, type, x, z); q.nextAttackAt = 1e9; return q.index; };
    T.zombieHp = (i) => { const q = r.world.zombies.list[i]; return { hp: q.hp, x: q.x, z: q.z, dying: q.dying }; };
    T.holdWave3d = () => { const w = r.world; for (const q of w.zombies.list) { q.live = false; q.dying = false; } w.zombies.alive = 0; }; // 좀비를 모두 치운다
    T.car = (i) => r.world.targets.blocks.filter((b) => b.kind === 'car')[i];
    T.grenadeAt = (x, z) => ex.explode(r.world, x, 0.5, z, 'grenade'); // 준비용: 그 자리에서 수류탄 폭발(규칙 그대로)
    T.lose3d = () => gm.hurtPlayer(r.world, 9999, 0, 0);
    // n프레임을 빠르게 넘긴다(작게 그림). 사건 종류만 모아 돌려준다. until 사건이 나오면 멈춘다.
    T.fast = (n, until, godmode) => {
      const size = { w: window.innerWidth, h: window.innerHeight };
      r.renderer.setSize(96, 54, false);
      const events = [];
      const max = { calls: 0, particles: 0, flames: 0, debris: 0, decals: 0, widest: 0 };
      let stop = false;
      for (let f = 0; f < n && !stop; f++) {
        if (godmode) r.world.player.hp = r.config.player.maxHp;
        T.now += 1000 / 60 + 1e-7;
        r.frame(T.now);
        T.frames += 1;
        const ev = r.world.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          if (e.type === 'shot' || e.type === 'zombieAttack') continue;
          events.push({ f: T.frames, type: e.type, material: e.material, index: e.index });
          if (until && e.type === until) stop = true;
        }
        max.calls = Math.max(max.calls, r.renderer.info.render.calls);
        max.particles = Math.max(max.particles, r.impacts.particlesLive);
        max.flames = Math.max(max.flames, r.impacts.flamesLive);
        max.debris = Math.max(max.debris, r.impacts.debris.used);
        max.decals = Math.max(max.decals, r.impacts.decalCount);
        for (const q of r.world.zombies.list) if (q.live && !q.dying) max.widest = Math.max(max.widest, Math.abs(q.x));
      }
      r.renderer.setSize(size.w, size.h, false);
      r.renderer.getContext().finish();
      return { events, max };
    };
  });

  const shotsOf = (events) => events.filter((e) => e.type === 'shot');
  const count = (events, type) => events.filter((e) => e.type === type).length;

  // ════ PC: 거리 파괴 ════
  await block('PC', 'desktop', 1, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.d());
    const fast = async (n, until, godmode) => {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, u, gmode]) => window.__t.fast(n, u, gmode), [n, until || '', !!godmode]);
    };
    // 사수를 (x,z)에 놓고 (ax,az) 쪽을 조준한다(3-C 점검과 같은 방식: 5m 앞을 가리키고, 화면 밖이면 안쪽으로 당긴다).
    const stand = async (x, z, ax, az) => {
      const len = Math.hypot(ax, az);
      await g.place(x, z);
      await g.run(50);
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
    const fresh = async () => { // 실제 "메인 → 연습" 경로로 처음 상태를 만든다
      await page.evaluate(() => { window.__range.openMenu(); window.__range.startGame('practice', window.__range.mapId); }); // 4단계부터 맵을 안 주면 사격장으로 간다
      await g.run(2);
    };
    const refill = () => page.evaluate(() => { const w = window.__range.world.weapon; w.ammo = w.cfg.magazine; });
    // 정확히 n발을 쏜다(기관단총: 6프레임에 1발)
    const fire = async (n) => {
      await refill();
      await g.run(6); // 앞의 사격에서 남은 발사 간격(6프레임)이 지나가게 한다
      await page.mouse.down();
      const out = await g.run((n - 1) * 6 + 1);
      await page.mouse.up();
      await g.run(2);
      return out;
    };
    await g.freeze();
    await page.click('.toggle[data-key=shake]'); // 흔들림을 꺼서 쏘는 동안 조준이 밀리지 않게 한다

    // ── 1. 차: 닳고, 연기 나고, 불붙는다 ──
    C(1, '차를 쏘면 내구도가 줄고 불꽃·쇳조각이 튄다. 절반 아래에서 연기가 나고, 1/4 아래에서 불이 붙어 스스로 타들어 간다');
    await stand(0, -9, -1, 0);
    let s = await S();
    const car0 = s.cars[0];
    check(s.destructible && car0.hp === 200 && !car0.burning && near(car0.view.sy, 1, 1e-6), '(준비) 위쪽 차 옆 2m에 서서 차를 본다. 새 차의 내구도는 200', `내구도 ${car0.hp}, 조준 ${(s.aim * 180 / Math.PI).toFixed(1)}도`);
    let out = await fire(5);
    s = await S();
    const hits = out.events.filter((e) => e.type === 'carHit');
    check(hits.length === 5 && hits.every((e) => e.damage === 10) && s.cars[0].hp === 150, '5발을 맞히면 내구도가 200 → 150으로 준다(한 발에 10)', `맞은 횟수 ${hits.length}, 내구도 ${s.cars[0].hp}`);
    check(shotsOf(out.events).every((e) => e.hit && e.material === 'metal') && s.debris > 0, '쇠 재질로 맞아 불꽃이 튀고, 쇳조각이 바닥에 떨어진다', `바닥 조각 ${s.debris}개`);
    check(s.cars[0].view.sy < 0.99 && s.cars[0].view.color[0] < car0.view.color[0], '차가 찌그러지고 어두워진다', `높이 ${(s.cars[0].view.sy * 100).toFixed(0)}%, 색 ${car0.view.color[0].toFixed(2)} → ${s.cars[0].view.color[0].toFixed(2)}`);
    const quiet = await S();
    await g.run(60);
    const noSmoke = await S();
    check(noSmoke.cursor === quiet.cursor && noSmoke.flames === 0, '내구도가 절반(100)보다 많을 때는 연기가 나지 않는다', `1초 동안 새 입자 ${(noSmoke.cursor - quiet.cursor + 600) % 600}개`);
    out = await fire(6); // 150 → 90
    await g.run(30);
    const c1 = await S();
    await g.run(60);
    const c2 = await S();
    const smoke = (c2.cursor - c1.cursor + 600) % 600;
    check(c2.cars[0].hp === 90 && !c2.cars[0].burning && smoke >= 5 && c2.flames === 0, '절반 아래(90)에서는 불은 없고 연기가 난다', `내구도 ${c2.cars[0].hp}, 1초 동안 연기 입자 ${smoke}개`);
    await g.shot('pc-s3d-a-car-smoke.png');
    out = await fire(4); // 90 → 50: 불붙음
    s = await S();
    check(count(out.events, 'carIgnite') === 1 && s.cars[0].burning && s.cars[0].hp <= 50, '1/4(50) 아래로 내려가면 불이 붙는다', `내구도 ${s.cars[0].hp.toFixed(1)}`);
    const b1 = await S();
    await g.run(60);
    const b2 = await S();
    check(near(b1.cars[0].hp - b2.cars[0].hp, 12, 0.3) && b2.flames > 0 && b2.flameCount > 0, '불이 붙으면 쏘지 않아도 초당 12씩 닳고, 불꽃이 인다', `1초에 ${(b1.cars[0].hp - b2.cars[0].hp).toFixed(1)} 닳음, 불꽃 ${b2.flames}개`);
    await g.shot('pc-s3d-b-car-fire.png');

    // ── 2·3. 폭발과 잔해 ──
    C(2, '차 내구도가 0이 되면 폭발한다(반경 4.5m·중심 피해 160): 주변 좀비·상자·가스통·방벽·다른 차가 피해를 받고, 웨이브 중에는 사수도 다친다');
    out = await g.run(260); // 스스로 타서 폭발할 때까지(남은 내구도 38 / 12 ≈ 3.2초)
    const boom = out.events.find((e) => e.type === 'explosion' && e.material === 'car');
    s = await S();
    check(boom && boom.radius === 4.5 && boom.damage === 160 && near(boom.x, car0.x, 1e-6) && near(boom.z, car0.z, 1e-6), '불붙은 차는 스스로 타다가 폭발한다(반경 4.5m, 중심 피해 160, 차 자리에서)', boom ? `반경 ${boom.radius}m, 피해 ${boom.damage}` : '폭발 없음');
    const chain = out.events.filter((e) => e.type === 'explosion');
    check(chain.length === 3 && chain[1].material === 'canister' && chain[1].f - chain[0].f === 9 && s.cans[0] === false && s.cans[1] === false,
      '반경 안(4.4m)의 가스통이 0.15초 뒤 연쇄로 터진다', `폭발 ${chain.map((e) => e.material).join(' → ')}`);
    check(s.hp === 100, '연습 중에는 사수가 다치지 않는다', `체력 ${s.hp}`);
    await g.run(2);
    await g.shot('pc-s3d-c-car-boom.png');

    C(3, '폭발한 차는 검게 탄 잔해로 남아 계속 길과 총알을 막는다');
    await g.run(60);
    s = await S();
    const wreck = s.cars[0];
    check(wreck.wrecked && wreck.active && wreck.hp === 0 && !wreck.burning, '폭발한 차는 잔해로 남는다(사라지지 않는다)', `잔해 ${wreck.wrecked}, 막힘 ${wreck.active}`);
    check(wreck.view.sy < 0.7 && Math.max(...wreck.view.color) < 0.03, '잔해는 주저앉고 검게 탄 모습이다', `높이 ${(wreck.view.sy * 100).toFixed(0)}%, 색 ${wreck.view.color.map((v) => v.toFixed(3)).join(',')}`);
    await stand(0, -9, -1, 0);
    out = await fire(5);
    check(shotsOf(out.events).every((e) => e.hit && e.material === 'metal' && near(e.x, -2.0, 0.01)) && count(out.events, 'carHit') === 0 && count(out.events, 'explosion') === 0,
      '잔해는 총알을 막고, 더 부서지지 않는다', `5발 모두 x = ${shotsOf(out.events)[0].x.toFixed(2)}에서 멈춤`);
    await page.keyboard.down('KeyA');
    await g.run(120);
    await page.keyboard.up('KeyA');
    s = await S();
    check(near(s.px, -2.0 + 0.35, 0.01), '잔해를 뚫고 지나갈 수 없다', `x = ${s.px.toFixed(2)}`);
    await g.shot('pc-s3d-d-wreck.png');

    // 폭발 피해: 웨이브 중의 사수와 좀비
    C(2, '차 내구도가 0이 되면 폭발한다(반경 4.5m·중심 피해 160): 주변 좀비·상자·가스통·방벽·다른 차가 피해를 받고, 웨이브 중에는 사수도 다친다');
    await fresh();
    await page.evaluate(() => window.__range.input.requestMission()); // 임무 상태로(사수가 다칠 수 있게). 점검용 교차로에는 배치된 좀비가 없다
    await g.run(2);
    await g.place(0, -9);
    const zi = await page.evaluate(() => { const T = window.__t; T.holdWave3d(); const a = T.spawnAt3d('brute', -2.9, -5.5); const b = T.spawnAt3d('walker', 3.0, -9); T.car(0).explodeAt = 0; return [a, b]; });
    out = await g.run(1);
    const zs = await page.evaluate(([a, b]) => [window.__t.zombieHp(a), window.__t.zombieHp(b)], zi);
    s = await S();
    const wantPlayer = Math.round(blast(160, 4.5, 2.9) * 0.5);
    check(zs[0].hp === 250 - blast(160, 4.5, 3.5) && zs[1].hp === 60, '좀비: 3.5m 떨어진 좀비는 거리만큼 다치고(36), 반경 밖(5.9m) 좀비는 다치지 않는다', `덩치 250 → ${zs[0].hp}, 걷는 좀비 ${zs[1].hp}`);
    check(s.hp === 100 - wantPlayer, `웨이브 중에는 2.9m 옆의 사수도 다친다(받는 피해의 절반 = ${wantPlayer})`, `체력 100 → ${s.hp}`);
    // 수류탄이 차와 방벽을 깎는다
    await fresh();
    await page.evaluate(() => { window.__t.grenadeAt(8.0, 0.5); window.__t.grenadeAt(0, -4.5); });
    s = await S();
    const dCar = Math.hypot(8.0 - s.cars[1].x, 0.5 - s.cars[1].z);
    check(s.cars[1].hp === 200 - blast(120, 3.5, dCar) && s.bars[0].hp === 150 - blast(120, 3.5, 1.5), '수류탄 폭발도 차와 방벽을 깎는다(거리에 따라)', `차 200 → ${s.cars[1].hp}, 방벽 150 → ${s.bars[0].hp}`);

    // ── 4. 방벽 ──
    C(4, '방벽은 내구도 150이 다하면 부서져 사라지고, 그 자리를 지나가고 쏠 수 있다(좀비도 그 길로 온다)');
    await fresh();
    await stand(0, 0, 0, -1);
    out = await fire(14);
    s = await S();
    const barBefore = s.bars[0];
    check(count(out.events, 'barrierHit') === 14 && barBefore.hp === 10 && barBefore.alive && barBefore.view.color[0] < 0.5 && s.debris >= 14,
      '14발을 맞히면 내구도가 10 남고, 어두워지며 주황 조각이 떨어진다', `내구도 ${barBefore.hp}, 밝기 ${barBefore.view.color[0].toFixed(2)}, 조각 ${s.debris}개`);
    const onBar = s.decals.filter((d) => Math.abs(d.x) < 0.9 && Math.abs(d.z + 2.75) < 0.05).length;
    await g.shot('pc-s3d-e-barrier-hit.png');
    out = await fire(1);
    s = await S();
    const offBar = s.decals.filter((d) => Math.abs(d.x) < 0.9 && Math.abs(d.z + 2.75) < 0.05).length;
    check(count(out.events, 'barrierBreak') === 1 && !s.bars[0].alive && !s.bars[0].active && s.bars[0].view.sy < 0.01, '15발째에 부서져 사라진다', `남은 방벽 ${s.bars.filter((b) => b.alive).length}개`);
    check(onBar >= 10 && offBar === 0, '방벽에 붙어 있던 탄흔도 함께 사라진다(허공에 뜬 자국이 남지 않는다)', `탄흔 ${onBar}개 → ${offBar}개`);
    await g.run(8);
    await g.shot('pc-s3d-f-barrier-break.png');
    out = await fire(5);
    check(shotsOf(out.events).every((e) => e.z < -3.5), '이제 총알이 그 자리를 지나간다', `가장 가까운 명중점 z = ${Math.max(...shotsOf(out.events).map((e) => e.z)).toFixed(2)}`);
    await page.keyboard.down('KeyW');
    await g.run(90);
    await page.keyboard.up('KeyW');
    s = await S();
    check(s.pz < -4, '사수도 그 자리를 지나간다', `z = ${s.pz.toFixed(2)}`);
    // 좀비: 부서진 쪽(위)은 곧장, 멀쩡한 쪽(아래)은 돌아서 온다
    await g.place(0, 0);
    await page.evaluate(() => window.__range.input.requestMission()); // 임무 상태로(사수가 다칠 수 있게). 점검용 교차로에는 배치된 좀비가 없다
    await g.run(2);
    await page.evaluate(() => { window.__t.holdWave3d(); window.__t.spawnAt3d('walker', 0, -8); });
    const straight = await fast(360, '', true);
    await page.evaluate(() => { window.__t.holdWave3d(); window.__t.spawnAt3d('walker', 0, 8); });
    const around = await fast(360, '', true);
    check(straight.max.widest < 0.1 && around.max.widest > 0.8, '좀비: 방벽이 부서진 쪽은 곧장 오고, 방벽이 서 있는 쪽은 돌아서 온다', `옆으로 벗어난 거리 — 부서진 쪽 ${straight.max.widest.toFixed(2)}m, 서 있는 쪽 ${around.max.widest.toFixed(2)}m`);

    // ── 5. 건물·끝 벽·창문 ──
    C(5, '건물·끝 벽은 맞은 자리에서 조각이 떨어지고 깨진 자국이 남지만 그대로 서서 길을 막는다. 창문은 맞으면 깨져 어두워진다');
    await fresh();
    s = await S();
    // 창문 가운데 가로 거리에서 쏘기 좋은 것(왼쪽 위 건물, 차·가스통에서 떨어진 곳)을 고른다
    const pane = s.panes.find((p) => p.lit && p.x > -14 && p.x < -9) || s.panes.find((p) => p.lit);
    await stand(pane.x, -1.0, 0, -1);
    const before = await S();
    out = await fire(12);
    s = await S();
    const wallShots = shotsOf(out.events);
    const bigMarks = s.decals.filter((d) => near(d.z, -6, 0.05) && Math.abs(d.x - pane.x) < 1.2); // 3-F: 건물 앞면은 z = -6(보도 2m)
    check(wallShots.every((e) => e.hit && e.material === 'concrete' && near(e.z, -6, 0.01)) && s.debris - before.debris >= 12, '건물 벽: 맞은 자리에서 콘크리트 조각이 떨어져 바닥에 남는다', `12발에 조각 ${s.debris - before.debris}개`);
    check(bigMarks.length >= 10 && bigMarks.every((d) => d.size > 0.25), '건물 벽: 깨진 자국이 보통 탄흔(0.13~0.21m)보다 크게 남는다', `자국 ${bigMarks.length}개, 크기 ${Math.min(...bigMarks.map((d) => d.size)).toFixed(2)}~${Math.max(...bigMarks.map((d) => d.size)).toFixed(2)}m`);
    const hitPane = s.panes.find((p) => p.x === pane.x && p.z === pane.z);
    check(hitPane.broken && Math.max(...hitPane.shown) < 0.03 && s.panes.filter((p) => p.broken).length === 1, '창문: 맞으면 깨져 어두워진다(다른 창문은 그대로)', `깨진 창문 ${s.panes.filter((p) => p.broken).length}개, 색 ${hitPane.shown.map((v) => v.toFixed(3)).join(',')}`);
    await g.shot('pc-s3d-g-wall.png');
    await page.keyboard.down('KeyW');
    await g.run(150);
    await page.keyboard.up('KeyW');
    s = await S();
    check(s.buildings && s.walls && near(s.pz, -6 + 0.35, 0.01), '건물은 그대로 서서 길을 막는다', `z = ${s.pz.toFixed(2)} (건물 앞면 -6 + 몸 반지름 0.35)`);
    // 끝 벽(위쪽 거리 끝)
    await stand(-0.9, -12.5, 0, -1);
    const e0 = await S();
    out = await fire(8);
    s = await S();
    const endMarks = s.decals.filter((d) => near(d.z, -15, 0.05));
    check(shotsOf(out.events).every((e) => e.hit && e.material === 'concrete' && near(e.z, -15, 0.01)) && s.debris - e0.debris >= 8 && endMarks.length >= 6 && endMarks.every((d) => d.size > 0.25),
      '끝 벽도 같은 방식으로 조각이 떨어지고 깨진 자국이 남는다', `8발에 조각 ${s.debris - e0.debris}개, 자국 ${endMarks.length}개`);

    // ── 6. 다시 채워지기 ──
    C(6, '차 3대(방벽 4개)가 모두 부서지면 정해진 시간 뒤 새것으로 돌아오고, "다시 하기"·"메인"에서도 처음 상태가 된다');
    await fresh();
    await g.place(12, 0.6);
    await page.evaluate(() => { window.__t.car(0).explodeAt = 0; window.__t.car(2).explodeAt = 0; });
    await g.run(3);
    s = await S();
    check(s.cars.filter((c) => c.wrecked).length === 2 && s.carRespawn === -1, '2대만 부서졌을 때는 돌아오지 않고 잔해로 남는다', `잔해 ${s.cars.filter((c) => c.wrecked).length}대`);
    await g.place(-12, 0.6);
    await page.evaluate(() => { window.__t.car(1).explodeAt = 0; });
    await g.run(1);
    const t0 = (await S()).time;
    const back = await fast(1000, 'carsRespawn', true);
    s = await S();
    check(count(back.events, 'carsRespawn') === 1 && near(s.time - t0, 15, 0.05) && s.cars.every((c) => !c.wrecked && c.hp === 200 && c.active), '3대가 모두 잔해가 되면 15초 뒤 새 차로 돌아온다', `${(s.time - t0).toFixed(2)}초 뒤`);
    await g.run(2);
    s = await S();
    check(s.cars.every((c) => near(c.view.sy, 1, 1e-6) && Math.max(...c.view.color) > 0.15), '돌아온 차는 모양과 색도 새 차다', s.cars.map((c) => `${(c.view.sy * 100).toFixed(0)}%`).join(', '));
    // 방벽 4개: 내구도를 1로 낮춰 두고 가운데에서 수류탄 폭발
    await g.place(-12, 0.6);
    await page.evaluate(() => { for (const b of window.__range.world.targets.barriers) b.hp = 1; window.__t.grenadeAt(0, 0); });
    const t1 = (await S()).time;
    s = await S();
    check(s.bars.every((b) => !b.alive) && near(s.barRespawn, 10, 1e-6), '(준비) 방벽 4개가 모두 부서졌다', `남은 방벽 ${s.bars.filter((b) => b.alive).length}개`);
    const back2 = await fast(700, 'barriersRespawn', true);
    await g.run(30);
    s = await S();
    check(count(back2.events, 'barriersRespawn') === 1 && near(s.time - t1 - 0.5, 10, 0.05) && s.bars.every((b) => b.alive && b.hp === 150 && b.active && b.view.sy > 0.99), '방벽 4개가 모두 부서지면 10초 뒤 새 방벽으로 돌아온다', `${(s.time - t1 - 0.5).toFixed(2)}초 뒤`);
    // "메인": 차를 부수고, 방벽을 부수고, 창문을 깨고 → 메인 → 연습
    await page.evaluate(() => { const T = window.__t; T.car(0).explodeAt = 0; const b = window.__range.world.targets.barriers[1]; b.hp = 1; T.grenadeAt(0, 4.5); });
    await stand(pane.x, -1.0, 0, -1);
    await fire(10);
    s = await S();
    check(s.cars[0].wrecked && !s.bars[1].alive && s.panes.some((p) => p.broken), '(준비) 차 1대를 잔해로, 방벽 1개를 부수고, 창문을 깼다');
    await page.click('#btn-menu');
    await g.run(3);
    // 시작 화면의 "연습" 단추는 4단계부터 사격장으로 간다. 점검용 교차로로 다시 들어간다(같은 startGame 경로).
    await page.evaluate(() => window.__range.startGame('practice', 'crossing'));
    await g.run(10);
    s = await S();
    check(s.cars.every((c) => !c.wrecked && !c.burning && c.hp === 200) && s.bars.every((b) => b.alive && b.hp === 150) && s.panes.every((p) => !p.broken) && s.flames === 0 && s.debris === 0 && s.decals.length === 0,
      '"메인"으로 갔다가 다시 들어가면 차·방벽·창문이 처음 상태다(바닥 조각·자국도 없다)', `잔해 ${s.cars.filter((c) => c.wrecked).length}, 깨진 창문 ${s.panes.filter((p) => p.broken).length}, 조각 ${s.debris}`);
    const litAgain = s.panes.find((p) => p.x === pane.x && p.z === pane.z);
    check(Math.max(...litAgain.shown) > 0.1, '깨졌던 창문이 다시 유리로 돌아와 있다', `색 ${litAgain.shown.map((v) => v.toFixed(2)).join(',')}`);
    // "다시 하기": 웨이브에서 차를 태우다 쓰러진 뒤
    await page.evaluate(() => window.__range.input.requestMission()); // 임무 상태로(사수가 다칠 수 있게). 점검용 교차로에는 배치된 좀비가 없다
    await g.run(2);
    await page.evaluate(() => { const T = window.__t; T.holdWave3d(); const c = T.car(1); c.hp = 30; c.burning = true; T.lose3d(); });
    await g.run(5);
    s = await S();
    check(s.mode === 'lost' && s.resultShown, '(준비) 불붙은 차를 둔 채 쓰러졌다', `상태 ${s.mode}`);
    await page.click('#btn-restart');
    await g.run(10);
    s = await S();
    check(s.mode === 'practice' && s.cars.every((c) => !c.wrecked && !c.burning && c.hp === 200) && s.bars.every((b) => b.alive), '"다시 하기"를 누르면 차·방벽이 처음 상태가 된다', `상태 ${s.mode}, 차 내구도 ${s.cars.map((c) => c.hp).join('/')}`);

    // ── 성능: 좀비 40마리 + 차 3대 폭발 + 가스통 연쇄 + 연사 ──
    await page.evaluate(() => window.__range.input.requestMission()); // 임무 상태로(사수가 다칠 수 있게). 점검용 교차로에는 배치된 좀비가 없다
    await g.run(2);
    await page.evaluate(() => window.__t.holdWave3d());
    await page.evaluate(() => {
      // 좀비 40마리를 길의 네 끝에 직접 세운다(바로 쫓아온다).
      const T = window.__t;
      const ends = [[0, -13.5, 1, 0], [0, 13.5, 1, 0], [-13.5, 0, 0, 1], [13.5, 0, 0, 1]];
      for (let i = 0; i < 40; i++) {
        const [ex, ez, ax, az] = ends[i % 4], k = Math.floor(i / 4);
        const off = ((k % 5) - 2) * 0.9, back = Math.floor(k / 5) * 0.9 * (ex + ez < 0 ? 1 : -1);
        T.spawnAt3d(i % 5 === 0 ? 'brute' : i % 2 ? 'runner' : 'walker', ex + ax * off + (az ? back : 0), ez + az * off + (ax ? back : 0));
      }
    });
    await fast(1500, '', true);
    await page.evaluate(() => { const T = window.__t; for (let i = 0; i < 3; i++) { const c = T.car(i); c.hp = 45; c.burning = true; } });
    await stand(0, 0, 0, -1);
    await refill();
    await page.mouse.down();
    const burn = await page.evaluate(() => { const o = window.__t.fast(120, '', true); return o.max; });
    await page.evaluate(() => { const T = window.__t; const w = window.__range.world; for (let i = 0; i < 3; i++) T.car(i).explodeAt = w.time + 0.1 * i; for (const c of w.targets.canisters) c.explodeAt = w.time + 0.2; w.weapon.ammo = 30; });
    out = await g.run(60);
    await page.mouse.up();
    s = await S();
    await g.shot('pc-s3d-perf-worst.png');
    const boomMax = await page.evaluate(() => window.__t.fast(1, '', true).max);
    perf.stage3dRows = [
      ['그리기 호출(거리: 좀비 40마리 + 차 3대 불·폭발 + 가스통 6개 연쇄 + 연사)', `${Math.max(burn.calls, s.calls, boomMax.calls)}`, '150 이하', Math.max(burn.calls, s.calls, boomMax.calls) <= 150],
      ['차 불꽃(3대가 함께 탈 때, 동시 최대)', `${burn.flames}`, '60', burn.flames <= 60],
      ['입자 · 물리 파편 · 탄흔(같은 장면)', `${Math.max(burn.particles, s.particles)} · ${Math.max(burn.debris, s.debris)} · ${Math.max(burn.decals, s.decals.length)}`, '600 · 200 · 150', Math.max(burn.particles, s.particles) <= 600 && Math.max(burn.debris, s.debris) <= 200 && Math.max(burn.decals, s.decals.length) <= 150],
      ['조명(파괴 효과를 넣은 뒤)', `그림자 ${s.lights.shadow}개, 그림자 없음 ${s.lights.plain}개`, '1개, 6개 이하', s.lights.shadow === 1 && s.lights.plain <= 6],
    ];
  });

  // ════ PC: 사격장은 그대로 ════
  await block('사격장', 'desktop', 1, '?start=practice', async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.d());
    await g.freeze();
    await page.click('.toggle[data-key=shake]');
    C(7, '사격장은 그대로다(방벽·벽 파괴 안 됨). 1·2단계와 3-A·3-B·거리(3-F) 완료 기준이 그대로 통과하고, 콘솔 오류 0건');
    await g.place(3.2, 0);
    let p = await g.project(3.2, 0.8, -5);
    await page.mouse.move(p.x, p.y);
    await g.run(50);
    p = await g.project(3.2, 0.8, -5);
    await page.mouse.move(p.x, p.y);
    await g.run(20);
    let s = await S();
    const d0 = s.debris;
    await page.mouse.down();
    const out = await g.run(175); // 30발 = 방벽 내구도 150의 두 배
    await page.mouse.up();
    s = await S();
    const marks = s.decals.filter((d) => near(d.z, -4.75, 0.05));
    check(!s.destructible && count(out.events, 'barrierHit') === 0 && count(out.events, 'barrierBreak') === 0 && s.bars.every((b) => b.alive && b.active && b.view.sy > 0.99),
      '사격장: 방벽은 30발을 맞아도 부서지지 않는다', `발사 ${shotsOf(out.events).length}발, 방벽 ${s.bars.filter((b) => b.alive).length}/3`);
    check(marks.length >= 25 && marks.every((d) => d.size < 0.22) && s.debris === d0, '사격장: 방벽에는 지금까지처럼 보통 크기의 탄흔만 남는다(조각 없음)', `탄흔 ${marks.length}개, 크기 최대 ${Math.max(...marks.map((d) => d.size)).toFixed(2)}m`);
    // 옆 벽(콘크리트): 보통 탄흔, 조각 없음
    await g.place(4.6, 2);
    p = await g.project(8, 0.8, 2);
    await page.mouse.move(p.x, p.y);
    await g.run(50);
    p = await g.project(8, 0.8, 2);
    await page.mouse.move(p.x, p.y);
    await g.run(20);
    await page.evaluate(() => { window.__range.world.weapon.ammo = 30; });
    await page.mouse.down();
    await g.run(60);
    await page.mouse.up();
    s = await S();
    const wallMarks = s.decals.filter((d) => near(d.x, 5.5, 0.05));
    check(wallMarks.length >= 8 && wallMarks.every((d) => d.size < 0.22) && s.debris === d0 && s.walls, '사격장: 벽도 지금까지처럼 보통 탄흔만 남고 파이지 않는다', `탄흔 ${wallMarks.length}개, 크기 최대 ${Math.max(...wallMarks.map((d) => d.size)).toFixed(2)}m, 조각 ${s.debris - d0}개`);
  });

  // ════ 폰: 터치로 차를 부순다(보고용 화면 포함) ════
  await block('폰', 'phone', 2, NEON, async (g) => {
    const { page } = g;
    const S = () => page.evaluate(() => window.__t.d());
    await g.freeze();
    await g.run(10);
    C(1, '차를 쏘면 내구도가 줄고 불꽃·쇳조각이 튄다. 절반 아래에서 연기가 나고, 1/4 아래에서 불이 붙어 스스로 타들어 간다');
    await g.place(0, -8.2);
    await aimStick(g, -1, 0, 0.5);
    await g.run(60);
    await aimStick(g, -1, 0, 1);
    let out = await g.run(60);
    let s = await S();
    check(out.events.filter((e) => e.type === 'carHit').length >= 8 && s.cars[0].hp < 200, '폰: "발사" 단추로 차를 쏘면 내구도가 준다', `맞은 횟수 ${out.events.filter((e) => e.type === 'carHit').length}, 내구도 ${s.cars[0].hp}`);
    await page.evaluate(() => { window.__range.world.weapon.ammo = 30; });
    out = await g.run(50);
    await g.touch('touchEnd', []);
    s = await S();
    check(s.cars[0].burning, '폰: 계속 쏘면 불이 붙는다', `내구도 ${s.cars[0].hp.toFixed(0)}`);
    await g.run(10);
    await g.shot('phone-s3d-a-car-fire.png');
    C(2, '차 내구도가 0이 되면 폭발한다(반경 4.5m·중심 피해 160): 주변 좀비·상자·가스통·방벽·다른 차가 피해를 받고, 웨이브 중에는 사수도 다친다');
    await page.evaluate(() => { window.__t.car(0).hp = 30; }); // 폭발까지 2.5초 남게 맞춘다(물러나서 지켜볼 시간)
    await g.place(1.5, -4.6);
    await aimStick(g, -0.6, -1, 0.5);
    const fly = await g.runTrack(400, 'explosion');
    await g.run(3);
    await g.shot('phone-s3d-b-car-boom.png');
    s = await S();
    check(fly.events.some((e) => e.type === 'explosion' && e.material === 'car') && s.cars[0].wrecked, '폰: 불붙은 차가 폭발해 잔해가 된다', `잔해 ${s.cars[0].wrecked}`);
    await g.run(120);
    await g.shot('phone-s3d-c-wreck.png');
    await g.touch('touchEnd', []);
    C(4, '방벽은 내구도 150이 다하면 부서져 사라지고, 그 자리를 지나가고 쏠 수 있다(좀비도 그 길로 온다)');
    await g.place(0, 0);
    await page.evaluate(() => { window.__range.world.weapon.ammo = 30; });
    await aimStick(g, 0, -1, 1);
    out = await g.run(100);
    s = await S();
    await g.run(6);
    await g.shot('phone-s3d-d-barrier-break.png');
    await g.touch('touchEnd', []);
    check(out.events.some((e) => e.type === 'barrierBreak') && !s.bars[0].alive, '폰: 정면 방벽을 계속 쏘면 부서진다', `남은 방벽 ${s.bars.filter((b) => b.alive).length}개`);
  });
}

module.exports = { runStage3d };
