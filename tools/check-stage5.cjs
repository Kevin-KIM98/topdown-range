// 5단계 점검(design/plan-stage5.md 6번): 스테이지 진행과 스테이지별 화면.
// 기본 설정 그대로(주인공·좀비 모델, 화면 필터 켬) 폰 터치로 확인한다. 지도 배치(길·좀비 자리·시야)는 tests/stages.test.js가 본다.
//   node tools/check-stage5.cjs          (Playwright 필요, 10~20분)
//   STAGE_SHOTS=폴더 를 주면 스테이지별 화면 그림을 그 폴더에 남긴다.
//   STAGE_ONLY=alley,park 처럼 주면 그 스테이지의 화면 점검만 한다(진행 점검은 건너뛴다).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
const SHOTS = process.env.STAGE_SHOTS || '';
const ONLY = (process.env.STAGE_ONLY || '').split(',').filter(Boolean);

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

  // 한 페이지에 딸린 도우미
  const attach = (page, logs) => {
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver/.test(m.text())) logs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
    page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
    page.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`); });
    const ready = async () => {
      await page.waitForFunction(() => {
        const r = window.__range;
        return r && r.shooter.ready && r.zombiesView.model.ready && (!r.stage.surfaces || r.stage.surfaces.ready) && (!r.targetsView.places || r.targetsView.places.state.ready);
      }, null, { timeout: 180000 });
      await page.evaluate(async () => { window.__game = await import('./js/sim/game.js'); });
    };
    // 화면 갱신을 직접 돌린다(서버에 그래픽 장치가 없어 느리므로 시간을 고정 간격으로 흘린다). code = 돌리기 전에 실행할 코드.
    const step = (n, code = '') => page.evaluate(([count, src]) => {
      const r = window.__range;
      if (!window.__now) { r.renderer.setAnimationLoop(null); window.__now = performance.now() + 50; }
      if (src) (0, eval)(`(function (r) { ${src} })`)(r);
      let calls = 0;
      for (let i = 0; i < count; i++) { window.__now += 1000 / 60; r.frame(window.__now); calls = Math.max(calls, r.renderer.info.render.calls); }
      const w = r.world, shown = (id) => { const e = document.getElementById(id); return !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0; };
      const text = (id) => document.getElementById(id).textContent;
      return {
        map: r.mapId, mode: w.game.mode, menu: r.menuOpen, alive: w.zombies.alive, drawn: r.zombiesView.drawn, calls,
        hp: w.player.hp, px: w.player.x, pz: w.player.z, weapon: w.weapon.id, ammo: w.weapon.ammo, mag: w.weapon.cfg.magazine, grenades: w.grenades.count,
        spotted: w.stealth.spotted, time: w.game.time,
        cleared: r.progress.cleared, best: { ...r.progress.best }, unlockAll: r.progress.unlockAll, canSave: r.canSave,
        stagesShown: shown('stages'), menuShown: shown('menu'), resultShown: shown('result'), nextShown: shown('btn-next'),
        title: text('result-title'), sub: text('result-sub'), stats: text('result-stats'), stageLabel: text('result-stage'),
        toast: shown('toast') ? text('toast') : '',
        list: Array.from(document.querySelectorAll('#stage-list .stage')).map((b) => ({ open: !b.disabled, name: b.querySelector('b').textContent, sub: b.querySelector('span').textContent, cls: b.className })),
        cont: text('btn-continue'), note: text('stage-note'),
        surf: r.stage.surfaces ? { ready: r.stage.surfaces.ready, used: r.stage.surfaces.used } : null,
        places: r.targetsView.places ? { ...r.targetsView.places.counts, used: r.targetsView.places.state.used } : null,
      };
    }, [n, code]);
    const tap = async (sel) => { await page.evaluate(() => window.__range.renderer.getContext().finish()); await page.tap(sel, { timeout: 60000 }); };
    return { ready, step, tap };
  };
  const stages = await (async () => {
    const page = await (await browser.newContext()).newPage();
    await page.goto(url + 'index.html?start=practice&hero=0&post=0', { timeout: 120000 });
    await page.waitForFunction(() => window.__range && window.__range.stages, null, { timeout: 120000 });
    const list = await page.evaluate(() => window.__range.stages.map((s) => ({ ...s, zombies: s.ready ? window.__range.baseConfig.maps[s.id].mission.zombies.length : 0 })));
    await page.context().close();
    return list;
  })();
  const readyStages = stages.filter((s) => s.ready);
  console.log(`만들어진 스테이지: ${readyStages.map((s) => `${s.index + 1}.${s.name}`).join(', ')} (${readyStages.length}/10)`);

  // ════ 진행(기준 1~7): 저장이 비어 있는 새 브라우저에서 ════
  if (!ONLY.length) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const logs = [];
    const { ready, step, tap } = attach(page, logs);
    await page.goto(url + 'index.html', { timeout: 120000 });
    await ready();
    let s = await step(3);
    ok('처음에는 시작 화면이 뜬다', s.menu && s.menuShown && !s.stagesShown);
    await tap('#btn-play-mission');
    s = await step(2);
    const first = stages[0], second = stages[1];
    ok('1. "잠입 임무" → 스테이지 고르기 화면이 뜨고 10칸 가운데 1번만 열려 있다', s.stagesShown && !s.menuShown && s.menu && s.list.length === 10 && s.list[0].open && s.list.slice(1).every((b) => !b.open),
      `열린 칸 ${s.list.filter((b) => b.open).length}개, 2번 칸 "${s.list[1].sub}", 버튼 "${s.cont}"`);
    ok('   스테이지마다 장소 이름과 시간대가 적혀 있다', stages.every((st, i) => s.list[i].name === `${i + 1}${st.name}`) && s.list[0].sub === first.time, `1번 "${s.list[0].name}" / "${s.list[0].sub}"`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stages-first.png') });
    await tap('#stage-list [data-stage="0"]');
    await ready();
    s = await step(20);
    ok('   1번을 누르면 그 장소에서 임무가 시작된다', !s.menu && !s.stagesShown && s.map === first.id && s.mode === 'mission' && s.alive === first.zombies && s.hp === 100 && s.weapon === 'pistol',
      `맵 ${s.map}, 상태 ${s.mode}, 좀비 ${s.alive}, 안내 "${s.toast}"`);

    // 쓰러진다 → "다시 하기"
    s = await step(30, `const w = r.world; w.weapon.ammo = 3; w.grenades.count = 1; window.__game.hurtPlayer(w, 999, w.player.x, w.player.z);`);
    ok('3. 쓰러지면 실패 화면이 뜨고 "다음 스테이지" 단추는 없다', s.mode === 'lost' && s.resultShown && s.title === '임무 실패' && !s.nextShown && s.stageLabel === `스테이지 1 · ${first.name}`, `"${s.title}" / "${s.stageLabel}"`);
    await tap('#btn-restart');
    s = await step(20);
    ok('   "다시 하기" → 같은 스테이지가 처음 상태로 다시 시작된다', s.map === first.id && s.mode === 'mission' && s.hp === 100 && s.alive === first.zombies && s.ammo === s.mag && s.grenades > 1 && !s.resultShown,
      `체력 ${s.hp}, 탄 ${s.ammo}/${s.mag}, 수류탄 ${s.grenades}, 좀비 ${s.alive}`);
    const grenades0 = s.grenades;

    // 탈출 성공 → 다음 스테이지
    s = await step(40, `const w = r.world, E = r.config.mission.exit; w.weapon.ammo = 2; w.grenades.count = 0; w.player.hp = 35; w.player.x = E.x; w.player.z = E.z; w.player.prevX = E.x; w.player.prevZ = E.z;`);
    ok('2. 탈출 지점에 닿으면 성공 화면에 "다음 스테이지" 단추가 보인다', s.mode === 'won' && s.resultShown && s.title === '탈출 성공' && s.nextShown && /걸린 시간/.test(s.stats) && /새 기록/.test(s.stats),
      `"${s.title}" / "${s.stats}"`);
    ok('4. 깬 기록이 남고 다음 스테이지가 열린다', s.cleared === 1 && s.best[0] > 0, `깬 수 ${s.cleared}, 기록 ${s.best[0] && s.best[0].toFixed(2)}초`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stage-won.png') });
    await tap('#btn-next');
    await ready();
    s = await step(20);
    ok('   "다음 스테이지"를 누르면 다음 장소에서 임무가 시작된다', s.map === second.id && s.mode === 'mission' && s.alive === second.zombies && !s.resultShown, `맵 ${s.map}, 좀비 ${s.alive}, 안내 "${s.toast}"`);
    ok('7. 다음 스테이지는 체력·무기·탄·수류탄이 처음 상태다(앞 스테이지에서 쓴 것이 이어지지 않는다)', s.hp === 100 && s.weapon === 'pistol' && s.ammo === s.mag && s.grenades === grenades0,
      `체력 ${s.hp}, ${s.weapon} ${s.ammo}/${s.mag}, 수류탄 ${s.grenades}`);

    // 페이지를 다시 열어도 유지된다
    const canSave = s.canSave;
    await page.goto(url + 'index.html', { timeout: 120000 });
    await ready();
    await step(3);
    await tap('#btn-play-mission');
    s = await step(2);
    ok('4. 페이지를 다시 열어도 진행이 유지된다(1번 깸 → 2번까지 열림, 1번에 기록 표시)', canSave && s.cleared === 1 && s.list[0].open && s.list[1].open && s.list.slice(2).every((b) => !b.open) && /기록/.test(s.list[0].sub) && /이어 하기 · 2\./.test(s.cont),
      `저장 가능 ${canSave}, 열린 칸 ${s.list.filter((b) => b.open).length}개, 1번 "${s.list[0].sub}", 버튼 "${s.cont}"`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stages-saved.png') });
    await tap('#btn-unlock');
    s = await step(2);
    ok(`5. "전부 열기"를 켜면 만들어진 스테이지 ${readyStages.length}개를 모두 고를 수 있다(아직 없는 것은 "준비 중")`,
      s.unlockAll && stages.every((st, i) => s.list[i].open === st.ready && (st.ready || s.list[i].sub === '준비 중')), `열린 칸 ${s.list.filter((b) => b.open).length}개`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stages-unlocked.png') });
    // 마지막 스테이지(만들어져 있을 때만): 깨면 "모든 스테이지 완료"
    const last = stages[stages.length - 1];
    if (last.ready) {
      await step(1, `for (let i = 0; i < 9; i++) if (r.progress.best[i] === undefined) r.progress.best[i] = 60; r.progress.cleared = 9;`);
      await tap('#btn-stages-back');
      await tap('#btn-play-mission');
      await tap('#stage-list [data-stage="9"]');
      await ready();
      await step(10);
      s = await step(40, `const w = r.world, E = r.config.mission.exit; w.player.x = E.x; w.player.z = E.z; w.player.prevX = E.x; w.player.prevZ = E.z;`);
      ok('6. 10번을 깨면 "모든 스테이지 완료" 화면이 뜬다(가장 빠른 기록의 합)', s.mode === 'won' && s.title === '모든 스테이지 완료' && /합/.test(s.sub) && !s.nextShown && s.cleared === 10, `"${s.title}" / "${s.sub}"`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'stage-all-clear.png') });
    } else {
      console.log('· 6. "모든 스테이지 완료" 화면: 10번 스테이지가 아직 없어 확인하지 못함(5-C에서 확인)');
    }
    ok('진행 점검 중 콘솔 오류·경고 0건', logs.length === 0, logs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ════ 스테이지마다(기준 11·13·14·15): 기본 설정으로 열어 본다 ════
  for (const st of readyStages) {
    if (ONLY.length && !ONLY.includes(st.id)) continue;
    const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const logs = [];
    const { ready, step, tap } = attach(page, logs);
    const label = `${st.index + 1}. ${st.name}`;
    await page.goto(`${url}index.html?start=mission&map=${st.id}`, { timeout: 120000 });
    await ready();
    let s = await step(40);
    ok(`${label}: 열리고 임무가 시작된다(좀비 ${st.zombies}마리가 모두 그려진다)`, s.map === st.id && s.mode === 'mission' && s.alive === st.zombies && s.drawn === st.zombies && s.hp === 100,
      `상태 ${s.mode}, 좀비 ${s.alive}, 그린 수 ${s.drawn}`);
    ok(`${label}: 재질 그림이 입혀졌다`, !!s.surf && s.surf.used && (!s.places || s.places.used !== false), `바닥 ${s.surf && s.surf.used}, 장소 부품 ${JSON.stringify(s.places)}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `stage-${st.index + 1}-${st.id}.png`) });
    // 걸어 보고(위쪽으로 2초), 한 발 쏜다: 그리기 호출의 최대값을 잰다
    let calls = s.calls;
    s = await step(120);
    calls = Math.max(calls, s.calls);
    await tap('#btn-fire');
    s = await step(40);
    calls = Math.max(calls, s.calls);
    ok(`${label}: 그리기 호출이 150 이하다(필터·주인공·좀비 모델 켠 채)`, calls > 0 && calls <= 150, `${calls}번`);
    s = await step(40, `const w = r.world, E = r.config.mission.exit; w.player.x = E.x; w.player.z = E.z; w.player.prevX = E.x; w.player.prevZ = E.z;`);
    ok(`${label}: 탈출 지점에 닿으면 성공 화면이 뜬다`, s.mode === 'won' && s.resultShown && s.stageLabel === `스테이지 ${st.index + 1} · ${st.name}`, `"${s.title}" / "${s.stageLabel}"`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `stage-${st.index + 1}-${st.id}-exit.png`) });
    ok(`${label}: 콘솔 오류·경고 0건`, logs.length === 0, logs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
