/* surf.js — 게임 루프·카메라(세로 화면)·화면 정보·성능 조절. 조작으로 끝없는 파도를 타고, 버틴 초가 점수(play.js).
   그리기 순서: 장면 → 카툰 바깥 윤곽선 → 집중선 */
import * as THREE from 'three';
import { createOcean, rideState, waterAt, RIDE, eventAt } from './ocean.js?v=17';
import { createRider } from './rider.js?v=17';
import { createPlay, TUNE } from './play.js?v=17';
import { createWake } from './fx.js?v=17';
import { createSky } from './sky.js?v=17';
import { createAudio } from './audio.js?v=17';
import { createLip } from './lip.js?v=17';
import { DAY, updateDay, setDayFlow } from './daytime.js?v=17';
import { createCloset } from './closet.js?v=17';

export const SURF_BUILD = 15;

const stage = document.getElementById('stage');
const mobile = matchMedia('(pointer:coarse)').matches;
const QS = new URLSearchParams(location.search);
let dprMax = 2;

const renderer = new THREE.WebGLRenderer({ antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax));
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#d6effc'); /* 하늘 돔(sky.js)이 덮음 — 못 그릴 때 바탕 */
const camera = new THREE.PerspectiveCamera(58, 9 / 16, 0.1, 600);

const ocean = createOcean({ mobile });
scene.add(ocean.group);

const rider = createRider(scene);
const board = rider.root;
const hemi = new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2); scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffffff', 1.4); sun.position.set(3.5, 8, 4.5); scene.add(sun);
/* b12 하루 흐름(daytime.js): 빛·하늘 바탕·바다 색을 매 프레임 DAY 에서 받는다. 밤엔 달빛 */
function applyDay() {
  updateDay();
  hemi.color.copy(DAY.hs); hemi.groundColor.copy(DAY.hg); hemi.intensity = DAY.hi;
  sun.color.copy(DAY.lc); sun.intensity = DAY.li; sun.position.copy(DAY.dir).multiplyScalar(10);
  scene.background.copy(DAY.hor);
  const U = ocean.uniforms;
  U.uSun.value.copy(DAY.dir); U.uSkyTop.value.copy(DAY.top); U.uSkyHor.value.copy(DAY.hor); U.uFog.value.copy(DAY.hor);
  U.uDeep.value.copy(DAY.deep); U.uMid.value.copy(DAY.mid); U.uLight.value.copy(DAY.light); U.uSSS.value.copy(DAY.sss); U.uFoamCol.value.copy(DAY.foam);
}

/* 화면: title 시작 화면(뒤에서 선수가 자동으로 타는 구경 모드) → play. ?bot 이면 시작 화면 없이 바로 자동 조종(시험용) */
let screen = QS.has('bot') || QS.has('play') ? 'play' : 'title'; /* ?play : 시험용 — 시작 화면 건너뜀 */
const play = createPlay({ stage, bot: QS.has('bot') ? (QS.get('bot') || '1') : null, steerSign: QS.get('cam') === 'back' ? 1 : -1, steerY: QS.get('cam') === 'side', demo: screen === 'title' }); /* ?bot : 시험용 자동 조종, ?bot=jump 점프까지 */
const S = play.S;
const wake = createWake(scene, { mobile });
const sky = createSky(scene, { mobile });
const lip = createLip(scene, { mobile });
/* b14 설정(폰에 저장 surf.set): 시간 흐름 · 소리 — 둘 다 기본 켬 */
const SET = { tod: true, snd: true };
try { Object.assign(SET, JSON.parse(localStorage.getItem('surf.set') || '{}')); } catch (_) { }
setDayFlow(SET.tod, true);
const audio = createAudio({ on: SET.snd });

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
  const riding = S.mode === 'ride' && !S.demo;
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
  renderer.render(ocean.group, camera); lip.mesh.material.colorWrite = false; renderer.render(lip.mesh, camera); lip.mesh.material.colorWrite = true; /* 립 뒤(배럴 속)에 가린 부분도 윤곽선 없음 */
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
  slU.asp.value = W / H;
}
addEventListener('resize', resize);
resize();

