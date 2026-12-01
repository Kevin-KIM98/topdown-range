// 재질 그림(3-G): 힉스필드로 만든 이음새 없는 그림(아스팔트·보도블록·벽돌·회벽·옥상 자갈·잔디)을 한 번만 받아 둔다.
// 맵을 다시 만들어도 다시 받지 않는다. 그림은 그림판(캔버스)에 반복해 깔아 쓰므로 그리기 호출이 늘지 않는다.
// 폰 확인용 주소는 data:/blob: 주소를 못 읽으므로, 같은 자리의 .jpg 파일을 그대로 받는다.

let cache = null; // { key, promise }

// files: { 이름: 주소 }. 모두 받으면 { 이름: 그림 }으로 풀린다. 하나라도 못 받으면 null(코드로 그린 무늬를 그대로 쓴다).
export function loadSurfaces(files) {
  const key = JSON.stringify(files);
  if (cache && cache.key === key) return cache.promise;
  const entries = Object.entries(files);
  const promise = Promise.all(entries.map(([name, url]) => new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve([name, img]);
    img.onerror = () => reject(new Error(`재질 그림을 못 받았습니다: ${url}`));
    img.src = url;
  })))
    .then((pairs) => Object.fromEntries(pairs))
    .catch((e) => {
      console.warn(`${e.message} — 코드로 그린 무늬를 그대로 씁니다.`);
      return null;
    });
  cache = { key, promise };
  return promise;
}

// 미터 단위로 그리는 그림판(ctx)에 그림 img를 반복 무늬로 쓴다: 한 장이 tile미터를 덮는다. offset으로 무늬 시작점을 옮긴다.
export function surfacePattern(ctx, img, tile, ox = 0, oy = 0) {
  const p = ctx.createPattern(img, 'repeat');
  const k = tile / img.width;
  p.setTransform(new DOMMatrix([k, 0, 0, k, ox, oy]));
  return p;
}
