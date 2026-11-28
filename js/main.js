// 환경 구성 확인용 최소 장면: 바닥 격자와 임시 사수만 그린다.
// 1단계 구현에서 js/sim, js/render, js/input.js, js/ui.js로 나눈다.
import * as THREE from 'three';
import { CONFIG } from './config.js';

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1b1d21);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(0, 14, 0.01);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x30343a, 1.2));
scene.add(new THREE.GridHelper(40, 40, 0x4a5058, 0x2c3036));

const shooter = new THREE.Mesh(
  new THREE.CapsuleGeometry(CONFIG.player.radius, 0.9, 4, 12),
  new THREE.MeshStandardMaterial({ color: 0x6b5a45 }),
);
shooter.position.y = 0.8;
scene.add(shooter);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

renderer.setAnimationLoop(() => renderer.render(scene, camera));
