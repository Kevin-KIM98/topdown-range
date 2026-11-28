// 씨앗값이 같으면 항상 같은 순서가 나오는 난수기(mulberry32).
// 탄 퍼짐을 테스트에서 똑같이 재현하기 위해 Math.random 대신 쓴다.

export function createRng(seed = 1) {
  let s = seed >>> 0;
  return function rng() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
