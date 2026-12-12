/* daytime.js — b12 하루 흐름: 새벽 → 아침 → 낮 → 노을 → 밤 → 새벽 … (한 바퀴 CYCLE 초).
   시계는 실제 시각(Date.now) 기준이고 처음 들어온 시각을 폰에 저장(surf.day0) → 앱을 닫거나 백그라운드에 있어도 시간이 흐른다.
   처음 들어오면 아침에서 시작. 칸(KEYS) 사이는 smoothstep 으로 섞어 자연스럽게 넘어간다.
   하늘(sky.js)·바다(ocean.js uniforms)·빛(surf.js)·립/물보라(TINT)가 매 프레임 DAY 값을 읽는다.
   시험: ?tod=0.67 시각 고정(0 새벽 · 0.1 아침 · 0.3 낮 · 0.67 노을 · 0.85 밤) · ?daylen=60 하루를 60초로 */
import * as THREE from 'three';

const QS = new URLSearchParams(location.search);
export const CYCLE = +(QS.get('daylen') || 960); /* 16분에 하루 */
const START = 0.1; /* 처음엔 아침 */

const C = h => new THREE.Color(h);
const D = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
/* p: 하루 중 자리(0~1). dir: 빛 방향(낮엔 해, 밤엔 달). sun/moon: 하늘에 해·달 그리는 양 */
const KEYS = [
  { p: 0.00, name: '새벽', top: '#33427a', hor: '#f3b58c', dir: D(-0.6, 0.07, -0.8), lc: '#ffb27a', li: 0.75, hs: '#cbb8da', hg: '#6b7aa8', hi: 1.2, deep: '#1d3563', mid: '#3a6596', light: '#8fb4d6', sss: '#7fc3c8', foam: '#ffe9de', cl: '#ffc9a8', cs: '#7d7fa8', tint: '#eedad4', stars: 0.25, sun: 0.9, moon: 0 },
  { p: 0.10, name: '아침', top: '#5aa8ec', hor: '#ffe9cf', dir: D(0.1, 0.45, -0.4), lc: '#fff0d8', li: 1.25, hs: '#ffffff', hg: '#d8e4f6', hi: 1.9, deep: '#164f92', mid: '#2689c9', light: '#64cbe6', sss: '#5adfcf', foam: '#ffffff', cl: '#fff8ee', cs: '#b3c2dc', tint: '#fbfaf6', stars: 0, sun: 1, moon: 0 },
  { p: 0.22, name: '낮', top: '#3f93e6', hor: '#d6effc', dir: D(0.35, 0.8, 0.45), lc: '#ffffff', li: 1.4, hs: '#ffffff', hg: '#cfe6ff', hi: 2.2, deep: '#134a8e', mid: '#1f86c9', light: '#5fcbe8', sss: '#58e0d2', foam: '#ffffff', cl: '#ffffff', cs: '#bdd4f2', tint: '#ffffff', stars: 0, sun: 1, moon: 0 },
  { p: 0.52, name: '낮', top: '#3f93e6', hor: '#d6effc', dir: D(0.1, 0.75, 0.5), lc: '#ffffff', li: 1.4, hs: '#ffffff', hg: '#cfe6ff', hi: 2.2, deep: '#134a8e', mid: '#1f86c9', light: '#5fcbe8', sss: '#58e0d2', foam: '#ffffff', cl: '#ffffff', cs: '#bdd4f2', tint: '#ffffff', stars: 0, sun: 1, moon: 0 },
  { p: 0.60, name: '노을', top: '#4a86d0', hor: '#ffe0b0', dir: D(-0.45, 0.35, 0.3), lc: '#ffd9a0', li: 1.3, hs: '#fff4e0', hg: '#d9cfc0', hi: 1.8, deep: '#164887', mid: '#2a7fb8', light: '#7cc6d8', sss: '#8fdcc0', foam: '#fff6e6', cl: '#fff0d0', cs: '#c0b8d0', tint: '#fff3e2', stars: 0, sun: 1, moon: 0 },
  { p: 0.67, name: '노을', top: '#3d4d8e', hor: '#ff9358', dir: D(-0.9, 0.06, -0.3), lc: '#ff8a4a', li: 1.0, hs: '#ffc9a8', hg: '#7a6a9a', hi: 1.3, deep: '#22325f', mid: '#3f5a8e', light: '#e8987a', sss: '#f0a37a', foam: '#ffd9c4', cl: '#ffab7a', cs: '#8a6a9a', tint: '#f6c7ae', stars: 0, sun: 1, moon: 0 },
  { p: 0.73, name: '밤', top: '#1d2556', hor: '#a65f7a', dir: D(-0.8, 0.2, -0.5), lc: '#c07aa0', li: 0.5, hs: '#9a8ac0', hg: '#3a3a6a', hi: 0.9, deep: '#121e45', mid: '#24386a', light: '#6a6f9e', sss: '#6a7fa0', foam: '#c9c4dc', cl: '#b88aa8', cs: '#4a4a78', tint: '#a9a3c4', stars: 0.4, sun: 0, moon: 0.2 },
  { p: 0.80, name: '밤', top: '#060b22', hor: '#1a2850', dir: D(-0.35, 0.6, -0.5), lc: '#a8bcff', li: 0.45, hs: '#8ea2d8', hg: '#1c2440', hi: 0.65, deep: '#061230', mid: '#0d2852', light: '#2f5f8e', sss: '#2c6f86', foam: '#b4c4e6', cl: '#5a6890', cs: '#283454', tint: '#8592bb', stars: 1, sun: 0, moon: 1 },
  { p: 0.93, name: '밤', top: '#060b22', hor: '#1a2850', dir: D(-0.1, 0.5, -0.7), lc: '#a8bcff', li: 0.45, hs: '#8ea2d8', hg: '#1c2440', hi: 0.65, deep: '#061230', mid: '#0d2852', light: '#2f5f8e', sss: '#2c6f86', foam: '#b4c4e6', cl: '#5a6890', cs: '#283454', tint: '#8592bb', stars: 1, sun: 0, moon: 1 },
].map(k => { const o = { ...k }; for (const f of ['top', 'hor', 'lc', 'hs', 'hg', 'deep', 'mid', 'light', 'sss', 'foam', 'cl', 'cs', 'tint']) o[f] = C(k[f]); return o; });
const COLS = ['top', 'hor', 'lc', 'hs', 'hg', 'deep', 'mid', 'light', 'sss', 'foam', 'cl', 'cs', 'tint'], NUMS = ['li', 'hi', 'stars', 'sun', 'moon'];

