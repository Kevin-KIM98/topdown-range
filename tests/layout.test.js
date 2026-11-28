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
