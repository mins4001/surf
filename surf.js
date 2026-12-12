/* surf.js — 게임 루프·카메라(세로 화면)·화면 정보·성능 조절. 조작으로 끝없는 파도를 타고, 버틴 초가 점수(play.js).
   그리기 순서: 선수 물 비침(거울 카메라 → reflRT) → 장면 → 카툰 바깥 윤곽선 → 집중선 */
import * as THREE from 'three';
import { createOcean, rideState, waterAt, RIDE, surgeOf } from './ocean.js?v=7';
import { createRider } from './rider.js?v=7';
import { createPlay } from './play.js?v=7';
import { createWake } from './fx.js?v=7';
import { createSky } from './sky.js?v=7';
import { createAudio } from './audio.js?v=7';

export const SURF_BUILD = 7;

const stage = document.getElementById('stage');
const mobile = matchMedia('(pointer:coarse)').matches;
const QS = new URLSearchParams(location.search);
let dprMax = 2;

const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax));
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d6effc'); /* 하늘 돔(sky.js)이 덮음 — 못 그릴 때 바탕 */
const camera = new THREE.PerspectiveCamera(60, 9 / 16, 0.1, 600);

const ocean = createOcean({ mobile });
scene.add(ocean.group);

const rider = createRider(scene);
const board = rider.root;
scene.add(new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2));
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(3.5, 8, 4.5); scene.add(sun);

/* 선수 물 비침: 선수 발밑 물 높이를 거울면으로 삼아 카메라를 뒤집은 거울 카메라로 선수·보드만 반 해상도에 그린다.
   바다 셰이더가 물결 법선만큼 흔들어 읽고(일렁이는 비침), 선수 둘레 몇 m 안에서만 프레넬만큼 섞는다. 물 아래로 잠긴 몸은 잘라 낸다 */
const reflRT = new THREE.WebGLRenderTarget(4, 4);
ocean.uniforms.uRefl.value = reflRT.texture;
const reflCam = new THREE.PerspectiveCamera(60, 9 / 16, 0.1, 200);
const reflScene = new THREE.Scene();
reflScene.add(new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2));
{ const s2 = new THREE.DirectionalLight('#ffffff', 1.4); s2.position.copy(sun.position); reflScene.add(s2); }
const reflClip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)], noClip = [];
const reflBias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _ml = new THREE.Vector3();

const play = createPlay({ stage, bot: QS.has('bot') ? (QS.get('bot') || '1') : null, steerSign: QS.get('cam') === 'back' ? 1 : -1 }); /* ?bot : 시험용 자동 조종, ?bot=jump 점프까지 */
const S = play.S;
const wake = createWake(scene, { mobile });
const sky = createSky(scene, { mobile });
const audio = createAudio();
/* 소리 켬/끔 단추(누름이 조작으로 번지지 않게 막음) */
const sndEl = document.getElementById('snd');
sndEl.addEventListener('pointerdown', e => { e.stopPropagation(); sndEl.textContent = audio.toggle() ? '소리 켬' : '소리 끔'; });

/* 카툰 바깥 윤곽선 — 인게임 GPUOUT 방식(출처: 맞드라이브 p3d-stick.js outInit): 선수·보드만 임시 화면에 흰 실루엣으로 그리고,
   둘레 여러 방향의 실루엣을 겹쳐 찍은 바깥쪽만 먹색(#15141c)으로 칠해 화면에 얹는다. 얼굴·눈·입 안쪽엔 선이 생기지 않는다 */