/* 성능: 1초마다 fps를 보고 3번 연속 낮으면 화면 배율 2 → 1.5 */
let fpsTxt = '', frames = 0, acc = 0, lowStreak = 0;
function perf(dt) {
  frames++; acc += dt;
  if (acc < 1) return;
  const fps = frames / acc; frames = 0; acc = 0;
  fpsTxt = `${Math.round(fps)}fps ${renderer.getPixelRatio().toFixed(1)}x`; /* 화면엔 안 띄움(?dbg 상태 줄에만) */
  lowStreak = fps < 50 ? lowStreak + 1 : 0;
  if (lowStreak >= 3 && dprMax > 1.5) { dprMax = 1.5; renderer.setPixelRatio(Math.min(devicePixelRatio, dprMax)); resize(); lowStreak = 0; }
}

/* 화면: 점수(버틴 초)·변주 안내·시작 화면·게임 오버 판. 글자는 바뀔 때만 바꾼다 */
const $ = id => document.getElementById(id);
const hudEl = $('hud'), scN = $('score').firstChild, bestEl = $('bestline'), evEl = $('event'), titleEl = $('title'), overEl = $('over'), fadeEl = $('fade');
const retryEl = $('retry');
const sec = x => x.toFixed(1);
const last = {};
const put = (k, el, v, f) => { if (last[k] !== v) { last[k] = v; f ? f(v) : (el.textContent = v); } };
/* 판 위 누름이 조작으로 번지지 않게 막는다 */
const closetEl = $('closet'), setEl = $('settings');
for (const el of [titleEl, overEl, closetEl, setEl]) el.addEventListener('pointerdown', e => e.stopPropagation());
/* b14 꾸미기·설정 */
const closet = createCloset({ renderer, rider, scene, root: closetEl });
$('closetBtn').addEventListener('click', () => { closet.show(true); screen = 'closet'; });
$('closetDone').addEventListener('click', () => { closet.show(false); screen = 'title'; });
const sw = (id, v) => $(id).setAttribute('aria-checked', String(v));
function showSet() {
  sw('todSw', SET.tod); sw('sndSw', SET.snd);
  $('todTxt').textContent = SET.tod ? '새벽부터 밤까지 시간이 흐릅니다' : '꺼짐 · 맑은 낮으로 고정';
  $('sndTxt').textContent = SET.snd ? '파도·물살·갈매기 소리' : '꺼짐';
}
const saveSet = () => { try { localStorage.setItem('surf.set', JSON.stringify(SET)); } catch (_) { } showSet(); };
$('setBtn').addEventListener('click', () => { showSet(); setEl.classList.remove('off'); });
$('setClose').addEventListener('click', () => setEl.classList.add('off'));
setEl.addEventListener('click', e => { if (e.target === setEl) setEl.classList.add('off'); });
$('todSw').addEventListener('click', () => { SET.tod = !SET.tod; setDayFlow(SET.tod); saveSet(); });
$('sndSw').addEventListener('click', () => { SET.snd = audio.setOn(!SET.snd); saveSet(); });
/* 화면 바꾸기: 잠깐 하얗게 덮고(파도가 바뀌는 순간을 가림) 바꾼 뒤 걷어 낸다 */
let busy = false;
function swap(fn) {
  if (busy) return; busy = true; fadeEl.classList.add('on');
  setTimeout(() => { fn(); camInit = false; setTimeout(() => { fadeEl.classList.remove('on'); busy = false; }, 120); }, 320);
}
$('start').addEventListener('click', () => swap(() => { play.restart(false); screen = 'play'; }));
retryEl.addEventListener('click', () => { if (play.canRestart) { play.restart(false); } });
$('home').addEventListener('click', () => swap(() => { play.restart(true); screen = 'title'; }));
/* b15 출발 타이밍 링: 선수 둘레(화면 좌표)에 흰 원. 흰 점이 위에서 시계 방향으로 돌고, 초록 구간(파도가 오는 take ± goodW)에서 누르면 좋은 출발 */
const ringEl = $('ring'), ringTip = $('ringTip'), smEl = $('startMsg'), gEl = $('gauge');
const rTrail = ringEl.querySelector('.trail'), rZone = ringEl.querySelector('.zone'), rDot = ringEl.querySelector('.dot');
const SWEEP = 290; /* 링이 돌기 시작해 take 까지 도는 각도 */
{ const w = TUNE.goodW / TUNE.ringT * SWEEP; rZone.setAttribute('stroke-dasharray', `${2 * w} ${360 - 2 * w}`); rZone.setAttribute('stroke-dashoffset', String(-(SWEEP - w))); }
const _rp = new THREE.Vector3();
function ringHud(title) {
  const on = !title && S.mode === 'wait' && S.lt >= TUNE.take - TUNE.ringT && (S.touchT === null || S.lt - S.touchT < 0.35);
  put('ring', null, on, v => ringEl.classList.toggle('on', v));
  put('rgrade', null, on && S.touchT !== null ? S.start : '', v => { ringEl.classList.remove('good', 'bad'); if (v) ringEl.classList.add(v); });
  put('rtip', ringTip, on && S.touchT === null ? '초록에서 터치!' : '');
  if (on) {
    _rp.copy(board.position); _rp.y += 0.25; _rp.project(camera);
    const x = (_rp.x * 0.5 + 0.5) * stage.clientWidth, y = (-_rp.y * 0.5 + 0.5) * stage.clientHeight;
    ringEl.style.left = x + 'px'; ringEl.style.top = y + 'px';
    ringTip.style.left = x + 'px'; ringTip.style.top = (y + 84) + 'px'; ringTip.style.transform = 'translate(-50%, 6px)';
    const a = Math.max(0, Math.min(359.9, ((S.touchT ?? S.lt) - (TUNE.take - TUNE.ringT)) / TUNE.ringT * SWEEP));
    rTrail.setAttribute('stroke-dasharray', `${a} 360`);
    const ra = (a - 90) * Math.PI / 180; rDot.setAttribute('cx', (80 * Math.cos(ra)).toFixed(1)); rDot.setAttribute('cy', (80 * Math.sin(ra)).toFixed(1));
  }
  /* 판정 문구: 누른 순간부터 출발 뒤 1.2초까지 */
  const msg = !title && S.start && (S.mode === 'wait' || (S.mode === 'ride' && S.startT < 1.2)) ? S.start : '';
  put('smsg', null, msg, v => { smEl.className = v ? 'on ' + v : (smEl.className.replace('on', '').trim()); if (v) smEl.textContent = v === 'good' ? 'GOOD START!' : 'BAD START'; });
}
/* 가속 게이지(왼쪽 세로) — b16: 보이는 값 gD 를 실제 값 쪽으로 임계 감쇠 스프링으로 옮겨 부드럽게 오르내림 */
let gD = 0.5, gDv = 0, gT0 = 0;
function gaugeHud(title, over) {
  const on = !title && !over && (S.mode === 'ride' || S.mode === 'wait');
  put('gon', null, on, v => gEl.classList.toggle('off', !v));
  const now = performance.now(), dt = Math.min(0.05, gT0 ? (now - gT0) / 1000 : 0); gT0 = now;
  if (!on) { gD = S.gauge; gDv = 0; } /* 안 보일 때는 바로 맞춰 둠(다시 나타날 때 튀지 않게) */
  else { const w = 7, x = gD - S.gauge; gDv += (-w * w * x - 2 * w * gDv) * dt; gD += gDv * dt; }
  put('gv', null, Math.round(Math.min(1, Math.max(0, gD)) * 1000), v => { gEl.style.setProperty('--g', v / 1000); });
  put('gst', null, (S.gauge > 0.995 ? ' full' : '') + (S.gGain < 0.3 ? ' gain' : '') + (S.gEmpty < 0.4 ? ' empty' : ''), v => { gEl.className = (gEl.classList.contains('off') ? 'off' : '') + v; });
}
function hud(r) {
  const title = screen !== 'play', over = !title && (S.mode === 'fall' || S.mode === 'over'); /* closet 도 시작 화면처럼(구경 모드) */
  put('title', null, screen === 'title', v => titleEl.classList.toggle('off', !v));
  put('tbest', $('tbest'), S.bestT > 0 ? `최고 기록<b>${sec(S.bestT)}초</b>` : '', v => { $('tbest').innerHTML = v; $('tbest').style.visibility = v ? '' : 'hidden'; });
  put('hud', null, !title && !over, v => hudEl.classList.toggle('off', !v));
  put('sc', null, sec(S.mode === 'wait' ? 0 : S.rideT), v => { scN.textContent = v; });
  put('bl', bestEl, S.bestT > 0 ? `BEST ${sec(Math.max(S.bestT, S.mode === 'ride' ? S.rideT : 0))}` : '');
  /* 변주 안내: 시작 2.5초 전부터 시작하고 2초 뒤까지 */
  const ev = !title && S.mode === 'ride' ? eventAt(r.lt, 2.5) : null;
  const evV = ev && ev.in > -2 ? ev.type + '|' + ev.label : (!title && S.mode === 'wait' && S.lt < TUNE.take - TUNE.ringT ? 'wait|패들링 중… 파도가 옵니다' : '');
  put('ev', null, evV, v => { if (v) { const [k, l] = v.split('|'); evEl.textContent = l; evEl.className = 'on ' + k; } else evEl.classList.remove('on'); });
  ringHud(title);
  gaugeHud(title, over);
  /* 게임 오버 판: 넘어지고 1초 뒤, 다시 하기는 파도가 다 잦아든 뒤 눌림 */
  const showOver = over && S.endT > 1;
  put('over', null, showOver, v => overEl.classList.toggle('off', !v));
  if (showOver) {
    put('owhy', $('owhy'), S.why);
    put('osc', $('oscore'), sec(S.rideT));
    put('orec', null, S.newBest ? 'NB' : `최고 기록 ${sec(S.bestT)}초`, v => { $('orec').innerHTML = v === 'NB' ? '<span class="badge">NEW BEST</span>' : v; });
    put('can', null, play.canRestart, v => { retryEl.disabled = !v; });
  }
}

