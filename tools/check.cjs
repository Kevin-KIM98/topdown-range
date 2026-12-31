// 1단계 기획서(6번 완료 기준 11개 + 7번 성능 상한)와 2단계 기획서(완료 기준 13개 + 상한)를
// 실제 브라우저에서 하나씩 확인한다. 2단계 항목은 tools/check-stage2.cjs에 있다.
//
//   node tools/check.cjs            → 표로 결과 출력, check-out/ 에 결과·스크린샷 저장
//
// Playwright(크로미움)가 설치된 환경에서 돈다. 폰은 실제 터치 이벤트, PC는 실제 키보드·마우스
// 이벤트를 넣고, 게임 상태와 화면 픽셀을 읽어 판정한다. 시간은 1/60초씩 직접 넘겨서
// (느린 서버에서도) 매번 같은 결과가 나오게 했다.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { runStage2 } = require('./check-stage2.cjs');
const { runStage4 } = require('./check-stage4.cjs');
const { runStage3b } = require('./check-stage3b.cjs');
const { runStage3c } = require('./check-stage3c.cjs');
const { runStage3d } = require('./check-stage3d.cjs');
const { runHero } = require('./check-hero.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'check-out');
const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

// ── 작은 정적 서버 ──────────────────────────────────────────────
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

// ── 결과 기록 ──────────────────────────────────────────────────
const results = []; // { id, title, checks:[{ok, text}] }
let current = null;
function criterion(id, title, stage = 1) {
  // 같은 기준을 다시 부르면 이어서 적는다(한 기준을 여러 장면에서 확인할 때).
  current = results.find((r) => r.id === id && r.stage === stage);
  if (current) return;
  current = { id, title, stage, checks: [] };
  results.push(current);
  process.stderr.write(`[점검 중] ${stage}단계 ${id}. ${title}\n`);
}
function check(ok, text, detail) {
  current.checks.push({ ok: !!ok, text, detail: detail === undefined ? '' : String(detail) });
  return !!ok;
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];

// 헤드리스 그래픽 드라이버가 화면을 읽어 갈 때(스크린샷·픽셀 검사) 내는 성능 안내.
// 게임 코드가 아니라 이 점검 도구의 화면 읽기 때문에 나오므로 따로 센다.
const READBACK_NOTE = /GL Driver Message.*GPU stall due to ReadPixels/;

// ── 브라우저 한 개 열기 ─────────────────────────────────────────
// query: 주소 뒤에 붙이는 값. 기본은 시작 화면을 건너뛰고 바로 연습 사격장(?start=practice). ''이면 시작 화면부터.
async function openGame(browser, url, kind, scale = 1, query = '?start=practice') {
  const ctx = await browser.newContext(kind === 'phone'
    ? { ...devices['iPhone 13'], deviceScaleFactor: scale }
    : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  const logs = [];
  const readbackNotes = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    if (READBACK_NOTE.test(m.text())) { readbackNotes.push(m.text()); return; }
    logs.push(`[${m.type()}] ${m.text()}`);
  });
  page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()}`));
  page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${r.url()}`); });
  // 3-E(시험): 기존 완료 기준은 도형 사수 기준으로 점검한다(hero=0). 주인공 모델은 check-hero.cjs가 따로 확인한다.
  let full = query.includes('hero=') ? query : `${query}${query ? '&' : '?'}hero=0`;
  // 3-F: 화면 필터(미니어처 흐림·색감)도 기존 기준 점검에서는 끈다(post=0). 필터는 check-stage3c.cjs(거리)가 따로 확인한다.
  if (!full.includes('post=')) full += '&post=0';
  // 8단계: 들키면 나오는 증원도 기존 기준 점검에서는 끈다(reinforce=0). 증원은 check-stage8.cjs가 따로 확인한다.
  if (!full.includes('reinforce=')) full += '&reinforce=0';
  await page.goto(url + full, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction(() => window.__range && window.__range.ui && window.__range.shooter.ready, null, { timeout: 90000 });
  await page.waitForTimeout(300);

  // 페이지 안 도우미: 시간 멈추기, n프레임 넘기며 사건 모으기, 화면 픽셀 읽기
  await page.evaluate(() => {
    const r = window.__range;
    const T = (window.__t = { now: 0, frames: 0 });
    // 한 프레임 = 규칙 한 스텝(1/60초)이 되도록 넘긴다. 아주 조금(1억분의 1ms) 더해 두면 계산 오차로 스텝이
    // 빠지는 일이 없고, 한 프레임에 두 스텝이 도는 일도 1억 프레임에 한 번꼴이라 프레임 수로 시간을 잴 수 있다.
    // (전에는 0.005ms를 더해서 3,333프레임마다 한 번씩 두 스텝이 돌았고, 그 프레임에 걸린 시간 확인이 1프레임 어긋났다.)
    const FRAME_MS = 1000 / 60 + 1e-7;
    T.freeze = () => { r.renderer.setAnimationLoop(null); T.now = performance.now() + 50; r.frame(T.now); };
    // n프레임 진행. probes(세계 좌표 점들)가 있으면 마지막 프레임 화면에서 그 점의 색을 읽는다.
    T.run = (n, probes) => {
      const events = [];
      for (let i = 0; i < n; i++) {
        T.now += FRAME_MS;
        r.frame(T.now);
        T.frames += 1;
        const ev = r.world.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          events.push({ f: T.frames, type: e.type, hit: e.hit, material: e.material, index: e.index, damage: e.damage, hp: e.hp,
            x: e.x, y: e.y, z: e.z, ox: e.ox, oy: e.oy, oz: e.oz, nx: e.nx, nz: e.nz, radius: e.radius });
        }
      }
      let pixels = null;
      if (probes && probes.length) {
        const v = r.renderer.domElement;
        const c = T.canvas || (T.canvas = document.createElement('canvas'));
        c.width = v.width; c.height = v.height;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(v, 0, 0);
        const s = v.width / v.clientWidth;
        const o = { x: 0, y: 0 };
        pixels = probes.map((p) => {
          r.followCam.worldToScreen(p.x, p.y, p.z, o);
          const rad = p.r === undefined ? 2 : p.r;
          const x0 = Math.round(o.x * s) - rad, y0 = Math.round(o.y * s) - rad, n2 = rad * 2 + 1;
          const d = g.getImageData(x0, y0, n2, n2).data;
          // 주변에서 가장 밝은 점과 가장 어두운 점
          let hi = [0, 0, 0], lo = [255, 255, 255], hiL = -1, loL = 1e9;
          for (let q = 0; q < d.length; q += 4) {
            const L = 0.2126 * d[q] + 0.7152 * d[q + 1] + 0.0722 * d[q + 2];
            if (L > hiL) { hiL = L; hi = [d[q], d[q + 1], d[q + 2]]; }
            if (L < loL) { loL = L; lo = [d[q], d[q + 1], d[q + 2]]; }
          }
          return { hi, lo, sx: o.x, sy: o.y };
        });
      }
      r.renderer.getContext().finish();
      return { events, pixels };
    };
    T.state = () => {
      const w = r.world;
      return {
        px: w.player.x, pz: w.player.z, aim: w.player.aim,
        ammo: w.weapon.ammo, reloading: w.weapon.reloading, spread: w.weapon.spread, shots: w.stats.shots, hits: w.stats.hits,
        crates: w.targets.crates.map((c) => ({ hp: c.hp, alive: c.alive })),
        boards: w.targets.boards.map((b) => ({ hp: b.hp, down: b.down })),
        casings: r.effects.casings.used, casingsMoving: r.effects.casings.moving,
        debris: r.impacts.debris.used, debrisMoving: r.impacts.debris.moving,
        decals: r.impacts.decalCount, particlesLive: r.impacts.particlesLive, particlesUsed: r.impacts.particlesUsed, particleCursor: r.impacts.particleCursor,
        tracers: r.effects.tracersLive, flash: r.effects.flashVisible, dmg: r.damageNumbers.live,
        calls: r.renderer.info.render.calls, triangles: r.renderer.info.render.triangles,
        // 2단계
        gren: w.grenades.count, grenLive: w.grenades.active.filter((q) => q.live).length,
        cans: w.targets.canisters.map((c) => ({ hp: c.hp, alive: c.alive })),
        explosions: w.stats.explosions, cratersUsed: w.craters.ring.used, cratersShown: r.explosions.cratersShown,
        ringsLive: r.explosions.ringsLive, lightOn: r.explosions.lightOn, trauma: r.followCam.trauma,
        preview: { visible: r.explosions.preview.visible, x: r.explosions.preview.x, z: r.explosions.preview.z, dots: r.explosions.dotMesh.visible, ring: r.explosions.blastRing.visible },
        pipsOn: document.querySelectorAll('#grenade-pips i.on').length, pips: document.querySelectorAll('#grenade-pips i').length,
        btnCount: document.getElementById('btn-grenade-count').textContent,
        btnEmpty: document.getElementById('btn-grenade').classList.contains('empty'),
        hudAmmo: document.getElementById('ammo').textContent, hudReload: document.getElementById('reload-text').textContent,
        gap: parseFloat(getComputedStyle(document.getElementById('crosshair')).getPropertyValue('--gap')),
      };
    };
    T.place = (x, z, ammo) => {
      const w = r.world;
      w.player.x = x; w.player.z = z; w.player.prevX = x; w.player.prevZ = z;
      if (ammo !== undefined) w.weapon.ammo = ammo;
    };
    // i번째 탄흔의 위치와 색
    T.decal = (i) => {
      const m = r.impacts.decalMesh;
      const a = m.instanceMatrix.array, c = m.instanceColor.array;
      return { x: a[i * 16 + 12], y: a[i * 16 + 13], z: a[i * 16 + 14], r: c[i * 3], g: c[i * 3 + 1], b: c[i * 3 + 2] };
    };
    // 지금 살아 있는 입자들의 색(재질별 효과 구분용). from번 칸부터.
    T.particleColors = (from, count) => {
      const c = r.impacts.particleMesh.instanceColor.array;
      const cap = r.impacts.particleMesh.count;
      const out = [];
      for (let k = 0; k < count; k++) { const i = (from + k) % cap; out.push([c[i * 3], c[i * 3 + 1], c[i * 3 + 2]]); }
      return out;
    };
    // 마우스가 가리키는 바닥 지점 방향과 실제 조준 방향의 차이(라디안)
    T.aimError = (cx, cy) => {
      const o = { x: 0, z: 0 };
      r.followCam.screenToGround(cx, cy, r.config.player.muzzleHeight, o);
      const want = Math.atan2(o.z - r.world.player.z, o.x - r.world.player.x);
      let d = Math.abs(r.world.player.aim - want);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return d;
    };
    // 인스턴스 행렬의 위쪽 축(y) 성분: 1이면 똑바로 서 있음, 0에 가까우면 누움. 크기 0이면 숨김.
    T.instanceUp = (mesh, i) => {
      const a = mesh.instanceMatrix.array;
      const o = i * 16;
      return { upY: a[o + 5], scale: Math.hypot(a[o], a[o + 1], a[o + 2]) };
    };
    T.project = (x, y, z) => r.followCam.worldToScreen(x, y, z, { x: 0, y: 0 });
    // ── 2단계용 ──
    // 최대 n프레임 진행하며 날아가는 수류탄(첫 번째)의 위치를 프레임마다 적는다. stopType 사건이 나오면 멈춘다.
    T.runTrack = (n, stopType) => {
      const events = [];
      const track = [];
      let stopped = false;
      for (let i = 0; i < n && !stopped; i++) {
        T.now += FRAME_MS;
        r.frame(T.now);
        T.frames += 1;
        const ev = r.world.events;
        for (let k = 0; k < ev.count; k++) {
          const e = ev.items[k];
          events.push({ f: T.frames, type: e.type, hit: e.hit, material: e.material, index: e.index, damage: e.damage, hp: e.hp,
            x: e.x, y: e.y, z: e.z, ox: e.ox, oy: e.oy, oz: e.oz, nx: e.nx, nz: e.nz, radius: e.radius });
          if (e.type === stopType) stopped = true;
        }
        const list = r.world.grenades.active;
        const slot = list.findIndex((q) => q.live);
        if (slot >= 0) {
          const q = list[slot];
          const a = r.explosions.grenadeMesh.instanceMatrix.array;
          track.push({ f: T.frames, x: q.x, y: q.y, z: q.z, mx: a[slot * 16 + 12], my: a[slot * 16 + 13], mz: a[slot * 16 + 14] });
        }
      }
      r.renderer.getContext().finish();
      return { events, track };
    };
    // 수류탄을 가득 채운다(점검 준비용)
    T.refill = () => { const g = r.world.grenades; g.count = r.config.grenade.max; g.cooldown = 0; g.rechargeLeft = 0; };
    T.targetsHp = () => ({
      crates: r.world.targets.crates.map((c) => ({ x: c.x, z: c.z, hp: c.hp, alive: c.alive })),
      boards: r.world.targets.boards.map((b) => ({ x: b.x, z: b.z, hp: b.hp, down: b.down })),
    });
    T.craters = () => {
      const a = r.explosions.craterMesh.instanceMatrix.array;
      return r.world.craters.list.map((c, i) => ({ used: c.used, x: c.x, z: c.z, r: c.r, mx: a[i * 16 + 12], mz: a[i * 16 + 14], size: Math.hypot(a[i * 16], a[i * 16 + 1], a[i * 16 + 2]) }));
    };
    T.groundAt = (cx, cy) => { const o = { x: 0, z: 0 }; r.followCam.screenToGround(cx, cy, 0, o); return o; };
  });

  const cdp = await ctx.newCDPSession(page);
  const vp = page.viewportSize();
  const api = {
    kind, ctx, page, logs, readbackNotes, vp,
    L: { x: 92, y: vp.height - 150 }, // 왼쪽 스틱 기본 자리
    R: { x: vp.width - 92, y: vp.height - 150 }, // 오른쪽 스틱 기본 자리
    // 손가락이 닿아 있지 않을 때의 touchMove·touchEnd는 보내지 않는다(조준만 하던 조작이 없어져, 닿지 않은 채 "뗀다"가 남은 곳이 있다).
    touch: (type, pts) => {
      if (type === 'touchStart') api.touching = true;
      else if (!api.touching) return Promise.resolve();
      if (type === 'touchEnd' || type === 'touchCancel') api.touching = false;
      return cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    },
    freeze: () => page.evaluate(() => window.__t.freeze()),
    state: () => page.evaluate(() => window.__t.state()),
    place: (x, z, ammo) => page.evaluate(([x, z, ammo]) => window.__t.place(x, z, ammo), [x, z, ammo]),
    // n프레임 진행(30프레임씩 끊어서). 사건을 모아 돌려준다. probes는 마지막 묶음의 마지막 프레임에서 읽는다.
    async run(n, probes) {
      // 시간을 멈춘 상태에서는 브라우저가 터치·마우스 이동을 다음 화면 갱신 때 전달하므로,
      // 프레임을 넘기기 전에 밀린 입력이 먼저 들어가게 한다.
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      const events = [];
      let pixels = null;
      for (let left = n; left > 0; left -= 30) {
        const k = Math.min(30, left);
        const last = left - k <= 0;
        const out = await page.evaluate(([k, p]) => window.__t.run(k, p), [k, last ? probes || null : null]);
        events.push(...out.events);
        if (last) pixels = out.pixels;
      }
      return { events, pixels };
    },
    shot: (name) => page.screenshot({ path: path.join(OUT, name), animations: 'disabled', timeout: 60000 }),
    async runTrack(n, stopType) {
      await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))));
      return page.evaluate(([n, t]) => window.__t.runTrack(n, t), [n, stopType || '']);
    },
    refill: () => page.evaluate(() => window.__t.refill()),
    project: (x, y, z) => page.evaluate(([x, y, z]) => window.__t.project(x, y, z), [x, y, z]),
  };
  return api;
}

