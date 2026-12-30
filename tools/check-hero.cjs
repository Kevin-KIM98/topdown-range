// 3-E 주인공 3D 모델 시험 1단계(design/plan-stage3.md E2)를 실제 브라우저에서 확인한다.
// tools/check.cjs가 불러서 쓴다(따로 실행하지 않는다). 결과 표에서는 "7단계" 칸(= 3-E)에 적힌다.
// "지금 도형보다 나아 보이는가"는 사람이 봐야 하므로 여기서는 판정하지 않고, 화면만 찍어 둔다.

const STAGE = 7;

async function runHero({ browser, url, openGame, aimStick, criterion, check, near, perf, allLogs, addReadback }) {
  const C = (id, title) => criterion(id, title, STAGE);
  const install = (page) => page.evaluate(() => {
    const r = window.__range;
    const T = window.__t;
    T.h = () => {
      const sh = r.shooter, w = r.world;
      const hero = sh.hero;
      let skinned = 0, bones = 0, tris = 0;
      if (hero) hero.model.traverse((o) => { if (o.isSkinnedMesh) { skinned += 1; tris += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; } if (o.isBone) bones += 1; });
      const flash = { on: r.effects.flashVisible };
      return {
        hero: !!hero, ready: sh.ready, skinned, bones, tris, clip: hero ? hero.clipLength : 0, time: hero ? hero.mixer.time : 0,
        muzzleY: sh.muzzleY, effectY: r.effects.muzzleY, ruleY: r.config.player.muzzleHeight,
        px: w.player.x, pz: w.player.z, aim: w.player.aim, ammo: w.weapon.ammo, shots: w.stats.shots, hits: w.stats.hits,
        boards: w.targets.boards.map((b) => b.hp), crates: w.targets.crates.map((c) => c.hp),
        calls: r.renderer.info.render.calls, triangles: r.renderer.info.render.triangles, flash,
        primitive: sh.group.children.filter((o) => o.isMesh && o.visible).length,
      };
    };
  });
  // 같은 조작을 그대로 되풀이한다(도형 사수와 주인공 모델에서 규칙 결과가 같은지 비교용)
  const script = async (g) => {
    const { page } = g;
    await g.freeze();
    // 화면 흔들림은 무작위라 마우스가 가리키는 곳(조준)을 실행마다 조금씩 다르게 만든다. 비교를 위해 끈다.
    await page.click('.toggle[data-key=shake]');
    const p = await g.project(0, 0.8, -4);
    await page.mouse.move(p.x, p.y);
    await g.run(40);
    await page.keyboard.down('KeyD');
    await page.mouse.down();
    const a = await g.run(90);
    await page.mouse.up();
    await page.keyboard.up('KeyD');
    await page.keyboard.press('Digit3');
    await g.run(30);
    await page.mouse.down();
    const b = await g.run(60);
    await page.mouse.up();
    const events = [...a.events, ...b.events].filter((e) => e.type === 'shot' || e.type === 'boardHit' || e.type === 'crateHit')
      .map((e) => [e.f, e.type, e.hit ? 1 : 0, e.material, +e.x.toFixed(4), +e.y.toFixed(4), +e.z.toFixed(4), +e.ox.toFixed(4), +e.oy.toFixed(4), +e.oz.toFixed(4)].join(','));
    return { events, state: await page.evaluate(() => window.__t.h()) };
  };

  let withHero = null;
  let withoutHero = null;
  let g = null;
  try {
    // ── 주인공 모델을 켠 PC ──
    g = await openGame(browser, url, 'desktop', 1, '?start=practice&hero=1');
    await install(g.page);
    const { page } = g;
    C(1, '만든 모델·동작 파일을 이 작업 환경으로 내려받아 게임에서 불러올 수 있다');
    let s = await page.evaluate(() => window.__t.h());
    // 모델 자료(.json)와 질감 그림(.jpg)을 합친 크기
    const size = await page.evaluate(async () => {
      const H = window.__range.config.hero;
      const a = await fetch(H.url), b = await fetch(H.texture);
      return { ok: a.ok && b.ok, bytes: (await a.arrayBuffer()).byteLength + (await b.arrayBuffer()).byteLength };
    });
    check(s.hero && s.ready && s.skinned === 1 && s.bones >= 20 && s.clip > 1, '게임이 모델 파일을 불러와 뼈대와 걷는 동작을 쓴다', `뼈 ${s.bones}개, 동작 길이 ${s.clip.toFixed(2)}초, 삼각형 ${s.tris}개`);
    check(s.primitive === 0, '모델을 불러온 뒤에는 도형 몸통·팔이 보이지 않는다(총 도형은 그대로)', `보이는 도형 몸통·팔 ${s.primitive}개`);

    C(4, '모델을 넣어도 그리기 호출 150 이하, 콘솔 오류 0건. 모델 파일은 폰에서 부담 없는 크기다(목표 2MB 이하)');
    check(size.ok && size.bytes <= 2 * 1024 * 1024, '모델 파일은 2MB 이하다', `${(size.bytes / 1024 / 1024).toFixed(2)}MB`);

    C(2, '폰 세로 화면에서 주인공이 지금 도형보다 나아 보이고, 걷는 동작이 어색하지 않다');
    await g.freeze();
    const p0 = await g.project(0, 0.8, -4);
    await page.mouse.move(p0.x, p0.y);
    await g.run(40);
    const idle0 = await page.evaluate(() => window.__t.h());
    await g.run(60);
    const idle1 = await page.evaluate(() => window.__t.h());
    check(idle1.time === idle0.time, '서 있을 때는 동작이 멈춰 있다(조준 자세)', `동작 시점 ${idle0.time.toFixed(2)} → ${idle1.time.toFixed(2)}초`);
    await page.keyboard.down('KeyW');
    await g.run(60);
    await page.keyboard.up('KeyW');
    const fwd = await page.evaluate(() => window.__t.h());
    check(fwd.time > idle1.time + 0.8, '앞으로 걸으면 걷는 동작이 진행된다', `1초 동안 동작 ${(fwd.time - idle1.time).toFixed(2)}초 진행`);
    await g.shot('pc-hero-walk.png');
    await g.run(20);
    const stop0 = await page.evaluate(() => window.__t.h());
    await page.keyboard.down('KeyS');
    await g.run(60);
    await page.keyboard.up('KeyS');
    const back = await page.evaluate(() => window.__t.h());
    check(back.time < stop0.time - 0.8, '뒤로 물러나면 걷는 동작이 거꾸로 돈다(뒷걸음)', `1초 동안 동작 ${(back.time - stop0.time).toFixed(2)}초`);
    check(near(back.muzzleY, back.effectY, 1e-9) && back.muzzleY > 1.1 && back.muzzleY < 1.5, '총은 두 손 높이(어깨 견착)에 들고, 궤적·총구 화염·레이저도 그 높이에서 나온다', `보이는 총구 높이 ${back.muzzleY.toFixed(2)}m (규칙의 총구 높이 ${back.ruleY}m는 그대로)`);
    allLogs.push(...g.logs.map((l) => `(3-E PC) ${l}`));
    addReadback(g.readbackNotes.length);
    await g.ctx.close();
    g = null;

    // ── 규칙 결과 비교: 주인공 모델 / 도형 사수 ──
    C(3, '조준 방향·총구 위치·명중 판정은 지금과 같다(모델만 바뀐다). 1·2·3단계 완료 기준이 그대로 통과한다');
    g = await openGame(browser, url, 'desktop', 1, '?start=practice&hero=1');
    await install(g.page);
    withHero = await script(g);
    perf.heroCalls = withHero.state.calls;
    perf.heroTriangles = withHero.state.triangles;
    allLogs.push(...g.logs.map((l) => `(3-E 비교 A) ${l}`));
    await g.ctx.close();
    g = await openGame(browser, url, 'desktop', 1, '?start=practice&hero=0');
    await install(g.page);
    withoutHero = await script(g);
    allLogs.push(...g.logs.map((l) => `(3-E 비교 B) ${l}`));
    await g.ctx.close();
    g = null;
    const same = withHero.events.length === withoutHero.events.length && withHero.events.every((e, i) => e === withoutHero.events[i]);
    check(withHero.state.hero && !withoutHero.state.hero && withHero.events.length > 20 && same,
      '같은 조작(이동하며 연사 → 산탄총으로 바꿔 사격)을 주인공 모델과 도형 사수로 각각 했을 때, 발사·명중 기록이 한 발도 다르지 않다', `발사·명중 기록 ${withHero.events.length}건 / ${withoutHero.events.length}건, 일치 ${same}`);
    check(JSON.stringify(withHero.state.boards) === JSON.stringify(withoutHero.state.boards) && JSON.stringify(withHero.state.crates) === JSON.stringify(withoutHero.state.crates) && withHero.state.ammo === withoutHero.state.ammo && near(withHero.state.px, withoutHero.state.px, 1e-9),
      '표적 내구도·남은 탄·사수 위치도 같다', `표적판 ${withHero.state.boards.join('/')}, 탄 ${withHero.state.ammo}`);
    check(near(withHero.state.ruleY, 0.8, 1e-9) && withHero.events.every((e) => e.split(',')[8] === '0.8' || e.split(',')[1] !== 'shot'), '규칙의 총구 높이(0.8m)와 발사 기록의 출발점은 그대로다');

    C(4, '모델을 넣어도 그리기 호출 150 이하, 콘솔 오류 0건. 모델 파일은 폰에서 부담 없는 크기다(목표 2MB 이하)');
    check(withHero.state.calls <= 150, '그리기 호출 150 이하', `주인공 모델 ${withHero.state.calls}회 / 도형 사수 ${withoutHero.state.calls}회`);
    perf.heroRows = [
      ['그리기 호출(주인공 모델, 사격장 연사)', `${withHero.state.calls} (도형 사수 ${withoutHero.state.calls})`, '150 이하', withHero.state.calls <= 150],
      ['모델 파일 크기', `${(size.bytes / 1024 / 1024).toFixed(2)}MB`, '2MB 이하', size.bytes <= 2 * 1024 * 1024],
    ];
    perf.heroNote = `삼각형 수: 주인공 모델 ${withHero.state.triangles} / 도형 사수 ${withoutHero.state.triangles} (모델 ${s.tris}개)`;

    // ── 폰: 보고용 화면 + 터치로 걷기 ──
    g = await openGame(browser, url, 'phone', 2, '?start=practice&hero=1');
    await install(g.page);
    await g.freeze();
    await g.run(20);
    C(2, '폰 세로 화면에서 주인공이 지금 도형보다 나아 보이고, 걷는 동작이 어색하지 않다');
    await g.shot('phone-hero-a-idle.png');
    const t0 = await g.page.evaluate(() => window.__t.h());
    const fb = await g.page.evaluate(() => { const q = document.getElementById('btn-fire').getBoundingClientRect(); return { x: q.x + q.width / 2, y: q.y + q.height / 2 }; }); // 사격은 발사 단추(4단계)
    await g.touch('touchStart', [{ x: g.L.x, y: g.L.y, id: 1 }, { x: fb.x, y: fb.y, id: 2 }]);
    await g.touch('touchMove', [{ x: g.L.x + 40, y: g.L.y - 40, id: 1 }, { x: fb.x, y: fb.y - 56, id: 2 }]);
    await g.run(24);
    await g.shot('phone-hero-b-walk-fire.png');
    await g.run(36);
    const t1 = await g.page.evaluate(() => window.__t.h());
    await g.touch('touchEnd', []);
    check(t1.hero && t1.time > t0.time + 0.8 && t1.shots > t0.shots, '폰: 스틱으로 움직이며 쏘는 동안 걷는 동작이 진행된다', `동작 ${(t1.time - t0.time).toFixed(2)}초 진행, 발사 ${t1.shots - t0.shots}발`);
    check(true, '(사람 확인 필요) "도형보다 나아 보이는가"는 자동으로 판정하지 않는다 — check-out/phone-hero-*.png를 보고 판단한다');
    allLogs.push(...g.logs.map((l) => `(3-E 폰) ${l}`));
    addReadback(g.readbackNotes.length);
    await g.ctx.close();
    g = null;
    C(4, '모델을 넣어도 그리기 호출 150 이하, 콘솔 오류 0건. 모델 파일은 폰에서 부담 없는 크기다(목표 2MB 이하)');
    const mine = allLogs.filter((l) => l.startsWith('(3-E'));
    check(mine.length === 0, '주인공 모델을 켠 점검 동안 게임 쪽 오류·경고 0건', mine.length ? mine.join(' / ') : '0건');
  } catch (e) {
    criterion(0, '점검 스크립트가 중간에 멈춘 구간(아래 구간의 뒤쪽 확인은 하지 못함)', STAGE);
    check(false, '3-E 구간', String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
  } finally {
    if (g) await g.ctx.close().catch(() => {});
  }
}

module.exports = { runHero };
