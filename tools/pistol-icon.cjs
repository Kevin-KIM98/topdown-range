// 소음 권총 그림: 도형으로 권총 모양을 짓고 옆에서 그려 단추용 그림으로 만든다(크레딧 없이).
// (힉스필드 그림은 자동 검열에 막혔다.) 로컬 서버가 8002번에 떠 있어야 한다: python3 -m http.server 8002
//   node tools/pistol-icon.cjs <나올 파일.png>   → 테두리를 잘라 가로 512로 줄인 것이 assets/weapons/pistol.png
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const out = process.argv[2];
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 600, height: 400 } })).newPage();
  p.on('pageerror', (e) => console.log('pageerror: ' + e.message));
  await p.goto('http://localhost:8002/index.html?start=practice&hero=0&post=0', { timeout: 90000 });
  await p.waitForFunction(() => window.__range && window.__range.renderer, null, { timeout: 90000 });
  const png = await p.evaluate(async () => {
    const THREE = await import('three');
    const r = window.__range;
    r.renderer.setAnimationLoop(null);
    const scene = new THREE.Scene();
    const g = new THREE.Group(); scene.add(g);
    const M = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
    const steel = M(0x2b2d31, 0.55, 0.36), poly = M(0x25272b, 0.05, 0.72), dark = M(0x101113, 0.3, 0.6), can = M(0x222427, 0.5, 0.42), rubber = M(0x1b1c1f, 0, 0.95), bright = M(0x6a6d72, 0.7, 0.3);
    // 옆모습(점 목록)을 두께 d로 밀어 만든다. 가운데가 z = 0.
    const prism = (pts, d, mat, bevel = 0.12, holes = []) => {
      const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      for (const h of holes) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: d - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 8 });
      geo.translate(0, 0, -(d - bevel * 2) / 2);
      const m = new THREE.Mesh(geo, mat); g.add(m); return m;
    };
    const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const cyl = (x0, x1, y, rad, mat, seg = 40) => { const geo = new THREE.CylinderGeometry(rad, rad, x1 - x0, seg); geo.rotateZ(Math.PI / 2); const m = new THREE.Mesh(geo, mat); m.position.set((x0 + x1) / 2, y, 0); g.add(m); return m; };
    // 슬라이드
    prism([[0, 2.25], [18.6, 2.25], [19.0, 2.7], [19.0, 4.45], [18.7, 4.7], [0.3, 4.7], [0, 4.4]], 2.6, steel, 0.16);
    // 슬라이드 뒤쪽 홈(손으로 당기는 자리)
    for (let i = 0; i < 7; i++) prism([[1.1 + i * 0.52, 2.5], [1.32 + i * 0.52, 2.5], [1.62 + i * 0.52, 4.45], [1.4 + i * 0.52, 4.45]], 2.68, dark, 0.02);
    // 탄피 배출구
    prism(rect(8.2, 3.55, 11.8, 4.72), 2.3, dark, 0.03);
    prism(rect(8.4, 3.75, 11.6, 4.5), 2.66, bright, 0.02);
    // 몸통(총열 아래)과 레일
    prism([[2.6, 0.9], [9.5, 0.9], [10.2, 0.55], [18.2, 0.55], [18.6, 1.0], [18.6, 2.25], [2.6, 2.25]], 2.45, poly, 0.14);
    for (let i = 0; i < 4; i++) prism(rect(12.2 + i * 1.5, 0.35, 13.0 + i * 1.5, 0.6), 2.2, poly, 0.04);
    // 슬라이드 멈치·분해 레버
    prism(rect(5.4, 1.75, 8.6, 2.12), 2.62, dark, 0.05);
    prism(rect(10.2, 1.5, 11.6, 1.95), 2.6, dark, 0.05);
    // 손잡이(뒤로 기울었다) + 뒤쪽 턱
    prism([[-0.9, 2.3], [-0.2, 2.25], [6.0, 2.25], [6.0, 0.9], [5.3, -0.2], [3.5, -8.3], [-2.2, -8.3], [-0.7, -1.5], [-0.35, 1.0], [-1.2, 1.9]], 2.75, poly, 0.22);
    // 손잡이 무늬 판
    prism([[0.45, 0.2], [4.6, 0.2], [3.0, -7.2], [-1.2, -7.2], [-0.1, -1.8]], 2.9, rubber, 0.08);
    for (let i = 0; i < 9; i++) prism([[0.1 - i * 0.14, -0.6 - i * 0.72], [4.25 - i * 0.16, -0.6 - i * 0.72], [4.2 - i * 0.16, -0.82 - i * 0.72], [0.06 - i * 0.14, -0.82 - i * 0.72]], 2.96, dark, 0.01);
    // 탄창 바닥
    prism([[-2.6, -8.95], [3.75, -8.95], [3.9, -8.25], [-2.45, -8.25]], 3.0, dark, 0.1);
    // 방아쇠울과 방아쇠
    prism([[5.4, 0.95], [10.9, 0.95], [10.9, -0.6], [10.3, -2.35], [6.2, -2.6], [5.2, -1.9]], 1.25, poly, 0.1,
      [[[6.0, 0.45], [10.3, 0.45], [10.3, -0.5], [9.9, -1.85], [6.5, -2.05], [5.9, -1.6]]]);
    prism([[7.5, 0.6], [8.2, 0.6], [8.05, -0.5], [8.5, -1.5], [8.05, -1.6], [7.45, -0.55]], 0.7, dark, 0.06);
    // 가늠자·가늠쇠(소음기 위로 보이게 높다)
    prism([[0.5, 4.7], [1.9, 4.7], [1.9, 5.35], [0.7, 5.35]], 2.2, dark, 0.05);
    prism([[17.5, 4.7], [18.5, 4.7], [18.3, 5.3], [17.8, 5.3]], 0.6, dark, 0.04);
    // 총열 끝과 소음기
    cyl(19.0, 20.6, 3.5, 0.78, steel);
    cyl(20.4, 21.0, 3.5, 1.3, dark);
    cyl(21.0, 37.2, 3.5, 1.62, can, 56);
    cyl(37.2, 37.6, 3.5, 1.5, dark);
    for (let i = 0; i < 5; i++) cyl(21.5 + i * 0.55, 21.72 + i * 0.55, 3.5, 1.655, dark, 56);
    cyl(35.9, 36.15, 3.5, 1.655, dark, 56);
    g.traverse((o) => { if (o.isMesh) o.geometry.computeVertexNormals(); });
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6a6f78, 2.6));
    const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(-0.4, 1.2, 1); scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd4ff, 2.2); rim.position.set(0.6, 0.9, -0.3); scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 1.1); fill.position.set(0.3, -0.6, 1); scene.add(fill);
    const w = 1600, h = 640;
    const cx = 17.4, cy = -1.9, halfW = 21, halfH = halfW * h / w;
    const cam = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 200);
    cam.position.set(cx, cy, 60); cam.lookAt(cx, cy, 0);
    const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    r.renderer.setClearColor(0x000000, 0);
    r.renderer.setRenderTarget(rt); r.renderer.clear(); r.renderer.render(scene, cam);
    const px = new Uint8Array(w * h * 4); r.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    r.renderer.setRenderTarget(null);
    const c = document.createElement('canvas'); c.width = w; c.height = h; const cg = c.getContext('2d'); const im = cg.createImageData(w, h);
    for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    cg.putImageData(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  });
  fs.writeFileSync(out, Buffer.from(png, 'base64'));
  await b.close();
})();
