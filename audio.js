/* audio.js — 바다·물살 소리를 Web Audio 로 직접 만든다(소리 파일 없음).
   ① 바다: 갈색 잡음을 낮게 거른 「쏴아」가 6~9초 주기로 밀려왔다 빠짐 + 잔물결 「사르르」(높은 대역, 작게)
   ② 부서지는 파도: 아주 낮은 우르릉 — 큰 파도 크기와 부서지는 곳까지 거리로 크기
   ③ 물살 가르기: 띠 거름 잡음 — 속도만큼 크고 높아지고, 카빙(옆 가속도)이면 「촤아」가 더해짐. 공중·넘어짐이면 끊김
   ④ 한 번 소리: 펌핑(짧은 물 차는 소리), 착지·넘어짐(첨벙), 가끔 갈매기
   b14: 페이지를 열자마자 켜 본다(브라우저가 허락하면 바로 소리). 막히면 화면 어디든 첫 손길(누름·뗌·클릭·키)에서 바로 켠다.
   아이폰은 무음 스위치가 켜져 있어도 들리게 audioSession 을 playback 으로. 화면을 떠나면 멈춘다. */
export function createAudio({ on: on0 = true } = {}) {
  let ac = null, master = null, on = on0, ready = false;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) { }
  const N = {};

  function noiseBuf(ctx, sec, brown) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; }
    /* 이음매가 튀지 않게 앞뒤를 겹쳐 섞음 */
    const f = Math.floor(ctx.sampleRate * 0.05); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
    return b;
  }
  function loop(buf, rate = 1) { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(); return s; }
  function filt(type, f, q = 0.7) { const x = ac.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; return x; }
  function gain(v = 0) { const g = ac.createGain(); g.gain.value = v; return g; }

  function init() {
    if (ac) return;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    ac = new C();
    master = gain(on ? 0.9 : 0); master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(master);
    N.out = comp;
    N.brown = noiseBuf(ac, 4, true); N.white = noiseBuf(ac, 2, false);
    /* ① 바다 */
    N.seaG = gain(0); loop(N.brown, 1).connect(N.seaLp = filt('lowpass', 520)); N.seaLp.connect(N.seaG); N.seaG.connect(comp);
    N.hissG = gain(0); loop(N.white, 0.9).connect(N.hissHp = filt('highpass', 2600)); N.hissHp.connect(N.hissG); N.hissG.connect(comp);
    /* ② 부서지는 파도 */
    N.rumG = gain(0); loop(N.brown, 0.6).connect(N.rumLp = filt('lowpass', 260)); N.rumLp.connect(N.rumG); N.rumG.connect(comp);
    /* ③ 물살 가르기 */
    N.carveG = gain(0); loop(N.white, 1).connect(N.carveBp = filt('bandpass', 1400, 0.9)); N.carveBp.connect(N.carveG); N.carveG.connect(comp);
    N.sprayG = gain(0); loop(N.white, 1.1).connect(N.sprayBp = filt('bandpass', 3200, 0.6)); N.sprayBp.connect(N.sprayG); N.sprayG.connect(comp);
    ready = true;
  }
  /* 첫 터치·키에서 켜고(iOS는 그 자리에서 resume 해야 함) */
  const EVS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];
  const kick = () => { init(); if (ac && ac.state !== 'running' && !document.hidden) ac.resume().catch(() => { }); if (ac && ac.state === 'running') unhook(); };
  const unhook = () => { for (const e of EVS) removeEventListener(e, kick, true); };
  for (const e of EVS) addEventListener(e, kick, true);
  try { kick(); } catch (_) { } /* 허락된 환경(자주 들른 사이트·앱으로 설치 등)이면 터치 없이 바로 소리 */
  if (ac) ac.onstatechange = () => { if (ac.state === 'running') unhook(); };
  const vis = () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (on) ac.resume(); };
  document.addEventListener('visibilitychange', vis);

  const set = (p, v, tc = 0.08) => p.setTargetAtTime(v, ac.currentTime, tc);
  /* 한 번 소리: 잡음 터짐(첨벙·펌핑) */
  function burst(vol, f0, f1, dur, q = 0.8) {
    if (!ready || !on) return;
    const s = ac.createBufferSource(); s.buffer = N.white; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const bp = filt('bandpass', f0, q), g = gain(0), t = ac.currentTime;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(bp); bp.connect(g); g.connect(N.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  /* 갈매기: 「끼-오」 — 톱니파를 높이 미끄러뜨리고 띠 거름으로 목소리처럼 */
  function gull() {
    if (!ready || !on) return;
    const t = ac.currentTime, o = ac.createOscillator(), bp = filt('bandpass', 2200, 3), g = gain(0);
    o.type = 'sawtooth'; const f = 1100 + Math.random() * 300;
    o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.35, t + 0.08); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.42);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    o.connect(bp); bp.connect(g); g.connect(N.out); o.start(t); o.stop(t + 0.5);
  }
  let gullT = 6, lastMode = '', lastAir = false, lastPump = 9;

  return {
    get on() { return on; },
    toggle() { return this.setOn(!on); },
    setOn(v) { on = !!v; kick(); if (master) set(master.gain, on ? 0.9 : 0, 0.05); return on; },
    /* 매 프레임: S = 놀이 상태, r = 파도 상태, latA = 옆 가속도, RIDE = 파도 상수 */
    update(dt, t, S, r, latA, RIDE) {
      if (!ready) return;
      /* ① 바다: 밀려왔다 빠지는 숨(주기 둘을 섞어 덜 기계적으로) */
      const swell = 0.5 + 0.3 * Math.sin(t * 0.8) + 0.2 * Math.sin(t * 0.47 + 1.7);
      set(N.seaG.gain, 0.12 + 0.16 * swell, 0.3); set(N.seaLp.frequency, 380 + 420 * swell, 0.3);
      set(N.hissG.gain, 0.012 + 0.02 * swell, 0.3);
      /* ② 우르릉: 큰 파도가 클수록, 부서지는 곳이 가까울수록 */
      const near = Math.max(0, 1 - Math.max(0, S.u) / 25), big = r.A / RIDE.H;
      set(N.rumG.gain, (0.05 + 0.4 * near) * big, 0.2); set(N.rumLp.frequency, 160 + 220 * near * big, 0.2);
      /* ③ 물살: 타는 중·물 위일 때만. 속도 → 크기·높이, 카빙 → 촤아 */
      const riding = S.mode === 'ride' && !S.air, sp = Math.min(1, S.s / 12), ka = Math.min(1, Math.abs(latA) / 9);
      set(N.carveG.gain, riding ? 0.06 + 0.22 * sp : 0, riding ? 0.08 : 0.04);
      set(N.carveBp.frequency, 900 + 1600 * sp + 600 * ka, 0.1);
      set(N.sprayG.gain, riding ? 0.32 * ka * ka : 0, 0.06);
      /* ④ 한 번 소리 */
      if (S.pumpT < lastPump && S.mode === 'ride') burst(0.35, 900, 300, 0.22, 1.2);
      lastPump = S.pumpT;
      if (lastAir && !S.air && S.mode === 'ride') burst(0.7, 1800, 250, 0.5);
      if (S.mode === 'fall' && lastMode !== 'fall') { burst(0.9, 1500, 120, 1.1, 0.5); burst(0.5, 400, 80, 1.4, 0.5); }
      lastAir = S.air; lastMode = S.mode;
      gullT -= dt; if (gullT < 0) { gullT = 7 + Math.random() * 14; gull(); if (Math.random() < 0.5) setTimeout(gull, 280); }
    },
    dispose() {
      unhook();
      document.removeEventListener('visibilitychange', vis);
      if (ac) ac.close();
    },
  };
}
