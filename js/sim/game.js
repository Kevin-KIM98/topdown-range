// 한 판의 흐름(4단계): 연습 → 잠입 임무 시작 → 탈출 지점 도착(성공) / 체력 0(실패) → 다시 하기.
// 사수 체력(피해·회복)도 여기서 다룬다. 화면과 무관하다.
// (3-A~3-F의 "웨이브"는 4단계에서 잠입 임무로 바뀌었다.)

import { spawnZombie, resetZombies } from './zombies.js';
import { resetPlayer } from './player.js';
import { resetArsenal } from './arsenal.js';
import { resetTargets } from './targets.js';
import { resetGrenades } from './grenades.js';
import { resetStealth } from './stealth.js';
import { resetAutoAim } from './autoaim.js';
import { resetReinforce } from './reinforce.js';
import { resetRoof } from './roof.js';

export function createGame() {
  return {
    mode: 'practice', // practice(연습) | mission(잠입 임무 중) | won(탈출 성공) | lost(실패)
    time: 0, // 임무를 시작한 뒤 지난 시간(초). 성공·실패 뒤에는 멈춘다
    exitDist: 0, // 탈출 지점까지의 거리(m). 탈출 지점이 없는 맵에서는 -1
  };
}

// 잠입 임무를 시작한다: 체력을 채우고, 맵에 정해진 자리에 좀비를 세운다.
export function startMission(world) {
  const g = world.game;
  if (g.mode !== 'practice') return false;
  g.mode = 'mission';
  g.time = 0;
  world.player.hp = world.config.player.maxHp;
  world.player.lastHitAt = -Infinity;
  resetZombies(world.zombies);
  resetStealth(world.stealth);
  if (world.autoAim) resetAutoAim(world.autoAim);
  if (world.reinforce) resetReinforce(world.reinforce);
  resetRoof(world.roof);
  // 잠입 임무는 정해진 무기(소음 권총)를 든 채로 시작한다.
  const ar = world.arsenal;
  const first = ar.cfg.order.indexOf(ar.cfg.missionStart);
  if (first >= 0) { ar.current = first; ar.switchLeft = 0; world.weapon = ar.slots[first]; }
  const M = world.config.mission;
  if (M) for (const post of M.zombies) spawnZombie(world, post.type, post.x, post.z, post);
  world.events.push('missionStart');
  return true;
}

// 사수가 다친다. 임무 중에만 적용된다(연습 상태에서는 다치지 않는다).
export function hurtPlayer(world, damage, fromX, fromZ) {
  const g = world.game;
  const p = world.player;
  if (g.mode !== 'mission' || damage <= 0) return false;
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

// 처음 연습 상태로 되돌린다(표적·가스통·탄·수류탄·크레이터·좀비 모두 처음대로).
export function resetWorld(world) {
  const { config } = world;
  resetPlayer(world.player, config.player);
  resetArsenal(world.arsenal); // 무기 3종 모두 처음 상태(탄·부착물), 기관단총을 든다
  world.weapon = world.arsenal.slots[0];
  resetTargets(world.targets);
  resetGrenades(world.grenades, config);
  resetZombies(world.zombies);
  resetStealth(world.stealth);
  if (world.autoAim) resetAutoAim(world.autoAim);
  if (world.reinforce) resetReinforce(world.reinforce);
  resetRoof(world.roof);
  world.craters.ring.reset();
  for (const c of world.craters.list) c.used = false;
  const g = world.game;
  g.mode = 'practice';
  g.time = 0;
  world.events.push('reset');
}

export function stepGame(world, dt) {
  const g = world.game;
  const { config, player } = world;
  const M = config.mission;
  g.exitDist = M ? Math.hypot(M.exit.x - player.x, M.exit.z - player.z) : -1;
  if (g.mode !== 'mission') return;
  g.time += dt;

  // 체력 회복: 일정 시간 맞지 않으면 조금씩 찬다.
  if (player.hp < config.player.maxHp && world.time - player.lastHitAt >= config.player.regenDelay - 1e-9) {
    player.hp = Math.min(config.player.maxHp, player.hp + config.player.regenRate * dt);
  }

  // 탈출 지점에 들어서면 성공.
  if (M && g.exitDist <= M.exit.radius && player.level === 0 && !(player.climb > 0)) {
    g.mode = 'won';
    world.events.push('gameWon');
  }
}
