// 9단계 점검(design/plan-stage9.md 5번): 저격 건물 옥상 오르내리기, 옥상 저격, 소음기 저격총, 좀비의 계단 이동.
// 기본 설정 그대로(주인공·좀비 모델, 화면 필터, 자동조준 켬) 폰 터치로 뒷골목에서 확인하고, 스테이지 10곳의 저격 건물을 한 번씩 올라가 본다.
// 규칙 자체는 tests/roof.test.js가 본다. 증원(8단계)은 끄고 돈다(?reinforce=0).
//   node tools/check-stage9.cjs          (Playwright 필요, 15~20분)
//   STAGE_SHOTS=폴더 를 주면 장면별 화면 그림을 그 폴더에 남긴다.
const http = require('http');
const fs = require('fs'); // (콘솔 기록에서 willReadFrequently 경고는 뺀다: 이 점검이 작은 지도의 점을 읽어서 나는 것이다)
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
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver|willReadFrequently/.test(m.text())) logs.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`${r.status()} ${r.url()}`); });

  const ready = (map) => page.waitForFunction((id) => {
    const r = window.__range;
    return r && r.mapId === id && r.shooter.ready && r.zombiesView.model.ready && (!r.stage.surfaces || r.stage.surfaces.ready) && (!r.targetsView.places || r.targetsView.places.state.ready);
  }, map, { timeout: 180000 });
  // 장면을 차리는 도우미. 맵을 새로 열 때마다 다시 넣는다(세계가 새로 만들어진다).
  const helpers = () => page.evaluate(async () => {
    const Z = await import('./js/sim/zombies.js');
    const S = await import('./js/sim/stealth.js');
    const r = window.__range;
    const w = r.world;
    const log = [];
    // 사건 기록: 규칙이 사건을 비우기 직전에 옮겨 적는다.
    const ev = w.events, clear = ev.clear.bind(ev);
    ev.clear = () => { for (let i = 0; i < ev.count; i++) { const e = ev.items[i]; log.push({ type: e.type, t: w.time, index: e.index, x: e.x, y: e.y, z: e.z, radius: e.radius, material: e.material, hit: e.hit }); } clear(); };
    window.__t = {
      S, Z, log,
      keepHp: true,
      clear() { Z.resetZombies(w.zombies); S.resetStealth(w.stealth); w.autoAim.index = -1; w.player.hp = 100; w.player.lastHitAt = -Infinity; log.length = 0; },
      // 사수를 옮긴다. level 1 = 옥상.
      put(x, z, level = 0) { const p = w.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; p.level = level; p.y = level ? w.roof.height : 0; p.climb = 0; p.inside = 0; },
      spawn(type, x, z, face, level = 0) { const q = Z.spawnZombie(w, type, x, z, { face }); q.level = level; return q.index; },
      gun(id) { const ar = w.arsenal, i = ar.slots.findIndex((s) => s.id === id); ar.current = i; ar.switchLeft = 0; w.weapon = ar.slots[i]; w.weapon.ammo = w.weapon.cfg.magazine; },
      // 조준경 시선을 (x, y, z)로 돌린다.
      look(x, y, z) { const p = w.player, eye = w.config.scope.eyeHeight + p.y; const dx = x - p.x, dz = z - p.z; r.input.scope.yaw = Math.atan2(dz, dx); r.input.scope.pitch = Math.atan2(y - eye, Math.hypot(dx, dz)); },
      // 옥상 남쪽 난간 앞의 자리(계단실을 피해서)
      edge() { const f = w.roof, h = f.hut; return { x: h.maxX + 1.2 <= f.maxX - 0.5 ? h.maxX + 1.2 : h.minX - 1.2, z: f.maxZ - 0.5 }; },
      hold(sel, on) {
        const el = document.querySelector(sel), b = el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent(on ? 'pointerdown' : 'pointerup', { pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2, bubbles: true, cancelable: true }));
      },
    };
  });
  // 화면 갱신을 직접 돌린다(서버에 그래픽 장치가 없어 느리므로 시간을 고정 간격으로 흘린다). sec = 게임 시간(초), code = 돌리기 전에 실행할 코드.
  const step = (sec, code = '') => page.evaluate(([seconds, src]) => {
    const r = window.__range, t = window.__t;
    if (!window.__now || window.__loopFor !== r.renderer) { r.renderer.setAnimationLoop(null); window.__now = performance.now() + 50; window.__loopFor = r.renderer; }
    let made;
    if (src) made = (0, eval)(`(function (r, t) { ${src} })`)(r, t);
    let calls = 0;
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) {
      if (t.keepHp) r.world.player.hp = 100;
      window.__now += 1000 / 60; r.frame(window.__now);
      calls = Math.max(calls, r.renderer.info.render.calls);
    }
    const w = r.world, p = w.player, f = w.roof, st = w.stealth;
    const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const btn = document.getElementById('btn-climb');
    const others = ['btn-takedown', 'btn-weapon', 'btn-grenade', 'btn-reload', 'btn-fire', 'btn-scope', 'btn-zoom', 'minimap', 'mission-bar', 'btn-menu', 'zone-move']
      .map((id) => document.getElementById(id)).filter((el) => shown(el) && el.id !== 'zone-move').map((el) => ({ id: el.id, ...box(el) }));
    return {
      made, calls, mode: w.game.mode, time: w.time, map: r.mapId,
      px: p.x, pz: p.z, py: p.y, level: p.level, climb: p.climb, inside: p.inside, hp: p.hp, scoped: p.scoped, weapon: w.weapon.id,
      action: f ? f.action : null, btn: shown(btn), btnText: document.getElementById('climb-text').textContent, btnBox: box(btn), others,
      veil: document.getElementById('climb-veil').classList.contains('on'), veilText: document.getElementById('climb-veil-text').textContent,
      status: document.getElementById('mission-status').textContent, toast: document.getElementById('toast').textContent,
      zoom: document.getElementById('zoom-text').textContent, alerts: st.alerts, hits: w.stats.hits, shots: w.stats.shots,
      shooterY: r.shooter.group.position.y, shooterShown: r.shooter.group.visible, suppressor: r.shooter.suppressor.visible,
      camY: r.followCam.camera.position.y,
      zs: w.zombies.list.filter((q) => q.live).map((q) => ({ i: q.index, type: q.type, x: q.x, z: q.z, level: q.level, inside: q.inside, state: q.state, hp: q.hp, dying: q.dying, sees: q.sees })),
      log: t.log.splice(0),
      vw: innerWidth, vh: innerHeight,
    };
  }, [sec, code]);
  const finish = () => page.evaluate(() => window.__range.renderer.getContext().finish());
  const tap = async (sel) => { await finish(); await page.tap(sel, { timeout: 60000 }); };
  const shot = async (name) => { if (!SHOTS) return; await finish(); await page.screenshot({ path: path.join(SHOTS, `s9-${name}.png`), timeout: 180000 }); };
  const apart = (a, b) => a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
  const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;
  let calls = 0;
  const run = async (sec, code) => { const s = await step(sec, code); calls = Math.max(calls, s.calls); return s; };

  // ════ 뒷골목 ════
  await page.goto(url + 'index.html?start=mission&map=alley&reinforce=0', { timeout: 120000 });
  await ready('alley');
  await helpers();
  const F = await page.evaluate(() => { const f = window.__range.world.roof, c = window.__range.config; return { door: f.door, stair: f.stair, lb: f.ladderBase, lt: f.ladderTop, minX: f.minX, maxX: f.maxX, minZ: f.minZ, maxZ: f.maxZ, hut: f.hut, h: f.height, solid: { minX: f.solid.minX, maxX: f.solid.maxX, minZ: f.solid.minZ, maxZ: f.solid.maxZ, x: f.solid.x, z: f.solid.z }, R: c.roof, centerY: c.scope.centerY, range: c.weapons.types.sniper.range, zooms: c.scope.zooms, noise: c.stealth.noise.sniper, edge: window.__t.edge() }; });

  // ── 2. 문 앞에서만 "올라가기" ──
  let s = await run(0.5, `t.clear(); t.put(${F.door.x + F.door.nx * 3}, ${F.door.z + F.door.nz * 3});`);
  const far = s;
  s = await run(0.5, `t.put(${F.door.x}, ${F.door.z});`);
  const atDoor = s;
  await shot('alley-door');
  ok('2. 문에서 떨어져 있으면 단추가 없고, 문 앞에 서면 "올라가기"가 뜬다', !far.btn && far.action === '' && atDoor.btn && atDoor.action === 'up' && atDoor.btnText === '올라가기', `3m 밖 ${far.btn ? '보임' : '없음'} → 문 앞 "${atDoor.btnText}"`);
  ok('11. 오르내리기 단추가 화면 안에 있고 다른 단추·지도·상태 표시와 겹치지 않는다', atDoor.btnBox.l >= 0 && atDoor.btnBox.r <= atDoor.vw && atDoor.others.every((o) => apart(atDoor.btnBox, o)) && atDoor.btnBox.w >= 80 && atDoor.btnBox.h >= 44,
    `단추 ${Math.round(atDoor.btnBox.l)}~${Math.round(atDoor.btnBox.r)} × ${Math.round(atDoor.btnBox.t)}~${Math.round(atDoor.btnBox.b)} / 겹침 ${atDoor.others.filter((o) => !apart(atDoor.btnBox, o)).map((o) => o.id).join(',') || '없음'}`);
  await tap('#btn-climb');
  s = await run(1.0);
  const mid = s;
  await shot('alley-stairs');
  s = await run(F.R.climbTime - 1.0 + 0.1);
  const up = s;
  ok('2. 터치로 누르면 2초 뒤 옥상 계단실 앞에 선다(그동안 화면이 어두워지고 사수는 보이지 않는다)', mid.climb > 0 && mid.inside > 0 && mid.veil && /올라가는/.test(mid.veilText) && !mid.shooterShown && !mid.btn
    && up.level === 1 && near(up.px, F.stair.x) && near(up.pz, F.stair.z) && near(up.py, F.h) && !up.veil && up.shooterShown && near(up.shooterY, F.h),
    `1초 뒤 ${mid.veil ? '가림막' : '가림막 없음'} "${mid.veilText}" → 옥상 높이 ${up.py}m, 사수 그림 높이 ${up.shooterY.toFixed(2)}m`);
  // 난간 밖으로 나가지 못한다: 네 방향으로 끝까지 걸어 본다(PC 키).
  let inside = true;
  for (const key of ['KeyD', 'KeyS', 'KeyA', 'KeyW']) {
    await page.keyboard.down(key);
    s = await run(4);
    await page.keyboard.up(key);
    if (!(s.level === 1 && s.px >= F.minX + 0.3 && s.px <= F.maxX - 0.3 && s.pz >= F.minZ + 0.3 && s.pz <= F.maxZ - 0.3)) inside = false;
  }
  await shot('alley-roof');
  ok('2. 옥상에 서면 상태 표시에 "옥상"이 뜨고 카메라가 따라 올라간다', /^옥상/.test(up.status) && near(s.camY, atDoor.camY + F.h, 0.2), `"${up.status}", 카메라 높이 ${atDoor.camY.toFixed(1)} → ${s.camY.toFixed(1)}`);
  ok('2. 옥상에서는 난간 밖으로 나가지 못한다(네 방향으로 4초씩 걸어도 옥상 안)', inside && s.level === 1, `끝 자리 (${s.px.toFixed(1)}, ${s.pz.toFixed(1)}), 옥상 ${F.minX}~${F.maxX} × ${F.minZ}~${F.maxZ}`);

  // ── 3. 내려가기(계단)와 사다리 ──
  s = await run(0.4, `t.put(${F.stair.x}, ${F.stair.z}, 1);`);
  const atStair = s;
  await tap('#btn-climb');
  s = await run(F.R.climbTime + 0.1);
  ok('3. 계단실 앞 "내려가기": 2초 뒤 문 앞에 선다', atStair.btn && atStair.btnText === '내려가기' && s.level === 0 && near(s.px, F.door.x) && near(s.pz, F.door.z) && near(s.py, 0), `"${atStair.btnText}" → (${s.px.toFixed(1)}, ${s.pz.toFixed(1)}) 높이 ${s.py}`);
  s = await run(0.4, `t.put(${F.lb.x}, ${F.lb.z});`);
  const atBase = s;
  await page.keyboard.press('KeyC'); // PC 키
  s = await run(F.R.ladderTime / 2);
  const onLadder = s;
  await shot('alley-ladder');
  s = await run(F.R.ladderTime / 2 + 0.1);
  const topS = s;
  ok('3·11. 사다리 아래에서 C 키: 사다리를 타고 1.2초 뒤 옥상에 선다(오르는 동안 사수가 보이고 높이가 바뀐다)', atBase.btn && atBase.btnText === '사다리' && atBase.action === 'ladderUp' && onLadder.climb > 0 && onLadder.inside === 0 && onLadder.shooterShown && onLadder.py > 0.3 && onLadder.py < F.h - 0.3
    && topS.level === 1 && near(topS.px, F.lt.x) && near(topS.pz, F.lt.z), `오르는 중 높이 ${onLadder.py.toFixed(1)}m → (${topS.px.toFixed(1)}, ${topS.pz.toFixed(1)})`);
  s = await run(0.3);
  const atTop = s;
  await tap('#btn-climb');
  s = await run(F.R.ladderTime + 0.1);
  const gap = Math.max(F.solid.minX - s.px, s.px - F.solid.maxX, F.solid.minZ - s.pz, s.pz - F.solid.maxZ);
  ok('3. 사다리 위에서 누르면 1.2초 뒤 건물 바깥 사다리 아래에 선다', atTop.action === 'ladderDown' && s.level === 0 && near(s.px, F.lb.x) && near(s.pz, F.lb.z) && gap > 0.5, `(${s.px.toFixed(1)}, ${s.pz.toFixed(1)}), 벽에서 ${gap.toFixed(1)}m`);

  // ── 5·6. 저격총: 사거리·줌·소음기 ──
  s = await run(0.5, `t.clear(); t.put(${F.edge.x}, ${F.edge.z}, 1); t.gun('sniper'); r.world.player.aim = Math.PI / 2;`);
  ok('6. 저격총을 들면 총구에 소음기가 보인다(다른 무기는 없다)', s.suppressor && s.weapon === 'sniper', `소음기 ${s.suppressor ? '보임' : '없음'}`);
  await shot('alley-edge-sniper');
  await tap('#btn-scope');
  s = await run(0.4);
  const z1 = s.zoom;
  await tap('#btn-zoom'); s = await run(0.2); const z2 = s.zoom;
  await tap('#btn-zoom'); s = await run(0.2); const z3 = s.zoom;
  await tap('#btn-zoom'); s = await run(0.2); const z4 = s.zoom;
  ok('5. 줌이 ×2 → ×4 → ×8 → ×2로 돈다. 저격총 사거리는 120m', s.scoped && z1 === '×2' && z2 === '×4' && z3 === '×8' && z4 === '×2' && F.range === 120, `${z1} ${z2} ${z3} ${z4}, 사거리 ${F.range}m`);

  // ── 4. 옥상에서 조준경으로 내려다보고 쏜다 ──
  // 건물 남쪽 방벽(높이 1m) 너머의 좀비: 십자선을 가슴에 두고 쏘면 맞는다.
  const B = await page.evaluate(([ex, ez]) => {
    const w = window.__range.world, f = w.roof;
    const b = w.targets.solids.filter((o) => o.active && o.kind === 'barrier' && o.minZ > f.solid.maxZ && o.minZ < f.solid.maxZ + 8 && Math.abs(o.x - ex) < 4).sort((a, c) => Math.abs(a.x - ex) - Math.abs(c.x - ex))[0];
    const tall = w.targets.solids.filter((o) => o.active && o.kind === 'building' && o !== f.solid && o.minZ > f.solid.maxZ + 3 && o.height >= 2.6 && ex > o.minX - 3 && ex < o.maxX + 3).sort((a, c) => a.minZ - c.minZ)[0];
    return { barrier: b ? { x: b.x, maxZ: b.maxZ, h: b.height } : null, tall: tall ? { x: Math.max(tall.minX + 1, Math.min(tall.maxX - 1, ex)), maxZ: tall.maxZ, h: tall.height } : null };
  }, [F.edge.x, F.edge.z]);
  s = await run(0.3, `t.clear(); window.__zi = t.spawn('walker', ${B.barrier.x}, ${B.barrier.maxZ + 0.9}, 90); t.look(${B.barrier.x}, 1.05, ${B.barrier.maxZ + 0.9});`);
  await shot('alley-scope-down');
  await tap('#btn-fire');
  s = await run(0.3);
  const aim = await page.evaluate(() => { const r = window.__range; const p = r.scopeCam.worldToScreen(r.lastShot.x, r.lastShot.y, r.lastShot.z, { x: 0, y: 0 }); return { x: p.x, y: p.y, cx: innerWidth / 2, cy: innerHeight * r.baseConfig.scope.centerY, hitY: r.lastShot.y }; });
  const flesh = s.log.find((e) => e.type === 'shot');
  ok('4. 옥상에서 조준경으로 내려다보고 쏘면 방벽 너머의 좀비가 십자선 자리에 맞는다', !!flesh && flesh.hit && flesh.material === 'flesh' && s.zs.some((q) => q.dying) && Math.hypot(aim.x - aim.cx, aim.y - aim.cy) <= 8 && aim.hitY > 0.5 && aim.hitY < 1.5,
    `맞은 것 ${flesh ? flesh.material : '없음'}, 높이 ${aim.hitY.toFixed(2)}m, 십자선에서 ${Math.hypot(aim.x - aim.cx, aim.y - aim.cy).toFixed(1)}px`);
  const noise = s.log.find((e) => e.type === 'noise');
  // 높은 건물 뒤의 좀비는 맞지 않는다.
  s = await run(1.7, `t.clear(); window.__zi = t.spawn('walker', ${B.tall.x}, ${B.tall.maxZ + 1.0}, 90); t.look(${B.tall.x}, 1.0, ${B.tall.maxZ + 1.0});`);
  await tap('#btn-fire');
  s = await run(0.3);
  const blocked = s.log.find((e) => e.type === 'shot');
  ok('4. 다른 높은 건물 뒤의 좀비는 맞지 않는다(건물에 맞는다)', !!blocked && blocked.material !== 'flesh' && s.zs.every((q) => !q.dying && q.hp === 80), `맞은 것 ${blocked ? blocked.material || '없음' : '안 쏨'}`);
  // ── 6. 소리 8m ──
  s = await run(1.7, `t.clear(); const p = r.world.player; window.__n = [t.spawn('walker', p.x, p.z + 7, 90), t.spawn('walker', p.x, p.z + 10.5, 90)]; t.look(p.x + 20, ${F.h + 1.5}, p.z);`);
  await tap('#btn-fire');
  s = await run(0.4);
  const heard = s.zs.map((q) => q.state);
  ok('6. 저격총 소리는 8m까지만 닿는다: 7m의 좀비는 듣고 10.5m의 좀비는 모른다', !!noise && noise.radius === 8 && F.noise === 8 && heard[0] === 'suspect' && heard[1] === 'idle', `소리 ${noise ? noise.radius : '?'}m, 7m ${heard[0]}, 10.5m ${heard[1]}`);
  await tap('#btn-scope');
  s = await run(0.3);

  // ── 7. 옥상에서 들키는 조건 ──
  s = await run(4, `t.clear(); t.gun('pistol'); t.put(${F.edge.x}, ${F.solid.z - 1}, 1); window.__zi = t.spawn('walker', ${F.edge.x}, ${F.solid.maxZ + 5}, -90);`);
  const hidden = s;
  s = await run(3, `t.put(${F.edge.x}, ${F.edge.z}, 1);`);
  const seen = s;
  await shot('alley-edge-seen');
  ok('7. 옥상 안쪽에 있으면 5m 아래의 좀비가 못 보고, 가장자리에 서면 본다("옥상 가장자리" 표시)', hidden.zs[0].state === 'idle' && hidden.alerts === 0 && /^옥상 · /.test(hidden.status) && seen.zs[0].state === 'alert' && /^옥상 가장자리/.test(seen.status),
    `안쪽: ${hidden.zs[0].state} "${hidden.status}" → 가장자리: ${seen.zs[0].state} "${seen.status}"`);

  // ── 8. 좀비가 계단으로 올라와 공격한다 ──
  await page.evaluate(() => { window.__t.keepHp = false; });
  const alertAt = (seen.log.find((e) => e.type === 'zombieAlert') || { t: seen.time }).t;
  let stairsAt = -1, hurt = false, upLevel = false, badPlace = false, climbing = '';
  for (let k = 0; k < 40 && !(hurt && upLevel); k++) {
    s = await run(0.5);
    const e = s.log.find((x) => x.type === 'zombieStairs');
    if (e && stairsAt < 0) { stairsAt = e.t; if (!(near(e.x, F.stair.x, 0.1) && near(e.z, F.stair.z, 0.1))) badPlace = true; }
    if (s.zs[0].inside > 0) climbing = s.status;
    if (s.zs[0].level === 1) upLevel = true;
    if (s.hp < 100) hurt = true;
    if (k === 0 || (upLevel && !hurt)) await shot(upLevel ? 'alley-zombie-roof' : 'alley-zombie-door');
  }
  await page.evaluate(() => { window.__t.keepHp = true; });
  ok('8. 들키면 좀비가 문으로 가서 계단(3초)을 올라 옥상 계단실에서 나와 공격한다', stairsAt - alertAt >= F.R.zombieClimb + 1 && !badPlace && upLevel && hurt, `발견 ${(stairsAt - alertAt).toFixed(1)}초 뒤 계단실에서 나옴, 옥상 ${upLevel ? '올라옴' : '못 올라옴'}, 사수 ${hurt ? '맞음' : '안 맞음'}`);
  ok('8. 좀비가 계단을 올라오는 동안에도 "발견됨!"이 이어진다', /발견됨/.test(climbing), `"${climbing}"`);

  // ── 9. 사다리로 탈출 ──
  s = await run(0.3, `t.put(${F.lt.x}, ${F.lt.z}, 1);`);
  await tap('#btn-climb');
  s = await run(F.R.ladderTime + 0.1);
  const down = s;
  const tDown = s.time;
  let back = -1;
  for (let k = 0; k < 30 && back < 0; k++) {
    s = await run(0.5);
    const e = s.log.find((x) => x.type === 'zombieStairs');
    if (e) back = e.t;
  }
  const lead = back - tDown + F.R.ladderTime + 0.1; // 사다리를 타기 시작한 때부터 좀비가 문으로 나올 때까지
  ok('9. 사다리로 내려가면 옥상의 좀비는 사다리로 따라오지 못하고 계단으로 내려온다(사다리를 탄 때부터 3초 넘게 번다)', down.level === 0 && down.zs[0].level === 1 && lead >= F.R.zombieClimb && s.zs[0].level === 0 && s.zs[0].state === 'alert',
    `내려온 직후 좀비는 ${down.zs[0].level === 1 ? '옥상' : '땅'}, 사다리를 탄 지 ${lead.toFixed(1)}초 뒤(땅에 선 지 ${(back - tDown).toFixed(1)}초 뒤) 문으로 나옴`);

  // ── 10. 다른 무기는 아래를 맞히지 못한다 ──
  s = await run(0.5, `t.clear(); t.put(${F.edge.x}, ${F.edge.z}, 1); t.gun('smg'); r.world.player.aim = Math.PI / 2; window.__zi = t.spawn('walker', ${F.edge.x}, ${F.solid.maxZ + 4}, 90);`);
  await page.evaluate(() => window.__t.hold('#btn-fire', true));
  s = await run(0.6);
  await page.evaluate(() => window.__t.hold('#btn-fire', false));
  const below = s;
  await shot('alley-smg-roof');
  // 옥상에 올라온 좀비는 자동 조준으로 겨눠 맞힌다.
  s = await run(0.5, `t.clear(); t.gun('smg'); window.__zi = t.spawn('walker', ${F.edge.x}, ${F.minZ + 1.5}, 90, 1);`);
  await page.evaluate(() => window.__t.hold('#btn-fire', true));
  s = await run(1.2);
  await page.evaluate(() => window.__t.hold('#btn-fire', false));
  ok('10. 옥상에서 기관단총은 아래 좀비를 맞히지 못하고(탄은 나간다), 옥상에 올라온 좀비는 맞힌다', below.shots >= 3 && below.zs[0].hp === 80 && !below.zs[0].dying && below.log.filter((e) => e.type === 'shot').every((e) => !e.hit)
    && s.zs.some((q) => q.hp < 80 || q.dying), `아래: ${below.shots}발, 체력 ${below.zs[0].hp} / 옥상 좀비 체력 ${s.zs[0] ? s.zs[0].hp : '쓰러짐'}`);
  // 수류탄 안내
  s = await run(0.3, `t.clear(); t.put(${F.edge.x}, ${F.edge.z}, 1);`);
  const g0 = await page.evaluate(() => window.__range.world.grenades.count);
  await tap('#btn-grenade');
  s = await run(0.4);
  const g1 = await page.evaluate(() => window.__range.world.grenades.count);
  ok('옥상에서 수류탄 단추를 누르면 던져지지 않고 안내가 뜬다', /수류탄/.test(s.toast) && g1 === g0, `"${s.toast}", 수류탄 ${g0} → ${g1}`);

  // ════ 1. 스테이지 10곳: 저격 건물이 있고, 올라가면 제대로 그려진다 ════
  const stages = await page.evaluate(() => { const r = window.__range; r.progress.unlockAll = true; return r.stages.map((x) => ({ index: x.index, id: x.id, name: x.name })); });
  const rows = [];
  for (const st of stages) {
    await page.evaluate((i) => { window.__now = 0; window.__range.startStage(i); }, st.index);
    await ready(st.id);
    await helpers();
    s = await run(0.6, `const f = r.world.roof; if (f) { t.clear(); t.put(f.door.x, f.door.z); }`);
    const doorOk = s.btn && s.action === 'up';
    await tap('#btn-climb');
    s = await run(2.2);
    const mark = await page.evaluate(() => {
      const r = window.__range, w = r.world, f = w.roof, A = w.config.arena;
      const cv = document.getElementById('minimap'), k = Math.min(cv.width / (A.halfWidth * 2), cv.height / (A.front - A.back));
      const px = (c) => Array.from(cv.getContext('2d').getImageData(Math.round((c.x + A.halfWidth) * k), Math.round((c.z - A.back) * k), 1, 1).data);
      return { door: px(f.door), ladder: px(f.ladderBase), boxes: r.roofView.count, h: f.height };
    });
    const green = mark.door[1] > 180 && mark.door[0] < 160, yellow = mark.ladder[0] > 180 && mark.ladder[1] > 150 && mark.ladder[2] < 150;
    rows.push({ ...st, ok: doorOk && s.level === 1 && near(s.py, mark.h) && near(s.shooterY, mark.h) && mark.boxes > 20 && green && s.calls <= 150, calls: s.calls, doorOk, level: s.level, green, yellow, h: mark.h });
    await shot(`stage-${st.index + 1}-${st.id}`);
  }
  ok('1. 스테이지 10곳 모두 저격 건물이 있고, 문 앞에서 단추를 눌러 옥상에 선다(작은 지도에 문 표시)', rows.length === 10 && rows.every((x) => x.ok), rows.map((x) => `${x.index + 1}.${x.name} ${x.ok ? '✓' : `✗(단추 ${x.doorOk}, 층 ${x.level}, 지도 ${x.green})`} ${x.h}m`).join(' · '));
  ok('1. 작은 지도에 사다리 표시가 보인다', rows.filter((x) => x.yellow).length >= 8, `${rows.filter((x) => x.yellow).length}/10곳(나머지는 표시 줄 사이의 빈 점을 읽었을 수 있다)`);
  const worst = Math.max(calls, ...rows.map((x) => x.calls));
  ok('13. 그리기 호출이 150 이하다(필터·모델 켠 채, 옥상 포함)', worst > 0 && worst <= 150, `가장 많을 때 ${worst}번 (${rows.map((x) => x.calls).join(', ')})`);
  ok('13. 콘솔 오류·경고 0건', logs.length === 0, logs.slice(0, 3).join(' | '));

  const failed = results.filter((r) => !r.pass).length;
  console.log(`합계: ${results.length - failed}/${results.length} 통과`);
  await browser.close();
  server.close();
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
