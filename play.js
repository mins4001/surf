/* play.js — 조작(좌우 끌기·두 번 톡·위로 쓸기) + 파도 위 움직임(속도·펌핑·점프) + 게임 오버.
   b7: 한 판 = 끝나지 않는 파도 하나. 거품에 먹히거나·착지에 실패하거나·마루 뒤로 넘어가면 게임 오버, 버틴 초가 점수(최고 기록은 폰에 저장).
   부서짐은 오래 버틸수록 빨라지고 가끔 확 빨라지는 구간이 온다(ocean.js peelAt).
   파도 좌표로 계산한다: u = 부서지는 곳(xb)에서 옆(+x)으로 앞선 거리, v = 마루(zc)에서 해변 쪽(+z)으로 내려온 거리.
   이 좌표에서 파도 면은 거의 멈춰 있으므로 선수는 u·v·속도 s·진행 각 th(0 = 파도와 나란히, + = 해변 쪽으로 내려감)만 가진다.
   핵심 고리: 가만히 있으면 앞면 아래로 미끄러져 내려가 느려지고 → 부서지는 곳에 따라잡혀 넘어진다. 위로 올라가면 속도를 잃고, 내려가면 얻는다. */
import { rideState, waterAt, RIDE, RUN, startRun, endRun, peelDist, RUN_FADE } from './ocean.js?v=15';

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
  topV: 0.28,      /* b12 마루 구간: 마루에서 앞면 폭의 이 비율 안 — 여기 머물수록 립이 앞면 아래로 밀어내고 속도가 빠짐(오래 못 버팀) */
  topPush: 2.6,    /* 마루 구간에 1초 머물 때 아래로 밀어내는 빠르기 m/s (머문 시간만큼 커짐) */
  topDrag: 0.9,    /* 마루 구간에서 더 잃는 속도 1/s (머문 시간만큼 커짐) */
  /* b15 출발: 엎드려 패들링하다 링 안의 초록 구간(파도가 오는 정확한 순간 take ± goodW)에서 터치하면 좋은 출발, 아니면 나쁜 출발 */
  ringT: 2.0,      /* take 이만큼 전부터 타이밍 링이 돈다 */
  goodW: 0.16,     /* 초록 구간 반폭(초) */
  lateMax: 0.45,   /* take 뒤 이만큼 안 누르면 저절로 늦게(나쁜 출발) 일어남 */
  goodS: 9.2,      /* 좋은 출발 속도 m/s */
  badS: 4.2,       /* 나쁜 출발 속도 m/s */
  stumble: 0.75,   /* 나쁜 출발 뒤 비틀거리는 시간 — 이동안 방향이 잘 안 먹고 펌핑 안 됨 */
  /* b15 가속 게이지(0~1): 앞면을 위아래로 오르내려야(와리가리) 차고, 펌핑(가속) 한 번에 cost 만큼 씀 */
  gFill: 0.1,      /* 한 번 오르거나 내린 폭 1m 당 차는 양(한 번에 최대 0.3) */
  gAmp: 0.6,       /* 이 폭(m)보다 작게 오르내리면 안 참 */
  gCost: 0.25,     /* 펌핑 한 번에 쓰는 양(가득 = 4번) */
  gGood: 0.75, gBad: 0.25, /* 출발 때 게이지 */
  popDur: 0.5,     /* 일어서는 데 걸리는 시간 */
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/* 마루에서 v 만큼 떨어진 곳의 큰 파도 경사(해변 쪽으로 내려가는 쪽이 +). 너울은 빼서 조작감이 흔들리지 않게 */
export function faceSlope(v, A) {
  const wd = v >= 0 ? RIDE.wf : RIDE.wb;
  return A * 2 * v / (wd * wd) * Math.exp(-(v / wd) * (v / wd));
}
/* 숄더 보너스: 부서지는 곳 가까이(8m 안)가 가장 세고 멀어질수록 약해짐 → 너무 앞서 나가면 다시 따라잡힘 */
const pocketOf = u => u < 8 ? 1 : Math.max(0.35, 1 - (u - 8) / 20);
/* 파도 좌표 v(바탕 자리) → 월드 z. 바다는 마루를 해변 쪽으로 lip·A·P³ 만큼 밀어 그리므로 선수 자리도 같이 밀어야 앞면 위에 선다.
   b10 까지는 이게 빠져 선수가 실제로는 마루 꼭대기·뒤쪽에 그려졌다(「파도 위에서 달리는 느낌」의 원인) */
const zOf = (zc, v, A) => { const wd = v >= 0 ? RIDE.wf : RIDE.wb, P = Math.exp(-(v / wd) * (v / wd)); return zc + v + RIDE.lip * A * P * P * P; };

