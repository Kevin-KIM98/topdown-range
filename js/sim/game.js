// 한 판의 흐름(3-A): 연습 → 웨이브 시작 → 좀비 5웨이브 → 승리/패배 → 다시 하기.
// 사수 체력(피해·회복)도 여기서 다룬다. 화면과 무관하다.

import { spawnZombie, resetZombies } from './zombies.js';
import { resetPlayer } from './player.js';
import { resetArsenal } from './arsenal.js';
import { resetTargets } from './targets.js';
import { resetGrenades } from './grenades.js';

export function createGame(config) {
  return {
    mode: 'practice', // practice(연습) | wave(웨이브 중) | won(승리) | lost(패배)
    wave: 0, // 지금 웨이브(1부터)
    totalWaves: config.waves.list.length,
    queue: [], // 이번 웨이브에 아직 나오지 않은 좀비 종류들
    spawnLeft: 0, // 다음 좀비가 나올 때까지
    restLeft: -1, // 다음 웨이브까지 쉬는 시간(0 이상이면 쉬는 중)
    spawnedThisWave: 0,
  };
}

// 이번 웨이브에 남은 좀비 수(아직 안 나온 것 + 살아 있는 것)
export function zombiesLeft(world) {
  return world.game.queue.length + world.zombies.alive;
}

function beginWave(world, n) {
  const g = world.game;
  const spec = world.config.waves.list[n - 1];
  g.wave = n;
  g.restLeft = -1;
  g.spawnLeft = 0;
  g.spawnedThisWave = 0;
  // 종류를 섞어서 내보낸다(씨앗값이 같으면 순서도 같다).
  const q = [];
  for (const type of Object.keys(spec)) for (let i = 0; i < spec[type]; i++) q.push(type);
  for (let i = q.length - 1; i > 0; i--) {
    const j = Math.floor(world.rng() * (i + 1));
    const tmp = q[i]; q[i] = q[j]; q[j] = tmp;
  }
  g.queue = q;
  const e = world.events.push('waveStart');
  e.index = n;
}

export function startWaves(world) {
  const g = world.game;
  if (g.mode !== 'practice') return false;
  g.mode = 'wave';
  world.player.hp = world.config.player.maxHp;
  world.player.lastHitAt = -Infinity;
  beginWave(world, 1);
  return true;
}

// 사수가 다친다. 웨이브 중에만 적용된다(연습 상태에서는 다치지 않는다).
export function hurtPlayer(world, damage, fromX, fromZ) {
  const g = world.game;
  const p = world.player;
  if (g.mode !== 'wave' || damage <= 0) return false;
  p.hp = Math.max(0, p.hp - damage);
  p.lastHitAt = world.time;
  const e = world.events.push('playerHit');
  e.damage = damage; e.hp = p.hp; e.x = fromX; e.z = fromZ;
  if (p.hp <= 0) {
    g.mode = 'lost';
    world.events.push('gameLost');
  }
  return true;
}

// 처음 연습 상태로 되돌린다(표적·가스통·탄·수류탄·크레이터 모두 처음대로).
export function resetWorld(world) {
  const { config } = world;
  resetPlayer(world.player, config.player);
  resetArsenal(world.arsenal); // 무기 3종 모두 처음 상태(탄·부착물), 기관단총을 든다
  world.weapon = world.arsenal.slots[0];
  resetTargets(world.targets);
  resetGrenades(world.grenades, config);
  resetZombies(world.zombies);
  world.craters.ring.reset();
  for (const c of world.craters.list) c.used = false;
  const g = world.game;
  g.mode = 'practice';
  g.wave = 0;
  g.queue = [];
  g.restLeft = -1;
  g.spawnLeft = 0;
  world.events.push('reset');
}

export function stepGame(world, dt) {
  const g = world.game;
  const { config, player, zombies } = world;
  if (g.mode !== 'wave') return;
  const WV = config.waves;

  // 체력 회복: 일정 시간 맞지 않으면 조금씩 찬다.
  if (player.hp < config.player.maxHp && world.time - player.lastHitAt >= config.player.regenDelay - 1e-9) {
    player.hp = Math.min(config.player.maxHp, player.hp + config.player.regenRate * dt);
  }

  // 쉬는 중이면 다음 웨이브를 기다린다.
  if (g.restLeft >= 0) {
    g.restLeft -= dt;
    if (g.restLeft <= 1e-9) beginWave(world, g.wave + 1);
    return;
  }

  // 출입구에서 한 마리씩 내보낸다(동시 상한을 넘지 않게).
  if (g.queue.length > 0) {
    g.spawnLeft -= dt;
    if (g.spawnLeft <= 1e-9 && zombies.alive < config.limits.zombies && zombies.list.some((q) => !q.live)) {
      const type = g.queue[g.queue.length - 1];
      const r = zombies.cfg.types[type].radius;
      // 비어 있는 출입구를 고른다(무작위로 하나 골라 차례로 살핀다).
      const start = Math.floor(world.rng() * WV.doors.length);
      for (let k = 0; k < WV.doors.length; k++) {
        const door = WV.doors[(start + k) % WV.doors.length];
        const free = zombies.list.every((q) => !q.live || q.dying || Math.hypot(q.x - door.x, q.z - door.z) >= q.radius + r);
        if (!free) continue;
        spawnZombie(world, type, door.x, door.z);
        g.queue.pop();
        g.spawnedThisWave += 1;
        g.spawnLeft = WV.spawnInterval;
        break;
      }
    }
    return;
  }

  // 다 나왔고 다 잡았으면: 마지막 웨이브면 승리, 아니면 잠깐 쉬고 다음 웨이브.
  if (zombies.alive === 0) {
    const e = world.events.push('waveClear');
    e.index = g.wave;
    if (g.wave >= g.totalWaves) {
      g.mode = 'won';
      world.events.push('gameWon');
    } else {
      g.restLeft = WV.restTime;
    }
  }
}
