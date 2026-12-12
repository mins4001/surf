/* play.js — 4단계: 조작(좌우 끌기·두 번 톡·위로 쓸기) + 파도 위 움직임(속도·펌핑·점프) + 넘어짐.
   파도 좌표로 계산한다: u = 부서지는 곳(xb)에서 옆(+x)으로 앞선 거리, v = 마루(zc)에서 해변 쪽(+z)으로 내려온 거리.
   이 좌표에서 파도 면은 거의 멈춰 있으므로 선수는 u·v·속도 s·진행 각 th(0 = 파도와 나란히, + = 해변 쪽으로 내려감)만 가진다.
   핵심 고리: 가만히 있으면 앞면 아래로 미끄러져 내려가 느려지고 → 부서지는 곳에 따라잡혀 넘어진다. 위로 올라가면 속도를 잃고, 내려가면 얻는다. */
import { rideState, waterAt, RIDE } from './ocean.js?v=4';

const G = 9.8;
export const TUNE = {
  take: 3,         /* 파도가 생기고 이만큼 뒤(초)에 올라탐 */
  turnMax: 0.8,    /* 최대 진행 각 rad */
  turnRate: 3.4,   /* 진행 각 바뀌는 빠르기 rad/s */
  cross: 0.6,      /* 앞면을 가로지르는 빠르기 비율(폰에서 너무 휙휙 지나가지 않게) */
  drive: 6.2,      /* 숄더 앞면에서 파도가 미는 힘 m/s² (경사 1 기준) */
  drag: 0.5,       /* 물 저항 1/s */
  up: 0.4,         /* 올라갈 때 잃는 비율(내려가며 얻는 것 대비) — 1보다 작아 오르내리기(카빙)가 이득 */
  slide: 1.9,      /* 가만히 있어도 앞면 아래로 미끄러지는 빠르기 m/s (경사 1 기준) */
  pump: 1.4,       /* 펌핑 한 번 속도 m/s */
  jumpV: 4.4,      /* 마루 근처 점프 세기 m/s */
  hopV: 2.2,       /* 그 밖의 작은 점프 */
  lipPush: 2.4,    /* 공중에서 마루가 해변 쪽으로 밀어 주는 빠르기 m/s */
  catchU: 0.6,     /* 부서지는 곳이 이만큼(m) 가까이 오면 거품에 먹힘 */
  overV: -0.9,     /* 마루 뒤로 이만큼 넘어가면 파도를 넘어감 */
  sMax: 15,
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/* 마루에서 v 만큼 떨어진 곳의 큰 파도 경사(해변 쪽으로 내려가는 쪽이 +). 너울은 빼서 조작감이 흔들리지 않게 */
export function faceSlope(v, A) {
  const wd = v >= 0 ? RIDE.wf : RIDE.wb;
  return A * 2 * v / (wd * wd) * Math.exp(-(v / wd) * (v / wd));
}
/* 숄더 보너스: 부서지는 곳 가까이(8m 안)가 가장 세고 멀어질수록 약해짐 → 너무 앞서 나가면 다시 따라잡힘 */
const pocketOf = u => u < 8 ? 1 : Math.max(0.35, 1 - (u - 8) / 20);

export function createPlay({ stage, bot, steerSign = 1 }) { /* steerSign: 화면 오른쪽으로 끌 때 해변 쪽(+1)인지 마루 쪽(-1)인지 — 카메라 방향에 따라 */
  const T = TUNE, P = RIDE.life + RIDE.gap;
  const S = {
    mode: 'wait',   /* wait 파도 기다림 · ride 타는 중 · fall 넘어짐 · done 끝까지 탐 · over 파도 넘어감 */
    idx: -1, u: 0, v: 0, th: 0, dth: 0, s: 0, steer: 0, x: 0, z: 0, y: 0, vy: 0, air: false,
    pumpT: 9, endT: 0, why: '', pocket: 0, slope: 0, rideT: 0, rides: 0, best: 0, jumps: 0, pumps: 0,
  };
  let skip = false, pumpLog = [];
  const w = {};

  /* ===== 입력: 누른 자리에서 좌우로 끈 거리 = 방향, 짧게 두 번 = 펌핑, 빠르게 위로 = 점프 ===== */
  let ptr = null, lastTap = -9, keyL = 0, keyR = 0;
  const now = () => performance.now() / 1000;
  const doPump = () => {
    if (S.mode !== 'ride' || S.air) return;
    const tn = now(); pumpLog = pumpLog.filter(p => tn - p < 2); /* 2초 안에 너무 많이 누르면 효과가 줄어듦 */
    const k = 1 / (1 + pumpLog.length * 0.35); pumpLog.push(tn);
    S.s = Math.min(T.sMax, S.s + T.pump * k * (S.slope > 0.2 ? 1 : 0.4));
    S.pumpT = 0; S.pumps++;
  };
  const doJump = () => {
    if (S.mode !== 'ride' || S.air || S.s < 4) return;
    const big = S.v < RIDE.wf * 0.55 && S.slope > 0.3;
    S.air = true; S.vy = big ? T.jumpV + 0.15 * S.s : T.hopV; S.y = S.wy; S.jumps++;
  };
  const tap = () => {
    if (S.mode === 'fall' || S.mode === 'done' || S.mode === 'over') { if (S.endT > 0.8) skip = true; return; }
    const tn = now();
    if (tn - lastTap < 0.32) { doPump(); lastTap = -9; } else lastTap = tn;
  };
  const W = () => stage.clientWidth || 360;
  stage.addEventListener('pointerdown', e => {
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), swiped: false, moved: 0 };
    try { stage.setPointerCapture(e.pointerId); } catch (_) { }
  });
  stage.addEventListener('pointermove', e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
    ptr.moved = Math.max(ptr.moved, Math.hypot(dx, dy));
    if (!ptr.swiped && dy < -45 && -dy > Math.abs(dx) * 1.4 && now() - ptr.t < 0.3) { ptr.swiped = true; doJump(); }
    if (!ptr.swiped) S.steer = steerSign * clamp(dx / (W() * 0.16), -1, 1);
  });
  const up = e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    if (!ptr.swiped && ptr.moved < 14 && now() - ptr.t < 0.25) tap();
    ptr = null; S.steer = 0;
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  /* PC: ←→ 방향 · 스페이스 펌핑 · ↑ 점프 · 엔터 다음 파도 */
  const onKey = (e, d) => {
    if (e.code === 'ArrowLeft') keyL = d; else if (e.code === 'ArrowRight') keyR = d;
    else if (d && e.code === 'Space') { e.preventDefault(); if (S.mode === 'ride') doPump(); else tap(); }
    else if (d && e.code === 'ArrowUp') doJump();
    else if (d && e.code === 'Enter') tap();
    else return;
    if (!ptr) S.steer = steerSign * (keyR - keyL);
  };
  const kd = e => { if (!e.repeat) onKey(e, 1); }, ku = e => onKey(e, 0);
  addEventListener('keydown', kd); addEventListener('keyup', ku);

  /* 시험용 자동 조종(?bot): 앞면 가운데를 지키고 느리면 펌핑 */
  let botT = 0;
  function botDrive(dt) {
    botT += dt;
    if (S.mode !== 'ride') { if (S.endT > 1.5) skip = true; return; }
    const goUp = bot === 'jump' && S.rideT > 4 && S.jumps === 0; /* 점프 시험: 마루 쪽으로 올라가 뜀 */
    S.steer = clamp(((goUp ? 0.2 : 0.5) * RIDE.wf - S.v) * (goUp ? 3 : 0.9), -1, 1);
    if (S.s < 8.5 && botT > 0.6) { botT = 0; doPump(); }
    if (goUp && S.v < RIDE.wf * 0.4) doJump();
  }

  function fall(why) { S.mode = 'fall'; S.why = why; S.endT = 0; S.air = false; S.steer = 0; }
  function end(mode) { S.mode = mode; S.endT = 0; S.steer = 0; S.air = false; }

  return {
    S,
    /* 한 프레임: 바뀐 시각을 돌려준다(넘어진 뒤 톡 → 다음 파도 시작으로 건너뜀) */
    step(dt, t) {
      if (skip) { skip = false; t = (Math.floor(t / P) + 1) * P; }
      const r = rideState(t);
      if (r.idx !== S.idx) { S.idx = r.idx; S.mode = 'wait'; S.air = false; S.th = 0; S.s = 0; S.rideT = 0; S.endT = 0; }
      if (bot) botDrive(dt);
      S.pumpT += dt;

      if (S.mode === 'wait') {
        /* 파도가 take 초에 올 자리에 떠서 기다린다 → 그 시각이 되면 그 자리에서 바로 올라탐 */
        S.x = RIDE.x0 + RIDE.peel * T.take + 5; S.z = RIDE.z0 + RIDE.speed * T.take + RIDE.wf * 0.45;
        S.u = S.x - r.xb; S.v = S.z - r.zc;
        waterAt(S.x, S.z, t, r, w); S.wy = w.y;
        if (r.active && r.lt >= T.take) { S.mode = 'ride'; S.s = 7; S.th = 0.15; S.rideT = 0; S.rides++; }
        return t;
      }
      if (S.mode !== 'ride') {
        /* 넘어짐·끝: 물 위 그 자리(거품에 해변 쪽으로 조금 밀림) */
        S.endT += dt;
        if (S.mode === 'fall') S.z += 3.5 * Math.exp(-S.endT * 1.5) * dt;
        waterAt(S.x, S.z, t, r, w); S.wy = w.y;
        return t;
      }

      S.rideT += dt;
      const tgt = S.steer * T.turnMax;
      const d = clamp(tgt - S.th, -T.turnRate * dt, T.turnRate * dt);
      S.th += d; S.dth = dt > 0 ? d / dt : 0;
      const sl = faceSlope(S.v, r.A), sn = Math.sin(S.th), cs = Math.cos(S.th);
      S.slope = sl; S.pocket = pocketOf(S.u);

      if (!S.air) {
        let acc = T.drive * Math.max(0, sl) * S.pocket - T.drag * S.s;
        const g = G * sl * sn;
        acc += g > 0 ? g : g * T.up;
        S.s = clamp(S.s + acc * dt, 0, T.sMax);
        S.u += (S.s * cs - RIDE.peel) * dt;
        S.v += (S.s * sn * T.cross + T.slide * Math.max(0, sl)) * dt;
      } else {
        S.vy -= G * dt; S.y += S.vy * dt;
        S.u += (S.s * cs - RIDE.peel) * dt;
        S.v += (S.s * sn * T.cross * 0.4 + T.lipPush) * dt;
      }
      S.x = r.xb + S.u; S.z = r.zc + S.v;
      waterAt(S.x, S.z, t, r, w); S.wy = w.y;
      if (S.air && S.vy < 0 && S.y <= w.y) {
        S.air = false;
        if (Math.abs(S.th) > 0.8) { fall('착지 실패'); return t; }
        S.s *= 0.92;
      }
      S.best = Math.max(S.best, S.s);

      if (S.u < T.catchU) fall('거품에 먹혔어요');
      else if (!S.air && S.v < T.overV) end('over');
      else if (!S.air && r.lt > RIDE.life * 0.5 && r.A < RIDE.H * 0.45) end('done'); /* 파도가 잦아듦 = 끝까지 탐 */
      return t;
    },
    dispose() {
      removeEventListener('keydown', kd); removeEventListener('keyup', ku);
    },
  };
}
