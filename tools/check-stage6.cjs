// 6단계 점검(design/plan-stage6.md 6번): 자동 조준과 은폐.
// 기본 설정 그대로(주인공·좀비 모델, 화면 필터, 자동조준 켬) 폰 터치로 뒷골목 스테이지에서 확인한다. 규칙 자체는 tests/autoaim.test.js·tests/stealth.test.js가 본다.
//   node tools/check-stage6.cjs          (Playwright 필요, 10~15분)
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
      alert(i) { S.setAlert(r.world, r.world.zombies.list[i], false); },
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
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `s6-${name}.png`) }); };
  const center = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, sel);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1 })) });
  const W = Math.PI; // 서쪽(라디안)
  const N = -Math.PI / 2; // 북쪽

  let s = await step(5);
  ok('준비: 뒷골목 임무가 열리고 "자동조준" 단추가 켜져 있다', s.mode === 'mission' && s.setting === true && s.toggleOn && s.weapon === 'pistol', `상태 ${s.mode}, 무기 ${s.weapon}, 좀비 ${s.zs.length}마리`);

  // ── 12. 시야 부채꼴이 은폐물에서 끊긴다(실제 배치 그대로): 부채꼴의 모든 꼭짓점까지 좀비에게서 막힘없이 보여야 한다 ──
  const fans = await page.evaluate(() => {
    const r = window.__range, w = r.world, V = r.config.stealth.vision, v = r.zombiesView;
    const pos = v.coneMesh.geometry.attributes.position.array;
    const per = pos.length / 3 / r.config.limits.zombies;
    const calm = w.zombies.list.filter((q) => q.live && !q.dying && q.state !== 'alert' && q.takedown < 0);
    let through = 0, clipped = 0, shortest = V.range, total = 0;
    calm.forEach((q, slot) => {
      const ox = pos[slot * per * 3], oz = pos[slot * per * 3 + 2];
      let cut = false;
      for (let k = 1; k < per; k++) {
        const x = pos[(slot * per + k) * 3], zz = pos[(slot * per + k) * 3 + 2];
        const len = Math.hypot(x - ox, zz - oz);
        total += 1;
        if (len < V.range - 0.05) cut = true;
        if (len < shortest) shortest = len;
        if (len > V.range + 0.01) through += 1;
        const k2 = Math.max(0, (len - 0.03) / Math.max(len, 1e-6)); // 끝점 바로 앞까지
        if (!window.__t.S.sightClear(w.targets.solids, ox, oz, ox + (x - ox) * k2, oz + (zz - oz) * k2)) through += 1;
      }
      if (cut) clipped += 1;
    });
    return { fans: v.coneMesh.count, calm: calm.length, per, through, clipped, shortest, total, range: V.range, draw: v.coneMesh.geometry.drawRange.count };
  });
  ok('12. 시야 부채꼴이 건물·상자·방벽·담에서 끊겨 그려진다(뒤쪽으로 뚫고 나가지 않는다)', fans.fans === fans.calm && fans.fans >= 6 && fans.through === 0 && fans.clipped >= 4 && fans.draw === fans.fans * (fans.per - 2) * 3,
    `부채꼴 ${fans.fans}개(꼭짓점 ${fans.total}개) 가운데 은폐물을 뚫은 꼭짓점 ${fans.through}개, 끊긴 부채꼴 ${fans.clipped}개, 가장 짧은 변 ${fans.shortest.toFixed(2)}m / ${fans.range}m`);
  await shot('fans');

  // ── 1·8. 사거리 안의 좀비에 조준 고리가 붙고 사수가 그쪽을 본다. 그것만으로는 깨지 않는다 ──
  s = await step(40, `t.clear(); t.put(-13, 23, ${N}); return t.spawn('brute', -7, 23, 0);`);
  const A = s.made;
  ok('1. 좀비가 사거리 안에 들어오고 가려지지 않으면 조준 고리가 그 좀비에 붙고, 사수가 그쪽을 본다', s.lock === A && s.ring && s.mark && near(s.ringX, -7, 0.1) && near(s.ringZ, 23, 0.1) && turn(s.aim, 0) < 0.02,
    `표적 ${s.lock}번(좀비 ${A}번), 고리 (${f1(s.ringX)}, ${f1(s.ringZ)}), 사수 방향 ${(s.aim * 180 / Math.PI).toFixed(0)}°(동쪽 = 0°)`);
  await shot('lock');
  const hp0 = z(s, A).hp;
  s = await step(300);
  ok('8. 자동 조준만으로는(쏘지 않으면) 좀비가 깨지 않는다', z(s, A).state === 'idle' && s.alerts === 0 && s.suspects === 0 && s.lock === A && z(s, A).hp === hp0, `5초 뒤 좀비 상태 ${z(s, A).state}, 발견 ${s.alerts}`);

  // ── 2. 끌지 않고 "발사"만 눌러도 옆·뒤의 좀비에 맞는다 ──
  const hits = [];
  for (const [name, x, zz] of [['옆(동쪽)', -7, 23], ['뒤(남쪽을 보다가 북쪽 좀비)', -13, 19.4], ['비스듬히 뒤', -9.5, 20.4]]) {
    s = await step(2, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${name.startsWith('뒤') ? Math.PI / 2 : N}); return t.spawn('brute', ${x}, ${zz}, ${Math.atan2(zz - 23, x + 13) * 180 / Math.PI});`);
    const id = s.made, before = z(s, id).hp;
    await tap('#btn-fire');
    s = await step(20);
    hits.push({ name, lost: before - z(s, id).hp, aim: s.aim, want: Math.atan2(zz - 23, x + 13) });
  }
  ok('2. "발사"를 누르면(끌지 않고) 탄이 그 좀비에 맞는다 — 좀비가 옆·뒤에 있어도', hits.every((h) => h.lost > 0 && turn(h.aim, h.want) < 0.03), hits.map((h) => `${h.name} 피해 ${h.lost}`).join(', '));

  // ── 3. 사거리 밖·은폐물 뒤는 잡지 않는다. 무기를 바꾸면 사거리가 바뀐다 ──
  s = await step(20, `t.clear(); t.gun('pistol'); t.put(-14.3, 24.4, ${N}); return t.spawn('walker', -4.3, 24.4, 0);`); // 10m
  const far = s.made, byPistol = s.lock, pistolReach = s.reach;
  s = await step(20, `t.gun('shotgun');`);
  const byShotgun = s.lock, shotgunReach = s.reach;
  s = await step(20, `t.gun('rifle');`);
  const byRifle = s.lock;
  // 담(x -7.5, z 18~22) 너머의 좀비: 5m 거리지만 가려져 있다.
  s = await step(30, `t.clear(); t.gun('pistol'); t.put(-10, 20, ${N}); return t.spawn('brute', -5, 20, 0);`);
  const behind = s.lock;
  s = await step(30, `t.put(-10, 24.5, ${N}); const q = r.world.zombies.list[${s.made}]; q.x = -5; q.z = 24.2; q.prevX = -5; q.prevZ = 24.2; q.homeX = -5; q.homeZ = 24.2;`);
  ok('3. 사거리 밖이거나 은폐물 뒤의 좀비는 잡지 않는다. 무기를 바꾸면 사거리가 그 무기 것으로 바뀐다',
    byPistol === far && byShotgun === -1 && byRifle === far && behind === -1 && s.lock === s.zs[0].i,
    `10m 좀비: 소음 권총(${pistolReach.toFixed(1)}m) ${byPistol >= 0 ? '잡음' : '안 잡음'}, 산탄총(${shotgunReach.toFixed(1)}m) ${byShotgun >= 0 ? '잡음' : '안 잡음'}, 돌격소총 ${byRifle >= 0 ? '잡음' : '안 잡음'} / 담 뒤 5m ${behind >= 0 ? '잡음' : '안 잡음'} → 담 옆으로 나오면 ${s.lock >= 0 ? '잡음' : '안 잡음'}`);

  // ── 4. 쫓아오는 좀비가 먼저 ──
  s = await step(10, `t.clear(); t.gun('pistol'); t.put(-13, 23.4, ${N}); const a = t.spawn('walker', -10, 24.3, 0); const b = t.spawn('brute', -5.5, 23, 0); return [a, b];`);
  const [calm, chaser] = s.made, first = s.lock;
  s = await step(3, `t.alert(${chaser});`);
  ok('4. 쫓아오는 좀비가 있으면 더 가까운 평소 좀비보다 먼저 잡는다', first === calm && s.lock === chaser && z(s, chaser).state === 'alert', `평소: ${first}번(3m) → 7.5m 좀비가 쫓아오자 ${s.lock}번`);
  await shot('alert-first');

  // ── 5. 표적이 죽으면 다음 좀비로, 없으면 고리가 사라지고 걷는 방향을 본다 ──
  s = await step(10, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); const a = t.spawn('walker', -10, 23, 0); const b = t.spawn('walker', -13, 18.8, -90); return [a, b];`);
  const [k1, k2] = s.made;
  const firstLock = s.lock;
  let taps = 0;
  while (!z(s, k1).dying && z(s, k1).state !== 'gone' && taps < 8) { await tap('#btn-fire'); s = await step(30); taps += 1; }
  const afterKill = s.lock, k1dead = z(s, k1).dying || z(s, k1).state === 'gone';
  while (!z(s, k2).dying && z(s, k2).state !== 'gone' && taps < 16) { await tap('#btn-fire'); s = await step(30); taps += 1; }
  const k2dead = z(s, k2).dying || z(s, k2).state === 'gone';
  // 이동 스틱을 왼쪽(서쪽)으로 민다 → 표적이 없으니 걷는 방향을 본다.
  const stick = await center('#zone-move');
  await finish();
  await touch('touchStart', [stick]);
  await touch('touchMove', [{ x: stick.x - 45, y: stick.y }]);
  s = await step(40);
  await touch('touchEnd', []);
  ok('5. 표적이 죽으면 다음 좀비로 넘어가고, 없으면 고리가 사라지고 걷는 방향을 본다', firstLock === k1 && k1dead && afterKill === k2 && k2dead && s.lock === -1 && !s.ring && !s.mark && turn(s.aim, W) < 0.1,
    `${firstLock}번(3m) → 쓰러뜨림 → ${afterKill}번(4.2m) → 쓰러뜨림(${taps}발) → 표적 ${s.lock}, 고리 ${s.ring ? '보임' : '없음'}, 서쪽으로 걷는 중 방향 ${(s.aim * 180 / Math.PI).toFixed(0)}°`);
  await step(5);

  // ── 6. 손 조준이 우선. 저격총은 자동 조준 없음 ──
  s = await step(20, `t.clear(); t.gun('pistol'); t.put(-13, 23, 0); return t.spawn('brute', -7, 23, 0);`);
  const D = s.made, dHp = z(s, D).hp, lockBefore = s.lock;
  const fire = await center('#btn-fire');
  await finish();
  await touch('touchStart', [fire]);
  await touch('touchMove', [{ x: fire.x, y: fire.y - 70 }]); // 위(북쪽)로 끈다
  s = await step(40);
  const dragLock = s.lock, dragAim = s.aim, dragHp = z(s, D).hp, dragRing = s.ring;
  await touch('touchEnd', []);
  s = await step(20);
  const backLock = s.lock;
  s = await step(40, `t.gun('sniper');`);
  const sniperLock = s.lock, sniperRing = s.ring, sniperAim = s.aim;
  await tap('#btn-scope');
  s = await step(40);
  const scoped = s.scoped, scopeLock = s.lock;
  await tap('#btn-scope');
  s = await step(20);
  const unscoped = !s.scoped;
  s = await step(20, `t.gun('smg');`);
  ok('6. "발사"를 누른 채 끌면 손 조준이 우선한다. 저격총을 들면(3인칭·조준경 모두) 자동 조준이 없다',
    lockBefore === D && dragLock === -1 && !dragRing && turn(dragAim, N) < 0.05 && dragHp === dHp && backLock === D
    && sniperLock === -1 && !sniperRing && scoped && scopeLock === -1 && unscoped && s.lock === D,
    `끄는 동안 표적 ${dragLock}, 방향 ${(dragAim * 180 / Math.PI).toFixed(0)}°(북쪽 = -90°), 동쪽 좀비 피해 ${dHp - dragHp} → 떼면 ${backLock}번 / 저격총 3인칭 표적 ${sniperLock}(방향 ${(sniperAim * 180 / Math.PI).toFixed(0)}° 그대로), 조준경 ${scoped ? '켜짐' : '안 켜짐'} 표적 ${scopeLock} → 기관단총 ${s.lock}번`);

  // ── 7. "자동조준"을 끄면 예전처럼 ──
  await tap('#settings [data-key="autoAim"]');
  s = await step(30, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); return t.spawn('brute', -7, 23, 0);`);
  const E = s.made, eHp = z(s, E).hp;
  const offSetting = s.setting, offToggle = s.toggleOn, offLock = s.lock, offRing = s.ring;
  await tap('#btn-fire');
  s = await step(20);
  const offHp = z(s, E).hp, offAim = s.aim;
  await tap('#settings [data-key="autoAim"]');
  s = await step(30);
  ok('7. "자동조준" 단추를 끄면 예전처럼 동작한다(표적·고리 없음, 보던 쪽으로 쏜다). 다시 켜면 돌아온다',
    offSetting === false && !offToggle && offLock === -1 && !offRing && offHp === eHp && turn(offAim, N) < 0.02 && s.setting === true && s.toggleOn && s.lock === E,
    `끔: 표적 ${offLock}, 발사 뒤 좀비 피해 ${eHp - offHp}, 방향 ${(offAim * 180 / Math.PI).toFixed(0)}° → 켬: 표적 ${s.lock}번`);

  // ── 9~11. 쫓기다가 숨는다: 좀비 (3, 25) ↔ 사수 (-5, 25). 숨는 자리는 담(x -7.5, z 18~22) 뒤 (-8.3, 19) ──
  s = await step(3, `t.clear(); t.gun('pistol'); t.put(-5, 24.5, ${N}); const a = t.spawn('walker', 3, 24.5, 180); t.alert(a); return a;`);
  const C = s.made;
  const chasing = z(s, C).state === 'alert' && z(s, C).sees && s.chasers === 1 && /^발견됨!/.test(s.status), x0 = z(s, C).x, z0 = z(s, C).z;
  const toSeen0 = Math.hypot(x0 + 5, z0 - 24.5);
  s = await step(150, `t.put(-8.3, 19, ${N});`); // 2.5초
  const q9 = z(s, C);
  await shot('lost');
  ok('9. 쫓기다가 은폐물 뒤로 시야를 끊으면, 좀비는 마지막으로 본 자리로 간다(숨은 내 자리로 곧장 오지 않는다)',
    chasing && q9.state === 'alert' && q9.search && !q9.sees && near(q9.seenX, -5, 0.05) && near(q9.seenZ, 24.5, 0.2) && Math.hypot(q9.x + 5, q9.z - 24.5) < toSeen0 - 2 && s.alerts === 1 && s.chasers === 0 && /^놓침 · /.test(s.status) && /lost/.test(s.barClass) && s.lock === -1,
    `좀비가 기억하는 자리 (${f1(q9.seenX)}, ${f1(q9.seenZ)})(내가 숨은 자리는 (-8.3, 19)). 2.5초 뒤 좀비 (${f1(q9.x)}, ${f1(q9.z)}) ← (${f1(x0)}, ${f1(z0)}), 그 자리까지 ${toSeen0.toFixed(1)}m → ${Math.hypot(q9.x + 5, q9.z - 24.5).toFixed(1)}m. 표시 "${s.status}"`);
  let waited = 0;
  while (z(s, C).state === 'alert' && waited < 600) { s = await step(30); waited += 30; }
  const q10 = z(s, C), giveUpAt = (150 + waited) / 60, status10 = s.status;
  const looking = q10.state === 'suspect' && q10.task === 'look' && Math.hypot(q10.x + 5, q10.z - 24.5) <= 1.2 && s.alerts === 0;
  // 11: 둘러보는 좀비의 코앞에 나선다 → 다시 쫓는다.
  s = await step(60, `const q = r.world.zombies.list[${C}]; t.put(q.x + Math.cos(q.facing) * 2, q.z + Math.sin(q.facing) * 2, ${N});`);
  const again = z(s, C).state === 'alert' && s.alerts === 1;
  ok('11. 둘러보는 중에 다시 보이면 다시 쫓는다', looking && again, `둘러보던 좀비 앞 2m에 서자 상태 ${z(s, C).state}, 표시 "${s.status}"`);
  // 10: 다시 숨는다 → 마지막으로 본 자리에서 둘러본 뒤 순찰로 돌아가고 표시가 풀린다.
  s = await step(2, `const q = r.world.zombies.list[${C}]; q.x = 3; q.z = 24.5; q.prevX = 3; q.prevZ = 24.5; t.put(-5, 24.5, ${N});`);
  s = await step(30);
  s = await step(30, `t.put(-8.3, 19, ${N});`);
  waited = 0;
  while (z(s, C).state === 'alert' && waited < 600) { s = await step(30); waited += 30; }
  const lookStatus = s.status, lookState = z(s, C).state;
  waited = 0;
  while (z(s, C).state !== 'idle' && waited < 400) { s = await step(30); waited += 30; }
  const q10b = z(s, C);
  ok('10. 그 자리에서 못 찾으면 둘러본 뒤 순찰로 돌아가고, "발견됨!" 표시가 풀린다',
    looking && giveUpAt < 8 && lookState === 'suspect' && /^의심받는 중/.test(lookStatus) && q10b.state === 'idle' && q10b.task === 'return' && s.alerts === 0 && !/발견됨|놓침/.test(s.status) && !/spotted/.test(s.barClass) && s.hp === 100,
    `숨은 뒤 ${giveUpAt.toFixed(1)}초에 (${f1(q10.x)}, ${f1(q10.z)})에서 둘러봄("${status10}") → 다시 숨자 "${lookStatus}" → 돌아감(${q10b.task}), 표시 "${s.status}"`);

  // ── 13. 은폐물 뒤에 숨어 있으면 "숨음", 30초를 있어도 들키지 않는다 ──
  s = await step(30, `t.clear(); t.gun('pistol'); t.put(-9.2, 20, ${N}); return t.spawn('walker', -4, 20, 180);`); // 담 너머 5m, 좀비는 이쪽을 본다
  const H = s.made, hidden0 = s.hidden, status13 = s.status, class13 = s.barClass;
  await shot('hiding');
  s = await step(1800);
  const q13 = z(s, H), still = q13.state === 'idle' && q13.gauge === 0 && s.spotted === 0 && s.alerts === 0 && s.hidden;
  s = await step(40, `t.put(-9.2, 23.6, ${N});`); // 담 옆으로 나온다
  ok('13. 은폐물 뒤에 숨어 있는 동안 "숨음" 표시가 뜨고, 30초를 있어도 들키지 않는다', hidden0 && /^숨음 · 탈출 지점까지 \d+m$/.test(status13) && /hiding/.test(class13) && still && !s.hidden && !/^숨음/.test(s.status) && z(s, H).gauge > 0,
    `표시 "${status13}", 30초 뒤 좀비 ${q13.state}(게이지 ${q13.gauge}) → 담 옆으로 나오면 "${s.status}"(게이지 ${z(s, H).gauge.toFixed(2)})`);

  // ── 16(일부). 그리기 호출·콘솔 ──
  s = await step(30, `t.clear(); t.gun('pistol'); t.put(-13, 23, ${N}); t.spawn('walker', -7, 23, 0); t.spawn('runner', -9, 20.5, 0); t.spawn('brute', -11, 19.4, 0);`);
  await tap('#btn-fire');
  const s2 = await step(40);
  const calls = Math.max(s.calls, s2.calls);
  ok('16. 그리기 호출이 150 이하다(조준 고리·머리 위 표시·끊긴 부채꼴 포함, 필터·모델 켠 채)', calls > 0 && calls <= 150 && s.ring && s.mark, `${calls}번`);
  ok('16. 콘솔 오류·경고 0건', logs.length === 0, logs.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