const silRT = new THREE.WebGLRenderTarget(4, 4, { samples: mobile ? 0 : 4 });
const silMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
const outU = { t: { value: silRT.texture }, px: { value: new THREE.Vector2(1, 1) }, ow: { value: 2 }, ink: { value: new THREE.Color('#15141c') } };
const outMat = new THREE.ShaderMaterial({ uniforms: outU, transparent: true, depthTest: false, depthWrite: false,
  vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform sampler2D t; uniform vec2 px; uniform float ow; uniform vec3 ink;
void main() { vec2 u = gl_FragCoord.xy * px; float c = texture2D(t, u).a, tr = 1.;
  for (int i = 0; i < 12; i++) { float a = float(i) * 6.2831853 / 12.; tr *= 1. - texture2D(t, u + vec2(cos(a), sin(a)) * ow * px).a; }
  float oa = (1. - tr) * (1. - c); if (oa < .01) discard; gl_FragColor = vec4(ink, oa); }` });
const outScene = new THREE.Scene(), outCam = new THREE.Camera();
const outQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), outMat); outQuad.frustumCulled = false; outScene.add(outQuad);
const _sz = new THREE.Vector2();
const silScene = new THREE.Scene(); silScene.overrideMaterial = silMat;
const oceanMats = []; ocean.group.traverse(o => { if (o.material) oceanMats.push(o.material); });
const reflOn = !QS.has('norefl'); /* ?norefl : 시험용 — 물 비침 끔(fps 비교) */
function renderRefl(h) {
  if (!reflOn) { ocean.uniforms.uReflP.value.w = 0; return; }
  reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.updateProjectionMatrix();
  reflCam.position.set(camera.position.x, 2 * h - camera.position.y, camera.position.z);
  reflCam.lookAt(_ml.set(camLook.x, 2 * h - camLook.y, camLook.z));
  reflCam.updateMatrixWorld();
  ocean.uniforms.uReflM.value.copy(reflBias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
  ocean.uniforms.uReflP.value.set(board.position.x, h, board.position.z, 1);
  reflClip[0].constant = -h;
  renderer.clippingPlanes = reflClip;
  renderer.setRenderTarget(reflRT); renderer.setClearColor(0x000000, 0); renderer.clear();
  reflScene.add(board); renderer.render(reflScene, reflCam); scene.add(board);
  renderer.setRenderTarget(null); renderer.clippingPlanes = noClip;
}

/* 집중선: 빠를 때 화면 가장자리에서 선수 쪽으로 모이는 흰 선. 각도를 칸으로 나눠 칸마다 시작 거리·굵기를 무작위로, 1/14초마다 새로 뽑아 지글거리게 */
const slU = { k: { value: 0 }, t: { value: 0 }, c: { value: new THREE.Vector2(0.5, 0.5) }, asp: { value: 9 / 16 } };
const slMat = new THREE.ShaderMaterial({ uniforms: slU, transparent: true, depthTest: false, depthWrite: false,
  vertexShader: 'varying vec2 vU; void main() { vU = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `uniform float k, t, asp; uniform vec2 c; varying vec2 vU;
float h(float n) { return fract(sin(n * 91.7 + 3.1) * 43758.5453); }
void main() {
  vec2 d = (vU - c) * vec2(asp, 1.); float r = length(d), a = atan(d.y, d.x) / 6.2831853 + .5;
  float N = 72., i = floor(a * N), fr = floor(t * 14.);
  float s = h(i * 1.37 + fr * .71); if (s > k * .85) discard;            /* 빠를수록 선이 많아짐 */
  float r0 = .3 + .32 * h(i * 2.9 + fr * 1.3) - .1 * k;                   /* 선이 시작하는 거리(가운데는 비움) */
  float wid = (.0025 + .006 * h(i * 5.1 + fr)) * (r - r0) / .5;           /* 바깥으로 갈수록 굵어지는 쐐기 */
  float off = abs(fract(a * N) - .5) / N * 6.2831853 * r;
  float m = (1. - smoothstep(wid * .6, wid, off)) * smoothstep(r0, r0 + .12, r);
  if (m < .01) discard; gl_FragColor = vec4(1., 1., 1., m * (.45 + .35 * k)); }` });
const slScene = new THREE.Scene();
const slQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), slMat); slQuad.frustumCulled = false; slScene.add(slQuad);
const _sp = new THREE.Vector3();
let slK = 0;
function renderSpeedLines(dt, t) {
  const riding = S.mode === 'ride';
  const tgt = riding ? Math.max(0, Math.min(1, (S.s - 8.5) / 3.5)) + (S.pumpT < 0.35 ? 0.35 : 0) + (S.air ? 0.25 : 0) : 0;
  slK += (Math.min(1, tgt) - slK) * Math.min(1, dt * (tgt > slK ? 6 : 2.5));
  if (slK < 0.02) return;
  _sp.copy(board.position).project(camera);
  slU.c.value.set(_sp.x * 0.5 + 0.5, _sp.y * 0.5 + 0.5 + 0.04); slU.k.value = slK; slU.t.value = t;
  const ac = renderer.autoClear; renderer.autoClear = false; renderer.render(slScene, outCam); renderer.autoClear = ac;
}
function renderOutline() {
  /* 1) 바다는 깊이만 → 2) 선수·보드를 흰 실루엣으로(물에 잠긴 부분은 가려져 윤곽이 생기지 않음) */
  const ac = renderer.autoClear; renderer.autoClear = false;
  renderer.setRenderTarget(silRT); renderer.setClearColor(0x000000, 0); renderer.clear();
  for (const m of oceanMats) m.colorWrite = false;
  renderer.render(ocean.group, camera);
  for (const m of oceanMats) m.colorWrite = true;
  silScene.add(board); renderer.render(silScene, camera); scene.add(board);
  renderer.setRenderTarget(null);
  /* 굵기: 선수 자리에서 2.2cm 를 화면 px 로 (인게임 OLW 와 비슷한 느낌), 1.5~5px */
  renderer.getDrawingBufferSize(_sz);
  const d = camera.position.distanceTo(board.position);
  outU.ow.value = Math.max(1.5, Math.min(5, 0.022 * _sz.y / (2 * d * Math.tan(camera.fov * Math.PI / 360))));
  renderer.render(outScene, outCam);
  renderer.autoClear = ac;
}

function resize() {
  const W = stage.clientWidth, H = stage.clientHeight;
  renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  renderer.getDrawingBufferSize(_sz); silRT.setSize(_sz.x, _sz.y); outU.px.value.set(1 / _sz.x, 1 / _sz.y);
  reflRT.setSize(Math.max(4, _sz.x >> 1), Math.max(4, _sz.y >> 1)); slU.asp.value = W / H;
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

/* 화면 정보: 버틴 초(가운데 위, 점수)·속도(왼쪽 위)·상황 안내(아래)·게임 오버 판. 바뀔 때만 글자를 바꾼다 */
const spdEl = document.getElementById('spd'), msgEl = document.getElementById('msg'), scEl = document.getElementById('score'), ovEl = document.getElementById('over');
let lastSpd = '', lastMsg = '', lastHot = null, lastSc = '', lastOv = '';
const HELP = QS.get('cam') === 'back' ? '끌기 왼쪽 위로·오른쪽 아래로 · 두 번 톡 펌핑 · 위로 쓸기 점프' : '끌기 오른쪽 위로·왼쪽 아래로 · 두 번 톡 펌핑 · 위로 쓸기 점프';
const sec = x => x.toFixed(1) + '초';
function hud(r) {
  const over = S.mode === 'fall' || S.mode === 'over';
  const spd = `${Math.round((S.mode === 'ride' ? S.s : 0) * 3.6)} km/h`;
  if (spd !== lastSpd) { spdEl.textContent = spd; lastSpd = spd; }
  const hot = S.mode === 'ride' && !S.air && S.pocket > 0.99 && S.slope > 0.45;
  if (hot !== lastHot) { spdEl.classList.toggle('hot', hot); lastHot = hot; }
  const sc = S.mode === 'wait' ? (S.bestT > 0 ? `최고 ${sec(S.bestT)}` : '') : sec(S.rideT);
  if (sc !== lastSc) { scEl.textContent = sc; scEl.style.display = sc ? '' : 'none'; scEl.classList.toggle('small', S.mode === 'wait'); lastSc = sc; }
  const ov = over && S.endT > 1 ? `${S.why}|${sec(S.rideT)}|${S.newBest ? '새 최고 기록!' : '최고 ' + sec(S.bestT)}|${S.endT > 2.2 ? 1 : 0}` : '';
  if (ov !== lastOv) {
    if (ov) { const [w, a, b, k] = ov.split('|'); ovEl.innerHTML = `<div class="t">게임 오버</div><div class="w"></div><div class="a"></div><div class="b"></div><div class="k">${k === '1' ? '톡하면 다시' : '&nbsp;'}</div>`;
      ovEl.querySelector('.w').textContent = w; ovEl.querySelector('.a').textContent = `버틴 시간 ${a}`; ovEl.querySelector('.b').textContent = b; ovEl.classList.toggle('nb', S.newBest); }
    ovEl.style.display = ov ? '' : 'none'; lastOv = ov;
  }
  let m = '';
  const sg = S.mode === 'ride' ? surgeOf(r.lt) : 0;
  if (S.mode === 'wait') m = S.rides ? '다음 파도가 옵니다' : '파도가 옵니다 — ' + HELP;
  else if (S.mode === 'ride') m = S.rides === 1 && S.rideT < 5 ? HELP : (S.air ? '점프!' : (sg > 0.35 && S.u < 7 ? '파도가 빨리 부서져요 — 내려가서 속도!' : (S.pocket < 0.75 ? '너무 앞섰어요 — 숄더로 돌아가요' : (S.v > RIDE.wf * 1.4 ? '바닥이에요 — 오른쪽으로 끌어 올라가요' : (hot ? '숄더! 가속' : '')))));
  if (m !== lastMsg) { msgEl.textContent = m; msgEl.style.display = m ? '' : 'none'; lastMsg = m; }
}

/* 보드 자세: 진행 방향 앞뒤·가슴/등 쪽 4점 물 높이로 기울기 + 도는 쪽으로 기울이기(카빙) */
const wF = {}, wB = {}, wC = {}, wK = {};
const vN = new THREE.Vector3(), vS = new THREE.Vector3(), vU = new THREE.Vector3(), vZ = new THREE.Vector3();
const mB = new THREE.Matrix4(), qR = new THREE.Quaternion(), X1 = new THREE.Vector3(1, 0, 0);
let carve = 0, latA = 0, accS = 0, lastS = 0;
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
  /* 옆 가속도(속도 × 도는 빠르기) → 기울 각 atan(a/g): 보드 레일이 안쪽으로 박히고 몸 전체가 같이 기움 */
  const riding = S.mode === 'ride' && !S.air, kf = Math.min(1, dt * 6);
  latA += ((riding ? S.s * S.dth : 0) - latA) * kf;
  accS += ((riding && dt > 0 ? (S.s - lastS) / dt : 0) - accS) * Math.min(1, dt * 3); lastS = S.s;
  const phi = Math.max(-0.55, Math.min(0.55, Math.atan(latA / 9.8)));
  carve += (phi * 0.75 - carve) * Math.min(1, dt * 8);
  let roll = carve, sink = 0;
  if (S.mode === 'fall') { const k = Math.min(1, S.endT / 0.55); roll = -2.5 * k * k; sink = 0.55 * Math.min(1, S.endT); } /* 넘어짐: 등 쪽으로 뒤집히며 거품에 잠김 */
  qR.setFromAxisAngle(X1, roll); board.quaternion.multiply(qR);
  board.position.set(S.x, (S.air ? Math.max(S.y + 0.06, yw) : yw) - sink, S.z);
  /* 선수 자세: 무릎(펌핑·점프 땐 깊게), 무게중심은 도는 쪽 + 물이 기운 쪽 반대 */
  const pumpK = S.pumpT < 0.3 ? Math.sin(S.pumpT / 0.3 * Math.PI) : 0;
  /* 세게 돌수록(바텀 턴) 눌려서 더 굽힘, 빠를수록 낮게, 펌핑·공중은 깊게 */
  const crouch = S.air ? 0.95 : (S.mode === 'fall' ? 0.8 : 0.34 + 0.08 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 3.1) + 0.12 * Math.min(1, S.s / 12) + Math.min(0.35, Math.abs(latA) / 14) + 0.45 * pumpK);
  const turn = S.mode === 'ride' ? Math.max(-1, Math.min(1, S.dth / 2.4)) : 0;
  /* 시선 재료: look = 가는 쪽(+ 아래·해변, - 위·마루), foam = 쫓아오는 거품이 가까운 정도 */
  const look = S.mode === 'ride' ? Math.max(-1, Math.min(1, S.th / 0.8)) : 0, foam = S.mode === 'ride' ? Math.max(0, Math.min(1, 1 - (S.u - 1) / 4)) : 0;
  rider.pose({ crouch: Math.min(1, crouch), lean: phi / 0.55, fore: Math.max(-1, Math.min(1, accS / 4)), turn, pump: pumpK, air: S.air, fall: S.mode === 'fall', look, foam, speed: S.mode === 'ride' ? S.s : 0 }, t, dt);
}

/* 카메라: 선수 앞쪽(필이 나가는 쪽)·해변 쪽 위에서 선수와 뒤따라오는 부서지는 곳을 함께 본다 → 쫓아오는 거품이 화면 위쪽에 보인다.
   파도 벽은 화면 오른쪽 → 오른쪽으로 끌기 = 마루 쪽(올라감), 왼쪽 = 해변 쪽(내려감). 속도가 붙으면 화각을 조금 넓힌다.
   ?cam=back : 선수 뒤에서 앞을 보는 시험 카메라(이땐 좌우가 반대) */
const BACK = QS.get('cam') === 'back';
const yawOff = +(QS.get('yaw') || 0); /* ?yaw= : 시험용 카메라 각도 */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3(), wantL = new THREE.Vector3();
let camInit = false, fov = 60, camLag = 0;
const rp = new THREE.Vector3(), camRel = new THREE.Vector3(), lookRel = new THREE.Vector3();
function placeCamera(dt) {
  const by = board.position.y, a = yawOff;
  if (BACK) { want.set(S.x - 6.2, by + 2.9, S.z + 2.6); wantL.set(S.x + 4, by + 0.7, S.z - 0.4); }
  else {
    const far = S.mode === 'fall' ? 1 + Math.min(1, S.endT) * 0.6 : 1, ah = 7.5 * far, side = 4.2 * far; /* 넘어지면 뒤로 물러나 크게 보지 않게 */
    want.set(S.x + ah * Math.cos(a) - side * Math.sin(a), by + 2.6 * far, S.z + side * Math.cos(a) + ah * Math.sin(a));
    wantL.set(S.x - 3.2, by + 0.9, S.z - 0.6);
  }
  if (QS.has('near')) { want.set(S.x + Math.sin(1.05 + a) * 4.6, by + 1.5, S.z + Math.cos(1.05 + a) * 4.6); wantL.set(S.x, by + 0.75, S.z); } /* ?near : 시험용 근접 카메라 */
  /* 따라가기는 선수 기준 상대 자리로 섞는다(파도가 통째로 움직여도 카메라가 밀리지 않게).
     빨라질 때 늦게 따라옴: 가속하거나 빠르면 카메라가 진행 방향(+x, 카메라는 선수 앞)으로 덜 나아가 선수가 화면 쪽으로 다가오고,
     속도가 줄면 천천히 제자리로 돌아온다 */
  rp.set(S.x, by, S.z); want.sub(rp); wantL.sub(rp);
  const lagT = S.mode === 'ride' && !BACK ? Math.max(0, Math.min(2.8, Math.max(0, accS) * 0.45 + Math.max(0, S.s - 7) * 0.32)) : 0;
  camLag += (lagT - camLag) * Math.min(1, dt * (lagT > camLag ? 2.2 : 0.7));
  want.x -= camLag; want.y -= camLag * 0.12;
  if (!camInit) { camRel.copy(want); lookRel.copy(wantL); camInit = true; }
  camRel.lerp(want, 1 - Math.exp(-dt * 4)); lookRel.lerp(wantL, 1 - Math.exp(-dt * 7));
  camPos.copy(rp).add(camRel); camLook.copy(rp).add(lookRel);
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
  wake.update(dt, t, r, S, board, latA, camera, _sz.y);
  audio.update(dt, t, S, r, latA, RIDE);
  ocean.update(t, r, S.x, S.z);
  placeCamera(dt);
  sky.update(t, dt, camera, board.position);
  hud(r);
  if (dbg) dbg.textContent = JSON.stringify({ t: +t.toFixed(2), mode: S.mode, why: S.why, u: +S.u.toFixed(2), v: +S.v.toFixed(2), s: +S.s.toFixed(2), th: +S.th.toFixed(2), air: S.air, rideT: +S.rideT.toFixed(1), rides: S.rides, best: +S.best.toFixed(2), jumps: S.jumps, pumps: S.pumps, sole: QS.has('sole') ? rider.soleGap() : 0 });
  if (QS.has('sole') && rider.ready) { const g = rider.soleGap(); console.log('SOLE', JSON.stringify(g), S.mode, S.air ? 'air' : '', S.th.toFixed(2), S.dth.toFixed(2), t.toFixed(2)); } /* ?sole : 시험용 발바닥 높이 */
  renderRefl(S.wy);
  renderer.render(scene, camera);
  renderOutline();
  renderSpeedLines(dt, t);
  perf(dt);
  raf = requestAnimationFrame(frame);
}
let raf = requestAnimationFrame(frame);

document.getElementById('build').textContent = `b${SURF_BUILD}`;

/* 페이지를 나갈 때 GPU 자원 정리(아이폰 튕김 예방) */
addEventListener('pagehide', () => {
  cancelAnimationFrame(raf);
  play.dispose(); ocean.dispose(); rider.dispose(); wake.dispose(); sky.dispose(); audio.dispose();
  silRT.dispose(); silMat.dispose(); outMat.dispose(); outQuad.geometry.dispose();
  reflRT.dispose(); slMat.dispose(); slQuad.geometry.dispose();
  renderer.dispose();
});
