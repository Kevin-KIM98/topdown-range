// 진입점: 규칙(js/sim)과 화면(js/render)을 연결하고 게임 루프를 돌린다.
// 규칙은 고정 타임스텝(1/60초)으로 진행하고, 화면은 브라우저 주사율에 맞춰 따로 그린다.
import { CONFIG } from './config.js';
import { createWorld, createInput as createSimInput, stepWorld } from './sim/world.js';
import { createScene } from './render/scene.js';
import { FollowCamera } from './render/camera.js';
import { createShooter } from './render/shooter.js';
import { createTargetsView } from './render/targets.js';
import { createInput } from './input.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');

const { renderer, scene } = createScene(canvas, CONFIG);
const followCam = new FollowCamera(CONFIG);
const world = createWorld(CONFIG);
const { player, targets } = world;
const shooter = createShooter(CONFIG);
scene.add(shooter.group);
const targetsView = createTargetsView(CONFIG, targets, scene);

const input = createInput(CONFIG, {
  touch: $('touch'),
  zoneMove: $('zone-move'),
  zoneAim: $('zone-aim'),
  stickMove: $('stick-move'),
  stickAim: $('stick-aim'),
  reload: $('btn-reload'),
});
const simInput = createSimInput();

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  followCam.resize(w, h);
}
window.addEventListener('resize', resize);
resize();

const STEP = CONFIG.sim.step;
let last = performance.now();
let acc = 0;

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt;

  let steps = 0;
  while (acc >= STEP && steps < CONFIG.sim.maxStepsPerFrame) {
    input.sample(simInput, player, followCam, CONFIG.player.muzzleHeight);
    stepWorld(world, simInput, STEP);
    acc -= STEP;
    steps += 1;
  }
  if (steps === CONFIG.sim.maxStepsPerFrame) acc = 0; // 너무 밀렸으면 따라잡기를 포기

  // 스텝 사이를 부드럽게 이어 그린다.
  const a = acc / STEP;
  const px = player.prevX + (player.x - player.prevX) * a;
  const pz = player.prevZ + (player.z - player.prevZ) * a;
  shooter.update(px, pz, player.aim, 0);
  targetsView.update(dt);
  followCam.update(dt, px, pz, Math.cos(player.aim), Math.sin(player.aim), true);
  renderer.render(scene, followCam.camera);
}
renderer.setAnimationLoop(frame);

// 자동 확인용(완료 기준 점검 스크립트가 읽는다)
window.__range = { config: CONFIG, world, renderer, followCam, input };