/* 보드 자세: 진행 방향 앞뒤·가슴/등 쪽 4점 물 높이로 기울기 + 도는 쪽으로 기울이기(카빙) */
const wF = {}, wB = {}, wC = {}, wK = {};
const vN = new THREE.Vector3(), vS = new THREE.Vector3(), vU = new THREE.Vector3(), vZ = new THREE.Vector3();
const mB = new THREE.Matrix4(), qR = new THREE.Quaternion(), X1 = new THREE.Vector3(1, 0, 0);
let carve = 0, latA = 0, accS = 0, lastS = 0, proneS = 1;
function placeBoard(t, r, dt) {
  /* b15 엎드려 기다릴 땐 보드가 해변 쪽(카메라 쪽)을 보고, 일어서며 파도와 나란히 돈다(보이는 방향만 — 물리는 S.th 그대로) */
  const pe = S.pop * S.pop * (3 - 2 * S.pop), hd = S.th + (S.mode === 'wait' || S.mode === 'ride' ? 1.15 * (1 - pe) : 0);
  const L = 0.9, W = 0.3, hx = Math.cos(hd), hz = Math.sin(hd), sx = -hz, sz = hx; /* 노즈(hx,hz) · 가슴 쪽(sx,sz) */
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
  /* 엎드림 몫: 일어설 땐 바로, 다시 엎드릴 땐(새 판) 천천히 */
  const pt = S.mode === 'wait' || S.mode === 'ride' ? 1 - S.pop : 0;
  proneS = pt < proneS ? pt : proneS + (pt - proneS) * Math.min(1, dt * 5);
  /* 나쁜 출발: 일어서서 잠깐 좌우로 휘청 */
  const stum = S.mode === 'ride' && S.start === 'bad' && S.startT < TUNE.stumble ? 1 - S.startT / TUNE.stumble : 0;
  rider.pose({ prone: proneS, crouch: Math.min(1, crouch + 0.3 * stum), lean: phi / 0.55 + Math.sin(S.startT * 15) * 0.8 * stum, fore: Math.max(-1, Math.min(1, accS / 4)), turn, pump: pumpK, air: S.air, fall: S.mode === 'fall', look, foam, speed: S.mode === 'ride' ? S.s : 0 }, t, dt);
}

