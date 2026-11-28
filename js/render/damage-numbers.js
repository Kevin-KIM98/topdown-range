// 표적판 데미지 숫자: 맞은 자리 위로 숫자가 떠오르며 사라진다.
// 글자는 화면 위에 겹친 HTML 요소로 그리고, 정해진 개수만 돌려 쓴다.
import { Ring } from '../sim/pool.js';

export function createDamageNumbers(config, layer) {
  const N = config.effects.damageNumbers;
  const LIFE = config.effects.damageNumberTime;
  const ring = new Ring(N);
  const screen = { x: 0, y: 0 };
  const items = [];
  for (let i = 0; i < N; i++) {
    const el = document.createElement('div');
    el.className = 'dmg';
    el.style.display = 'none';
    layer.appendChild(el);
    items.push({ el, age: -1, x: 0, y: 0, z: 0, driftX: 0 });
  }
  let live = 0;

  return {
    get live() { return live; },

    // (x,y,z)=명중점, value=데미지, strong=쓰러뜨린 마지막 한 발
    spawn(x, y, z, value, strong) {
      const it = items[ring.next()];
      if (it.age < 0) live += 1;
      it.age = 0;
      it.x = x;
      it.y = y + 0.35;
      it.z = z;
      it.driftX = (Math.random() - 0.5) * 0.8;
      it.el.textContent = String(value);
      it.el.classList.toggle('strong', !!strong);
      it.el.style.display = 'block';
    },

    // 화면을 그릴 때마다 호출
    frame(dt, followCam) {
      if (live === 0) return;
      for (const it of items) {
        if (it.age < 0) continue;
        it.age += dt;
        const t = it.age / LIFE;
        if (t >= 1) {
          it.age = -1;
          it.el.style.display = 'none';
          live -= 1;
          continue;
        }
        const rise = 1 - (1 - t) * (1 - t); // 처음엔 빨리, 나중엔 천천히
        followCam.worldToScreen(it.x + it.driftX * rise, it.y + rise * 0.9, it.z, screen);
        const pop = t < 0.15 ? 0.6 + (t / 0.15) * 0.6 : 1.2 - Math.min(1, (t - 0.15) / 0.2) * 0.2;
        it.el.style.transform = `translate(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
        it.el.style.opacity = t > 0.6 ? String(((1 - t) / 0.4).toFixed(3)) : '1';
      }
    },
  };
}
