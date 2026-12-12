/* surf.js — 게임 루프·카메라(세로 화면)·화면 정보·성능 조절. 4단계: 조작으로 파도를 탄다(play.js). */
import * as THREE from 'three';
import { createOcean, rideState, waterAt, RIDE } from './ocean.js?v=4';
import { createRider } from './rider.js?v=4';
import { createPlay } from './play.js?v=4';

export const SURF_BUILD = 4;

const stage = document.getElementById('stage');
const mobile = matchMedia('(pointer:coarse)').matches;
const QS = new URLSearchParams(location.search);
let dprMax = 2;

const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax));
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#bfe9ff');
const camera = new THREE.PerspectiveCamera(60, 9 / 16, 0.1, 600);

const ocean = createOcean({ mobile });
scene.add(ocean.group);

const rider = createRider(scene);
const board = rider.root;
scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2));
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(3.5, 8, 4.5); scene.add(sun);

const play = createPlay({ stage, bot: QS.has('bot') ? (QS.get('bot') || '1') : null, steerSign: QS.get('cam') === 'back' ? 1 : -1 }); /* ?bot : 시험용 자동 조종, ?bot=jump 점프까지 */
const S = play.S;

function resize() {
  const W = stage.clientWidth, H = stage.clientHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

/* 성능: 1초마다 fps를 보고 3번 연속 낮으면 화면 배율 2 → 1.5 */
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

/* 화면 정보: 속도·탄 시간(왼쪽 위), 상황 안내(아래). 바뀔 때만 글자를 바꾼다 */
const spdEl = document.getElementById('spd'), msgEl = document.getElementById('msg');
let lastSpd = '', lastMsg = '', lastHot = null;
const HELP = QS.get('cam') === 'back' ? '끌기 왼쪽 위로·오른쪽 아래로 · 두 번 톡 펌핑 · 위로 쓸기 점프' : '끌기 오른쪽 위로·왼쪽 아래로 · 두 번 톡 펌핑 · 위로 쓸기 점프';
function hud() {
  const spd = S.mode === 'ride' ? `${Math.round(S.s * 3.6)} km/h · ${S.rideT.toFixed(1)}초` : `최고 ${Math.round(S.best * 3.6)} km/h`;
  if (spd !== lastSpd) { spdEl.textContent = spd; lastSpd = spd; }
  const hot = S.mode === 'ride' && !S.air && S.pocket > 0.99 && S.slope > 0.45;
  if (hot !== lastHot) { spdEl.classList.toggle('hot', hot); lastHot = hot; }
  let m = '';
  if (S.mode === 'wait') m = S.rides ? '다음 파도가 옵니다' : '파도가 옵니다 — ' + HELP;
  else if (S.mode === 'ride') m = S.rides === 1 && S.rideT < 5 ? HELP : (S.air ? '점프!' : (S.pocket < 0.75 ? '너무 앞섰어요 — 숄더로 돌아가요' : (S.v > RIDE.wf * 1.4 ? '바닥이에요 — 오른쪽으로 끌어 올라가요' : (hot ? '숄더! 가속' : ''))));
  else if (S.endT > 0.8) m = (S.mode === 'fall' ? `넘어짐! ${S.why}` : S.mode === 'done' ? `끝까지 탔어요! ${S.rideT.toFixed(1)}초` : `파도를 넘어갔어요 ${S.rideT.toFixed(1)}초`) + ' · 톡하면 다음 파도';
  else m = S.mode === 'fall' ? '넘어짐!' : '';
  if (m !== lastMsg) { msgEl.textContent = m; msgEl.style.display = m ? '' : 'none'; lastMsg = m; }
}

/* 보드 자세: 진행 방향 앞뒤·가슴/등 쪽 4점 물 높이로 기울기 + 도는 쪽으로 기울이기(카빙) */
const wF = {}, wB = {}, wC = {}, wK = {};
const vN = new THREE.Vector3(), vS = new THREE.Vector3(), vU = new THREE.Vector3(), vZ = new THREE.Vector3();
const mB = new THREE.Matrix4(), qR = new THREE.Quaternion(), X1 = new THREE.Vector3(1, 0, 0);
let carve = 0;
function placeBoard(t, r, dt) {
  const L = 0.9, W = 0.3, hx = Math.cos(S.th), hz = Math.sin(S.th), sx = -hz, sz = hx; /* 노즈(hx,hz) · 가슴 쪽(sx,sz) */
  waterAt(S.x + hx * L, S.z + hz * L, t, r, wF); waterAt(S.x - hx * L, S.z - hz * L, t, r, wB);
  waterAt(S.x + sx * W, S.z + sz * W, t, r, wC); waterAt(S.x - sx * W, S.z - sz * W, t, r, wK);
  const yw = (wF.y + wB.y + wC.y + wK.y) / 4 + 0.06;
  vN.set(hx * 2 * L, wF.y - wB.y, hz * 2 * L).normalize();
  vS.set(sx * 2 * W, wC.y - wK.y, sz * 2 * W);
  if (S.air) vU.set(0, 1, 0); else vU.crossVectors(vS, vN).normalize();
  vZ.crossVectors(vN, vU).normalize(); vU.crossVectors(vZ, vN);
  mB.makeBasis(vN, vU, vZ);
  board.quaternion.setFromRotationMatrix(mB);
  carve += ((S.mode === 'ride' ? S.dth * 0.22 : 0) - carve) * Math.min(1, dt * 8);
  let roll = Math.max(-0.5, Math.min(0.5, carve)), sink = 0;
  if (S.mode === 'fall') { const k = Math.min(1, S.endT / 0.55); roll = -2.5 * k * k; sink = 0.55 * Math.min(1, S.endT); } /* 넘어짐: 등 쪽으로 뒤집히며 거품에 잠김 */
  qR.setFromAxisAngle(X1, roll); board.quaternion.multiply(qR);
  board.position.set(S.x, (S.air ? Math.max(S.y + 0.06, yw) : yw) - sink, S.z);
  /* 선수 자세: 무릎(펌핑·점프 땐 깊게), 무게중심은 도는 쪽 + 물이 기운 쪽 반대 */
  const pumpK = S.pumpT < 0.3 ? Math.sin(S.pumpT / 0.3 * Math.PI) : 0;
  const crouch = S.air ? 0.95 : (S.mode === 'fall' ? 1 : 0.35 + 0.15 * Math.sin(t * 2.1) + 0.5 * pumpK);
  const tilt = Math.atan2(wK.y - wC.y, 2 * W);
  rider.pose(Math.min(1, crouch), Math.max(-1, Math.min(1, tilt * 1.5 + carve * 2.2)), t);
}

/* 카메라: 선수 앞쪽(필이 나가는 쪽)·해변 쪽 위에서 선수와 뒤따라오는 부서지는 곳을 함께 본다 → 쫓아오는 거품이 화면 위쪽에 보인다.
   파도 벽은 화면 오른쪽 → 오른쪽으로 끌기 = 마루 쪽(올라감), 왼쪽 = 해변 쪽(내려감). 속도가 붙으면 화각을 조금 넓힌다.
   ?cam=back : 선수 뒤에서 앞을 보는 시험 카메라(이땐 좌우가 반대) */
const BACK = QS.get('cam') === 'back';
const yawOff = +(QS.get('yaw') || 0); /* ?yaw= : 시험용 카메라 각도 */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3(), wantL = new THREE.Vector3();
let camInit = false, fov = 60;
function placeCamera(dt) {
  const by = board.position.y, a = yawOff;
  if (BACK) { want.set(S.x - 6.2, by + 2.9, S.z + 2.6); wantL.set(S.x + 4, by + 0.7, S.z - 0.4); }
  else {
    const far = S.mode === 'fall' ? 1 + Math.min(1, S.endT) * 0.6 : 1, ah = 7.5 * far, side = 4.2 * far; /* 넘어지면 뒤로 물러나 크게 보지 않게 */
    want.set(S.x + ah * Math.cos(a) - side * Math.sin(a), by + 2.6 * far, S.z + side * Math.cos(a) + ah * Math.sin(a));
    wantL.set(S.x - 3.2, by + 0.9, S.z - 0.6);
  }
  if (QS.has('near')) { want.set(S.x + Math.sin(1.05 + a) * 4.6, by + 1.5, S.z + Math.cos(1.05 + a) * 4.6); wantL.set(S.x, by + 0.75, S.z); } /* ?near : 시험용 근접 카메라 */
  if (!camInit) { camPos.copy(want); camLook.copy(wantL); camInit = true; }
  const k = Math.min(1, dt * 3.5), kl = Math.min(1, dt * 6);
  camPos.lerp(want, k); camLook.lerp(wantL, kl);
  camera.position.copy(camPos); camera.lookAt(camLook);
  const f = 60 + Math.max(0, Math.min(8, (S.mode === 'ride' ? S.s : 0) - 6)) * 1.2;
  fov += (f - fov) * Math.min(1, dt * 2);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

const dbg = QS.has('dbg') ? document.getElementById('dbg') : null; /* ?dbg : 시험용 상태 줄(자동 점검이 읽음) */

const clock = new THREE.Clock();
let t = +(QS.get('t') || 0); /* ?t=초 : 시험용 시작 시각 */
/* ?sim=초 : 시험용 — 첫 화면 전에 게임을 그만큼 1/60초씩 미리 돌린다(헤드리스 캡처는 시간이 안 흐름) */
for (let i = 0, n = Math.round(+(QS.get('sim') || 0) * 60); i < n; i++) { t = play.step(1 / 60, t + 1 / 60); if (i > n - 90) { placeBoard(t, rideState(t), 1 / 60); placeCamera(1 / 60); } }
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  t = play.step(dt, t + dt);
  const r = rideState(t);
  placeBoard(t, r, dt);
  rider.tick(performance.now());
  ocean.update(t, r, S.x, S.z);
  placeCamera(dt);
  hud();
  if (dbg) dbg.textContent = JSON.stringify({ t: +t.toFixed(2), mode: S.mode, why: S.why, u: +S.u.toFixed(2), v: +S.v.toFixed(2), s: +S.s.toFixed(2), th: +S.th.toFixed(2), air: S.air, rideT: +S.rideT.toFixed(1), rides: S.rides, best: +S.best.toFixed(2), jumps: S.jumps, pumps: S.pumps });
  renderer.render(scene, camera);
  perf(dt);
  raf = requestAnimationFrame(frame);
}
let raf = requestAnimationFrame(frame);

document.getElementById('build').textContent = `b${SURF_BUILD}`;

/* 페이지를 나갈 때 GPU 자원 정리(아이폰 튕김 예방) */
addEventListener('pagehide', () => {
  cancelAnimationFrame(raf);
  play.dispose(); ocean.dispose(); rider.dispose();
  renderer.dispose();
});
