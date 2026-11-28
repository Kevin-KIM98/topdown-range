// 정해진 개수만 쓰는 순환 번호표. 가득 차면 가장 오래된 칸부터 다시 내준다.
// 탄흔·입자·궤적처럼 "상한을 넘으면 오래된 것부터 재사용"하는 모든 풀이 이걸 쓴다.

export class Ring {
  constructor(capacity) {
    this.capacity = capacity;
    this.cursor = 0; // 다음에 내줄 칸
    this.used = 0; // 한 번이라도 쓴 칸 수(최대 capacity)
  }

  next() {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.capacity;
    if (this.used < this.capacity) this.used += 1;
    return i;
  }

  reset() {
    this.cursor = 0;
    this.used = 0;
  }
}
