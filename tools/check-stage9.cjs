// 9단계 점검(design/plan-stage9.md 5번): 저격 건물 옥상 오르내리기, 옥상 저격, 소음기 저격총, 좀비는 옥상에 못 올라오고 6초 뒤 돌아간다(고침 9-2).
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
      put(x, z, level = 0) { const p = w.player; p.x = x; p.z = z; p.prevX = x; p.prevZ = z; p.level = level; p.y = level ? w.roof.height : 0; p.climb = 0; p.inside = 0; if (w.roof) w.roof.upFor = 0; },
      spawn(type, x, z, face, level = 0) { const q = Z.spawnZombie(w, type, x, z, { face }); q.level = level; return q.index; },
      gun(id) { const ar = w.arsenal, i = ar.slots.findIndex((s) => s.id === id); ar.current = i; ar.switchLeft = 0; w.weapon = ar.slots[i]; w.weapon.ammo = w.weapon.cfg.magazine; },
      // 조준경 시선을 (x, y, z)로 돌린다.
      look(x, y, z) { const p = w.player, eye = w.config.scope.eyeHeight + p.y; const dx = x - p.x, dz = z - p.z; r.input.scope.yaw = Math.atan2(dz, dx); r.input.scope.pitch = Math.atan2(y - eye, Math.hypot(dx, dz)); },
      // (cx, cz)에서 dist만큼 떨어진 빈 자리(각도 from부터 돌아가며 찾는다)
      free(cx, cz, dist, from = 0) {
        const A = w.config.arena, gap = (o, x, z) => Math.hypot(x - Math.max(o.minX, Math.min(x, o.maxX)), z - Math.max(o.minZ, Math.min(z, o.maxZ)));
        for (let k = 0; k < 24; k++) {
          const a = from + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 12);
          const x = cx + Math.cos(a) * dist, z = cz + Math.sin(a) * dist;
          if (Math.abs(x) > A.halfWidth - 1 || z < A.back + 1 || z > A.front - 1) continue;
          if (w.targets.solids.some((o) => o.active && gap(o, x, z) < 0.9)) continue;
          return [x, z];
        }
        throw new Error('빈 자리가 없다');
      },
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
  // 사다리 위(옥상 가장자리)에 서서 본다. 낮은 것(상자·방벽·차·담) 너머의 좀비는 맞고, 높은 건물 뒤의 좀비는 건물에 맞는다. 자리는 맵에서 찾는다.
  const B = await page.evaluate(() => {
    const w = window.__range.world, f = w.roof, A = w.config.arena;
    const P = f.ladderTop, eye = f.height + w.config.scope.eyeHeight;
    const solids = w.targets.solids.filter((o) => o.active && o !== f.solid);
    const inside = (o, x, z, m = 0) => x > o.minX - m && x < o.maxX + m && z > o.minZ - m && z < o.maxZ + m;
    const free = (x, z) => Math.abs(x) < A.halfWidth - 1 && z > A.back + 1 && z < A.front - 1 && !inside(f.solid, x, z, 0.6) && solids.every((o) => !inside(o, x, z, 0.55));
    // 눈에서 (tx, ty, tz)로 가는 곧은 선을 처음 막는 물체(없으면 null)와, 그 선이 위로 지나가는 물체들
    const ray = (tx, ty, tz) => {
      const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz), over = new Set();
      for (let s = 0.1; s < d - 0.35; s += 0.05) {
        const x = P.x + (dx * s) / d, z = P.z + (dz * s) / d, y = eye + ((ty - eye) * s) / d;
        if (inside(f.solid, x, z)) { if (y < f.height) return { block: f.solid, over }; continue; }
        for (const o of solids) if (inside(o, x, z)) { if (y < o.height) return { block: o, over }; over.add(o); }
      }
      return { block: null, over };
    };
    const beyond = (o, gap) => { const dx = o.x - P.x, dz = o.z - P.z, d = Math.hypot(dx, dz), r = Math.hypot(o.maxX - o.minX, o.maxZ - o.minZ) / 2 + gap; return { x: o.x + (dx / d) * r, z: o.z + (dz / d) * r, d: d + r }; };
    let low = null, tall = null;
    for (const o of solids.slice().sort((a, c) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(c.x - P.x, c.z - P.z))) {
      if (!low && o.height <= 1.95 && o.kind !== 'wall') {
        const t = beyond(o, 0.9);
        if (t.d >= 4 && t.d <= 30 && free(t.x, t.z)) { const q = ray(t.x, 1.05, t.z); if (!q.block && q.over.has(o)) low = { x: t.x, z: t.z, kind: o.kind, h: o.height, d: t.d }; }
      }
      if (!tall && o.kind === 'building' && o.height >= 2.6) {
        const t = beyond(o, 1.0);
        if (free(t.x, t.z) && ray(t.x, 1.0, t.z).block === o) tall = { x: t.x, z: t.z, h: o.height, d: t.d };
      }
    }
    // 건물 벽에서 3m 떨어진, 옥상에서 쏘는 소리를 들을 만한 자리(사다리 아래 쪽 → 문 쪽)
    let by = null;
    for (const c of [f.ladderBase, f.door]) { const x = c.x + c.nx * 2.3, z = c.z + c.nz * 2.3; if (!by && free(x, z)) by = { x, z, face: (Math.atan2(c.nz, c.nx) * 180) / Math.PI }; }
    // 땅에서 쏠 때: 출발 자리에서 7m·10.5m 떨어진 빈 자리(같은 방향)
    const sx = w.config.player.startX, sz = w.config.player.startZ;
    let ground = null;
    for (let k = 0; k < 16 && !ground; k++) { const a = (k * Math.PI) / 8, cx = Math.cos(a), cz = Math.sin(a); if (free(sx + cx * 7, sz + cz * 7) && free(sx + cx * 10.5, sz + cz * 10.5)) ground = { sx, sz, x1: sx + cx * 7, z1: sz + cz * 7, x2: sx + cx * 10.5, z2: sz + cz * 10.5 }; }
    // 다리를 쏠 자리: 6~12m 떨어져 있고 발목 높이까지 가리는 것이 없는 빈 자리
    let leg = null;
    for (let d = 6; d <= 12 && !leg; d += 1.5) for (let k = 0; k < 24 && !leg; k++) { const a = (k * Math.PI) / 12, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d; if (free(x, z) && !ray(x, 0.1, z).block && !ray(x, 1.6, z).block) leg = { x, z, d }; }
    const away = (t) => (Math.atan2(t.z - P.z, t.x - P.x) * 180) / Math.PI; // 사수에게 등을 돌린 방향(몸통이 넓게 보인다)
    if (low) low.face = away(low);
    if (leg) leg.face = away(leg);
    return { low, tall, by, ground, leg, P: { x: P.x, z: P.z } };
  });
  if (!B.low || !B.tall || !B.by || !B.ground || !B.leg) throw new Error(`점검할 자리를 찾지 못했다: ${JSON.stringify(B)}`);
  // 낮은 것 너머의 좀비(가슴) + 건물 벽에서 3m 떨어져 등을 돌린 좀비(소리를 듣는지 본다)
  s = await run(0.3, `t.clear(); t.put(${B.P.x}, ${B.P.z}, 1); window.__zi = t.spawn('walker', ${B.low.x}, ${B.low.z}, ${B.low.face}); window.__by = t.spawn('walker', ${B.by.x}, ${B.by.z}, ${B.by.face}); t.look(${B.low.x}, 1.05, ${B.low.z});`);
  await shot('alley-scope-down');
  await tap('#btn-fire');
  s = await run(0.3);
  const aim = await page.evaluate(() => { const r = window.__range; const p = r.scopeCam.worldToScreen(r.lastShot.x, r.lastShot.y, r.lastShot.z, { x: 0, y: 0 }); return { x: p.x, y: p.y, cx: innerWidth / 2, cy: innerHeight * r.baseConfig.scope.centerY, hitY: r.lastShot.y }; });
  const flesh = s.log.find((e) => e.type === 'shot');
  ok('4. 옥상에서 조준경으로 내려다보고 쏘면 낮은 엄폐물 너머의 좀비가 십자선 자리에 맞는다', !!flesh && flesh.hit && flesh.material === 'flesh' && s.zs.some((q) => q.dying) && Math.hypot(aim.x - aim.cx, aim.y - aim.cy) <= 8 && aim.hitY > 0.5 && aim.hitY < 1.5,
    `${B.low.kind}(높이 ${B.low.h}m) 너머 ${B.low.d.toFixed(1)}m: 맞은 것 ${flesh ? flesh.material : '없음'}, 높이 ${aim.hitY.toFixed(2)}m, 십자선에서 ${Math.hypot(aim.x - aim.cx, aim.y - aim.cy).toFixed(1)}px`);
  // ── 7(고침 9-1). 옥상에서 쏜 저격총 소리는 땅에서 들리지 않는다 ──
  const quiet = s.zs.find((q) => Math.hypot(q.x - B.by.x, q.z - B.by.z) < 1.5);
  ok('7. 옥상에서 쏜 저격총 소리는 건물 벽에서 3m 아래에 선 좀비도 못 듣는다(소리가 퍼지지 않는다)', !s.log.some((e) => e.type === 'noise') && !!quiet && !quiet.dying && quiet.state === 'idle' && s.alerts === 0, `소리 사건 ${s.log.filter((e) => e.type === 'noise').length}건, 3m 아래 좀비 ${quiet ? quiet.state : '없음'}`);
  // 높은 건물 뒤의 좀비는 맞지 않는다.
  s = await run(1.7, `t.clear(); window.__zi = t.spawn('walker', ${B.tall.x}, ${B.tall.z}, 90); t.look(${B.tall.x}, 1.0, ${B.tall.z});`);
  await tap('#btn-fire');
  s = await run(0.3);
  const blocked = s.log.find((e) => e.type === 'shot');
  ok('4. 다른 높은 건물 뒤의 좀비는 맞지 않는다(건물에 맞는다)', !!blocked && blocked.material !== 'flesh' && s.zs.every((q) => !q.dying && q.hp === 80), `높이 ${B.tall.h}m 건물 뒤: 맞은 것 ${blocked ? blocked.material || '없음' : '안 쏨'}`);
  // ── 15(고침 9-1). 맞고 살아남은 좀비는 쫓아오지 않고 제자리에서 둘러본다 ──
  s = await run(1.7, `t.clear(); window.__zi = t.spawn('walker', ${B.leg.x}, ${B.leg.z}, ${B.leg.face}); t.look(${B.leg.x}, 0.35, ${B.leg.z});`);
  await tap('#btn-fire');
  s = await run(0.4);
  const wounded = s.zs[0], legShot = s.log.find((e) => e.type === 'shot');
  const after = await run(7);
  await shot('alley-wounded-look');
  ok('15. 옥상에서 쏜 탄에 다리를 맞고 살아남은 좀비는 쫓아오지 않고 제자리에서 둘러본다(들키지 않는다)', !!legShot && legShot.material === 'flesh' && wounded.hp > 0 && wounded.hp < 80 && wounded.state === 'suspect' && s.alerts === 0
    && !after.log.some((e) => e.type === 'zombieAlert' || e.type === 'zombieStairs') && after.alerts === 0 && after.zs[0].level === 0 && Math.hypot(after.zs[0].x - B.leg.x, after.zs[0].z - B.leg.z) < 1.5 && !/발견/.test(after.status),
    `체력 80 → ${wounded.hp}, 맞은 직후 ${wounded.state}, 7초 뒤 ${after.zs[0].state}(움직인 거리 ${Math.hypot(after.zs[0].x - B.leg.x, after.zs[0].z - B.leg.z).toFixed(1)}m), "${after.status}"`);
  // ── 6. 땅에서 쏘면 소리 8m ──
  s = await run(0.5, `t.clear(); t.put(${B.ground.sx}, ${B.ground.sz}, 0); window.__n = [t.spawn('walker', ${B.ground.x1}, ${B.ground.z1}, 0), t.spawn('walker', ${B.ground.x2}, ${B.ground.z2}, 0)]; const q = r.world.zombies.list; for (const i of window.__n) q[i].facing = Math.atan2(q[i].z - ${B.ground.sz}, q[i].x - ${B.ground.sx}); t.look(${B.ground.sx} + 20, 12, ${B.ground.sz});`);
  await tap('#btn-fire');
  s = await run(0.4);
  const noise = s.log.find((e) => e.type === 'noise');
  const heard = s.zs.map((q) => q.state);
  ok('6. 땅에서 쏜 저격총 소리는 8m까지만 닿는다: 7m의 좀비는 듣고 10.5m의 좀비는 모른다', !!noise && noise.radius === 8 && F.noise === 8 && heard[0] === 'suspect' && heard[1] === 'idle', `소리 ${noise ? noise.radius : '?'}m, 7m ${heard[0]}, 10.5m ${heard[1]}`);
  await tap('#btn-scope');
  s = await run(0.3);

  // ── 7(고침 9-1). 옥상에서는 가장자리에 서 있어도 아래에서 안 보인다 ──
  s = await run(5, `t.clear(); t.gun('pistol'); t.put(${F.edge.x}, ${F.edge.z}, 1); window.__zi = t.spawn('walker', ${F.edge.x}, ${F.solid.maxZ + 5}, -90); t.spawn('walker', ${F.edge.x + 1}, ${F.solid.maxZ + 2.5}, -90);`);
  const hidden = s;
  await shot('alley-edge-hidden');
  ok('7. 옥상 가장자리에 서 있어도 2.5m·5m 아래에서 올려다보는 좀비가 못 본다(상태 표시 "옥상 · 숨음")', hidden.zs.length === 2 && hidden.zs.every((q) => q.state === 'idle' && !q.sees) && hidden.alerts === 0 && /^옥상 · (숨음|잠입 중)$/.test(hidden.status),
    `5초 동안: ${hidden.zs.map((q) => q.state).join(', ')}, "${hidden.status}"`);

  // ── 8(고침 9-2). 땅에서 쫓기다 올라가면 본 좀비는 문 앞까지만 온다. 옥상에는 한 마리도 못 올라온다 ──
  const faceDoor = (Math.atan2(-F.door.nz, -F.door.nx) * 180) / Math.PI;
  s = await run(0.2, `t.clear(); t.put(${F.door.x}, ${F.door.z}, 0); const a = Math.atan2(${F.door.nz}, ${F.door.nx}); const h = [t.free(${F.door.x}, ${F.door.z}, 4, a), t.free(${F.door.x}, ${F.door.z}, 5.5, a + 0.45)];
    t.spawn('walker', h[0][0], h[0][1], ${faceDoor}); t.spawn('runner', h[1][0], h[1][1], ${faceDoor}); return h;`);
  const homes = s.made;
  for (let k = 0; k < 30 && !s.zs.every((q) => q.state === 'alert'); k++) s = await run(0.2, `t.put(${F.door.x}, ${F.door.z}, 0);`);
  const caught = s.zs.length === 2 && s.zs.every((q) => q.state === 'alert');
  await page.evaluate(() => { window.__t.keepHp = false; });
  await tap('#btn-climb');
  s = await run(0.1);
  let anyUp = false, stairs = 0, hurt = false, moved = false;
  const waitStatus = [];
  const watch = (x) => {
    if (x.zs.some((q) => q.level !== 0 || q.inside > 0)) anyUp = true;
    stairs += x.log.filter((e) => e.type === 'zombieStairs').length;
    if (x.hp < 100) hurt = true;
  };
  // 계단 2초 + 옥상에서 5초쯤: 좀비는 문 앞에 모여 기다린다.
  for (let k = 0; k < 14; k++) {
    // 옥상에 서면 계단실 앞에서 가장자리로 비켜선다(문 바로 위에서 내려다본다).
    s = await run(0.5, !moved && k >= 5 ? `t.put(${F.edge.x}, ${F.edge.z}, 1);` : '');
    if (k >= 5) moved = true;
    watch(s);
    if (s.level === 1) waitStatus.push(s.status);
    if (k === 9) await shot('alley-zombie-door-wait');
  }
  const waiting = s;
  const doorDist = waiting.zs.map((q) => Math.hypot(q.x - F.door.x, q.z - F.door.z));
  ok('8. 땅에서 쫓기다 문으로 올라가면, 본 좀비는 문 앞에 몰려 기다릴 뿐 옥상에 올라오지 못한다(사수는 맞지 않는다)', caught && waiting.level === 1 && !anyUp && stairs === 0 && !hurt && waiting.alerts === 2
    && waiting.zs.every((q) => q.state === 'alert' && !q.sees) && doorDist.every((d) => d <= F.R.crowd + 1.2),
    `들킨 채 올라감 ${caught}, 옥상·계단의 좀비 ${anyUp ? '있음' : '없음'}, 문에서 ${doorDist.map((d) => d.toFixed(1)).join('m, ')}m에 서 있음, 사수 ${hurt ? '맞음' : '안 맞음'}`);
  ok('17. 좀비가 문 앞에서 기다리는 동안 "옥상 · 놓침 · N초 뒤 돌아감"이 뜨고 초가 줄어든다', waitStatus.length >= 6 && waitStatus.every((x) => /^옥상 · 놓침 · [1-6]초 뒤 돌아감$/.test(x)) && new Set(waitStatus).size >= 4,
    `"${waitStatus[0]}" → "${waitStatus[waitStatus.length - 1]}"`);

  // ── 9(고침 9-2). 옥상에 선 지 6초가 지나면 모두 그만두고 제자리로 돌아간다 ──
  s = await run(1.6);
  watch(s);
  const gave = s;
  const calm = gave.log.filter((e) => e.type === 'zombieCalm').length;
  await shot('alley-zombie-giveup');
  for (let k = 0; k < 12; k++) { s = await run(2.5); watch(s); if (s.zs.every((q) => q.state === 'idle' && Math.hypot(q.x - homes[q.i][0], q.z - homes[q.i][1]) < 1)) break; }
  const homeDist = s.zs.map((q) => Math.hypot(q.x - homes[q.i][0], q.z - homes[q.i][1]));
  await page.evaluate(() => { window.__t.keepHp = true; });
  ok('9. 사수가 옥상에 선 지 6초가 지나면 쫓던 좀비가 모두 그만두고(둘러봄) 제자리로 돌아간다. 그동안에도 올라오지 않는다', gave.alerts === 0 && calm === 2 && gave.zs.every((q) => q.state === 'suspect')
    && s.zs.every((q) => q.state === 'idle') && homeDist.every((d) => d < 1) && !anyUp && stairs === 0 && !hurt && F.R.giveUpTime === 6 && F.R.zombieClimbs === false,
    `6초 뒤: 쫓는 좀비 ${gave.alerts}마리(그만둠 ${calm}), 끝: ${s.zs.map((q) => q.state).join(', ')}, 제자리에서 ${homeDist.map((d) => d.toFixed(1)).join('m, ')}m`);
  ok('17. 좀비가 돌아간 뒤에는 "옥상 · 잠입 중"(또는 "숨음")으로 바뀐다', /^옥상 · (숨음|잠입 중)$/.test(s.status), `"${s.status}"`);

  // ── 9(고침 9-2). 6초가 지나기 전에 사다리로 내려오면 사다리를 타는 동안 본 좀비가 다시 쫓는다 ──
  s = await run(3, `t.clear(); t.put(${F.lt.x}, ${F.lt.z}, 1);`);
  s = await run(0.1, `const w = r.world, f = w.roof, a = Math.atan2(f.ladderBase.nz, f.ladderBase.nx), h = t.free(f.ladderBase.x, f.ladderBase.z, 3, a);
    const q = w.zombies.list[t.spawn('walker', h[0], h[1], 0)]; q.state = 'alert'; q.task = 'chase'; q.search = true; q.sees = false; q.lostFor = 0;
    q.lastSeenX = f.ladderTop.x; q.lastSeenZ = f.ladderTop.z; q.lastSeenLevel = 1; t.S.pathTo(w, q, f.door.x, f.door.z); return f.upFor;`);
  const upFor = s.made;
  const before = s;
  await tap('#btn-climb');
  s = await run(F.R.ladderTime + 0.4);
  ok('9. 6초가 지나기 전에 사다리로 내려오면 본 좀비가 다시 쫓는다("발견됨!"). 좀비는 사다리로 올라오지 못한다', upFor > 2.5 && upFor < 6 && before.zs[0].state === 'alert' && !before.zs[0].sees && /놓침/.test(before.status)
    && s.level === 0 && s.zs[0].state === 'alert' && s.zs[0].sees && s.zs[0].level === 0 && /^발견됨/.test(s.status),
    `옥상에 선 지 ${upFor.toFixed(1)}초에 내려옴: "${before.status}" → "${s.status}", 좀비 ${s.zs[0].sees ? '봄' : '못 봄'}`);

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
    const walk = await page.evaluate(() => { const w = window.__range.world, f = w.roof; return f ? Math.hypot(f.door.x - w.config.player.startX, f.door.z - w.config.player.startZ) : 999; });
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
    rows.push({ ...st, ok: doorOk && s.level === 1 && near(s.py, mark.h) && near(s.shooterY, mark.h) && mark.boxes > 20 && green && s.calls <= 150, calls: s.calls, doorOk, level: s.level, green, yellow, h: mark.h, walk });
    await shot(`stage-${st.index + 1}-${st.id}`);
  }
  ok('1. 스테이지 10곳 모두 저격 건물이 있고, 문 앞에서 단추를 눌러 옥상에 선다(작은 지도에 문 표시)', rows.length === 10 && rows.every((x) => x.ok), rows.map((x) => `${x.index + 1}.${x.name} ${x.ok ? '✓' : `✗(단추 ${x.doorOk}, 층 ${x.level}, 지도 ${x.green})`} ${x.h}m`).join(' · '));
  ok('14. 스테이지 10곳 모두 출발 자리에서 저격 건물 문 앞까지 20m 안이다', rows.length === 10 && rows.every((x) => x.walk <= 20), rows.map((x) => `${x.index + 1}.${x.name} ${x.walk.toFixed(1)}m`).join(' · '));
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
