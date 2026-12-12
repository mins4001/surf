/* surf.js — 게임 루프·카메라(세로 화면)·성능 조절. 1~3단계: 바다 + 타는 파도 + 보드 위 선수(자동으로 숄더를 탐). */
import * as THREE from 'three';
import { createOcean, rideState, waterAt, RIDE } from './ocean.js?v=3';
import { createRider } from './rider.js?v=3';

export const SURF_BUILD = 3;

const stage = document.getElementById('stage');
const mobile = matchMedia('(pointer:coarse)').matches;
let dprMax = 2;

const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax));
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#bfe9ff');
const camera = new THREE.PerspectiveCamera(62, 9 / 16, 0.1, 600);

const ocean = createOcean({ mobile });
scene.add(ocean.group);

const rider = createRider(scene);
const board = rider.root;
scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2));
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(3.5, 8, 4.5); scene.add(sun);

/* 카메라: 해변 쪽 앞, 필이 나가는 쪽에서 파도 벽을 비스듬히 보는 각도(세로 화면에 벽이 길게 들어옴). 끌어서 돌려 볼 수 있음 */
const QS = new URLSearchParams(location.search);
let yaw = +(QS.get('yaw') || 0), pitch = 0, dragging = null; /* ?yaw= : 시험용 카메라 각도 */
stage.addEventListener('pointerdown', e => { dragging = { x: e.clientX, y: e.clientY, yaw, pitch }; stage.setPointerCapture(e.pointerId); });
stage.addEventListener('pointermove', e => {
  if (!dragging) return;
  yaw = dragging.yaw - (e.clientX - dragging.x) * 0.006;
  pitch = Math.max(-0.35, Math.min(0.6, dragging.pitch + (e.clientY - dragging.y) * 0.004));
});
const endDrag = () => { dragging = null; };
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);

const focus = new THREE.Vector3(RIDE.x0 + 7, 0, RIDE.z0);
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const w = {}, wF = {}, wB = {}, wL = {}, wR = {};
let lastIdx = -1;

function resize() {
  const W = stage.clientWidth, H = stage.clientHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* 성능: 3초마다 fps를 보고 낮으면 화면 배율 2 → 1.5 */
const fpsEl = document.getElementById('fps');
let frames = 0, acc = 0, lowStreak = 0;
function perf(dt) {
  frames++; acc += dt;
  if (acc < 1) return;
  const fps = frames / acc; frames = 0; acc = 0;
  fpsEl.textContent = `${Math.round(fps)} fps · ${renderer.getPixelRatio().toFixed(1)}x`;
  lowStreak = fps < 50 ? lowStreak + 1 : 0;
  if (lowStreak >= 3 && dprMax > 1.5) { dprMax = 1.5; renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax)); resize(); lowStreak = 0; }
}

const clock = new THREE.Clock();
let t = +(new URLSearchParams(location.search).get('t') || 0); /* ?t=초 : 시험용 시작 시각 */
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;
  const r = rideState(t);

  /* 따라갈 점: 파도가 있으면 숄더(부서지는 곳 바로 앞, 앞면 중턱), 없으면 그 자리 */
  if (r.active) {
    const tx = r.xb + 7, tz = r.zc + RIDE.wf * 0.55;
    if (r.idx !== lastIdx) { focus.x = tx; focus.z = tz; lastIdx = r.idx; }
    focus.x += (tx - focus.x) * Math.min(1, dt * 4);
    focus.z += (tz - focus.z) * Math.min(1, dt * 4);
  }
  waterAt(focus.x, focus.z, t, r, w);
  focus.y += (w.y - focus.y) * Math.min(1, dt * 8);

  /* 보드: 앞뒤좌우 4점 높이로 높이·롤·피치 */
  const L = 0.9, S = 0.3;
  waterAt(focus.x + L, focus.z, t, r, wF); waterAt(focus.x - L, focus.z, t, r, wB);
  waterAt(focus.x, focus.z + S, t, r, wL); waterAt(focus.x, focus.z - S, t, r, wR);
  board.position.set(focus.x, (wF.y + wB.y + wL.y + wR.y) / 4 + 0.06, focus.z);
  const roll = Math.atan2(wR.y - wL.y, 2 * S);
  board.rotation.set(roll, 0, Math.atan2(wF.y - wB.y, 2 * L), 'XYZ');
  /* 무게중심: 보드가 파도 쪽(가슴 반대)으로 기울면 가슴 쪽으로 버팀 · 무릎은 천천히 펌핑 */
  rider.pose(0.45 + 0.25 * Math.sin(t * 2.1), Math.max(-1, Math.min(1, roll * 1.5)), t);
  rider.tick(performance.now());

  ocean.update(t, r, focus.x, focus.z);

  const a = 1.05 + yaw, dist = 8.5, h = 2.4 + pitch * 10;
  camPos.set(focus.x + Math.sin(a) * dist, focus.y + h, focus.z + Math.cos(a) * dist);
  if (QS.has('near')) { camPos.set(focus.x + Math.sin(a) * 4.6, focus.y + 1.5, focus.z + Math.cos(a) * 4.6); camLook.set(focus.x, focus.y + 0.75, focus.z); } /* ?near : 시험용 근접 카메라 */
  else camLook.set(focus.x - 3, focus.y + 1.3, focus.z - 0.5);
  camera.position.copy(camPos);
  camera.lookAt(camLook);

  renderer.render(scene, camera);
  perf(dt);
  raf = requestAnimationFrame(frame);
}
let raf = requestAnimationFrame(frame);

document.getElementById('build').textContent = `b${SURF_BUILD}`;

/* 페이지를 나갈 때 GPU 자원 정리(아이폰 튕김 예방) */
addEventListener('pagehide', () => {
  cancelAnimationFrame(raf);
  ocean.dispose(); rider.dispose();
  renderer.dispose();
});
