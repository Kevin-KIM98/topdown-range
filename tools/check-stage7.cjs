// 7단계 점검(design/plan-stage7.md 5번): 몰려오는 좀비(소리침 번지기·싸움 중 총소리·소음 권총 2배·좀비 수 1.5배).
// 기본 설정 그대로(주인공·좀비 모델, 화면 필터, 자동조준 켬) 폰 터치로 뒷골목과 항구에서 확인한다. 규칙 자체는 tests/stealth.test.js, 배치는 tests/stages.test.js가 본다.
//   node tools/check-stage7.cjs          (Playwright 필요, 5~10분)
//   STAGE_SHOTS=폴더 를 주면 장면별 화면 그림을 그 폴더에 남긴다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const SHOTS = process.env.STAGE_SHOTS || '';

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
  const results = [];
  const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const turn = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
  const f1 = (v) => (typeof v === 'number' ? v.toFixed(1) : String(v));

  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const logs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver/.test(m.text())) logs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`); });

  await page.goto(url + 'index.html?start=mission&map=alley&reinforce=0', { timeout: 120000 });
  await page.waitForFunction(() => {
    const r = window.__range;
    return r && r.shooter.ready && r.zombiesView.model.ready && (!r.stage.surfaces || r.stage.surfaces.ready) && (!r.targetsView.places || r.targetsView.places.state.ready);
  }, null, { timeout: 180000 });
  // 장면을 차리는 도우미: 좀비를 모두 치우고(clear) 필요한 자리에 세운다(spawn), 사수를 옮긴다(put), 무기를 든다(gun).
  await page.evaluate(async () => {
    const Z = await import('./js/sim/zombies.js');
    const S = await import('./js/sim/stealth.js');
    const A = await import('./js/sim/arsenal.js');
    const r = window.__range;
    window.__t = {
      S,
      clear() { const w = r.world; Z.resetZombies(w.zombies); S.resetStealth(w.stealth); w.autoAim.index = -1; w.player.hp = 100; w.player.lastHitAt = -Infinity; },
      spawn(type, x, z, face) { return Z.spawnZombie(r.world, type, x, z, { face }).index; },
      put(x, z, aim) { const p = r.world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; if (aim !== undefined) p.aim = aim; },
      gun(id) { const w = r.world, ar = w.arsenal, i = ar.slots.findIndex((s) => s.id === id); ar.current = i; ar.switchLeft = 0; w.weapon = ar.slots[i]; w.weapon.ammo = w.weapon.cfg.magazine; w.weapon.reloading = false; },
      alert(i, scream = false) { S.setAlert(r.world, r.world.zombies.list[i], scream); },
    };
  });
  // 화면 갱신을 직접 돌린다(서버에 그래픽 장치가 없어 느리므로 시간을 고정 간격으로 흘린다). code = 돌리기 전에 실행할 코드(t = 도우미).
  const step = (n, code = '') => page.evaluate(([count, src]) => {
    const r = window.__range, t = window.__t;
    if (!window.__now) { r.renderer.setAnimationLoop(null); window.__now = performance.now() + 50; }
    let made;
    if (src) made = (0, eval)(`(function (r, t) { ${src} })`)(r, t);
    let calls = 0;
    for (let i = 0; i < count; i++) { window.__now += 1000 / 60; r.frame(window.__now); calls = Math.max(calls, r.renderer.info.render.calls); }
    const w = r.world, v = r.zombiesView, st = w.stealth;
    const bar = document.getElementById('mission-bar');
    return {
      made, calls, mode: w.game.mode, time: w.time,
      px: w.player.x, pz: w.player.z, aim: w.player.aim, hp: w.player.hp, scoped: w.player.scoped, weapon: w.weapon.id, reach: r.config.player.muzzleForward + w.weapon.cfg.range,
      lock: w.autoAim.index, ring: v.lockMesh.visible, ringX: v.lockMesh.position.x, ringZ: v.lockMesh.position.z, mark: v.lockMark.visible,
      alive: w.zombies.alive, drawn: v.drawn, marks: v.alertMesh.count, map: r.mapId,
      alerts: st.alerts, suspects: st.suspects, chasers: st.chasers, hidden: st.hidden, spotted: st.spotted,
      status: document.getElementById('mission-status').textContent, barClass: bar.className,
      setting: r.settings.autoAim, toggleOn: document.querySelector('#settings [data-key="autoAim"]').classList.contains('on'),
      cones: v.coneMesh.count,
      zs: w.zombies.list.filter((q) => q.live).map((q) => ({ i: q.index, x: q.x, z: q.z, hp: q.hp, state: q.state, task: q.task, sees: q.sees, search: q.search, seenX: q.lastSeenX, seenZ: q.lastSeenZ, dying: q.dying, facing: q.facing, gauge: q.gauge })),
    };
  }, [n, code]);
  const z = (s, i) => s.zs.find((q) => q.i === i) || { hp: 0, state: 'gone', dying: true };
  const finish = () => page.evaluate(() => window.__range.renderer.getContext().finish());
  const tap = async (sel) => { await finish(); await page.tap(sel, { timeout: 60000 }); };
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `s7-${name}.png`) }); };
  const center = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
  const W = Math.PI; // 서쪽(라디안)
  const N = -Math.PI / 2; // 북쪽

  let s = await step(5);
  // ── 4. 스테이지별 좀비 수 ──
  const counts = await page.evaluate(() => window.__range.stages.map((st) => window.__range.baseConfig.maps[st.id].mission.zombies.length));
  ok('4. 스테이지별 좀비 수가 기획서 표와 같다(12 · 16 · 20 · 24 · 27 · 36 · 32 · 36 · 40 · 40)', JSON.stringify(counts) === JSON.stringify([12, 16, 20, 24, 27, 36, 32, 36, 40, 40]), counts.join(' · '));
  ok('4. 뒷골목: 12마리가 모두 그려지고 처음에는 아무도 모른다', s.mode === 'mission' && s.alive === 12 && s.drawn === 12 && s.alerts === 0 && s.suspects === 0 && s.cones === 12, `좀비 ${s.alive}, 그린 수 ${s.drawn}, 부채꼴 ${s.cones}`);
  await shot('alley');

  // ── 1. 들키면 몰려온다(실제 배치): 무리의 한 마리가 발견하면 소리쳐 번진다 ──
  const reach = await page.evaluate(() => {
    // 9번째 좀비(더한 무리의 첫째)에게서 18m 안 → 그 좀비들에게서 다시 18m 안까지가 깨어나야 한다.
    const w = window.__range.world, L = w.zombies.list.filter((q) => q.live), src = L[8];
    const first = L.filter((q) => Math.hypot(q.x - src.x, q.z - src.z) <= 18);
    const second = L.filter((q) => first.some((f) => Math.hypot(q.x - f.x, q.z - f.z) <= 18));
    return { src: src.index, first: first.length, second: second.length, total: L.length, old: L.filter((q) => Math.hypot(q.x - src.x, q.z - src.z) <= 8).length };
  });
  s = await step(20, `t.alert(${reach.src}, true);`);
  ok('1. 발견되면 18m 안의 좀비가 함께 쫓아오고, 그 좀비들이 한 번 더 소리쳐 번진다', s.alerts === reach.second && reach.second > reach.old && s.marks === s.alerts && /^(발견됨!|놓침)/.test(s.status),
    `무리의 한 마리가 발견 → ${s.alerts}마리가 쫓아옴(12마리 중. 첫 소리침 ${reach.first}마리, 번져서 ${reach.second}마리 / 예전 8m 규칙이면 ${reach.old}마리), 머리 위 "!" ${s.marks}개, 상태 "${s.status}"`);
  await shot('swarm');

  // ── 1(번지는 횟수). 한 줄로 14m씩 떨어진 좀비 5마리: 2번까지만 번진다 ──
  s = await step(5, `t.clear(); t.put(-13, 23, ${N}); const ids = [[-13, 19], [-13, 5.5], [-13, -8], [-13, -20.5]].map((p) => t.spawn('walker', p[0], p[1], -90)); t.alert(ids[0], true); return ids;`);
  const chain = s.made.map((i) => z(s, i).state);
  ok('1. 번지는 것은 2번까지다(13.5m 간격으로 선 4마리 가운데 앞의 3마리만 깬다)', chain.join(',') === 'alert,alert,alert,idle', chain.join(' → '));

  // ── 2·3. 싸움 중의 총소리 ──
  s = await step(3, `t.clear(); t.gun('smg'); t.put(-13, 23, ${N}); return t.spawn('walker', -4, 23, 0);`); // 9m 옆, 등지고 있다(기관단총 소리 14m 안)
  let W1 = s.made;
  await step(2, 'r.settings.autoAim = false;'); // 허공(북쪽)에 쏜다: 맞혀서 깨우는 것이 아니라 소리만 듣게
  await tap('#btn-fire');
  s = await step(20);
  const calmNoise = z(s, W1).state;
  s = await step(3, `t.clear(); t.gun('smg'); t.put(-13, 23, ${N}); const c = t.spawn('brute', 13, -22, 0); t.alert(c); return t.spawn('walker', -4, 23, 0);`); // 멀리 쫓는 좀비 하나(소리침 없이)
  W1 = s.made;
  await tap('#btn-fire');
  s = await step(20);
  const fightNoise = z(s, W1).state;
  // 소음 권총: 싸움 중에도 4m 밖은 부르지 않는다.
  s = await step(3, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); const c = t.spawn('brute', 13, -22, 0); t.alert(c); return [t.spawn('walker', -10, 23, 0), t.spawn('walker', -4, 23, 0)];`);
  const [pNear, pFar] = s.made;
  await tap('#btn-fire');
  s = await step(20);
  ok('2. 쫓기는 중에 쏜 총소리를 들은 좀비는 바로 쫓아온다. 들키지 않았을 때의 총소리는 살피러만 온다', calmNoise === 'suspect' && fightNoise === 'alert', `들키지 않았을 때 ${calmNoise} / 쫓기는 중 ${fightNoise}`);
  ok('3. 소음 권총은 싸움 중에도 4m 안의 좀비만 부른다', z(s, pNear).state === 'alert' && z(s, pFar).state === 'idle', `3m 좀비 ${z(s, pNear).state}, 9m 좀비 ${z(s, pFar).state}`);
  await step(2, 'r.settings.autoAim = true;');

  // ── 7. 소음 권총 한 방: 걷는 좀비는 깨어나고, 뛰는 좀비는 쓰러진다 ──
  s = await step(20, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); return t.spawn('walker', -7, 23, 0);`);
  const wk = s.made;
  await tap('#btn-fire');
  s = await step(20);
  const walkerHp = z(s, wk).hp, walkerState = z(s, wk).state, walkerDying = z(s, wk).dying;
  s = await step(20, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); return t.spawn('runner', -7, 23, 0);`);
  const rn = s.made;
  await tap('#btn-fire');
  s = await step(20);
  ok('7. 들키지 않은 걷는 좀비는 소음 권총 한 발에 죽지 않고 깨어난다(뛰는 좀비는 한 발)', walkerHp === 20 && walkerState === 'alert' && !walkerDying && (z(s, rn).dying || z(s, rn).state === 'gone') && s.alerts === 0,
    `걷는 좀비: 체력 80 → ${walkerHp}, ${walkerState} / 뛰는 좀비: ${z(s, rn).dying || z(s, rn).state === 'gone' ? '쓰러짐' : '살아 있음'}`);

  // ── 11(2-5). 빠르고 튼튼해진 좀비 ──
  const types = await page.evaluate(() => { const T = window.__range.config.zombie.types; return ['walker', 'runner', 'brute'].map((k) => [T[k].hp, T[k].speed, T[k].patrol, T[k].damage].join('/')).join(' · '); });
  // 9m 앞에서 사수를 보고 곧장 쫓아오는 속도를 잰다: 0.5초 뒤부터 1초 동안 간 거리.
  const speedOf = async (type) => {
    let v = await step(3, `t.clear(); t.gun('pistol'); r.settings.autoAim = false; t.put(-13, 23, ${N}); const i = t.spawn('${type}', -4, 23, 180); t.alert(i); return i;`);
    const id = v.made;
    v = await step(30, `r.world.player.hp = 100;`);
    const a = z(v, id);
    v = await step(60, `r.world.player.hp = 100;`);
    const b = z(v, id);
    return Math.hypot(b.x - a.x, b.z - a.z);
  };
  const vW = await speedOf('walker'), vR = await speedOf('runner'), vB = await speedOf('brute');
  await step(2, 'r.settings.autoAim = true;');
  ok('11. 걷는 좀비는 초당 2.2m·체력 80, 뛰는 좀비는 초당 4.2m·체력 60으로 쫓아온다(순찰 속도·공격력·덩치는 그대로)',
    types === '80/2.2/0.8/10 · 60/4.2/1/8 · 250/1/0.6/25' && Math.abs(vW - 2.2) < 0.15 && Math.abs(vR - 4.2) < 0.25 && Math.abs(vB - 1.0) < 0.1,
    `수치(체력/쫓는 속도/순찰 속도/공격력) ${types} — 잰 속도: 걷는 ${vW.toFixed(2)}, 뛰는 ${vR.toFixed(2)}, 덩치 ${vB.toFixed(2)}m/s`);

  // ── 6. 몰려온 무리도 숨으면 놓친다 ──
  s = await step(3, `t.clear(); t.gun('pistol'); t.put(-5, 24.5, ${N}); const ids = [[3, 24.5], [4.2, 23.6], [5.4, 24.5], [4.2, 22.4]].map((p) => t.spawn('walker', p[0], p[1], 0)); t.alert(ids[0], true); return ids;`);
  const pack = s.made, packAlert = s.alerts;
  s = await step(150, `t.put(-8.3, 19, ${N});`);
  const lostAll = pack.every((i) => z(s, i).search && !z(s, i).sees), lostStatus = s.status, lostChasers = s.chasers;
  let waited = 0;
  while (s.alerts > 0 && waited < 900) { s = await step(30); waited += 30; }
  ok('6. 몰려온 좀비도 은폐물 뒤로 시야를 끊으면 놓친다(6단계 규칙 유지)', packAlert === 4 && lostAll && lostChasers === 0 && /^놓침/.test(lostStatus) && s.alerts === 0 && s.hp === 100,
    `4마리가 쫓아오다가 → "${lostStatus}"(보고 있는 좀비 ${lostChasers}) → ${((150 + waited) / 60).toFixed(1)}초 뒤 추격이 모두 풀림, 체력 ${s.hp}`);

  // ── 10. 가장 무거운 스테이지(항구 40마리)에서 모두 쫓아올 때 ──
  await page.evaluate(() => { window.__range.progress.unlockAll = true; window.__range.startStage(9); });
  await page.waitForFunction(() => { const r = window.__range; return r.mapId === 'harbor' && (!r.stage.surfaces || r.stage.surfaces.ready) && (!r.targetsView.places || r.targetsView.places.state.ready); }, null, { timeout: 180000 });
  s = await step(30);
  const harborStart = { alive: s.alive, drawn: s.drawn, alerts: s.alerts, mode: s.mode };
  await shot('harbor');
  s = await step(30, `for (const q of r.world.zombies.list) if (q.live) t.alert(q.index); r.world.player.hp = 100;`);
  let calls = s.calls;
  const allAlert = s.alerts;
  for (let k = 0; k < 4; k++) { await tap('#btn-fire'); s = await step(45, 'r.world.player.hp = 100;'); calls = Math.max(calls, s.calls); }
  await shot('harbor-chase');
  ok('4. 항구: 40마리가 모두 그려지고 처음에는 아무도 모른다', harborStart.mode === 'mission' && harborStart.alive === 40 && harborStart.drawn === 40 && harborStart.alerts === 0, `좀비 ${harborStart.alive}, 그린 수 ${harborStart.drawn}`);
  ok('10. 40마리가 모두 쫓아올 때도 그리기 호출이 150 이하다(필터·모델·자동 조준 켠 채)', allAlert === 40 && calls > 0 && calls <= 150 && s.drawn >= s.alive && s.alive >= 36, `${calls}번, 쫓는 좀비 ${allAlert}, 그린 수 ${s.drawn}/${s.alive}`);
  ok('10. 콘솔 오류·경고 0건', logs.length === 0, logs.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
