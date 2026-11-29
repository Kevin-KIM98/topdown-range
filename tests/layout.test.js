import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../js/config.js';
import { createTargets } from '../js/sim/targets.js';

test('상자 4개, 방벽 3개, 표적판 3개가 놓인다 (기획서 3번)', () => {
  const t = createTargets(CONFIG);
  assert.equal(t.crates.length, 4);
  assert.equal(t.barriers.length, 3);
  assert.equal(t.boards.length, 3);
  assert.equal(t.walls.length, 4);
});

test('표적은 5m·10m·15m 선에만 놓인다', () => {
  const t = createTargets(CONFIG);
  for (const obj of [...t.crates, ...t.barriers, ...t.boards]) {
    assert.ok([5, 10, 15].includes(obj.line), `line=${obj.line}`);
    assert.equal(obj.z, -obj.line);
  }
  // 세 종류 모두 세 거리에 하나 이상씩 있다.
  for (const list of [t.crates, t.barriers, t.boards]) {
    assert.deepEqual([...new Set(list.map((o) => o.line))].sort((a, b) => a - b), [5, 10, 15]);
  }
});

test('표적끼리, 표적과 벽이 겹치지 않는다', () => {
  const t = createTargets(CONFIG);
  const s = t.solids;
  for (let i = 0; i < s.length; i++) {
    for (let j = i + 1; j < s.length; j++) {
      if (s[i].kind === 'wall' && s[j].kind === 'wall') continue; // 벽 모서리는 맞물린다
      const overlap = s[i].minX < s[j].maxX && s[i].maxX > s[j].minX && s[i].minZ < s[j].maxZ && s[i].maxZ > s[j].minZ;
      assert.equal(overlap, false, `${s[i].kind}#${s[i].index} 와 ${s[j].kind}#${s[j].index}`);
    }
  }
});

test('가스통 6개가 구분선(x=-1.6)에 일렬로 놓인다 (2단계 기획서 3번)', () => {
  const t = createTargets(CONFIG);
  assert.equal(t.canisters.length, 6);
  assert.deepEqual(t.canisters.map((c) => c.line), [5, 7.5, 10, 12.5, 15, 17]);
  assert.ok(t.canisters.every((c) => c.x === -1.6 && c.z === -c.line && c.hp === 30 && c.solid.material === 'metal'));
  // 이웃 가스통은 서로의 폭발 반경(3m) 안에 있다 → 연쇄가 끊기지 않는다.
  for (let i = 1; i < t.canisters.length; i++) {
    assert.ok(Math.abs(t.canisters[i].z - t.canisters[i - 1].z) < CONFIG.canister.radius);
  }
  // 오른쪽 구분선(x=+1.6)은 비어 있다(사거리 시험·이동 통로).
  assert.equal(t.solids.some((s) => s.kind !== 'wall' && s.minX < 1.6 + 0.35 && s.maxX > 1.6 - 0.35), false);
});

test('재질이 종류별로 정해져 있다', () => {
  const t = createTargets(CONFIG);
  assert.ok(t.crates.every((c) => c.solid.material === 'wood'));
  assert.ok(t.barriers.every((b) => b.solid.material === 'plastic'));
  assert.ok(t.walls.every((w) => w.solid.material === 'concrete'));
});

test('벽 안쪽 면이 사격장 크기와 맞는다', () => {
  const t = createTargets(CONFIG);
  const A = CONFIG.arena;
  const [left, right, back, front] = t.walls.map((w) => w.solid);
  assert.equal(left.maxX, -A.halfWidth);
  assert.equal(right.minX, A.halfWidth);
  assert.equal(back.maxZ, A.back);
  assert.equal(front.minZ, A.front);
});
