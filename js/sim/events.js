// 한 스텝 동안 일어난 일을 화면(효과) 쪽에 전달하는 목록.
// 매 스텝 객체를 새로 만들지 않도록 미리 만들어 둔 칸을 돌려 쓴다.

function makeEvent() {
  return {
    type: '',
    index: -1, // 대상 번호(상자·표적판 등)
    material: '', // wood | plastic | concrete | board
    hit: false,
    damage: 0,
    hp: 0,
    x: 0, y: 0, z: 0, // 일이 일어난 지점(명중점 등)
    ox: 0, oy: 0, oz: 0, // 출발점(총구)
    nx: 0, nz: 0, // 맞은 면의 바깥 방향
    zone: '', // 좀비가 맞은 부위(조준경 사격): head | torso | arm | leg
    ny: 0, // 1 = 위를 보는 면(물체의 윗면·바닥)에 맞았다(조준경 사격)
    dx: 0, dz: 0, // 탄이 날아간 방향
    radius: 0, // 폭발 반경
    pellet: 0, // 한 번의 사격에서 몇 번째 알인가(0 = 첫 알. 총구 화염·탄피·흔들림은 첫 알에만)
  };
}

export class EventQueue {
  constructor(capacity = 64) {
    this.items = Array.from({ length: capacity }, makeEvent);
    this.count = 0;
  }

  clear() {
    this.count = 0;
  }

  // 다음 빈 칸을 돌려준다. 가득 차면 마지막 칸을 덮어쓴다(한 스텝에 64개를 넘길 일은 없다).
  push(type) {
    const cap = this.items.length;
    const e = this.items[this.count < cap ? this.count++ : cap - 1];
    e.type = type;
    e.index = -1;
    e.material = '';
    e.hit = false;
    e.damage = 0;
    e.hp = 0;
    e.ny = 0;
    e.zone = '';
    return e;
  }
}