// 오른쪽 스틱을 세계 방향 (dx,dz)로 amount(0~1)만큼 민다. 화면 오른쪽=+x, 화면 아래=+z.
async function aimStick(g, dx, dz, amount, extra = []) {
  const len = Math.hypot(dx, dz) || 1;
  const r = 56 * amount;
  // 4단계부터 오른쪽 스틱은 조준만 한다. "끝까지 민다(= 쏜다)"는 발사 단추를 누른 채 그 방향으로 끄는 것으로 바꿔 보낸다.
  if (amount >= 0.9) {
    const f = await g.page.evaluate(() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
    await g.touch('touchStart', [...extra, { x: f.x, y: f.y, id: 2 }]);
    await g.touch('touchMove', [...extra, { x: f.x + (dx / len) * r, y: f.y + (dz / len) * r, id: 2 }]);
    return;
  }
  // 조준만 하는 조작(오른쪽 스틱)은 없어졌다(4단계 13번): 발사 단추를 누른 채 끌 때 조준된다. 여기서는 아무것도 하지 않는다.
  if (extra.length) await g.touch('touchStart', extra);
}

// ── 점검 본문 ──────────────────────────────────────────────────
// CHECK_ONLY=2 (또는 3)로 실행하면 그 단계 구간만 돈다(고치는 중에 빨리 보려고). 납품 판정은 전체 실행으로 한다.
const ONLY = process.env.CHECK_ONLY || '';
const ONLY2 = ONLY !== '' && ONLY !== '1'; // 한 단계만 돌릴 때는 1단계 구간을 건너뛴다(CHECK_ONLY=1이면 1단계만 돈다)

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, url } = await serve();
  const browser = await chromium.launch({ args: GL_ARGS });
  const allLogs = [];
  let readbackNotes = 0;
  const perf = {};

  // ════ 폰(세로 화면, 터치) ════
  if (!ONLY2) {
    const g = await openGame(browser, url, 'phone');
    const touchUi = await g.page.evaluate(() => getComputedStyle(document.getElementById('touch')).display);
    await g.freeze();

    criterion(1, '폰에서 왼쪽 스틱으로 이동, 오른쪽 스틱으로 조준·사격이 된다');
    check(touchUi !== 'none', '폰 화면에 스틱 2개와 재장전 버튼이 보인다', `display=${touchUi}`);
    let s0 = await g.state();
    // 왼쪽 스틱을 위로 끝까지 밀고 0.5초
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x, y: g.L.y - 56, id: 1 }]);
    await g.run(30);
    let s1 = await g.state();
    check(near(s1.pz - s0.pz, -2.0, 0.15) && near(s1.px, s0.px, 0.01), '왼쪽 스틱을 위로 0.5초 → 앞으로 약 2m 이동(초속 4m)', `z ${s0.pz.toFixed(2)} → ${s1.pz.toFixed(2)}`);
    // 오른쪽으로
    await g.touch('touchMove', [{ x: g.L.x + 56, y: g.L.y, id: 1 }]);
    await g.run(30);
    let s2 = await g.state();
    check(s2.px - s1.px > 1.7, '왼쪽 스틱을 오른쪽으로 0.5초 → 오른쪽으로 이동', `x ${s1.px.toFixed(2)} → ${s2.px.toFixed(2)}`);
    await g.touch('touchEnd', []);
    await g.run(10);
    let s3 = await g.state();
    await g.run(10);
    let s4 = await g.state();
    check(s4.px === s3.px && s4.pz === s3.pz, '손을 떼면 멈춘다');
    check(s4.ammo === 30, '이동만 했을 때는 탄이 나가지 않는다', `탄수 ${s4.ammo}`);

    // 오른쪽 조준 스틱은 없다(4단계 13번): 예전 스틱 자리(오른쪽 아래)에는 "발사" 단추가 있다.
    const noStick = await g.page.evaluate(() => ({ stick: !!document.getElementById('stick-aim') || !!document.getElementById('zone-aim'), fire: (() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2, w: q.width }; })(), vw: window.innerWidth, vh: window.innerHeight }));
    check(!noStick.stick && noStick.fire.x > noStick.vw * 0.6 && noStick.fire.y > noStick.vh * 0.65 && noStick.fire.w >= 80, '오른쪽 조준 스틱이 없고, 오른쪽 아래에 "발사" 단추가 있다', `발사 단추 (${Math.round(noStick.fire.x)}, ${Math.round(noStick.fire.y)}), 크기 ${Math.round(noStick.fire.w)}`);
    let s6 = await g.state();
    // "발사" 단추를 누른 채 왼쪽 위로 끈다 → 그 방향으로 조준하며 연사, 떼면 멈춘다
    await aimStick(g, -1, -1, 1);
    await g.run(30);
    s6 = await g.state();
    check(near(s6.aim, -Math.PI * 0.75, 0.03) && s6.ammo === 25, '"발사" 단추를 누른 채 끌면 그 방향으로 조준하며 연사한다(0.5초에 5발)', `조준각 ${(s6.aim * 180 / Math.PI).toFixed(1)}도, 탄수 30 → ${s6.ammo}`);
    await g.touch('touchEnd', []);
    await g.run(30);
    const s6b = await g.state();
    check(s6b.ammo === 25, '단추에서 손을 떼면 사격이 멈춘다', `탄수 ${s6b.ammo}`);
    // 끌지 않고 누르고만 있어도 지금 보는 방향으로 연사된다
    const fb = await g.page.evaluate(() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
    await g.touch('touchStart', [{ x: fb.x, y: fb.y, id: 2 }]);
    await g.run(30);
    const s6c = await g.state();
    check(s6c.ammo === 20 && near(s6c.aim, s6b.aim, 1e-6), '"발사" 단추를 누르고만 있어도 보는 방향 그대로 연사된다', `탄수 25 → ${s6c.ammo}`);
    await g.touch('touchEnd', []);
    await g.page.evaluate(() => { window.__range.world.weapon.ammo = 25; }); // 뒤의 확인들이 쓰는 탄수로 맞춘다
    await g.run(20);
    let s7 = await g.state();
    check(s7.ammo === s6.ammo, '오른쪽 스틱을 놓으면 사격이 멈춘다');
    // 두 손가락 동시: 이동하면서 사격
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }]);
    await g.touch('touchMove', [{ x: g.L.x - 56, y: g.L.y, id: 1 }]);
    await aimStick(g, 0, -1, 1, [{ x: g.L.x - 56, y: g.L.y, id: 1 }]);
    await g.run(30);
    let s8 = await g.state();
    check(s8.px < s7.px - 1.5 && s8.ammo < s7.ammo, '두 스틱을 동시에: 이동하면서 사격', `x ${s7.px.toFixed(2)} → ${s8.px.toFixed(2)}, 탄수 ${s7.ammo} → ${s8.ammo}`);
    await g.touch('touchEnd', []);
    // 재장전 버튼(터치)
    await g.run(5);
    await g.page.tap('#btn-reload');
    await g.run(2);
    let s9 = await g.state();
    check(s9.reloading === true, '재장전 버튼을 누르면 재장전이 시작된다');
    await g.run(100);
    let s10 = await g.state();
    check(s10.ammo === 30 && !s10.reloading, '재장전이 끝나면 30발', `탄수 ${s10.ammo}`);
    // 탄이 떨어져 재장전 버튼이 깜빡이는 동안에도 언제나 눌려야 한다(깜빡임 주기 0.7초 동안 여러 시점에 확인).
    let hitOk = 0;
    await g.page.evaluate(() => { window.__range.world.weapon.ammo = 0; });
    await g.run(2);
    const blinking = await g.page.evaluate(() => document.getElementById('btn-reload').classList.contains('need'));
    for (let i = 0; i < 8; i++) {
      await g.page.waitForTimeout(95);
      const top = await g.page.evaluate(() => {
        const b = document.getElementById('btn-reload').getBoundingClientRect();
        const el = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return el && el.id;
      });
      if (top === 'btn-reload') hitOk += 1;
    }
    check(blinking && hitOk === 8, '탄이 떨어져 재장전 버튼이 깜빡이는 동안에도 버튼이 항상 눌린다', `8번 중 ${hitOk}번 버튼이 맨 위`);
    await g.page.tap('#btn-reload');
    await g.run(2);
    check((await g.state()).reloading === true, '탄 0에서 재장전 버튼 → 재장전 시작');
    await g.run(100);
    await g.shot('phone-1-sticks.png');

    allLogs.push(...g.logs.map((l) => `(폰) ${l}`));
    readbackNotes += g.readbackNotes.length;
    await g.ctx.close();
  }

  // ════ PC(키보드·마우스) ════
  if (!ONLY2) {
    const g = await openGame(browser, url, 'desktop');
    const { page } = g;
    const touchUi = await page.evaluate(() => getComputedStyle(document.getElementById('touch')).display);
    await g.freeze();

    // ── 2
    criterion(2, 'PC에서 WASD 이동, 마우스 조준, 좌클릭 연사가 된다');
    check(touchUi === 'none', 'PC에서는 터치 스틱이 숨겨진다');
    const moves = [['KeyD', 1, 0], ['KeyA', -1, 0], ['KeyS', 0, 1], ['KeyW', 0, -1]];
    for (const [key, ex, ez] of moves) {
      const a = await g.state();
      await page.keyboard.down(key);
      await g.run(30);
      await page.keyboard.up(key);
      await g.run(2);
      const b = await g.state();
      const dx = b.px - a.px, dz = b.pz - a.pz;
      check(near(dx, ex * 2, 0.2) && near(dz, ez * 2, 0.2), `${key.slice(3)} 키 0.5초 → ${ex ? (ex > 0 ? '오른쪽' : '왼쪽') : (ez > 0 ? '뒤' : '앞')}으로 약 2m`, `이동 (${dx.toFixed(2)}, ${dz.toFixed(2)})`);
    }
    // 마우스 조준: 화면의 네 방향을 가리키면 그쪽을 본다
    for (const [ox, oy, name, sign] of [[200, 0, '오른쪽', (a) => Math.cos(a) > 0.7], [-200, 0, '왼쪽', (a) => Math.cos(a) < -0.7], [0, -200, '위', (a) => Math.sin(a) < -0.7], [0, 200, '아래', (a) => Math.sin(a) > 0.7]]) {
      // 카메라가 조준 방향을 따라 움직이므로, 매번 사수의 지금 화면 위치를 다시 구한다.
      const st = await g.state();
      const me = await g.project(st.px, 0.8, st.pz);
      const cx = me.x + ox, cy = me.y + oy;
      await page.mouse.move(cx, cy);
      await g.run(3);
      const sA = await g.state();
      const errNow = await page.evaluate(([x, y]) => window.__t.aimError(x, y), [cx, cy]);
      // 카메라가 조준 방향으로 따라 움직이는 동안에는 가리키는 바닥 지점도 조금씩 바뀐다.
      // 그래서 바로(3프레임) 그쪽을 보는지와, 카메라가 멈춘 뒤(1초) 정확히 맞는지를 둘 다 본다.
      await g.run(60);
      const errSettled = await page.evaluate(([x, y]) => window.__t.aimError(x, y), [cx, cy]);
      check(sign(sA.aim) && errNow < 0.1 && errSettled < 0.01, `마우스를 사수의 ${name}에 두면 곧바로 그쪽을 보고, 가리킨 지점을 정확히 조준한다`,
        `조준각 ${(sA.aim * 180 / Math.PI).toFixed(0)}도, 오차 ${(errNow * 180 / Math.PI).toFixed(1)}도(직후) → ${(errSettled * 180 / Math.PI).toFixed(2)}도(1초 뒤)`);
    }
    // 좌클릭 연사
    await g.place(1.6, 0, 30); // 빈 줄
    const me2 = await g.project(1.6, 0.8, -6);
    await page.mouse.move(me2.x, me2.y);
    await g.run(3);
    await page.mouse.down();
    const fire = await g.run(60);
    const shots = fire.events.filter((e) => e.type === 'shot').length;
    check(shots === 10, '좌클릭을 누르고 있으면 연사(1초에 10발 = 분당 600발)', `${shots}발`);
    await page.mouse.up();
    const a1 = (await g.state()).ammo;
    await g.run(30);
    check((await g.state()).ammo === a1, '버튼을 떼면 멈춘다');
    await page.mouse.down({ button: 'middle' });
    await g.run(20);
    await page.mouse.up({ button: 'middle' });
    check((await g.state()).ammo === a1, '다른 마우스 버튼(가운데)으로는 쏘지 않는다');

    // ── 5 (PC에서 이어서)
    criterion(5, '30발을 쏘면 사격이 멈추고, 재장전 후 다시 30발이 된다(빈 탄창에서 누르고 있으면 자동 재장전)');
    await g.place(1.6, 0, 30);
    await page.evaluate(() => { window.__range.world.stats.shots = 0; });
    await page.mouse.down();
    const mag = await g.run(178); // 30발이 다 나갈 때까지(2.9초) 계속 누름
    const magShots = mag.events.filter((e) => e.type === 'shot').length;
    let s = await g.state();
    check(magShots === 30 && s.ammo === 0, '계속 눌러도 30발만 나가고 멈춘다', `${magShots}발, 남은 탄 ${s.ammo}`);
    check(s.hudAmmo === '0/30', '화면 탄수 표시가 0/30', s.hudAmmo);
    // 4단계 15번(영주 결정): 빈 탄창에서 계속 누르고 있으면 자동으로 재장전한다.
    const more = await g.run(60);
    s = await g.state();
    check(more.events.filter((e) => e.type === 'shot').length === 0 && s.reloading && s.hudReload === '재장전 중', '빈 탄창에서 누르고 있으면 자동으로 재장전을 시작한다(그동안은 나가지 않는다)', s.hudReload);
    await page.mouse.up();
    await g.run(20);
    check((await g.state()).reloading === true, '1.6초가 되기 전에는 아직 재장전 중');
    await g.run(30);
    s = await g.state();
    check(s.ammo === 30 && !s.reloading && s.hudAmmo === '30/30', '재장전이 끝나면 30/30', s.hudAmmo);
    // R 키로도 재장전한다: 몇 발 쏘고 R
    await page.mouse.down();
    await g.run(20);
    await page.mouse.up();
    await g.run(4);
    await page.keyboard.press('KeyR');
    await g.run(2);
    s = await g.state();
    check(s.ammo < 30 && s.reloading && s.hudReload === '재장전 중', 'R 키로 재장전 시작, 화면에 "재장전 중" 표시', s.hudReload);
    await g.run(88); // 1.5초 시점
    check((await g.state()).reloading === true, '1.5초 시점에는 아직 재장전 중');
    await g.run(8); // 1.6초 지남
    s = await g.state();
    check(s.ammo === 30 && !s.reloading && s.hudAmmo === '30/30', '1.6초 뒤 재장전 완료, 30/30', s.hudAmmo);
    await page.mouse.down();
    const again = await g.run(178);
    await page.mouse.up();
    await g.run(100); // 자동으로 시작된 재장전이 끝나게 둔다
    check(again.events.filter((e) => e.type === 'shot').length === 30, '재장전 후 다시 30발');

    // ── 3·4: 궤적, 총구 화염, 탄피 (화면 픽셀로 확인)
    // 흔들림을 끄고(카메라 고정) 레이저도 꺼서 궤적만 본다 — 설정 버튼도 함께 확인된다.
    await page.click('.toggle[data-key=shake]');
    await page.click('.toggle[data-key=laser]');
    const settings = await page.evaluate(() => ({ ...window.__range.settings }));
    await g.place(0, 0, 30);
    await page.evaluate(() => { const fx = window.__range.effects; fx.casings.ring.reset(); fx.casings.state.fill(0); fx.casings.moving = 0; fx.casings.dirty = true; });
    const boardFace = -5 + 0.05;
    const aimPt = await g.project(0, 0.8, boardFace);
    await page.mouse.move(aimPt.x, aimPt.y);
    await g.run(120); // 카메라가 자리 잡을 때까지
    const muzzleZ = -0.62;
    const len = Math.abs(boardFace - muzzleZ);
    const along = (f) => ({ x: 0, y: 0.8, z: muzzleZ - len * f, r: 3 });
    // 0~2: 궤적 위(총구쪽·중간·명중점쪽), 3~4: 총구 화염의 양옆(궤적이 지나가지 않는 자리), 5: 주변 바닥
    const probes = [along(0.12), along(0.5), along(0.78),
      { x: 0.16, y: 0.8, z: muzzleZ - 0.17, r: 3 }, { x: -0.16, y: 0.8, z: muzzleZ - 0.17, r: 3 },
      { x: -0.9, y: 0, z: -0.9, r: 1 }];
    const base = (await g.run(1, probes)).pixels.map((p) => lum(p.hi));
    await page.mouse.down();
    const f0 = await g.run(1, probes); // 발사한 바로 그 프레임
    await page.mouse.up();
    const flash0 = (await g.state()).flash;
    const f1 = await g.run(1, probes);
    const f2 = await g.run(1, probes);
    const f3 = await g.run(1, probes);
    const f4 = await g.run(1, probes);
    const flash4 = (await g.state()).flash;
    const f12 = await g.run(8, probes);
    const tracersAfter = (await g.state()).tracers;
    const L = (r) => r.pixels.map((p) => lum(p.hi));
    const d0 = L(f0).map((v, i) => v - base[i]);
    const d1 = L(f1).map((v, i) => v - base[i]);
    const d3 = L(f3).map((v, i) => v - base[i]);
    const d4 = L(f4).map((v, i) => v - base[i]);
    const d12 = L(f12).map((v, i) => v - base[i]);
    const shotEv = f0.events.find((e) => e.type === 'shot');
    const oneShot = [f0, f1, f2, f3, f4, f12].reduce((n, r) => n + r.events.filter((e) => e.type === 'shot').length, 0);
    const fmt = (d) => d.slice(0, 3).map((v) => (v >= 0 ? '+' : '') + v.toFixed(0)).join(' / ');

    criterion(3, '쏠 때마다 궤적이 총구에서 명중점까지 보인다');
    check(settings.shake === false && settings.laser === false && settings.tracer === true, '설정 버튼으로 흔들림·레이저를 끌 수 있다(궤적만 남김)', JSON.stringify(settings));
    check(!!shotEv && shotEv.hit && near(shotEv.oz, muzzleZ, 0.01) && near(shotEv.z, boardFace, 0.02), '발사 기록: 총구에서 출발해 5m 표적판 앞면에 명중', shotEv ? `총구 z=${shotEv.oz.toFixed(2)} → 명중 z=${shotEv.z.toFixed(2)}` : '발사 없음');
    check(oneShot === 1, '한 프레임만 짧게 클릭해도 정확히 1발이 나간다', `${oneShot}발`);
    check(d0[0] > 40 && d0[2] < 25, '발사 직후(1/60초): 총구 근처만 밝고, 명중점 쪽은 아직 어둡다 → 빛줄기가 총구에서 출발', `밝기 변화 [총구쪽 / 중간 / 명중점쪽] = ${fmt(d0)}`);
    check(d1[1] > 40, '2/60초: 중간 지점을 지나간다', fmt(d1));
    check(d3[2] > 40 || d4[2] > 40, '약 0.06초: 명중점 쪽에 도달한다', `${fmt(d3)} → ${fmt(d4)}`);
    check(Math.max(d12[0], d12[1], d12[2]) < 15 && tracersAfter === 0, '약 0.2초 뒤: 궤적이 사라졌다', `${fmt(d12)}, 남은 궤적 ${tracersAfter}개`);
    // 연사: 한 발마다 궤적 하나
    await g.place(1.6, 0, 30);
    await g.run(30);
    let tracerFrames = 0;
    let shotFrames = 0;
    await page.mouse.down();
    for (let i = 0; i < 30; i++) {
      const r1 = await g.run(1);
      if (r1.events.some((e) => e.type === 'shot')) {
        shotFrames += 1;
        if ((await g.state()).tracers >= 1) tracerFrames += 1;
      }
    }
    await page.mouse.up();
    check(shotFrames === 5 && tracerFrames === 5, '연사 5발 모두 궤적이 생긴다', `발사 ${shotFrames}회 중 궤적 ${tracerFrames}회`);
    // 궤적 끄기(버튼을 누른 뒤 마우스를 다시 조준 위치로 옮겨서 쏜다)
    const aimBack = await g.project(1.6, 0.8, -6);
    await page.click('.toggle[data-key=tracer]');
    await page.mouse.move(aimBack.x, aimBack.y);
    await g.run(30);
    const ammoOff0 = (await g.state()).ammo;
    await page.mouse.down();
    await g.run(2);
    const offSt = await g.state();
    await page.mouse.up();
    await page.click('.toggle[data-key=tracer]');
    await page.mouse.move(aimBack.x, aimBack.y);
    await g.run(30);
    await page.mouse.down();
    await g.run(2);
    const onSt = await g.state();
    await page.mouse.up();
    check(offSt.ammo === ammoOff0 - 1 && offSt.tracers === 0, '궤적을 끄면 쏴도 궤적이 나오지 않는다', `발사 ${ammoOff0 - offSt.ammo}발, 궤적 ${offSt.tracers}개`);
    check(onSt.tracers === 1, '다시 켜면 궤적이 나온다', `궤적 ${onSt.tracers}개`);
    const tracerBtn = await page.evaluate(() => ({ on: document.querySelector('.toggle[data-key=tracer]').classList.contains('on'), value: window.__range.settings.tracer }));
    check(tracerBtn.on && tracerBtn.value === true, '버튼 표시(●/○)와 실제 설정이 일치한다', JSON.stringify(tracerBtn));

    criterion(4, '총구 화염과 탄피 배출이 보이고 탄피가 바닥에 남는다');
    const flashOn = Math.max(d0[3], d0[4]);
    const flashOff = Math.max(d4[3], d4[4]);
    check(flash0 === true && flashOn > 60, '발사 프레임에 총구 옆으로 화염이 번쩍인다', `총구 옆 밝기 +${flashOn.toFixed(0)}`);
    check(d0[5] > 12, '발사 프레임에 주변 바닥이 밝아진다(순간 조명)', `바닥 밝기 +${d0[5].toFixed(0)}`);
    check(flash4 === false && flashOff < 20, '화염은 0.05초 뒤 꺼진다', `4프레임 뒤 +${flashOff.toFixed(0)}`);
    // 탄피: 10발 쏘고 세기
    await page.evaluate(() => { const fx = window.__range.effects; fx.casings.ring.reset(); fx.casings.state.fill(0); fx.casings.moving = 0; fx.casings.dirty = true; });
    await g.place(1.6, 0, 30);
    const me3 = await g.project(1.6, 0.8, -6);
    await page.mouse.move(me3.x, me3.y);
    await g.run(20);
    await page.mouse.down();
    await g.run(60);
    await page.mouse.up();
    s = await g.state();
    check(s.casings === 10, '10발 쏘면 탄피 10개가 나온다', `${s.casings}개`);
    const cas = await page.evaluate(() => {
      const c = window.__range.effects.casings;
      const out = [];
      for (let i = 0; i < c.used; i++) out.push({ x: c.pos[i * 3], y: c.pos[i * 3 + 1], z: c.pos[i * 3 + 2], state: c.state[i] });
      return out;
    });
    check(cas.some((c) => c.y > 0.1), '쏘는 동안 탄피가 공중에 떠 있다(튀어 나감)');
    await g.run(180);
    const cas2 = await page.evaluate(() => {
      const r = window.__range;
      const c = r.effects.casings;
      const out = [];
      for (let i = 0; i < c.used; i++) out.push({ x: c.pos[i * 3], y: c.pos[i * 3 + 1], z: c.pos[i * 3 + 2], state: c.state[i] });
      return { list: out, drawn: r.effects.casingMesh.count };
    });
    check(cas2.list.every((c) => c.state === 2 && near(c.y, 0.02, 0.001)), '3초 뒤 탄피가 모두 바닥에 멈춰 있다', `높이 ${cas2.list.map((c) => c.y.toFixed(2)).join(',')}`);
    check(cas2.list.every((c) => c.x > 1.6 + 0.2), '탄피는 사수의 오른쪽 옆으로 떨어진다(위를 보고 쏠 때)', `x ${Math.min(...cas2.list.map((c) => c.x)).toFixed(2)} ~ ${Math.max(...cas2.list.map((c) => c.x)).toFixed(2)}`);
    await g.run(300);
    s = await g.state();
    check(s.casings === 10 && cas2.drawn === 10, '5초가 더 지나도 탄피 10개가 그대로 남아 그려진다', `${s.casings}개`);

    // ── 6: 상자
    criterion(6, '상자를 쏘면 조각이 떨어지고, 내구도 0에서 완전히 부서진다');
    const crateX = -4.1; // 5m 선 왼쪽 상자
    await g.place(crateX, 0, 30);
    const cpt = await g.project(crateX, 0.8, -4.5);
    await page.mouse.move(cpt.x, cpt.y);
    await g.run(40);
    const before = await g.state();
    const up0 = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.crateMesh, 0));
    const seq = [];
    await page.mouse.down();
    for (let i = 0; i < 70 && seq.filter((x) => x.type === 'crateBreak').length === 0; i++) {
      const r1 = await g.run(1);
      for (const e of r1.events) {
        if (e.type === 'crateHit' || e.type === 'crateBreak') seq.push({ type: e.type, hp: e.hp, debris: (await g.state()).debris });
      }
    }
    await page.mouse.up();
    const hitsSeq = seq.filter((x) => x.type === 'crateHit');
    const hps = hitsSeq.map((x) => x.hp);
    check(hps.join(',') === '50,40,30,20,10,0', '맞을 때마다 내구도가 10씩 줄어 6발에 0이 된다', `60 → ${hps.join(' → ')}`);
    const debrisSteps = hitsSeq.map((x) => x.debris);
    check(debrisSteps.slice(0, 5).every((d, i) => d === before.debris + (i + 1) * 2), '맞을 때마다 판자 조각이 2개씩 떨어진다', `조각 수 ${debrisSteps.slice(0, 5).join(' → ')}`);
    s = await g.state();
    check(seq.some((x) => x.type === 'crateBreak') && s.crates[0].alive === false, '내구도 0에서 완전히 부서진다');
    check(s.debris === before.debris + 6 * 2 + 14, '부서질 때 판자 14조각이 한꺼번에 흩어진다', `조각 ${before.debris} → ${s.debris}`);
    const up1 = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.crateMesh, 0));
    check(up0.scale > 0.9 && up1.scale === 0, '부서진 상자는 화면에서 사라진다', `크기 ${up0.scale.toFixed(2)} → ${up1.scale}`);
    await g.shot('pc-6-crate-break.png');
    const flying = await page.evaluate(() => {
      const d = window.__range.impacts.debris;
      let maxY = 0;
      for (let i = 0; i < d.used; i++) maxY = Math.max(maxY, d.pos[i * 3 + 1]);
      return maxY;
    });
    check(flying > 0.3, '조각이 공중으로 튀어 오른다(물리)', `가장 높은 조각 ${flying.toFixed(2)}m`);
    await g.run(240);
    const rest = await page.evaluate(() => {
      const d = window.__range.impacts.debris;
      let maxY = 0, spread = 0;
      for (let i = 0; i < d.used; i++) { maxY = Math.max(maxY, d.pos[i * 3 + 1]); spread = Math.max(spread, Math.hypot(d.pos[i * 3] + 4.1, d.pos[i * 3 + 2] + 5)); }
      return { maxY, spread, moving: d.moving };
    });
    check(rest.moving === 0 && rest.maxY < 0.05, '4초 뒤 조각이 모두 바닥에 가라앉아 멈춘다', `움직이는 조각 ${rest.moving}개`);
    check(rest.spread > 1.2, '조각이 상자 자리에서 사방으로 흩어져 있다', `가장 멀리 간 조각 ${rest.spread.toFixed(1)}m`);
    // 부서진 자리는 탄이 통과
    await g.place(crateX, 0, 30);
    await page.mouse.down();
    const thru = await g.run(12);
    await page.mouse.up();
    check(thru.events.filter((e) => e.type === 'shot').every((e) => e.material !== 'wood' || e.z < -6), '부서진 상자 자리는 탄이 통과한다');
    // 전부 부수면 5초 뒤 다시 채워짐: 마지막 상자가 부서진 프레임과 다시 채워진 프레임을 잰다.
    let lastBreak = -1;
    for (const [cx, cz] of [[-2.3, -5], [-3.2, -10], [-3.2, -15]]) {
      await g.place(cx, cz + 3, 30);
      const p2 = await g.project(cx, 0.8, cz);
      await page.mouse.move(p2.x, p2.y);
      await g.run(3);
      await page.mouse.down();
      const r2 = await g.run(80);
      await page.mouse.up();
      for (const e of r2.events) if (e.type === 'crateBreak') lastBreak = e.f;
    }
    s = await g.state();
    check(s.crates.every((c) => !c.alive), '상자 4개를 모두 부쉈다', s.crates.map((c) => c.hp).join(','));
    await g.place(0, 2, 30);
    const waitR = await g.run(330);
    const resp = waitR.events.find((e) => e.type === 'cratesRespawn');
    s = await g.state();
    const gapFrames = resp ? resp.f - lastBreak : -1;
    check(resp && Math.abs(gapFrames - 300) <= 1 && s.crates.every((c) => c.alive && c.hp === 60), '전부 부서지고 정확히 5초 뒤 상자 4개가 다시 채워진다', `${(gapFrames / 60).toFixed(2)}초 뒤, 내구도 ${s.crates.map((c) => c.hp).join(',')}`);
    const upR = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.crateMesh, 0));
    check(upR.scale > 0.9, '다시 채워진 상자가 화면에 보인다', `크기 ${upR.scale.toFixed(2)}`);

    // ── 7·8: 탄흔과 재질별 효과
    criterion(7, '방벽·벽에 탄흔이 맞은 위치에 남는다');
    // (준비) 앞 단계의 연사에서 퍼진 탄이 옆 구역 가스통에 맞으면 가스가 계속 새어, 그 입자가 아래 재질별 입자 색 확인에 섞인다
    // (탄 퍼짐은 무작위라 실행마다 다르다). 새는 가스통을 새것으로 돌려놓고 시작한다.
    const sealed = await page.evaluate(() => {
      const w = window.__range.world; let n = 0;
      for (const c of w.targets.canisters) { if (c.leakCount > 0) n += 1; c.hp = w.targets.canisterCfg.hp; c.leakCount = 0; }
      return n;
    });
    if (sealed) console.log(`   · (준비) 앞 단계에서 빗나간 탄에 맞아 가스가 새던 가스통 ${sealed}개를 새것으로 돌려놓았다`);
    await g.run(120);
    const dec0 = (await g.state()).decals;
    // 방벽(플라스틱) 5m
    await g.place(3.2, 0, 30);
    const bp = await g.project(3.2, 0.8, -4.75);
    await page.mouse.move(bp.x, bp.y);
    await g.run(60);
    const faceProbe = [{ x: 2.7, y: 0.5, z: -4.75, r: 1 }, { x: 3.2, y: 0.3, z: -4.75, r: 1 }, { x: 3.7, y: 0.6, z: -4.75, r: 1 }];
    const faceBefore = (await g.run(1, faceProbe)).pixels.map((p) => lum(p.lo));
    const pCur0 = (await g.state()).particleCursor;
    await page.mouse.down();
    const barr = await g.run(90);
    await page.mouse.up();
    const barrHits = barr.events.filter((e) => e.type === 'shot' && e.hit && e.material === 'plastic');
    const dec1 = (await g.state()).decals;
    check(barrHits.length >= 10 && dec1 - dec0 === barrHits.length, '방벽에 맞은 탄마다 탄흔이 하나씩 생긴다', `명중 ${barrHits.length}발 → 탄흔 ${dec1 - dec0}개`);
    const decals = [];
    for (let i = dec0; i < dec1; i++) decals.push(await page.evaluate((i) => window.__t.decal(i), i));
    const errs = decals.map((d, i) => Math.hypot(d.x - barrHits[i].x, d.y - barrHits[i].y, d.z - barrHits[i].z));
    check(Math.max(...errs) < 0.13, '탄흔 위치가 명중점과 일치한다(면 밖으로 삐져나오지 않게 최대 한 뼘 안에서 보정)', `가장 큰 차이 ${(Math.max(...errs) * 100).toFixed(1)}cm`);
    check(decals.every((d) => near(d.z, -4.75 + 0.012, 0.002)), '탄흔이 방벽 앞면에 붙어 있다');
    await g.run(120); // 입자가 사라질 때까지
    const decalProbes = decals.slice(0, 8).map((d) => ({ x: d.x, y: d.y, z: d.z, r: 1 }));
    const after = (await g.run(1, decalProbes)).pixels.map((p) => lum(p.lo));
    const faceAvg = faceBefore.reduce((a, b) => a + b, 0) / faceBefore.length;
    check(after.every((v) => v < faceAvg - 40), '화면에서도 탄흔 자리가 어둡게 보인다(주황 면 위의 검은 자국)', `방벽 면 밝기 ${faceAvg.toFixed(0)} → 탄흔 자리 ${after.map((v) => v.toFixed(0)).join(',')}`);
    await g.shot('pc-7-barrier-decals.png');
    await g.run(600); // 10초 뒤에도 남아 있는가
    check((await g.state()).decals === dec1, '10초가 지나도 탄흔이 남아 있다');
    const plasticColors = await page.evaluate(([a, n]) => window.__t.particleColors(a, n), [pCur0, barrHits.length * 6]);

    // 벽(콘크리트): 뒤쪽 벽을 10m 거리에서
    await g.place(1.6, -8.5, 30);
    const wp = await g.project(1.6, 0.8, -18);
    await page.mouse.move(wp.x, wp.y);
    await g.run(60);
    const pCur2 = (await g.state()).particleCursor;
    await page.mouse.down();
    const wall = await g.run(60);
    await page.mouse.up();
    const wallHits = wall.events.filter((e) => e.type === 'shot' && e.hit && e.material === 'concrete');
    const dec2 = (await g.state()).decals;
    const wallDecals = [];
    for (let i = dec1; i < dec2; i++) wallDecals.push(await page.evaluate((i) => window.__t.decal(i), i));
    const wallErr = wallDecals.map((d, i) => Math.hypot(d.x - wallHits[i].x, d.y - wallHits[i].y, d.z - wallHits[i].z));
    check(wallHits.length >= 8 && dec2 - dec1 === wallHits.length && Math.max(...wallErr) < 0.13, '뒤쪽 콘크리트 벽에도 맞은 위치마다 탄흔이 남는다', `명중 ${wallHits.length}발 → 탄흔 ${dec2 - dec1}개, 가장 큰 차이 ${(Math.max(...wallErr) * 100).toFixed(1)}cm`);
    const concreteColors = await page.evaluate(([a, n]) => window.__t.particleColors(a, n), [pCur2, wallHits.length * 12]);
    await g.shot('pc-8-concrete.png');
    // 옆 벽
    await g.place(4.6, -2, 30);
    const sp = await g.project(5.5, 0.8, -2);
    await page.mouse.move(sp.x, sp.y);
    await g.run(10);
    await page.mouse.down();
    const side = await g.run(30);
    await page.mouse.up();
    const sideHits = side.events.filter((e) => e.type === 'shot' && e.hit && e.material === 'concrete');
    const dec3 = (await g.state()).decals;
    const sideDecal = await page.evaluate((i) => window.__t.decal(i), dec2);
    check(dec3 - dec2 === sideHits.length && sideHits.length >= 4 && near(sideDecal.x, 5.5 - 0.012, 0.002), '옆 벽에도 탄흔이 벽면에 붙어 남는다', `명중 ${sideHits.length}발 → 탄흔 ${dec3 - dec2}개`);

    // 나무(상자) 효과 색
    await g.run(90);
    await g.place(-4.1, 0, 30);
    const cp2 = await g.project(-4.1, 0.8, -4.5);
    await page.mouse.move(cp2.x, cp2.y);
    await g.run(40);
    const pCur4 = (await g.state()).particleCursor;
    const debris4 = (await g.state()).debris;
    const dec4 = (await g.state()).decals;
    await page.mouse.down();
    const wood = await g.run(25); // 5발(부서지기 전)
    await page.mouse.up();
    const woodHits = wood.events.filter((e) => e.type === 'shot' && e.hit && e.material === 'wood');
    const sW = await g.state();
    const woodColors = await page.evaluate(([a, n]) => window.__t.particleColors(a, n), [pCur4, woodHits.length * 10]);
    await g.shot('pc-8-wood.png');

    criterion(8, '재질(나무·플라스틱·콘크리트)에 따라 명중 효과가 다르다');
    const isGray = (c) => Math.abs(c[0] - c[1]) < 0.04 && Math.abs(c[1] - c[2]) < 0.04;
    const isSpark = (c) => c[0] > 1.2; // 조명보다 밝게 빛나는 불꽃
    const isOrange = (c) => c[0] > 0.7 && c[1] / c[0] > 0.4 && c[1] / c[0] < 0.6 && c[2] / c[0] < 0.2;
    const isBrown = (c) => c[0] <= 1.0 && c[0] > c[1] && c[1] > c[2] && c[2] / c[0] > 0.3 && c[2] / c[0] < 0.75;
    const share = (list, f) => (list.length ? list.filter(f).length / list.length : NaN);
    const others = (list, f) => { const m = {}; for (const c of list) if (!f(c)) { const k = c.map((v) => v.toFixed(2)).join(' '); m[k] = (m[k] || 0) + 1; } return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k}×${n}`).join(', '); };
    check(woodColors.length >= 40 && plasticColors.length >= 60 && concreteColors.length >= 96, '재질마다 명중 입자를 충분히 모았다', `나무 ${woodColors.length}, 플라스틱 ${plasticColors.length}, 콘크리트 ${concreteColors.length}개`);
    check(woodHits.length >= 4 && share(woodColors, isBrown) === 1 && sW.debris - debris4 === woodHits.length * 2 && sW.decals === dec4,
      '나무: 갈색 나무 조각·먼지 + 판자 파편, 탄흔 없음', `갈색 입자 ${(share(woodColors, isBrown) * 100).toFixed(0)}%, 판자 +${sW.debris - debris4}, 탄흔 +${sW.decals - dec4}${share(woodColors, isBrown) < 1 ? ' · 다른 색: ' + others(woodColors, isBrown) : ''}`);
    check(share(plasticColors, isOrange) === 1 && decals.every((d) => d.r < 0.05 && d.g < 0.05 && d.b < 0.05),
      '플라스틱: 주황색 작은 파편 + 검은 탄흔', `주황 입자 ${(share(plasticColors, isOrange) * 100).toFixed(0)}%, 탄흔 색 ${decals[0].r.toFixed(2)}${share(plasticColors, isOrange) < 1 ? ' · 다른 색: ' + others(plasticColors, isOrange) : ''}`);
    check(share(concreteColors, isSpark) > 0.4 && share(concreteColors, isGray) > 0.3 && share(concreteColors, (c) => isSpark(c) || isGray(c)) === 1 && wallDecals.every((d) => isGray([d.r, d.g, d.b]) && d.r > 0.1),
      '콘크리트: 불꽃 + 회색 먼지 + 회색 탄흔', `불꽃 ${(share(concreteColors, isSpark) * 100).toFixed(0)}%, 회색 먼지 ${(share(concreteColors, isGray) * 100).toFixed(0)}%, 탄흔 색 ${wallDecals[0].r.toFixed(2)}`);
    check(share(woodColors, isOrange) === 0 && share(woodColors, isSpark) === 0 && share(plasticColors, isBrown) === 0 && share(plasticColors, isSpark) === 0 && share(concreteColors, isOrange) === 0 && share(concreteColors, isBrown) === 0,
      '세 재질의 효과가 서로 섞이지 않는다');

    // ── 9: 표적판
    criterion(9, '표적판에 데미지 숫자가 뜨고 쓰러졌다 복귀한다');
    await g.run(200);
    await g.place(0, 0, 30);
    const bp2 = await g.project(0, 0.8, -4.95);
    await page.mouse.move(bp2.x, bp2.y);
    await g.run(90);
    const upA = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.boardMesh, 0));
    const boardSeq = [];
    const numbers = [];
    await page.mouse.down();
    let downAt = -1;
    for (let i = 0; i < 40 && downAt < 0; i++) {
      const r1 = await g.run(1);
      for (const e of r1.events) {
        if (e.type === 'boardHit') {
          boardSeq.push(e.hp);
          const dom = await page.evaluate(() => [...document.querySelectorAll('.dmg')].filter((el) => el.style.display !== 'none').map((el) => {
            const b = el.getBoundingClientRect();
            return { text: el.textContent, x: b.x + b.width / 2, y: b.y + b.height / 2, strong: el.classList.contains('strong') };
          }));
          const at = await g.project(e.x, e.y, e.z);
          numbers.push({ dom, at, damage: e.damage });
        }
        if (e.type === 'boardDown') downAt = i;
      }
    }
    await page.mouse.up();
    check(boardSeq.join(',') === '20,10,0', '표적판 내구도 30: 3발에 0이 된다', `30 → ${boardSeq.join(' → ')}`);
    check(numbers.length === 3 && numbers.every((n) => n.dom.length >= 1 && n.dom.every((d) => d.text === String(n.damage))), '맞을 때마다 화면에 데미지 숫자 "10"이 뜬다', numbers.map((n) => n.dom.map((d) => d.text).join('+')).join(' | '));
    const first = numbers[0];
    const nd = first ? Math.hypot(first.dom[0].x - first.at.x, first.dom[0].y - first.at.y) : 999;
    check(nd < 60, '숫자는 맞은 자리 바로 위에 뜬다', `명중점에서 ${nd.toFixed(0)}픽셀`);
    await g.shot('pc-9-board-number.png');
    await g.run(20);
    s = await g.state();
    const upB = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.boardMesh, 0));
    check(s.boards[0].down && upA.upY > 0.99 && upB.upY < 0.15, '3발째에 쓰러진다(판이 바닥으로 눕는다)', `세워진 정도 ${upA.upY.toFixed(2)} → ${upB.upY.toFixed(2)}`);
    // 쓰러진 동안은 탄이 통과
    await page.mouse.down();
    const over = await g.run(12);
    await page.mouse.up();
    check(over.events.filter((e) => e.type === 'boardHit' && e.z > -6).length === 0, '쓰러져 있는 동안은 맞지 않는다');
    await g.run(60);
    check((await g.state()).dmg === 0, '숫자는 잠시 뒤 사라진다');
    await g.run(60); // 쓰러진 뒤 약 2.5초
    check((await g.state()).boards[0].down === true, '2.5초 시점에는 아직 쓰러져 있다');
    await g.run(60); // 약 3.5초
    s = await g.state();
    const upC = await page.evaluate(() => window.__t.instanceUp(window.__range.targetsView.boardMesh, 0));
    check(!s.boards[0].down && s.boards[0].hp === 30 && upC.upY > 0.99, '3초 뒤 다시 일어서고 내구도도 30으로 돌아온다', `세워진 정도 ${upC.upY.toFixed(2)}, 내구도 ${s.boards[0].hp}`);

    // ── 10: 사거리
    criterion(10, '12m 넘는 탄은 표적에 닿지 않는다');
    // 15m 선 상자를 쏜다. 같은 줄의 10m 상자를 먼저 부숴 길을 연다.
    await g.run(120);
    await g.place(-3.2, -7, 30);
    const c10 = await g.project(-3.2, 0.8, -9.5);
    await page.mouse.move(c10.x, c10.y);
    await g.run(5);
    await page.mouse.down();
    await g.run(70);
    await page.mouse.up();
    s = await g.state();
    check(!s.crates[2].alive, '준비: 10m 상자를 부숴 15m 상자까지 길을 열었다');
    const farFace = -15 + 0.45; // 15m 상자 앞면 z
    const tryFrom = async (z) => {
      await g.place(-3.2, z, 30);
      const p3 = await g.project(-3.2, 0.8, farFace);
      await page.mouse.move(p3.x, p3.y);
      await g.run(40); // 퍼짐 회복
      const hp0 = (await g.state()).crates[3].hp;
      await page.mouse.down();
      const r1 = await g.run(100);
      await page.mouse.up();
      const shotsHere = r1.events.filter((e) => e.type === 'shot');
      return { hp0, hp1: (await g.state()).crates[3].hp, shots: shotsHere, muzzleDist: Math.abs(farFace - z) - 0.62 };
    };
    const farTry = await tryFrom(0); // 사격선
    check(farTry.shots.length === 17 && farTry.hp1 === farTry.hp0, `사격선에서 15m 상자(총구에서 ${farTry.muzzleDist.toFixed(1)}m)를 17발 쏴도 내구도가 그대로`, `내구도 ${farTry.hp0} → ${farTry.hp1}`);
    const missed = farTry.shots.filter((e) => !e.hit);
    const flown = missed.map((e) => Math.hypot(e.x - e.ox, e.z - e.oz));
    check(missed.length >= 12 && flown.every((d) => near(d, 12, 0.02)), '빗나간 탄의 궤적은 총구에서 12m 지점에서 끝난다', `${missed.length}발, 날아간 거리 ${Math.min(...flown).toFixed(2)}~${Math.max(...flown).toFixed(2)}m`);
    const edge = await tryFrom(-1.5); // 총구에서 12.4m
    check(edge.hp1 === edge.hp0, `조금 다가가도(총구에서 ${edge.muzzleDist.toFixed(1)}m) 아직 닿지 않는다`, `내구도 ${edge.hp0} → ${edge.hp1}`);
    const nearTry = await tryFrom(-2.6); // 총구에서 11.3m
    check(nearTry.hp1 < nearTry.hp0, `12m 안으로 들어가면(총구에서 ${nearTry.muzzleDist.toFixed(1)}m) 같은 상자에 닿는다`, `내구도 ${nearTry.hp0} → ${nearTry.hp1}`);
    // 조준선(레이저)도 12m에서 끝나는가: 레이저를 버튼으로 다시 켜고, 표적이 없는 줄에서 앞을 본다.
    await page.click('.toggle[data-key=laser]');
    await g.place(1.6, 0, 30);
    const lp = await g.project(1.6, 0.8, -8);
    await page.mouse.move(lp.x, lp.y);
    await g.run(40);
    const lp2 = await g.project(1.6, 0.8, -8); // 카메라가 따라온 뒤 다시 맞춘다
    await page.mouse.move(lp2.x, lp2.y);
    await g.run(5);
    const laser = await page.evaluate(() => {
      const r = window.__range;
      let len = null, visible = false;
      r.scene.traverse((o) => { if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0xff2a1e) { len = o.scale.x; visible = o.visible; } });
      return { len, visible, on: r.settings.laser, aim: r.world.player.aim };
    });
    check(laser.on && laser.visible && near(laser.len, 12, 0.01), '레이저 조준선도 총구에서 12m 지점에서 끝난다', `${laser.len === null ? '없음' : laser.len.toFixed(2)}m`);
    await g.place(0, 0, 30);
    const lp3 = await g.project(0, 0.8, -4.95);
    await page.mouse.move(lp3.x, lp3.y);
    await g.run(40);
    const lp4 = await g.project(0, 0.8, -4.95);
    await page.mouse.move(lp4.x, lp4.y);
    await g.run(5);
    const laser2 = await page.evaluate(() => {
      const r = window.__range;
      let len = null;
      r.scene.traverse((o) => { if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0xff2a1e) len = o.scale.x; });
      return len;
    });
    check(near(laser2, 4.95 - 0.62, 0.02), '표적이 있으면 레이저는 표적에서 끊긴다(5m 표적판)', `${laser2 === null ? '없음' : laser2.toFixed(2)}m`);

    // ── 성능 상한(기획서 7번)
    await page.mouse.move(640, 200);
    await g.run(30);
    // 최악 장면: 연사하면서 상자 4개가 동시에 부서진다.
    await page.evaluate(() => {
      const r = window.__range;
      for (const k of ['tracer', 'laser', 'shake']) r.settings[k] = true;
      r.world.player.x = 3.2; r.world.player.z = 0; r.world.weapon.ammo = 30;
    });
    const bpt = await g.project(3.2, 0.8, -4.75);
    await page.mouse.move(bpt.x, bpt.y);
    await page.mouse.down();
    await g.run(20);
    let maxCalls = 0;
    let maxTris = 0;
    for (let i = 0; i < 40; i++) {
      if (i === 2) {
        await page.evaluate(() => {
          const r = window.__range;
          for (const c of r.world.targets.crates) {
            c.alive = false; c.hp = 0; c.solid.active = false;
            r.impacts.onCrateBreak({ x: c.x, y: 0.45, z: c.z, nx: 0, nz: 1 });
          }
        });
      }
      await g.run(1);
      const st2 = await g.state();
      maxCalls = Math.max(maxCalls, st2.calls);
      maxTris = Math.max(maxTris, st2.triangles);
      if (i === 8) await g.shot('pc-perf-worst.png');
    }
    await page.mouse.up();
    perf.drawCalls = maxCalls;
    perf.triangles = maxTris;
    // 상한 시험: 훨씬 많이 만들어도 정해진 개수를 넘지 않는가
    // (그래픽 카드 없는 서버에서도 금방 끝나도록 이 구간만 화면을 아주 작게 그리고, 매 프레임 한 발씩 쏜다.)
    const caps = await page.evaluate(() => {
      const r = window.__range;
      const w = r.world;
      const size = { w: window.innerWidth, h: window.innerHeight };
      r.renderer.setSize(96, 54, false);
      // 상자 파괴 30회 × 4개 = 판자 1,680조각 요청
      for (let i = 0; i < 30; i++) for (const c of w.targets.crates) r.impacts.onCrateBreak({ x: c.x, y: 0.45, z: c.z, nx: 0, nz: 1 });
      // 방벽에 600발(탄흔·탄피·입자)
      let fired = 0;
      let maxParticlesLive = 0;
      w.player.x = 3.2; w.player.z = 0; w.player.prevX = 3.2; w.player.prevZ = 0;
      // 이 구간만 입력을 "정면으로 계속 사격"으로 고정한다(풀 상한 시험용).
      const realSample = r.input.sample;
      r.input.sample = (out) => { out.moveX = 0; out.moveZ = 0; out.aiming = true; out.aimX = 0; out.aimZ = -1; out.fire = true; out.reload = false; };
      for (let guard = 0; fired < 600 && guard < 1500; guard++) {
        w.weapon.ammo = 30;
        w.weapon.cooldown = 0;
        const before = w.stats.shots;
        window.__t.run(1);
        fired += w.stats.shots - before;
        maxParticlesLive = Math.max(maxParticlesLive, r.impacts.particlesLive);
      }
      r.input.sample = realSample;
      r.renderer.setSize(size.w, size.h, false);
      return {
        fired, maxParticlesLive,
        debris: r.impacts.debris.used, debrisDrawn: r.impacts.debrisMesh.count, debrisCap: r.impacts.debrisMesh.instanceMatrix.count,
        decals: r.impacts.decalCount, decalsDrawn: r.impacts.decalMesh.count,
        casings: r.effects.casings.used, casingsDrawn: r.effects.casingMesh.count,
        particles: r.impacts.particlesUsed, particleCap: r.impacts.particleMesh.count,
        shadowLights: (() => { let n = 0, size2 = 0; r.scene.traverse((o) => { if (o.isLight && o.castShadow) { n += 1; size2 = o.shadow.mapSize.x; } }); return { n, size: size2 }; })(),
      };
    });
    perf.caps = caps;
    await g.run(2);
    perf.drawCallsAfterStress = (await g.state()).calls;

    allLogs.push(...g.logs.map((l) => `(PC) ${l}`));
    readbackNotes += g.readbackNotes.length;
    await g.ctx.close();
  }

  // ════ 2단계 ════
  if (ONLY === '' || ONLY === '2') {
    try {
      await runStage2({ browser, url, openGame, aimStick, criterion, check, near, lum, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 2);
      check(false, '2단계 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 4단계: 잠입 임무(결과 표에서는 예전 3-A 자리인 "3단계" 칸) ════
  if (ONLY === '' || ONLY === '3') {
    try {
      await runStage4({ browser, url, openGame, aimStick, criterion, check, near, lum, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 3);
      check(false, '4단계(잠입) 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 3-B(무기·부착물·시작 화면) ════
  if (ONLY === '' || ONLY === '4' || ONLY === '3b') {
    try {
      await runStage3b({ browser, url, openGame, criterion, check, near, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 4);
      check(false, '3-B 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 3-C → 3-F(낮 거리, 네온 거리를 대신함) ════
  if (ONLY === '' || ONLY === '5' || ONLY === '3c') {
    try {
      await runStage3c({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 5);
      check(false, '거리(3-F) 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 3-D(거리 파괴) ════
  if (ONLY === '' || ONLY === '6' || ONLY === '3d') {
    try {
      await runStage3d({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 6);
      check(false, '3-D 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 3-E(주인공 3D 모델, 시험) ════
  if (ONLY === '' || ONLY === '7' || ONLY === '3e') {
    try {
      await runHero({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback: (n) => { readbackNotes += n; } });
    } catch (e) {
      criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', 7);
      check(false, '3-E 점검', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
    }
  }

  // ════ 콘솔 오류: 화면을 읽지 않는 깨끗한 실행(실시간) ════
  // 위 점검에서는 스크린샷·픽셀 읽기 때문에 그래픽 드라이버 안내가 섞일 수 있으므로,
  // 아무것도 읽지 않고 실제 속도로 켜서 움직이고 쏘고 재장전하는 동안의 콘솔을 전부(걸러내지 않고) 모은다.
  const cleanLogs = [];
  const liveInfo = {};
  for (const kind of ['phone', 'desktop']) {
    const ctx = await browser.newContext(kind === 'phone' ? { ...devices['iPhone 13'], deviceScaleFactor: 1 } : { viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => cleanLogs.push(`(${kind}) [pageerror] ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') cleanLogs.push(`(${kind}) [${m.type()}] ${m.text()}`); });
    page.on('requestfailed', (r) => cleanLogs.push(`(${kind}) [requestfailed] ${r.url()}`));
    page.on('response', (r) => { if (r.status() >= 400) cleanLogs.push(`(${kind}) [http ${r.status()}] ${r.url()}`); });
    liveInfo[kind] = { shots: 0, ammo: 0, fps: 0, fpsText: '', calls: 0, explosions: 0, thrown: 0, zombies: 0, mode: '', weapon: '', menu: false };
    try {
    // 시작 화면부터 열어 "연습 사격장"을 눌러 들어간다(실제로 쓰는 순서 그대로).
    await page.goto(url, { waitUntil: 'load', timeout: 90000 });
    await page.waitForFunction(() => window.__range && window.__range.ui && window.__range.shooter.ready, null, { timeout: 90000 });
    await page.waitForTimeout(600);
    liveInfo[`${kind}Hero`] = await page.evaluate(() => !!window.__range.shooter.hero); // 이 실행은 주인공 모델을 켠 채로 돈다
    if (kind === 'phone') await page.tap('#btn-play-practice'); else await page.click('#btn-play-practice');
    if (kind === 'phone') {
      const cdp = await ctx.newCDPSession(page);
      const vp = page.viewportSize();
      const t = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
      const Lx = 92, Ly = vp.height - 150;
      // 사격은 "발사" 단추를 누른 채 끌어서 한다(4단계).
      const fbtn = await page.evaluate(() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; });
      const Rx = fbtn.x, Ry = fbtn.y;
      await t('touchStart', [{ x: Lx, y: Ly, id: 1 }, { x: Rx, y: Ry, id: 2 }]);
      await t('touchMove', [{ x: Lx - 30, y: Ly - 40, id: 1 }, { x: Rx - 15, y: Ry - 56, id: 2 }]);
      await page.waitForTimeout(4500);
      await t('touchEnd', []);
      await page.tap('#btn-reload');
      await page.waitForTimeout(2200);
      for (const k of ['tracer', 'laser', 'shake']) await page.tap(`.toggle[data-key=${k}]`);
      await t('touchStart', [{ x: Rx, y: Ry, id: 2 }]);
      await t('touchMove', [{ x: Rx + 56, y: Ry, id: 2 }]);
      await page.waitForTimeout(1500);
      await t('touchEnd', []);
      // 2단계: 수류탄을 톡 눌러 던지고, 끌어서도 던진 뒤 터질 때까지 둔다.
      await page.tap('#btn-grenade');
      await page.waitForTimeout(800);
      const gb = await page.evaluate(() => { const b = document.getElementById('btn-grenade').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      await t('touchStart', [{ x: gb.x, y: gb.y, id: 3 }]);
      await t('touchMove', [{ x: gb.x - 50, y: gb.y - 50, id: 3 }]);
      await page.waitForTimeout(500);
      await t('touchEnd', []);
      await page.waitForTimeout(3200);
      // 3-B: 무기 버튼을 톡 눌러 돌격소총 → 길게 눌러 휠에서 부착물 달기 → 산탄총으로 바꿔 쏜다.
      const wb = await page.evaluate(() => { const b = document.getElementById('btn-weapon').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      await page.tap('#btn-weapon');
      await page.waitForTimeout(1200);
      await t('touchStart', [{ x: wb.x, y: wb.y, id: 5 }]);
      await page.waitForTimeout(1500);
      await t('touchMove', [{ x: wb.x - 100, y: wb.y, id: 5 }]);
      await page.waitForTimeout(600);
      await t('touchEnd', []);
      await page.waitForTimeout(400);
      liveInfo.phoneRifle = await page.evaluate(() => ({ id: window.__range.world.weapon.id, n: window.__range.world.weapon.attachCount }));
      await page.tap('#btn-weapon');
      await page.waitForTimeout(1200);
      await t('touchStart', [{ x: Rx, y: Ry, id: 2 }]);
      await t('touchMove', [{ x: Rx, y: Ry - 56, id: 2 }]);
      await page.waitForTimeout(4000);
      await t('touchEnd', []);
      // 시작 화면으로 돌아갔다가 "잠입 임무"로 들어간다(가기 전에 그때까지의 사격장 기록을 떠 둔다).
      liveInfo.phoneBefore = await page.evaluate(() => { const r = window.__range; return { shots: r.world.stats.shots, explosions: r.world.stats.explosions, thrown: r.world.grenades.thrown }; });
      await page.tap('#btn-menu', { timeout: 5000 });
      await page.waitForTimeout(600);
      await page.tap('#btn-play-mission');
      // 5단계: "잠입 임무"는 스테이지 고르기 화면을 연다. "전부 열기"를 켜고 6번(주택가 거리 = 4단계의 거리)을 고른다.
      if (!(await page.evaluate(() => window.__range.progress.unlockAll))) await page.tap('#btn-unlock');
      await page.tap('#stage-list [data-stage="5"]');
      await page.waitForFunction(() => window.__range.mapId === 'street' && window.__range.stage.surfaces.ready, null, { timeout: 60000 });
      await page.waitForTimeout(2500);
      liveInfo.phoneMission = await page.evaluate(() => ({ mode: window.__range.world.game.mode, menu: window.__range.menuOpen, weapon: window.__range.world.weapon.id }));
      // 4단계: 걸어 올라가며 소음 권총을 쏘고, 수류탄을 던져 터뜨린다(좀비들이 듣고 몰려온다).
      await t('touchStart', [{ x: Lx, y: Ly, id: 1 }]);
      await t('touchMove', [{ x: Lx, y: Ly - 50, id: 1 }]);
      await page.waitForTimeout(1500);
      await t('touchStart', [{ x: Lx, y: Ly - 50, id: 1 }, { x: Rx, y: Ry, id: 2 }]);
      await t('touchMove', [{ x: Lx, y: Ly - 50, id: 1 }, { x: Rx, y: Ry - 50, id: 2 }]);
      await page.waitForTimeout(2500);
      await t('touchEnd', []);
      await page.tap('#btn-grenade');
      await page.waitForTimeout(4500);
      liveInfo.phoneStreet = await page.evaluate(() => { const r = window.__range; return { map: r.mapId, shots: r.world.stats.shots, explosions: r.world.stats.explosions, zombies: r.world.zombies.spawned, reinforced: r.world.reinforce ? r.world.reinforce.spawned : 0, mode: r.world.game.mode, noticed: r.world.stealth.suspects + r.world.stealth.alerts }; });
    } else {
      await page.mouse.move(400, 150);
      await page.keyboard.down('KeyW');
      await page.mouse.down();
      await page.waitForTimeout(4500);
      await page.mouse.up();
      await page.keyboard.up('KeyW');
      await page.keyboard.press('KeyR');
      await page.waitForTimeout(2200);
      await page.mouse.move(900, 100);
      await page.mouse.down();
      await page.waitForTimeout(1500);
      await page.mouse.up();
      // 2단계: 우클릭으로 조준했다 던지고, G로도 던지고, 가스통을 쏴서 연쇄 폭발까지 본다.
      // (이 서버는 화면을 느리게 그려서 게임 시간이 실제 시간보다 천천히 간다. 투척 간격 0.6초를 넉넉히 넘겨 기다린다.)
      await page.mouse.move(700, 250);
      await page.mouse.down({ button: 'right' });
      await page.waitForTimeout(500);
      await page.mouse.up({ button: 'right' });
      await page.waitForTimeout(2000);
      await page.keyboard.down('KeyG');
      await page.waitForTimeout(700);
      await page.keyboard.up('KeyG');
      await page.evaluate(() => { const w = window.__range.world; w.player.x = -1.6; w.player.z = 0; w.weapon.ammo = 30; });
      const cp = await page.evaluate(() => window.__range.followCam.worldToScreen(-1.6, 0.8, -5, { x: 0, y: 0 }));
      await page.mouse.move(cp.x, cp.y);
      await page.waitForTimeout(400);
      const cp2 = await page.evaluate(() => window.__range.followCam.worldToScreen(-1.6, 0.8, -5, { x: 0, y: 0 }));
      await page.mouse.move(cp2.x, cp2.y);
      await page.mouse.down();
      await page.waitForTimeout(1500);
      await page.mouse.up();
      await page.waitForTimeout(3000);
      // 3-B: 2번(돌격소총) → Q 휠에서 부착물 달기 → 3번(산탄총)으로 쏘고 → 마우스 휠로 교체
      await page.keyboard.press('Digit2');
      await page.waitForTimeout(1200);
      await page.keyboard.down('KeyQ');
      await page.waitForTimeout(500);
      await page.mouse.move(640 + 112, 360);
      await page.waitForTimeout(600);
      await page.keyboard.up('KeyQ');
      await page.waitForTimeout(400);
      liveInfo.desktopRifle = await page.evaluate(() => ({ id: window.__range.world.weapon.id, n: window.__range.world.weapon.attachCount }));
      await page.keyboard.press('Digit3');
      await page.waitForTimeout(1200);
      await page.mouse.move(640, 200);
      await page.mouse.down();
      await page.waitForTimeout(4000);
      await page.mouse.up();
      await page.mouse.wheel(0, 100);
      await page.waitForTimeout(1000);
      // 시작 화면으로 돌아갔다가 "잠입 임무"로 들어간다(가기 전에 그때까지의 사격장 기록을 떠 둔다).
      liveInfo.desktopBefore = await page.evaluate(() => { const r = window.__range; return { shots: r.world.stats.shots, explosions: r.world.stats.explosions, thrown: r.world.grenades.thrown }; });
      await page.click('#btn-menu', { timeout: 5000 });
      await page.waitForTimeout(600);
      await page.click('#btn-play-mission');
      // 5단계: "잠입 임무"는 스테이지 고르기 화면을 연다. "전부 열기"를 켜고 6번(주택가 거리 = 4단계의 거리)을 고른다.
      if (!(await page.evaluate(() => window.__range.progress.unlockAll))) await page.click('#btn-unlock');
      await page.click('#stage-list [data-stage="5"]');
      await page.waitForFunction(() => window.__range.mapId === 'street' && window.__range.stage.surfaces.ready, null, { timeout: 60000 });
      await page.waitForTimeout(2500);
      liveInfo.desktopMission = await page.evaluate(() => ({ mode: window.__range.world.game.mode, menu: window.__range.menuOpen, weapon: window.__range.world.weapon.id }));
      // 4단계: 걸어 올라가며 소음 권총을 쏘고, G로 수류탄을 던져 터뜨린다.
      await page.mouse.move(640, 200);
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(1500);
      await page.mouse.down();
      await page.waitForTimeout(2500);
      await page.mouse.up();
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyG');
      await page.waitForTimeout(600);
      await page.keyboard.up('KeyG');
      // 이 서버는 화면을 느리게 그려 게임 시간이 천천히 간다: 정해진 시간만 기다리지 않고 터질 때까지 기다린다(최대 1분).
      await page.waitForFunction(() => window.__range.world.stats.explosions >= 1, null, { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(500);
      liveInfo.desktopStreet = await page.evaluate(() => { const r = window.__range; return { map: r.mapId, shots: r.world.stats.shots, explosions: r.world.stats.explosions, zombies: r.world.zombies.spawned, reinforced: r.world.reinforce ? r.world.reinforce.spawned : 0, mode: r.world.game.mode, noticed: r.world.stealth.suspects + r.world.stealth.alerts }; });
    }
    liveInfo[kind] = await page.evaluate(() => {
      const r = window.__range;
      return { shots: r.world.stats.shots, ammo: r.world.weapon.ammo, fps: r.ui.fps, fpsText: document.getElementById('fps').textContent, calls: r.renderer.info.render.calls,
        explosions: r.world.stats.explosions, thrown: r.world.grenades.thrown, zombies: r.world.zombies.spawned, mode: r.world.game.mode, weapon: r.world.weapon.id, menu: r.menuOpen };
    });
    // 판이 정리되기 전의 기록(발사 수·투척·폭발·좀비 수)으로 판정한다.
    Object.assign(liveInfo[kind], liveInfo[`${kind}Before`] || {});
    } catch (e) {
      // 이 실행이 중간에 멈춰도 앞에서 한 점검 결과는 그대로 출력되게 한다(멈춘 사실은 오류로 센다).
      cleanLogs.push(`(${kind}) [점검 스크립트가 멈춤] ${String(e && e.message ? e.message.split('\n').slice(0, 3).join(' ') : e)}`);
    }
    await ctx.close().catch(() => {});
  }

  criterion(11, '콘솔 오류 0건');
  check(cleanLogs.length === 0, '폰·PC에서 실제 속도로 켜서 이동·연사·재장전·설정 변경·수류탄·가스통 폭발까지 하는 동안 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
  check(liveInfo.phone.shots >= 30 && liveInfo.desktop.shots >= 30, '그 실행에서 실제로 게임이 돌아갔다(탄이 나감)', `폰 ${liveInfo.phone.shots}발, PC ${liveInfo.desktop.shots}발`);
  check(allLogs.length === 0, '완료 기준 1~10을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  check(/^\d+ FPS$/.test(liveInfo.phone.fpsText), '프레임 표시가 숫자로 나온다', liveInfo.phone.fpsText);

  if (ONLY === '' || ONLY === '2') {
    // 2단계의 마지막 두 기준은 위 결과를 모아서 판정한다.
    const stage1 = results.filter((r) => r.stage === 1);
    criterion(12, '1단계 완료 기준 11개가 그대로 통과한다', 2);
    check(!ONLY2 && stage1.length === 11 && stage1.every((r) => r.checks.every((k) => k.ok)), '1단계 기준 11개 모두 통과', ONLY2 ? '이번 실행은 한 단계만 돌려서 판정하지 않음' : `${stage1.filter((r) => r.checks.every((k) => k.ok)).length}/${stage1.length}`);
    criterion(13, '콘솔 오류 0건', 2);
    check(cleanLogs.length === 0, '실제 속도 실행(수류탄 투척·가스통 연쇄 폭발 포함)에서 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
    check(liveInfo.phone.thrown >= 2 && liveInfo.desktop.thrown >= 2 && liveInfo.desktop.explosions >= 3, '그 실행에서 실제로 수류탄을 던지고 폭발이 일어났다', `폰 투척 ${liveInfo.phone.thrown}회·폭발 ${liveInfo.phone.explosions}회, PC 투척 ${liveInfo.desktop.thrown}회·폭발 ${liveInfo.desktop.explosions}회`);
    check(allLogs.length === 0, '2단계 기준을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  }

  // 4단계(잠입)의 12번: 사격장 기준(1·2단계)이 그대로 통과하는지와 콘솔 오류를 모아서 판정한다.
  if (ONLY === '' || ONLY === '3') {
    const earlier = results.filter((r) => r.stage === 1 || r.stage === 2);
    criterion(12, '1·2단계(사격장) 완료 기준이 그대로 통과하고 콘솔 오류 0건', 3);
    check(ONLY === '' && earlier.length === 25 && earlier.every((r) => r.checks.every((k) => k.ok)), '1단계 11개 + 2단계 14개 기준이 모두 통과',
      ONLY === '' ? `${earlier.filter((r) => r.checks.every((k) => k.ok)).length}/${earlier.length}` : '이번 실행은 4단계만 돌려서 판정하지 않음');
    check(cleanLogs.length === 0, '실제 속도 실행(주인공 모델·필터를 켠 채 사격장 → 잠입 임무까지)에서 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
    const pm = liveInfo.phoneMission || {}, dm = liveInfo.desktopMission || {};
    check(pm.mode === 'mission' && pm.menu === false && pm.weapon === 'pistol' && dm.mode === 'mission' && dm.menu === false && dm.weapon === 'pistol', '그 실행에서 "메인" → "잠입 임무"로 들어갔다(소음 권총으로 시작)', `폰 ${JSON.stringify(pm)}, PC ${JSON.stringify(dm)}`);
    const pn = liveInfo.phoneStreet || {}, dn = liveInfo.desktopStreet || {};
    // (이 서버는 화면을 느리게 그려 게임 시간이 천천히 가므로, 횟수는 "실제로 일어났는가"만 본다.)
    // 8단계: 이 실행은 기본 설정이라 총소리에 들키면 증원이 나온다 → 처음 배치는 "나온 수 − 증원 수"로 본다.
    check(pn.map === 'street' && pn.shots >= 2 && pn.explosions >= 1 && pn.zombies - pn.reinforced === 36 && dn.map === 'street' && dn.shots >= 2 && dn.explosions >= 1 && dn.zombies - dn.reinforced === 36,
      '그 실행에서 실제로 거리에서 쏘고 수류탄을 터뜨렸다(처음 배치 36마리, 들킨 뒤 나온 증원은 빼고 센다)', `폰 ${JSON.stringify(pn)}, PC ${JSON.stringify(dn)}`);
    check(allLogs.length === 0, '4단계 기준을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  }

  // 3-B의 7번: 앞 단계(1·2단계, 4단계 잠입)가 그대로 통과하는지와 콘솔 오류를 모아서 판정한다.
  if (ONLY === '' || ONLY === '4' || ONLY === '3b') {
    const earlier = results.filter((r) => r.stage === 1 || r.stage === 2 || r.stage === 3);
    criterion(7, '1·2단계와 4단계(잠입) 완료 기준이 그대로 통과하고, 콘솔 오류 0건', 4);
    check(ONLY === '' && earlier.length === 42 && earlier.every((r) => r.checks.every((k) => k.ok)), '1단계 11개 + 2단계 14개 + 4단계 17개 기준이 모두 통과',
      ONLY === '' ? `${earlier.filter((r) => r.checks.every((k) => k.ok)).length}/${earlier.length}` : '이번 실행은 3-B만 돌려서 판정하지 않음');
    check(cleanLogs.length === 0, '실제 속도 실행(시작 화면 → 무기 교체·부착물 휠·산탄총 포함)에서 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
    check(liveInfo.phoneRifle && liveInfo.phoneRifle.id === 'rifle' && liveInfo.phoneRifle.n === 1 && liveInfo.desktopRifle && liveInfo.desktopRifle.id === 'rifle' && liveInfo.desktopRifle.n === 1,
      '그 실행에서 실제로 무기를 바꾸고 휠로 부착물을 달았다', `폰 ${JSON.stringify(liveInfo.phoneRifle)}, PC ${JSON.stringify(liveInfo.desktopRifle)}`);
    check(allLogs.length === 0, '3-B 기준을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  }

  // 거리 그림(3-F, 점검용 교차로)의 7번: 앞 단계가 그대로 통과하는지와 콘솔 오류를 모아서 판정한다.
  if (ONLY === '' || ONLY === '5' || ONLY === '3c') {
    const earlier = results.filter((r) => r.stage >= 1 && r.stage <= 4);
    criterion(7, '1·2단계와 4단계·3-B 완료 기준이 그대로 통과하고, 콘솔 오류 0건', 5);
    check(ONLY === '' && earlier.length === 54 && earlier.every((r) => r.checks.every((k) => k.ok)), '1단계 11개 + 2단계 14개 + 4단계 17개 + 3-B 12개 기준이 모두 통과',
      ONLY === '' ? `${earlier.filter((r) => r.checks.every((k) => k.ok)).length}/${earlier.length}` : '이번 실행은 거리 그림(3-F)만 돌려서 판정하지 않음');
    check(cleanLogs.length === 0, '실제 속도 실행(주인공 모델·필터를 켠 채 사격장 → 거리)에서 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
    check(allLogs.length === 0, '거리 그림(3-F) 기준을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  }

  // 3-D의 7번(뒷부분): 앞 단계가 그대로 통과하는지와 콘솔 오류를 모아서 판정한다.
  if (ONLY === '' || ONLY === '6' || ONLY === '3d') {
    const earlier = results.filter((r) => r.stage >= 1 && r.stage <= 5);
    criterion(7, '사격장은 그대로다(방벽·벽 파괴 안 됨). 1·2단계와 4단계·3-B·거리 그림(3-F) 완료 기준이 그대로 통과하고, 콘솔 오류 0건', 6);
    check(ONLY === '' && earlier.length === 59 && earlier.every((r) => r.checks.every((k) => k.ok)), '1단계 11개 + 2단계 14개 + 4단계 17개 + 3-B 12개 + 거리 그림(3-F) 5개 기준이 모두 통과',
      ONLY === '' ? `${earlier.filter((r) => r.checks.every((k) => k.ok)).length}/${earlier.length}` : '이번 실행은 3-D만 돌려서 판정하지 않음');
    check(cleanLogs.length === 0, '실제 속도 실행(거리에서 쏘고 수류탄을 터뜨리는 장면 포함)에서 콘솔 오류·경고 0건', cleanLogs.length ? cleanLogs.join(' / ') : '0건');
    check(allLogs.length === 0, '3-D 기준을 점검하는 동안에도 게임 쪽 오류·경고 0건', allLogs.length ? allLogs.join(' / ') : '0건');
  }

  // ════ 폰 세로 화면 스크린샷(보고용, 2배 해상도) ════
  if (!ONLY2) {
    const g = await openGame(browser, url, 'phone', 2);
    await g.freeze();
    await g.shot('phone-a-start.png');
    // 상자 연사 → 부서지는 순간
    await g.place(-2.3, 0, 30);
    await g.run(40);
    await aimStick(g, 0, -1, 1);
    await g.run(33);
    await g.shot('phone-b-crate-hit.png');
    await g.run(8);
    await g.shot('phone-c-crate-break.png');
    await g.touch('touchEnd', []);
    // 표적판 데미지 숫자
    await g.place(0, 0, 30);
    await g.run(50);
    await aimStick(g, 0, -1, 1);
    await g.run(9);
    await g.shot('phone-d-board-number.png');
    await g.run(30);
    await g.touch('touchEnd', []);
    // 방벽 탄흔
    await g.place(3.0, 0, 30);
    await g.run(50);
    await aimStick(g, 0.05, -1, 1);
    await g.run(75);
    await g.shot('phone-e-barrier-decals.png');
    await g.run(170);
    await g.touch('touchEnd', []);
    await g.run(40);
    await g.shot('phone-f-empty.png');
    await g.page.tap('#btn-reload');
    await g.run(50);
    await g.shot('phone-g-reloading.png');
    allLogs.push(...g.logs.map((l) => `(폰 스크린샷) ${l}`));
    await g.ctx.close();
  }

  await browser.close();
  server.close();

  // ── 출력 ──
  const limits = { drawCalls: 150, debris: 200, decals: 150, casings: 120, particles: 600 };
  const c = perf.caps || { shadowLights: {} };
  const perfRows = ONLY2 ? [] : [
    ['그리기 호출(연사 + 상자 4개 동시 파괴)', `${perf.drawCalls}`, `${limits.drawCalls} 이하`, perf.drawCalls <= limits.drawCalls],
    ['그리기 호출(모든 풀이 가득 찬 뒤)', `${perf.drawCallsAfterStress}`, `${limits.drawCalls} 이하`, perf.drawCallsAfterStress <= limits.drawCalls],
    ['물리 파편(1,680개 요청)', `${c.debris} (그려진 수 ${c.debrisDrawn})`, `${limits.debris}`, c.debris <= limits.debris && c.debrisDrawn <= limits.debris],
    [`탄흔(${c.fired}발 명중)`, `${c.decals} (그려진 수 ${c.decalsDrawn})`, `${limits.decals}`, c.decals <= limits.decals && c.decalsDrawn <= limits.decals],
    [`탄피(${c.fired}발)`, `${c.casings} (그려진 수 ${c.casingsDrawn})`, `${limits.casings}`, c.casings <= limits.casings && c.casingsDrawn <= limits.casings],
    ['입자', `${c.particles} (동시에 살아 있던 최대 ${c.maxParticlesLive}, 칸 수 ${c.particleCap})`, `${limits.particles}`, c.particles <= limits.particles && c.particleCap <= limits.particles],
    ['그림자 조명', `${c.shadowLights.n}개, ${c.shadowLights.size}`, '1개, 1024', c.shadowLights.n === 1 && c.shadowLights.size === 1024],
  ];

  let failed = 0;
  const HEAD = { 1: '\n══ 1단계 완료 기준 (design/plan.md 6번) ══', 2: '\n\n══ 2단계 완료 기준 (design/plan-stage2.md 6번) ══', 3: '\n\n══ 4단계 잠입 임무 완료 기준 (design/plan-stage4.md 6번, 예전 3-A 자리) ══',
    4: '\n\n══ 3단계 3-B 완료 기준 (design/plan-stage3.md B4의 1~7, 시작 화면 M3의 8~12) ══',
    5: '\n\n══ 3-F 거리 그림 완료 기준 (design/plan-stage3.md F6, 점검용 교차로에서) ══',
    6: '\n\n══ 3단계 3-D 완료 기준 (design/plan-stage3.md D5) ══',
    7: '\n\n══ 3-E 주인공 3D 모델 시험 1단계 (design/plan-stage3.md E2) ══' };
  for (const stage of [1, 2, 3, 4, 5, 6, 7]) {
    console.log(HEAD[stage]);
    for (const r of results.filter((x) => x.stage === stage).sort((a, b) => a.id - b.id)) {
      const ok = r.checks.every((k) => k.ok);
      if (!ok) failed += 1;
      console.log(`\n${ok ? '통과' : '실패'}  ${r.id}. ${r.title}`);
      for (const k of r.checks) console.log(`   ${k.ok ? '✓' : '✗'} ${k.text}${k.detail ? `  — ${k.detail}` : ''}`);
    }
  }
  console.log('\n\n══ 1단계 성능 상한 (design/plan.md 7번) ══');
  for (const [name, value, limit, ok] of perfRows) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 2단계 성능 상한 (design/plan-stage2.md 7번) ══');
  for (const [name, value, limit, ok] of perf.stage2Rows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 4단계 성능 상한 (design/plan-stage4.md 7번) ══');
  for (const [name, value, limit, ok] of perf.stage4Rows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 3-B 성능 상한 ══');
  for (const [name, value, limit, ok] of perf.stage3bRows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 3-F 거리 성능 상한 ══');
  for (const [name, value, limit, ok] of perf.stage3cRows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 3-D 성능 상한 ══');
  for (const [name, value, limit, ok] of perf.stage3dRows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  console.log('\n══ 3-E 성능 ══');
  for (const [name, value, limit, ok] of perf.heroRows || []) {
    if (!ok) failed += 1;
    console.log(`   ${ok ? '✓' : '✗'} ${name}: ${value} / 상한 ${limit}`);
  }
  if (perf.heroNote) console.log(`   · ${perf.heroNote}`);
  if (perf.stage3cPathMs !== undefined) console.log(`   · 길 찾기 계산 한 번(거리, 0.2초마다): ${perf.stage3cPathMs.toFixed(2)}ms — 이 서버 기준, 참고용`);
  if (perf.stage4StepMs !== undefined) console.log(`   · 규칙 한 스텝(36마리가 모두 쫓을 때): ${perf.stage4StepMs.toFixed(3)}ms — 이 서버 기준, 참고용`);
  console.log(`   · 삼각형 수(최악 장면): 1단계 ${perf.triangles}`);
  console.log(`   · 이 서버(그래픽 카드 없이 CPU로 그림)에서의 프레임: 폰 크기 ${liveInfo.phone.fps} FPS, PC 크기 ${liveInfo.desktop.fps} FPS — 실제 폰 성능과 무관, 참고용`);
  console.log(`   · 점검 도구가 화면을 읽을 때 그래픽 드라이버가 낸 안내 ${readbackNotes}건(게임과 무관, 오류 집계에서 제외)`);
  const total = results.reduce((a, r) => a + r.checks.length, 0);
  const passed = results.reduce((a, r) => a + r.checks.filter((k) => k.ok).length, 0);
  const okCount = (stage) => results.filter((r) => r.stage === stage && r.checks.every((k) => k.ok)).length;
  const allCount = (stage) => results.filter((r) => r.stage === stage).length;
  console.log(`\n합계: 1단계 ${okCount(1)}/${allCount(1)}, 2단계 ${okCount(2)}/${allCount(2)}, 4단계 잠입 ${okCount(3)}/${allCount(3)}, 3-B ${okCount(4)}/${allCount(4)}, 3-F 거리 그림 ${okCount(5)}/${allCount(5)}, 3-D ${okCount(6)}/${allCount(6)}, 3-E ${okCount(7)}/${allCount(7)} 통과 · 세부 확인 ${passed}/${total}개 통과`);

  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ results, perf, perfRows, liveInfo, readbackNotes, cleanLogs, allLogs }, null, 2));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
