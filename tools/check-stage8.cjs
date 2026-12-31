// 8단계 점검(design/plan-stage8.md 5번): 들키면 숨어 있던 좀비가 계속 나온다(끝없는 증원).
// 기본 설정 그대로(주인공·좀비 모델, 화면 필터, 자동조준 켬) 폰 터치로 뒷골목과 항구에서 확인한다. 규칙 자체는 tests/reinforce.test.js가 본다
//   node tools/check-stage8.cjs          (Playwright 필요, 10~15분)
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

  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver/.test(m.text())) logs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`); });

  const ready = (map) => page.waitForFunction((id) => {
    const r = window.__range;
    return r && r.mapId === id && r.shooter.ready && r.zombiesView.model.ready && (!r.stage.surfaces || r.stage.surfaces.ready) && (!r.targetsView.places || r.targetsView.places.state.ready);
  }, map, { timeout: 180000 });
  // 장면을 차리는 도우미. 페이지를 새로 열 때마다 다시 넣는다.
  const helpers = () => page.evaluate(async () => {
    const Z = await import('./js/sim/zombies.js');
    const S = await import('./js/sim/stealth.js');
    const r = window.__range;
    window.__now = 0;
    window.__t = {
      S, Z,
      each: null, // 화면 갱신마다 부르는 함수(사수 체력 채우기, 좀비 붙잡아 두기)
      clear() { const w = r.world; Z.resetZombies(w.zombies); S.resetStealth(w.stealth); w.autoAim.index = -1; w.player.hp = 100; w.player.lastHitAt = -Infinity; },
      put(x, z) { const p = r.world.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; },
      // 사수를 계속 보고 있는 덩치 하나를 가려지지 않은 자리에 세우고 붙잡아 둔다 → "발견됨!"이 이어진다.
      watcher() {
        const w = r.world, p = w.player;
        for (const dist of [7, 6, 5, 4, 3]) for (let a = 0; a < 16; a++) {
          const x = p.x + Math.cos((a * Math.PI) / 8) * dist, z = p.z + Math.sin((a * Math.PI) / 8) * dist;
          if (!S.sightClear(w.targets.solids, x, z, p.x, p.z)) continue;
          if (w.targets.solids.some((s) => s.active && Math.hypot(x - Math.max(s.minX, Math.min(x, s.maxX)), z - Math.max(s.minZ, Math.min(z, s.maxZ))) < 0.8)) continue;
          const q = Z.spawnZombie(w, 'brute', x, z);
          q.hold = { x, z };
          return q.index;
        }
        return -1;
      },
      unwatch() { const w = r.world; for (const q of w.zombies.list) if (q.live && q.hold) { q.live = false; q.hold = null; w.zombies.alive -= 1; } },
      kill(n) { const w = r.world; let k = 0; for (const q of w.zombies.list) if (k < n && q.live && !q.dying && !q.hold) { Z.damageZombie(w, q, 9999, 1, 0, 0, false, q.x, 1, q.z); k += 1; } return k; },
      // 좀비들에게도, 지금 선 자리에서도 보이지 않는 가장 먼 자리(숨을 곳).
      hideSpot() {
        const w = r.world, p = w.player;
        const from = [[p.x, p.z]];
        for (const q of w.zombies.list) if (q.live && !q.dying) from.push([q.x, q.z]);
        let best = null;
        for (const c of w.reinforce.points) {
          if (from.some(([x, z]) => S.sightClear(w.targets.solids, x, z, c.x, c.z))) continue;
          const d = Math.min(...from.map(([x, z]) => Math.hypot(x - c.x, z - c.z)));
          if (!best || d > best.d) best = { x: c.x, z: c.z, d };
        }
        return best;
      },
    };
    window.__t.each = () => { const w = r.world; w.player.hp = 100; for (const q of w.zombies.list) if (q.live && q.hold) { q.x = q.hold.x; q.z = q.hold.z; q.windup = -1; q.nextAttackAt = Infinity; } };
  });
  // 화면 갱신을 직접 돌린다(서버에 그래픽 장치가 없어 느리므로 시간을 고정 간격으로 흘린다). sec = 게임 시간(초), code = 돌리기 전에 실행할 코드.
  const step = (sec, code = '') => page.evaluate(([seconds, src]) => {
    const r = window.__range, t = window.__t;
    if (!window.__now) { r.renderer.setAnimationLoop(null); window.__now = performance.now() + 50; }
    let made;
    if (src) made = (0, eval)(`(function (r, t) { ${src} })`)(r, t);
    let calls = 0, maxAlive = 0, maxLive = 0;
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      if (t.each) t.each();
      window.__now += 1000 / 60; r.frame(window.__now);
      calls = Math.max(calls, r.renderer.info.render.calls);
      maxAlive = Math.max(maxAlive, r.world.zombies.alive);
      maxLive = Math.max(maxLive, r.world.zombies.list.filter((q) => q.live).length);
    }
    const w = r.world, v = r.zombiesView, st = w.stealth, R = w.reinforce, p = w.player;
    const tag = document.getElementById('reinforce-tag');
    const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    return {
      made, calls, maxAlive, maxLive, mode: w.game.mode, time: w.time, map: r.mapId, px: p.x, pz: p.z,
      alive: w.zombies.alive, drawn: v.drawn, killed: w.zombies.killed,
      alerts: st.alerts, chasers: st.chasers, spotted: st.spotted,
      active: R.active, enabled: R.enabled, spawned: R.spawned, groups: R.groups, points: R.points.length,
      status: document.getElementById('mission-status').textContent,
      tag: shown(tag), tagText: tag.textContent, tagBox: box(tag), barBox: box(document.getElementById('mission-bar')), mapBox: box(document.getElementById('minimap')), menuBox: box(document.getElementById('btn-menu')),
      toast: document.getElementById('toast') ? document.getElementById('toast').textContent : '',
      stats: document.getElementById('result-stats').textContent, result: shown(document.getElementById('result')),
      vw: innerWidth, vh: innerHeight,
      fresh: w.zombies.list.filter((q) => q.live && !q.dying && q.reinforced).map((q) => ({
        type: q.type, x: q.x, z: q.z, hx: q.homeX, hz: q.homeZ, state: q.state, known: q.known, emerge: q.emerge, sees: q.sees,
        homeDist: Math.hypot(q.homeX - p.x, q.homeZ - p.z), dist: Math.hypot(q.x - p.x, q.z - p.z),
        homeHidden: !t.S.sightClear(w.targets.solids, q.homeX, q.homeZ, p.x, p.z),
        atPoint: R.points.some((c) => c.x === q.homeX && c.z === q.homeZ),
      })),
    };
  }, [sec, code]);
  const finish = () => page.evaluate(() => window.__range.renderer.getContext().finish());
  const tap = async (sel) => { await finish(); await page.tap(sel, { timeout: 60000 }); };
  const shot = async (name) => { if (!SHOTS) return; await finish(); await page.screenshot({ path: path.join(SHOTS, `s8-${name}.png`), timeout: 180000 }); };
  const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;

  // ════ 뒷골목(스테이지 1: 5초마다 3마리) ════
  await page.goto(url + 'index.html?start=mission&map=alley', { timeout: 120000 });
  await ready('alley');
  await helpers();

  // ── 1. 들키지 않으면 나오지 않는다 ──
  let s = await step(8);
  ok('1. 뒷골목: 들키지 않은 채로는 좀비가 더 나오지 않는다(12마리 그대로, "증원 중" 없음)', s.mode === 'mission' && s.enabled && s.alive === 12 && s.spawned === 0 && !s.active && !s.tag && s.spotted === 0 && s.points >= 30,
    `좀비 ${s.alive}, 나온 수 ${s.spawned}, 나오는 자리 ${s.points}곳, 표시 ${s.tag}`);

  // ── 2. 발견되면 2초 뒤 첫 무리, 그 뒤 5초마다 3마리 ──
  s = await step(1.9, 't.clear(); return t.watcher();');
  const before = { spawned: s.spawned, alerts: s.alerts, watcher: s.made };
  s = await step(0.3);
  const first = s;
  await shot('alley-first');
  ok('2. 발견되고 2초 뒤 첫 무리 3마리가 나온다', before.watcher >= 0 && before.alerts === 1 && before.spawned === 0 && first.spawned === 3 && first.groups === 1 && first.alive === 4,
    `2초 전 ${before.spawned}마리 → ${first.spawned}마리, 살아 있는 좀비 ${first.alive}`);
  ok('3. 나온 자리는 미리 뽑아 둔 벽 옆이고 사수에게서 10m 이상, 사수에게 안 보이는 곳이다', first.fresh.length === 3 && first.fresh.every((q) => q.atPoint && q.homeDist >= 10 - 1e-6 && q.homeDist <= 28 + 1e-6 && q.homeHidden),
    first.fresh.map((q) => `${q.type} ${q.homeDist.toFixed(1)}m${q.homeHidden ? ' 가려짐' : ' 보임'}`).join(', '));
  ok('8. 나오는 동안 "증원 중"이 뜨고, 작은 지도·메인 단추와 겹치지 않으며 화면 안에 있다', first.tag && first.tagText === '증원 중' && apart(first.tagBox, first.mapBox) && apart(first.tagBox, first.menuBox) && apart(first.barBox, first.mapBox)
    && first.tagBox.l >= 0 && first.tagBox.r <= first.vw && first.tagBox.t >= 0, `표시 ${first.tag} "${first.tagText}" ${Math.round(first.tagBox.l)}~${Math.round(first.tagBox.r)} / 지도 ${Math.round(first.mapBox.l)}~`);
  ok('8. 새로 나온 좀비는 작은 지도에 바로 찍힌다(발견 상태·지도 표시)', first.fresh.every((q) => q.state === 'alert' && q.known), first.fresh.map((q) => q.state).join(','));
  ok('2. 나온 좀비가 모두 그려진다', first.drawn === first.alive, `그린 수 ${first.drawn} / ${first.alive}`);
  s = await step(5);
  const second = s.spawned;
  s = await step(5);
  ok('2. 그 뒤 5초마다 3마리씩 계속 나온다(7초에 6마리, 12초에 9마리)', second === 6 && s.spawned === 9 && s.groups === 3 && s.active, `${second} → ${s.spawned}마리`);
  ok('6. 나온 좀비는 사수 쪽으로 달려온다', s.fresh.some((q) => q.dist < q.homeDist - 4) && s.fresh.every((q) => q.type !== 'brute'), s.fresh.map((q) => `${q.homeDist.toFixed(0)}→${q.dist.toFixed(0)}m`).join(', '));
  ok('7. 뒷골목(스테이지 1)에는 덩치가 나오지 않는다. 걷는·뛰는 좀비가 섞여 나온다', s.fresh.every((q) => q.type !== 'brute') && s.fresh.some((q) => q.type === 'runner') && s.fresh.some((q) => q.type === 'walker'),
    s.fresh.map((q) => q.type).join(','));
  await shot('alley-chase');

  // ── 5. 숨어서 따돌리면 멈춘다 → 다시 들키면 다시 나온다 ──
  s = await step(0.2, 't.unwatch(); const h = t.hideSpot(); if (h) t.put(h.x, h.z); return h;');
  const hide = s.made;
  const atHide = s.spawned;
  s = await step(8.2);
  const stopped = { active: s.active, tag: s.tag, spawned: s.spawned, chasers: s.chasers, status: s.status };
  s = await step(6);
  ok('5. 숨어서 아무도 못 본 채 8초가 지나면 증원이 멈춘다("증원 중"이 꺼지고 더 나오지 않는다)', !!hide && stopped.chasers === 0 && !stopped.active && !stopped.tag && stopped.spawned - atHide <= 6 && s.spawned === stopped.spawned,
    `숨을 곳 ${hide ? hide.d.toFixed(0) : '-'}m 밖, 숨은 뒤 ${stopped.spawned - atHide}마리 더 나오고 멈춤(${stopped.spawned} → ${s.spawned}), 상태 "${stopped.status}"`);
  const kept = s.fresh.length;
  ok('6. 나온 좀비는 사라지지 않고 맵에 남는다', kept === s.spawned && kept >= 9, `나온 ${s.spawned}마리 중 ${kept}마리가 남아 있다`);
  s = await step(2.3, 'return t.watcher();');
  ok('5. 다시 들키면 2초 뒤부터 다시 나온다', s.made >= 0 && s.active && s.tag && s.spawned === stopped.spawned + 3, `${stopped.spawned} → ${s.spawned}마리`);

  // ── 9. 탈출하면 멈춘다 · 결과 화면 · 다시 하기 ──
  s = await step(0.3, 'const n = t.kill(2); const E = r.config.mission.exit; t.put(E.x, E.z); return n;');
  const won = s;
  s = await step(4);
  await shot('alley-won');
  ok('9. 탈출하면 증원이 멈추고 성공 화면이 뜬다', won.mode === 'won' && s.result && !s.active && !s.tag && s.spawned === won.spawned, `상태 ${won.mode}, 나온 수 ${won.spawned} → ${s.spawned}`);
  ok('8. 결과 화면에 쓰러뜨린 좀비 수가 나온다', /쓰러뜨린 좀비 2/.test(s.stats), s.stats);
  await tap('#btn-restart');
  s = await step(1);
  ok('9. "다시 하기": 처음 배치(12마리)로 돌아가고 증원 기록도 처음으로 돌아간다', s.mode === 'mission' && s.alive === 12 && s.spawned === 0 && s.groups === 0 && !s.active && !s.tag && s.killed === 0, `좀비 ${s.alive}, 나온 수 ${s.spawned}`);

  // ════ 항구(스테이지 10: 3초마다 5마리, 처음부터 40마리) ════
  await page.evaluate(() => { window.__range.progress.unlockAll = true; window.__range.startStage(9); });
  await ready('harbor');
  await helpers();
  s = await step(0.5);
  const harbor0 = s.alive;
  // 모두 깨우고 한 마리를 사수 앞에 붙잡아 둔다(계속 발견 상태).
  s = await step(6, `const w = r.world; for (const q of w.zombies.list) if (q.live) t.S.setAlert(w, q, false);
    const q = w.zombies.list.find((z) => z.live); q.x = w.player.x + 3; q.z = w.player.z; q.hold = { x: q.x, z: q.z };`);
  let calls = s.calls, maxLive = s.maxLive;
  ok('4. 항구: 40마리가 차 있는 동안에는 나오지 않고 기다린다("증원 중"은 떠 있다)', harbor0 === 40 && s.alive === 40 && s.spawned === 0 && s.active && s.tag, `좀비 ${s.alive}, 나온 수 ${s.spawned}`);
  // 쓰러뜨리는 만큼 다시 나온다: 1초마다 1마리씩 30초(항구의 증원은 3초에 5마리까지라, 그보다 천천히 쓰러뜨리면 40마리가 유지된다).
  let total = 0, brute = false;
  for (let k = 0; k < 30; k++) {
    s = await step(1, 'return t.kill(1);');
    calls = Math.max(calls, s.calls); maxLive = Math.max(maxLive, s.maxLive);
    total = s.spawned;
    if (s.fresh.some((q) => q.type === 'brute')) brute = true;
    if (k === 12) await shot('harbor-reinforce');
  }
  ok('4. 쓰러뜨리면 그만큼 다시 나온다(30초 동안 30마리를 쓰러뜨려도 40마리 가까이 유지된다)', total >= 25 && s.alive >= 36 && s.killed >= 28, `나온 수 ${total}, 쓰러뜨린 수 ${s.killed}, 살아 있는 좀비 ${s.alive}`);
  ok('4. 살아 있는 좀비(쓰러져 누운 것 포함)는 40마리를 넘지 않는다', maxLive <= 40, `가장 많을 때 ${maxLive}`);
  ok('7. 항구(스테이지 10)에서는 다섯 번째 무리에 덩치가 섞인다', brute && s.groups >= 5, `무리 ${s.groups}번, 덩치 ${brute ? '나옴' : '안 나옴'}`);
  ok('11. 증원이 계속 나오는 동안에도 그리기 호출이 150 이하다(필터·모델 켠 채)', calls > 0 && calls <= 150 && s.drawn >= s.alive, `${calls}번, 그린 수 ${s.drawn}`);

  // ════ 끄기(?reinforce=0): 다른 단계 점검이 쓰는 방식 ════
  await page.goto(url + 'index.html?start=mission&map=alley&reinforce=0', { timeout: 120000 });
  await ready('alley');
  await helpers();
  s = await step(6, 't.clear(); return t.watcher();');
  ok('10. ?reinforce=0으로 열면 들켜도 나오지 않는다', s.made >= 0 && !s.enabled && s.alerts >= 1 && s.spawned === 0 && !s.tag && s.alive === 1, `나온 수 ${s.spawned}, 좀비 ${s.alive}`);

  ok('11. 콘솔 오류·경고 0건', logs.length === 0, logs.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