export function createPlay({ stage, bot, steerSign = 1, steerY = false, demo = false }) { /* steerY(b9 옆 카메라): 선수가 화면 오른쪽으로 달리므로 위아래 끌기로 오르내림(아래로 끌면 해변 쪽으로 내려감) */ /* demo: 시작 화면 뒤에서 자동으로 타는 구경 모드(기록 안 남김) */ /* steerSign: 화면 오른쪽으로 끌 때 해변 쪽(+1)인지 마루 쪽(-1)인지 — 카메라 방향에 따라 */
  const T = TUNE;
  let bestT = 0; try { bestT = +localStorage.getItem('surf.bestT') || 0; } catch (_) { }
  const S = {
    mode: 'wait',   /* wait 파도 기다림 · ride 타는 중 · fall 넘어짐(게임 오버) · over 파도를 놓침(게임 오버) */
    idx: -1, u: 0, v: 0, th: 0, dth: 0, s: 0, steer: 0, x: 0, z: 0, y: 0, vy: 0, air: false,
    pumpT: 9, topT: 0, endT: 0, why: '', pocket: 0, slope: 0, rideT: 0, rides: 0, best: 0, jumps: 0, pumps: 0,
    bestT, newBest: false, peel: RIDE.peel, demo,
    gauge: 0.5, gEmpty: 9, gGain: 9, gDir: 0, gExt: 0, gFrom: 0, /* b15 가속 게이지 · gEmpty 모자라서 못 쓴 뒤 초 · gGain 크게 찬 뒤 초 */
    lt: 0, touchT: null, start: '', startT: 9, pop: 0, /* b15 출발: lt 파도 나이 · touchT 터치한 파도 나이 · start good/bad · startT 출발 뒤 초 · pop 0 엎드림 → 1 섬 */
  };
  let again = false, started = false, pumpLog = [];
  const isOver = () => S.mode === 'fall' || S.mode === 'over';
  const w = {};

  /* ===== 입력: 누른 자리에서 좌우로 끈 거리 = 방향, 짧게 두 번 = 펌핑, 빠르게 위로 = 점프 ===== */
  let ptr = null, lastTap = -9, keyL = 0, keyR = 0;
  const now = () => performance.now() / 1000;
  const doPump = () => {
    if (S.mode !== 'ride' || S.air || (S.start === 'bad' && S.startT < T.stumble)) return;
    if (S.gauge < T.gCost - 1e-6) { S.gEmpty = 0; return; } /* 게이지가 모자라면 가속 안 됨(게이지가 깜빡임) */
    S.gauge -= T.gCost;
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
  const gainAmp = a => { if (a >= T.gAmp) { S.gauge = Math.min(1, S.gauge + Math.min(0.3, a * T.gFill)); S.gGain = 0; } };
  /* b15 일어서기 터치: 링이 돌기 시작한 뒤 한 번만. 초록 구간이면 좋은 출발 */
  const takeoff = () => {
    if (S.mode !== 'wait' || S.touchT !== null || S.lt < T.take - T.ringT) return false;
    S.touchT = S.lt; S.start = Math.abs(S.lt - T.take) <= T.goodW ? 'good' : 'bad';
    return true;
  };
  const tap = () => {
    if (isOver() || S.demo) return; /* 다시 하기는 게임 오버 판 단추로 */
    const tn = now();
    if (tn - lastTap < 0.32) { doPump(); lastTap = -9; } else lastTap = tn;
  };
  const W = () => stage.clientWidth || 360;
  stage.addEventListener('pointerdown', e => {
    if (S.demo) return;
    if (S.mode === 'wait') { takeoff(); return; } /* 출발은 누르는 순간으로 판정(뗄 때 말고) */
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), swiped: false, moved: 0 };
    try { stage.setPointerCapture(e.pointerId); } catch (_) { }
  });
  stage.addEventListener('pointermove', e => {
    if (!ptr || e.pointerId !== ptr.id || S.demo) return;
    const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
    ptr.moved = Math.max(ptr.moved, Math.hypot(dx, dy));
    /* 점프 = 빠르게 위로 휙(천천히 위로 끌면 오르기) */
    if (!ptr.swiped && dy < -(steerY ? 70 : 45) && -dy > Math.abs(dx) * 1.4 && now() - ptr.t < (steerY ? 0.2 : 0.3)) { ptr.swiped = true; doJump(); }
    if (!ptr.swiped) S.steer = steerY ? clamp(dy / (W() * 0.2), -1, 1) : steerSign * clamp(dx / (W() * 0.16), -1, 1);
  });
  const up = e => {
    if (!ptr || e.pointerId !== ptr.id) return;
    if (!ptr.swiped && ptr.moved < 14 && now() - ptr.t < 0.25) tap();
    ptr = null; S.steer = 0;
  };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  /* PC: ←→ 방향(옆 카메라는 ↑↓) · 스페이스 펌핑 · ↑(옆 카메라는 X·엔터) 점프 */
  const kMinus = steerY ? 'ArrowUp' : 'ArrowLeft', kPlus = steerY ? 'ArrowDown' : 'ArrowRight';
  const onKey = (e, d) => {
    if (e.code === kMinus) keyL = d; else if (e.code === kPlus) keyR = d;
    else if (S.demo) return;
    else if (d && e.code === 'Space') { e.preventDefault(); if (S.mode === 'ride') doPump(); else if (S.mode === 'wait') takeoff(); else tap(); }
    else if (d && (steerY ? e.code === 'KeyX' || e.code === 'Enter' : e.code === 'ArrowUp')) doJump();
    else if (d && e.code === 'Enter') return;
    else return;
    if (!ptr) S.steer = (steerY ? 1 : steerSign) * (keyR - keyL);
  };
  const kd = e => { if (!e.repeat) onKey(e, 1); }, ku = e => onKey(e, 0);
  addEventListener('keydown', kd); addEventListener('keyup', ku);

  /* 시험용 자동 조종(?bot): 앞면 가운데를 지키고 느리면 펌핑 */
  let botT = 0;
  function botDrive(dt) {
    botT += dt;
    if (S.mode !== 'ride') { if (S.endT > RUN_FADE + 0.5) again = true; return; }
    const goUp = bot === 'jump' && S.rideT > 4 && S.jumps === 0; /* 점프 시험: 마루 쪽으로 올라가 뜀 */
    /* 구경 모드(b13): 마루 바로 아래(0.32)와 앞면 아래(0.95) 사이를 크게 오르내리며 카빙 — 주기 3.4~4.6초로 조금씩 흔들어 기계적이지 않게 */
    const wave = S.demo ? 0.635 + 0.315 * Math.sin(S.rideT * 1.6 + 0.6 * Math.sin(S.rideT * 0.37)) : 0;
    S.steer = clamp(((goUp ? 0.2 : (S.demo ? wave : 0.5)) * RIDE.wf - S.v) * (goUp ? 3 : (S.demo ? 2.2 : 0.9)), -1, 1);
    if (S.s < 8.5 && botT > 0.6) { botT = 0; doPump(); }
    if (goUp && S.v < RIDE.wf * 0.4) doJump();
  }

  /* 게임 오버: 기록 저장, 파도는 잦아들기 시작 */
  function end(mode, why, t) {
    S.mode = mode; S.why = why; S.endT = 0; S.air = false; S.steer = 0;
    S.newBest = !S.demo && S.rideT > S.bestT + 0.05;
    if (S.newBest) { S.bestT = S.rideT; try { localStorage.setItem('surf.bestT', S.rideT.toFixed(2)); } catch (_) { } }
    endRun(t);
  }
  const fall = (why, t) => end('fall', why, t);

  return {
    S,
    /* 새 판: 지금 선수 자리 뒤쪽에서 새 파도(다음 step 에서). dm = 구경 모드로 */
    restart(dm = false) { S.demo = dm; S.rides = 0; S.best = 0; S.jumps = 0; S.pumps = 0; ptr = null; S.steer = 0; again = true; },
    get canRestart() { return (S.mode === 'fall' || S.mode === 'over') && S.endT > RUN_FADE; },
    /* 한 프레임. 다시 시작하면 선수가 떠 있는 자리 뒤쪽에서 새 파도가 오게 한다(순간이동 없음) */
    step(dt, t) {
      if (!started) { started = true; startRun(t); }
      if (again) { again = false; startRun(t, S.x - peelDist(T.take) - 5, S.z - RIDE.speed * T.take - RIDE.wf * 0.45); }
      const r = rideState(t);
      S.peel = r.peel;
      if (r.idx !== S.idx) { S.idx = r.idx; S.mode = 'wait'; S.air = false; S.th = 0; S.s = 0; S.rideT = 0; S.endT = 0; S.topT = 0; S.touchT = null; S.start = ''; S.startT = 9; S.pop = 0; S.lt = 0; }
      if (bot || S.demo) botDrive(dt);
      S.pumpT += dt; S.startT += dt; S.gEmpty += dt; S.gGain += dt;
      if (S.touchT !== null) S.pop = Math.min(1, S.pop + dt / T.popDur);

      if (S.mode === 'wait') {
        S.lt = r.active ? r.lt : 0;
        if ((bot || S.demo) && S.touchT === null && S.lt >= T.take - 0.03) takeoff(); /* 자동: 늘 딱 맞춰 */
        if (S.touchT === null && S.lt >= T.take + T.lateMax) { S.touchT = S.lt; S.start = 'bad'; } /* 안 누르면 늦게 일어남 */
        /* 파도가 take 초에 올 자리에 떠서 기다린다 → 그 시각이 되면 그 자리에서 바로 올라탐 */
        /* take 뒤(늦게 일어나는 중)에는 파도에 실려 해변 쪽으로 같이 밀려 간다(안 그러면 파도가 지나가 버림) */
        const zt = RUN.z0 + RIDE.speed * Math.max(T.take, S.lt);
        S.x = RUN.x0 + peelDist(T.take) + 5; S.z = zOf(zt, RIDE.wf * 0.45, r.A);
        S.u = S.x - r.xb; S.v = zt + RIDE.wf * 0.45 - r.zc; /* 바탕 자리 v(밀림 빼고) — 올라탈 때 자리가 튀지 않게 */
        waterAt(S.x, S.z, t, r, w); S.wy = w.y;
        if (r.active && r.lt >= T.take && S.touchT !== null) {
          S.gauge = S.start === 'good' ? T.gGood : T.gBad; S.gDir = 0; S.gExt = S.gFrom = S.v;
          S.mode = 'ride'; S.s = S.start === 'good' ? T.goodS : T.badS; S.th = 0.15; S.rideT = 0; S.rides++; S.newBest = false; S.why = ''; S.startT = 0;
        }
        return t;
      }
      if (S.mode !== 'ride') {
        /* 게임 오버: 물 위 그 자리(거품에 해변 쪽으로 조금 밀림) */
        S.endT += dt;
        if (S.mode === 'fall') S.z += 3.5 * Math.exp(-S.endT * 1.5) * dt;
        waterAt(S.x, S.z, t, r, w); S.wy = w.y;
        return t;
      }

      S.rideT += dt;
      const stum = S.start === 'bad' && S.startT < T.stumble;
      const tgt = S.steer * T.turnMax * (stum ? 0.25 : 1);
      const d = clamp(tgt - S.th, -T.turnRate * dt, T.turnRate * dt);
      S.th += d; S.dth = dt > 0 ? d / dt : 0;
      const sl = faceSlope(S.v, r.A), sn = Math.sin(S.th), cs = Math.cos(S.th);
      S.slope = sl; S.pocket = pocketOf(S.u);

      if (!S.air) {
        /* 마루 구간: 머문 시간 topT(최대 2초)만큼 속도가 빠지고 앞면 아래로 밀려남 — 나가면 빠르게 풀림 */
        const top = S.v < RIDE.wf * T.topV && S.v > T.overV * 0.5;
        S.topT = top ? Math.min(2, S.topT + dt) : Math.max(0, S.topT - dt * 2);
        let acc = T.drive * Math.max(0, sl) * S.pocket - T.drag * S.s - T.topDrag * S.topT * S.s;
        const g = G * sl * sn;
        acc += g > 0 ? g : g * T.up;
        S.s = clamp(S.s + acc * dt, 0, T.sMax);
        S.u += (S.s * cs - r.peel) * dt;
        S.v += (S.s * sn * T.cross + T.slide * Math.max(0, sl) + T.topPush * S.topT * (S.topT > 0.25 ? 1 : 0)) * dt;
        /* 게이지: 앞면을 크게 오르내린 폭만큼 — 오름↔내림이 바뀔 때(0.35m 이상 되돌아올 때) 그 한 번의 폭을 잰다.
           폭이 gAmp(0.6m)보다 작으면(가운데서 버티는 잔조정) 안 참 */
        if (S.gDir >= 0) { if (S.v > S.gExt) S.gExt = S.v; else if (S.gExt - S.v > 0.35) { gainAmp(S.gExt - S.gFrom); S.gFrom = S.gExt; S.gExt = S.v; S.gDir = -1; } }
        else { if (S.v < S.gExt) S.gExt = S.v; else if (S.v - S.gExt > 0.35) { gainAmp(S.gFrom - S.gExt); S.gFrom = S.gExt; S.gExt = S.v; S.gDir = 1; } }
      } else {
        S.vy -= G * dt; S.y += S.vy * dt;
        S.u += (S.s * cs - r.peel) * dt;
        S.v += (S.s * sn * T.cross * 0.4 + T.lipPush) * dt;
      }
      S.x = r.xb + S.u; S.z = zOf(r.zc, S.v, r.A);
      waterAt(S.x, S.z, t, r, w); S.wy = w.y;
      if (S.air && S.vy < 0 && S.y <= w.y) {
        S.air = false;
        if (Math.abs(S.th) > 0.8) { fall('착지 실패', t); return t; }
        S.s *= 0.92;
      }
      S.best = Math.max(S.best, S.s);

      if (S.u < T.catchU) fall('거품에 먹혔어요', t);
      else if (!S.air && S.v < T.overV) end('over', '파도를 놓쳤어요', t);
      return t;
    },
    dispose() {
      removeEventListener('keydown', kd); removeEventListener('keyup', ku);
    },
  };
}