/* 카메라(b10, 대표님 「아까처럼 캐릭터가 카메라 쪽으로 오게, 화면 가운데」): 선수 앞쪽(필이 나가는 쪽)·해변 쪽 위에서 선수를 마주 본다 →
   선수가 카메라 쪽으로 달려오고, 시선은 선수에게 맞춰 늘 화면 가운데. 뒤따라오는 립·거품은 선수 뒤로 보인다.
   파도 벽은 화면 오른쪽 → 오른쪽으로 끌기 = 마루 쪽(올라감), 왼쪽 = 해변 쪽(내려감). 속도가 붙으면 화각을 조금 넓힌다.
   ?cam=back : 선수 뒤에서 앞을 보는 시험 카메라(이땐 좌우가 반대) · ?cam=side : b9 해변 쪽 옆 카메라(위아래 끌기) */
const BACK = QS.get('cam') === 'back', SIDE = QS.get('cam') === 'side';
const yawOff = +(QS.get('yaw') || 0); /* ?yaw= : 시험용 카메라 각도 */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), want = new THREE.Vector3(), wantL = new THREE.Vector3();
let camInit = false, fov = SIDE ? 50 : 58, camLag = 0, tk = screen === 'title' ? 1 : 0, ck = 0;
const _cw = new THREE.Vector3(), _cl = new THREE.Vector3();
const rp = new THREE.Vector3(), camRel = new THREE.Vector3(), lookRel = new THREE.Vector3();
function placeCamera(dt) {
  const by = board.position.y, a = yawOff;
  tk += ((S.demo ? 1 : 0) - tk) * Math.min(1, dt * 1.5);
  if (BACK) { want.set(S.x - 6.2, by + 2.9, S.z + 2.6); wantL.set(S.x + 4, by + 0.7, S.z - 0.4); }
  else if (SIDE) {
    const uK = S.mode === 'ride' ? Math.max(0, Math.min(1, (S.u - 4) / 10)) : 0, back = 0.9 + 2.1 * uK, side = 16 + 4 * uK;
    want.set(S.x + 1.2 - back, 1.3 + 0.3 * by, S.z + side); wantL.set(S.x - back, 1.4 + 0.6 * by, S.z - 0.6);
  } else {
    /* 시작 화면: 더 멀리·옆으로 돌아 파도 앞면과 선수를 함께 보고 천천히 좌우로 돈다(tk 로 부드럽게 바뀜) */
    const aa = a + tk * (0.5 + 0.28 * Math.sin(performance.now() / 1000 * 0.11));
    const far = (S.mode === 'fall' ? 1 + Math.min(1, S.endT) * 0.6 : 1) * (1 + 0.45 * tk), ah = 7.5 * far, side = 4.2 * far; /* 넘어지면 뒤로 물러나 크게 보지 않게 */
    want.set(S.x + ah * Math.cos(aa) - side * Math.sin(aa), by + 2.6 * far + 0.8 * tk, S.z + side * Math.cos(aa) + ah * Math.sin(aa));
    wantL.set(S.x, by + 0.8 + 0.4 * tk, S.z); /* 선수를 화면 가운데에 */
  }
  /* b14 꾸미기: 선수에게 다가가 앞쪽(가슴·노즈 사이)에서 본다. 아래 판에 가리지 않게 선수가 화면 위쪽 1/3 에 오도록 시선을 내림 */
  ck += ((screen === 'closet' ? 1 : 0) - ck) * Math.min(1, dt * 2.5);
  if (ck > 0.001) {
    const ca = 0.75 + 0.12 * Math.sin(performance.now() / 1000 * 0.25), cd = 3.3;
    _cw.set(S.x + Math.sin(ca) * cd, by + 1.25, S.z + Math.cos(ca) * cd); _cl.set(S.x, by - 0.25, S.z);
    const e = ck * ck * (3 - 2 * ck); want.lerp(_cw, e); wantL.lerp(_cl, e);
  }
  if (QS.has('near')) { want.set(S.x + Math.sin(1.05 + a) * 4.6, by + 1.5, S.z + Math.cos(1.05 + a) * 4.6); wantL.set(S.x, by + 0.75, S.z); } /* ?near : 시험용 근접 카메라 */
  /* 따라가기는 선수 기준 상대 자리로 섞는다(파도가 통째로 움직여도 카메라가 밀리지 않게).
     빨라질 때 늦게 따라옴: 가속하거나 빠르면 카메라가 진행 방향(+x)으로 덜 나아가 선수가 화면 오른쪽으로 앞서 나가고,
     속도가 줄면 천천히 제자리로 돌아온다 */
  rp.set(S.x, by, S.z); want.sub(rp); wantL.sub(rp);
  const lagT = S.mode === 'ride' && !BACK && !S.demo ? Math.max(0, Math.min(2.6, Math.max(0, accS) * 0.45 + Math.max(0, S.s - 7) * 0.3)) : 0;
  camLag += (lagT - camLag) * Math.min(1, dt * (lagT > camLag ? 2.2 : 0.7));
  want.x -= camLag; if (SIDE) wantL.x -= camLag * 0.5;
  if (!camInit) { camRel.copy(want); lookRel.copy(wantL); camInit = true; }
  camRel.lerp(want, 1 - Math.exp(-dt * (SIDE ? 3 : 4))); lookRel.lerp(wantL, 1 - Math.exp(-dt * 7));
  camPos.copy(rp).add(camRel); camLook.copy(rp).add(lookRel);
  camera.position.copy(camPos); camera.lookAt(camLook);
  const f = (SIDE ? 50 : 58) + Math.max(0, Math.min(8, (S.mode === 'ride' ? S.s : 0) - 6)) * (SIDE ? 0.9 : 1.2);
  fov += (f - fov) * Math.min(1, dt * 2);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

const dbg = QS.has('dbg') ? document.getElementById('dbg') : null;
if (dbg) window.__surf = { rider, S, board, THREE, camera, get prone() { return proneS; } }; /* 시험용: 자동 점검이 선수 자세를 숫자로 읽음 */ /* ?dbg : 시험용 상태 줄(자동 점검이 읽음) */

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
  lip.update(dt, t, r, S.mode === 'ride' ? Math.max(0, S.u) : 4, S.x, S.mode === 'ride' ? board.position.y + 1.7 : -99, S.z); lip.setScale(_sz.y * 0.5 / Math.tan(camera.fov * Math.PI / 360));
  audio.update(dt, t, S, r, latA, RIDE);
  applyDay();
  ocean.update(t, r, S.x, S.z);
  placeCamera(dt);
  sky.update(t, dt, camera, board.position);
  hud(r);
  if (dbg) dbg.textContent = JSON.stringify({ fps: fpsTxt, scr: screen, t: +t.toFixed(2), mode: S.mode, why: S.why, u: +S.u.toFixed(2), v: +S.v.toFixed(2), s: +S.s.toFixed(2), th: +S.th.toFixed(2), air: S.air, rideT: +S.rideT.toFixed(1), rides: S.rides, best: +S.best.toFixed(2), jumps: S.jumps, pumps: S.pumps, sole: QS.has('sole') ? rider.soleGap() : 0 });
  if (QS.has('sole') && rider.ready) { const g = rider.soleGap(); console.log('SOLE', JSON.stringify(g), S.mode, S.air ? 'air' : '', S.th.toFixed(2), S.dth.toFixed(2), t.toFixed(2)); } /* ?sole : 시험용 발바닥 높이 */
  closet.tick(); /* 썸네일(실제 착장 샷)은 메인 그리기 전에 화면 귀퉁이에 찍고 복사 → 바로 덮어 그림 */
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
  play.dispose(); ocean.dispose(); lip.dispose(); rider.dispose(); wake.dispose(); sky.dispose(); audio.dispose();
  silRT.dispose(); silMat.dispose(); outMat.dispose(); outQuad.geometry.dispose();
  slMat.dispose(); slQuad.geometry.dispose();
  renderer.dispose();
});