/* 지금 값(매 프레임 바뀜). 색·벡터는 같은 객체를 고쳐 쓰므로 uniform 에 그대로 물려도 된다 */
export const DAY = { phase: START, name: '아침', dir: new THREE.Vector3() };
for (const f of COLS) DAY[f] = new THREE.Color();
for (const f of NUMS) DAY[f] = 0;
export const TINT = { value: DAY.tint }; /* 립·물보라 셰이더가 곱하는 빛 색 */

let day0 = 0;
try { day0 = +localStorage.getItem('surf.day0') || 0; } catch (_) { }
if (!day0) { day0 = Date.now() / 1000 - START * CYCLE; try { localStorage.setItem('surf.day0', String(day0)); } catch (_) { } }
const fixed = QS.has('tod') ? +QS.get('tod') : null;

const ss = x => x * x * (3 - 2 * x);
/* b14 설정 「시간 흐름」: 끄면 낮(NOON)에 고정. 켜고 끌 때는 하루를 빨리 감듯 지금 시각에서 목표 시각으로 1~2초에 걸쳐 넘어간다 */
const NOON = 0.32;
let flow = true, shown = -1, lastMs = 0;
export function setDayFlow(on, now = false) { flow = !!on; if (now) shown = -1; } /* now: 넘어가는 연출 없이 바로 */
export function updateDay() {
  const real = fixed !== null ? fixed : (((Date.now() / 1000 - day0) / CYCLE) % 1 + 1) % 1, tgt = flow ? real : NOON;
  const ms = performance.now(), dt = lastMs ? Math.min(0.1, (ms - lastMs) / 1000) : 0; lastMs = ms;
  if (shown < 0) shown = tgt;
  else { const d = ((tgt - shown) % 1 + 1.5) % 1 - 0.5; shown = Math.abs(d) < 1e-4 ? tgt : ((shown + d * Math.min(1, dt * 2.2)) % 1 + 1) % 1; }
  const ph = shown;
  DAY.phase = ph;
  let i = KEYS.length - 1;
  for (let j = 0; j < KEYS.length; j++) if (KEYS[j].p <= ph) i = j;
  const a = KEYS[i], b = KEYS[(i + 1) % KEYS.length], span = ((b.p - a.p) + 1) % 1 || 1, u = ss(Math.min(1, ((ph - a.p) + 1) % 1 / span));
  for (const f of COLS) DAY[f].copy(a[f]).lerp(b[f], u);
  for (const f of NUMS) DAY[f] = a[f] + (b[f] - a[f]) * u;
  DAY.dir.copy(a.dir).lerp(b.dir, u).normalize();
  DAY.name = u < 0.5 ? a.name : b.name;
  return DAY;
}
updateDay();
