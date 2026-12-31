// 발사 점검(4단계 15번): 폰 주소에 올리기 전에 돌리는 빠른 확인(5~10분).
// 기본 설정 그대로(주인공 모델·화면 필터 켬) 폰 터치로 무기 5종과 조준경 사격을 쏴 보고,
// 총구 화염·궤적·탄흔·명중·부위별 피해·콘솔 오류를 본다. 다른 점검은 주인공 모델을 끄고 돌아서 이런 오류를 놓친다.
//   node tools/check-fire.cjs            (Playwright 필요)
//   FIRE_SHOTS=폴더 를 주면 장면 그림을 그 폴더에 남긴다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const SHOTS = process.env.FIRE_SHOTS || '';

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

(async () => {
  const { server, url } = await serve();
  const browser = await chromium.launch({ args: GL_ARGS });
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver/.test(m.text())) logs.push(m.text().slice(0, 240)); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`); });

  const results = [];
  const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `fire-${name}.png`) }); };

  const open = async (query) => {
    // 8단계 증원은 끈 채로 본다(check-stage8.cjs가 따로 확인한다).
    await page.goto(url + 'index.html' + query + (query ? '&' : '?') + 'reinforce=0', { timeout: 120000 });
    await page.waitForFunction(() => window.__range && window.__range.shooter.ready && window.__range.shooter.real.sniper, null, { timeout: 120000 });
    await page.evaluate(() => { window.__now = 0; });
  };
  // 화면 갱신을 직접 돌린다(서버에 그래픽 장치가 없어 느리므로 시간을 고정 간격으로 흘린다). fn = 돌리기 전에 실행할 코드.
  const step = async (n, fn = '') => {
    await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
    return page.evaluate(([count, code]) => {
      const r = window.__range;
      if (!window.__now) { r.renderer.setAnimationLoop(null); window.__now = performance.now() + 50; }
      if (code) (0, eval)(`(function (r) { ${code} })`)(r);
      let tracers = 0, flash = 0;
      for (let i = 0; i < count; i++) {
        window.__now += 1000 / 60;
        r.frame(window.__now);
        tracers = Math.max(tracers, r.effects.tracersLive);
        if (r.effects.flashVisible) flash += 1;
      }
      const w = r.world;
      const t = window.__target != null ? w.zombies.list[window.__target] : null;
      return {
        weapon: w.weapon.id, ammo: w.weapon.ammo, shots: w.stats.shots, hits: w.stats.hits, tracers, flash,
        decals: r.impacts.decalCount, particles: r.impacts.particlesUsed + r.impacts.particleCursor, alive: w.zombies.alive, scoped: w.player.scoped, hp: w.player.hp,
        target: t ? { hp: t.hp, dying: t.dying, limp: t.limp, arms: (t.armL ? 1 : 0) + (t.armR ? 1 : 0), zone: t.zone } : null,
        texts: Array.from(document.querySelectorAll('#dmg-layer .dmg')).filter((el) => el.style.display !== 'none').map((el) => el.textContent),
        mark: document.getElementById('scope').className,
      };
    }, [n, fn]);
  };
  const tap = async (sel) => { await page.evaluate(() => window.__range.renderer.getContext().finish()); await page.tap(sel, { timeout: 60000 }); };

  // ── 1. 사격장: 무기 5종을 발사 단추로 한 번씩 ──
  await open('?start=practice');
  await step(10);
  const order = await page.evaluate(() => window.__range.baseConfig.weapons.order);
  for (let i = 0; i < order.length; i++) {
    const before = await step(50);
    // 그림은 무기를 바꾼 뒤에 받아 오므로 다 받을 때까지 잠깐 기다린다(못 받으면 아래 확인에서 실패로 남는다).
    await page.waitForFunction(() => ['btn-weapon-img', 'weapon-img'].every((id) => document.getElementById(id).complete), null, { timeout: 20000 }).catch(() => {});
    const icon = await page.evaluate(() => ['btn-weapon-img', 'weapon-img'].map((id) => { const el = document.getElementById(id); return el.naturalWidth > 0 && getComputedStyle(el).display !== 'none'; }));
    await tap('#btn-fire');
    const after = await step(30);
    const name = await page.evaluate(() => window.__range.world.weapon.cfg.name);
    ok(`${name}: 발사 단추를 누르면 나가고 화염·궤적이 보인다`, after.weapon === order[i] && after.shots > before.shots && after.flash > 0 && after.tracers > 0,
      `탄 +${after.shots - before.shots}, 화염 ${after.flash}프레임, 궤적 ${after.tracers}`);
    ok(`${name}: 무기 단추와 탄수 옆에 그림이 보인다`, icon[0] && icon[1]);
    if (i === 0) await shot('practice');
    await tap('#btn-weapon');
  }

  // ── 2. 잠입 임무: 소음 권총으로 벽 → 탄흔 ──
  await open('?start=mission');
  let a = await step(10);
  // 좀비 실사 모델(16번): 다 불러왔고, 36마리가 모델로 그려지고, 걸으면 자세가 바뀌며, 그리기 호출이 상한 안이다.
  await page.waitForFunction(() => { const m = window.__range.zombiesView.model; return m.failed || (m.ready && (m.run.ready || m.run.failed)); }, null, { timeout: 120000 }).catch(() => {});
  const zm = async () => page.evaluate(() => { const r = window.__range; return { ...r.zombiesView.model, drawn: r.zombiesView.drawn, alive: r.world.zombies.alive, old: r.zombiesView.meshes.walker.count, calls: r.renderer.info.render.calls }; });
  await step(4);
  const z0 = await zm();
  const posesNow = () => page.evaluate(() => window.__range.world.zombies.list.map((q, i) => (q.live ? window.__range.zombiesView.poseOf(i) : -1)));
  const p0 = await posesNow();
  await step(120);
  const p1 = await posesNow();
  const changed = p0.filter((v, i) => v >= 0 && v !== p1[i]).length;
  const z1 = await zm();
  ok('좀비가 실사 모델로 그려진다(36마리, 도형 좀비는 안 보임)', z1.ready && z1.drawn === z1.alive && z1.alive === 36 && z1.old === 0, `모델 ${z1.ready}, 그린 수 ${z1.drawn}/${z1.alive}, 자세 ${z1.frames}장 중 ${z1.poses}장 사용`);
  ok('순찰하는 좀비는 걸으면서 자세가 바뀌고, 서 있는 좀비는 그대로다', changed > 0 && changed < z1.alive, `2초 동안 자세가 바뀐 좀비 ${changed}/${z1.alive}`);
  ok('임무 화면의 그리기 호출이 150 이하다(필터·주인공·좀비 모델 켠 채)', Math.max(z0.calls, z1.calls) <= 150, `${Math.max(z0.calls, z1.calls)}번`);
  const wall = await page.evaluate(async () => {
    // 가까운 건물 벽이 있는 방향을 찾는다(16방향 가운데 2~12m 안에서 콘크리트에 닿는 곳).
    const { castRay } = await import('./js/sim/ballistics.js');
    const w = window.__range.world, out = {};
    for (let k = 0; k < 16; k++) {
      const yaw = (k / 16) * Math.PI * 2;
      castRay(w.targets.solids, w.player.x, w.player.z, Math.cos(yaw), Math.sin(yaw), 12, out);
      if (out.hit && out.t > 2 && out.solid.material === 'concrete') return { yaw, dist: out.t, height: out.solid.height };
    }
    return null;
  });
  const wallYaw = wall ? wall.yaw : null;
  // 6단계: 벽을 겨눠 쏘는 항목이라 자동 조준(가까운 좀비 쪽으로 돈다)은 이 한 발 동안만 끈다.
  await step(2, `r.settings.autoAim = false; r.world.player.aim = ${wallYaw};`);
  await tap('#btn-fire');
  let b = await step(30);
  await step(1, 'r.settings.autoAim = true;');
  ok('소음 권총: 벽에 맞으면 탄흔이 남는다', wallYaw !== null && b.shots > a.shots && b.decals > a.decals, `탄 +${b.shots - a.shots}, 탄흔 +${b.decals - a.decals}`);
  await shot('wall');

  // ── 2-1. 자동 재장전: 빈 탄창에서 발사 단추를 누르면 재장전하고, 끝나면 다시 나간다 ──
  await step(20, 'r.world.weapon.ammo = 0;');
  await tap('#btn-fire');
  a = await step(6);
  const reloading = await page.evaluate(() => ({ on: window.__range.world.weapon.reloading, text: document.getElementById('reload-state').textContent }));
  b = await step(90); // 소음 권총 재장전 1.3초
  await tap('#btn-fire');
  const c = await step(10);
  ok('빈 탄창에서 발사 단추를 누르면 자동으로 재장전하고, 끝나면 다시 나간다', reloading.on && b.ammo === 12 && c.shots === b.shots + 1,
    `재장전 ${reloading.on}("${reloading.text}"), 끝난 뒤 탄 ${b.ammo}, 다시 쏜 탄 +${c.shots - b.shots}`);

  // ── 3. 조준경 ──
  await tap('#btn-weapon'); // 소음 권총 → 저격총
  await step(45);
  await tap('#btn-scope');
  a = await step(8);
  ok('저격총: 조준경이 켜진다', a.weapon === 'sniper' && a.scoped);
  // 벽: 십자선 자리에 탄흔(낮은 담일 수 있으니 벽의 0.7m 높이를 겨눈다. 눈높이로 쏘면 낮은 담은 넘어간다)
  const eyeH = await page.evaluate(() => window.__range.baseConfig.scope.eyeHeight);
  a = await step(6, `r.input.scope.yaw = ${wallYaw}; r.input.scope.pitch = ${wall ? Math.atan2(0.7 - eyeH, wall.dist) : 0};`);
  await tap('#btn-fire');
  b = await step(30);
  ok('조준경: 벽을 쏘면 화염·궤적이 보이고 탄흔이 남는다', b.shots > a.shots && b.flash > 0 && b.tracers > 0 && b.decals > a.decals, `탄흔 +${b.decals - a.decals}`);
  // 화면에서: 탄이 닿은 곳이 십자선 한가운데(붉은 점)에 그려지는가. 줌 2배·4배 모두(폰에서 탄흔이 십자선 아래에 찍히던 것을 잡는다).
  const onCross = async () => page.evaluate(() => {
    const r = window.__range;
    const q = document.querySelector('#scope .dot').getBoundingClientRect();
    const p = r.scopeCam.worldToScreen(r.lastShot.x, r.lastShot.y, r.lastShot.z, { x: 0, y: 0 });
    return { dx: p.x - (q.left + q.width / 2), dy: p.y - (q.top + q.height / 2), zoom: r.input.scope.zoom };
  });
  const c1 = await onCross();
  await step(75);
  await tap('#btn-zoom');
  await step(6);
  await tap('#btn-fire');
  await step(30);
  const c2 = await onCross();
  await tap('#btn-zoom'); // ×4 → ×8(9단계에서 더한 단계)
  await step(6);
  await tap('#btn-zoom'); // ×8 → ×2
  await step(75);
  ok('조준경: 탄이 닿은 곳이 화면의 십자선 한가운데에 그려진다(줌 2배·4배)', Math.hypot(c1.dx, c1.dy) < 2.5 && Math.hypot(c2.dx, c2.dy) < 2.5 && c1.zoom !== c2.zoom,
    `×${c1.zoom}: 가로 ${c1.dx.toFixed(1)}·세로 ${c1.dy.toFixed(1)}px, ×${c2.zoom}: 가로 ${c2.dx.toFixed(1)}·세로 ${c2.dy.toFixed(1)}px`);
  await shot('scope-wall');

  // 좀비를 10m 앞(트인 방향)에 세워 두고 부위별로 쏜다. 멈칫 시간을 길게 줘서 서 있게 한다.
  const openYaw = await page.evaluate(async () => {
    const { castRay } = await import('./js/sim/ballistics.js');
    const w = window.__range.world, out = {};
    for (let k = 0; k < 32; k++) {
      const yaw = (k / 32) * Math.PI * 2;
      let clear = true;
      for (const d of [-0.06, 0, 0.06]) { castRay(w.targets.solids, w.player.x, w.player.z, Math.cos(yaw + d), Math.sin(yaw + d), 16, out); if (out.hit) clear = false; }
      if (clear) return yaw;
    }
    return null;
  });
  const D = 10;
  // type 좀비를 세우고, (옆 side m, 높이 y m)를 겨눠 한 발 쏜다. 결과(좀비 상태·뜬 글자·명중 표시)를 돌려준다.
  const zone = async (type, y, side = 0) => {
    await page.evaluate(async ([type, yaw, D]) => {
      const { spawnZombie } = await import('./js/sim/zombies.js');
      const w = window.__range.world;
      for (const q of w.zombies.list) if (q.live && !q.dying && Math.hypot(q.x - w.player.x, q.z - w.player.z) < 25) { q.live = false; w.zombies.alive -= 1; } // 가까이 있는 것은 치운다
      const q = spawnZombie(w, type, w.player.x + Math.cos(yaw) * D, w.player.z + Math.sin(yaw) * D);
      q.stagger = 30;
      window.__target = q.index;
      w.weapon.ammo = w.weapon.cfg.magazine; w.weapon.cooldown = 0; w.weapon.reloading = false;
      w.player.hp = 100;
    }, [type, openYaw, D]);
    const eye = await page.evaluate(() => window.__range.baseConfig.scope.eyeHeight);
    const yaw = openYaw + Math.atan2(side, D);
    const pitch = Math.atan2(y - eye, Math.hypot(D, side));
    const before = await step(8, `r.input.scope.yaw = ${yaw}; r.input.scope.pitch = ${pitch};`);
    await tap('#btn-fire');
    const after = await step(8);
    return { before, after };
  };
  if (openYaw === null) {
    ok('조준경 부위 사격: 트인 방향을 찾았다', false);
  } else {
    let z = await zone('walker', 1.0);
    ok('조준경: 십자선을 좀비 몸통에 두고 쏘면 맞는다(걷는 좀비 한 발)', z.after.target.dying && z.after.texts.some((t) => t.startsWith('몸통')) && /hit/.test(z.after.mark), `글자 ${z.after.texts.join(',')}, 표시 "${z.after.mark}"`);
    await shot('scope-torso');
    z = await zone('walker', 1.9);
    ok('조준경: 머리 위를 겨누면 좀비는 맞지 않는다', z.after.shots > z.before.shots && z.after.target.hp === 80);
    z = await zone('walker', -0.6); // 5~7m 앞 바닥
    ok('조준경: 발 앞 바닥을 겨누면 바닥에 자국이 남고 좀비는 맞지 않는다', z.after.target.hp === 80 && z.after.decals > z.before.decals, `탄흔 +${z.after.decals - z.before.decals}`);
    z = await zone('brute', 2.0);
    ok('조준경: 머리를 맞히면 덩치도 한 발에 쓰러진다', z.after.target.dying && z.after.texts.some((t) => t.startsWith('머리')), z.after.texts.join(','));
    await shot('scope-head');
    z = await zone('brute', 1.2);
    ok('조준경: 덩치의 몸통은 한 발에 쓰러지지 않는다(250 → 100)', !z.after.target.dying && z.after.target.hp === 100, `체력 ${z.after.target.hp}`);
    z = await zone('walker', 0.25);
    ok('조준경: 다리를 맞은 좀비는 살아남아 절뚝거린다', !z.after.target.dying && z.after.target.limp && z.after.texts.some((t) => t.startsWith('다리')), `체력 ${z.after.target.hp}, ${z.after.texts.join(',')}`);
    await shot('scope-leg');
    z = await zone('walker', 0.95, 0.24);
    ok('조준경: 팔을 맞은 좀비는 그 팔을 못 쓴다', !z.after.target.dying && z.after.target.arms === 1 && z.after.texts.some((t) => t.startsWith('팔')), `체력 ${z.after.target.hp}, ${z.after.texts.join(',')}`);
    await shot('scope-arm');
  }
  await tap('#btn-scope');
  a = await step(8);
  ok('조준경을 다시 누르면 원래 화면으로 돌아온다', !a.scoped);

  ok('콘솔 오류 0건', logs.length === 0, logs.slice(0, 4).join(' | '));

  // ── 4. 좀비 모델을 못 받았을 때: 도형 좀비로 대신 보이고 멈추지 않는다 ──
  {
    const page2 = await ctx.newPage();
    const errs = [];
    page2.on('pageerror', (e) => errs.push(e.message));
    await page2.route('**/assets/models/zombie.json', (r) => r.abort());
    await page2.goto(url + 'index.html?start=mission&reinforce=0', { timeout: 120000 });
    await page2.waitForFunction(() => window.__range && window.__range.zombiesView && window.__range.zombiesView.model.failed, null, { timeout: 120000 }).catch(() => {});
    const f = await page2.evaluate(() => {
      const r = window.__range;
      r.renderer.setAnimationLoop(null);
      let t = performance.now() + 50;
      for (let i = 0; i < 20; i++) { t += 1000 / 60; r.frame(t); }
      return { ...r.zombiesView.model, drawn: r.zombiesView.drawn, alive: r.world.zombies.alive, time: r.world.time };
    });
    ok('좀비 모델을 못 받으면 도형 좀비로 대신 보이고 멈추지 않는다', f.failed && !f.ready && f.drawn === f.alive && f.alive === 36 && f.time > 0 && errs.length === 0, `실패 표시 ${f.failed}, 그린 수 ${f.drawn}/${f.alive}${errs.length ? ', 오류 ' + errs[0] : ''}`);
    await page2.close();
  }
  // ── 5. 좀비 달리기 동작(17번): 뛰는 좀비가 쫓아올 때만 달리기 자세, 못 받으면 걷는 자세 ──
  // 3번 좀비(뛰는 좀비, 집 (11, 35))의 눈앞에 사수를 세워 들키게 한 뒤 쫓아오는 동안의 자세를 본다.
  const chase = async (blockRun) => {
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', (e) => errs.push(e.message));
    if (blockRun) await pg.route('**/assets/models/zombie-run.json', (r) => r.abort());
    await pg.goto(url + 'index.html?start=mission&reinforce=0', { timeout: 120000 });
    await pg.waitForFunction(() => { const v = window.__range && window.__range.zombiesView; return v && v.model.ready && (v.model.run.ready || v.model.run.failed); }, null, { timeout: 120000 }).catch(() => {});
    const out = await pg.evaluate(() => {
      const r = window.__range, w = r.world, v = r.zombiesView, list = w.zombies.list;
      r.renderer.setAnimationLoop(null);
      let t = performance.now() + 50;
      const frames = (n, each) => { for (let i = 0; i < n; i++) { t += 1000 / 60; w.player.hp = 100; r.frame(t); if (each) each(); } };
      const q = list[3];
      const o = { type: q.type, run: { ...v.model.run } };
      frames(120);
      o.patrolRun = v.model.run.drawn; // 들키기 전(순찰·서 있음): 달리기 자세가 하나도 없어야 한다
      w.player.x = 11; w.player.z = 29; w.player.prevX = 11; w.player.prevZ = 29;
      let seen = 0;
      for (let k = 0; k < 600 && q.state !== 'alert'; k++) frames(1);
      o.alert = q.state === 'alert';
      // 쫓아오는 2초: 뛰는 좀비가 달리기 자세인 프레임 수, 다른 종류가 달리기 자세였던 적, 그리기 호출 최대, 자세가 바뀐 횟수
      // (사수는 좀비 손이 닿지 않게 계속 뒤로 물린다 — 붙으면 때리느라 멈춘다)
      let runFrames = 0, moving = 0, others = 0, calls = 0, poseChanges = 0, last = -1, runPoses = 0;
      frames(120, () => {
        const d = Math.hypot(q.x - w.player.x, q.z - w.player.z);
        if (d < 4) { w.player.z -= 0.2; w.player.prevZ = w.player.z; }
        if (Math.hypot(q.x - q.prevX, q.z - q.prevZ) > 0.04) { moving += 1; if (v.runningOf(3)) runFrames += 1; }
        list.forEach((z, i) => { if (z.live && z.type !== 'runner' && v.runningOf(i)) others += 1; });
        calls = Math.max(calls, r.renderer.info.render.calls);
        runPoses = Math.max(runPoses, v.model.run.poses);
        const f = v.poseOf(3); if (f !== last) { poseChanges += 1; last = f; }
      });
      Object.assign(o, { runFrames, moving, others, calls, poseChanges, runPoses, drawn: v.drawn, alive: w.zombies.alive });
      // 다리를 맞아 절뚝거리면 걷는 자세로 돌아간다
      q.limp = true; frames(30);
      o.limpRun = v.runningOf(3);
      o.time = w.time; o.failed = v.model.run.failed; o.ready = v.model.run.ready;
      return o;
    });
    await pg.close();
    return { ...out, errs };
  };
  {
    const c = await chase(false);
    ok('달리기 동작 자료를 불러왔다(자세 12장)', c.ready && !c.failed && c.run.frames === 12, `준비 ${c.ready}, 자세 ${c.run.frames}장`);
    ok('들키기 전(순찰·서 있음)에는 달리기 자세인 좀비가 없다', c.patrolRun === 0, `달리기 자세 ${c.patrolRun}마리`);
    ok('뛰는 좀비가 쫓아올 때 달리기 자세로 보이고 자세가 넘어간다', c.type === 'runner' && c.alert && c.moving >= 60 && c.runFrames >= c.moving - 12 && c.poseChanges >= 12,
      `들킴 ${c.alert}, 움직인 ${c.moving}프레임 중 달리기 자세 ${c.runFrames}, 자세 바뀜 ${c.poseChanges}번`);
    ok('걷는 좀비·덩치는 쫓아올 때도 걷는 자세다', c.others === 0, `달리기 자세가 된 횟수 ${c.others}`);
    ok('뛰는 좀비가 다리를 맞아 절뚝거리면 걷는 자세로 돌아간다', c.limpRun === false);
    ok('쫓아올 때도 그리기 호출이 150 이하다(필터·주인공·좀비 모델 켠 채)', c.calls <= 150 && c.drawn === c.alive, `${c.calls}번(달리기 자세 ${c.runPoses}장 사용), 그린 수 ${c.drawn}/${c.alive}`);
    ok('달리기 점검 중 오류 0건', c.errs.length === 0, c.errs.slice(0, 2).join(' | '));
    const f = await chase(true);
    ok('달리기 자료를 못 받으면 걷는 동작으로 대신 보이고 멈추지 않는다', f.failed && !f.ready && f.alert && f.runFrames === 0 && f.moving >= 60 && f.poseChanges >= 6 && f.drawn === f.alive && f.time > 0 && f.errs.length === 0,
      `실패 표시 ${f.failed}, 움직인 ${f.moving}프레임, 달리기 자세 ${f.runFrames}, 자세 바뀜 ${f.poseChanges}번, 그린 수 ${f.drawn}/${f.alive}${f.errs.length ? ', 오류 ' + f.errs[0] : ''}`);
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
