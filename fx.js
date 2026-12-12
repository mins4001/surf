/* fx.js — 보드 물살: ① 물보라 입자(꼬리에서 뒤로, 노즈·레일에서 옆으로, 카빙 때 바깥 레일로 부채꼴, 고운 물안개, 착지·넘어짐·펌핑 땐 한꺼번에)
   ③ 물 위에 뜬 거품 덩이(b7) — 꼬리·양 레일·노즈 둘레에 생겨 물결 높이를 따라 떠다니며 퍼지고, 가운데부터 구멍이 나며 터져 사라짐
   ② 물 위에 남는 하얀 V자 자국(웨이크) — 지나간 자리(월드 좌표)를 띠로 이어 물 높이에 붙이고 시간이 지나면 넓어지며 사라짐.
   입자 수·띠 점 수는 처음부터 상한(모바일 더 적게), 나갈 때 dispose. */
import * as THREE from 'three';
import { TINT } from './daytime.js?v=15';
import { waterAt } from './ocean.js?v=15';

export function createWake(scene, { mobile }) {
  /* ===== ① 물보라 ===== */
  const N = mobile ? 380 : 640;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), life = new Float32Array(N), age = new Float32Array(N).fill(1e9), size = new Float32Array(N), floor = new Float32Array(N);
  const ratio = new Float32Array(N).fill(1);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aR', new THREE.BufferAttribute(ratio, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aS', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage)); /* 내보낼 때마다 바뀜 — b6 은 needsUpdate 가 빠져 크기 0 으로 안 보이던 입자가 많았음 */
  const pm = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uTint: TINT },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aR; attribute float aS; uniform float uScale; varying float vR;
      void main(){ vR = aR; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aR >= 1.0 ? 0.0 : aS * (1.0 + aR * 1.3) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    /* 카툰 물방울: 흰 속 + 하늘색 테두리, 끝은 딱 끊고 늙을수록 옅어짐 */
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      varying float vR;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
        vec3 c = mix(vec3(1.0), vec3(0.72, 0.9, 1.0), smoothstep(0.45, 0.8, d) * 0.8 + vR * 0.3);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.85, 1.0, d)) * pow(1.0 - vR, 1.3) * 0.95);
        gl_FragColor.rgb *= uTint; /* b12 시간대 빛 */
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(pg, pm);
  points.frustumCulled = false; points.renderOrder = 3;
  scene.add(points);
  let head = 0;
  function emit(x, y, z, vx, vy, vz, lf, sz) {
    const i = head; head = (head + 1) % N;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    life[i] = lf; age[i] = 0; size[i] = sz; floor[i] = y - 0.15;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ===== ③ 물 위 거품 덩이 ===== */
  const FN = mobile ? 300 : 460; /* b15 가속 거품 몫만큼 늘림 */
  const fpos = new Float32Array(FN * 3), fvel = new Float32Array(FN * 2), flife = new Float32Array(FN), fage = new Float32Array(FN).fill(1e9);
  const fsize = new Float32Array(FN), fr = new Float32Array(FN).fill(1), fseed = new Float32Array(FN).map(() => Math.random());
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(fpos, 3).setUsage(THREE.DynamicDrawUsage));
  fg.setAttribute('aR', new THREE.BufferAttribute(fr, 1).setUsage(THREE.DynamicDrawUsage));
  fg.setAttribute('aS', new THREE.BufferAttribute(fsize, 1).setUsage(THREE.DynamicDrawUsage));
  fg.setAttribute('aD', new THREE.BufferAttribute(fseed, 1));
  const fm = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uFlat: { value: 0.4 }, uTint: TINT },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aR; attribute float aS; attribute float aD; uniform float uScale; varying float vR; varying float vD;
      void main(){ vR = aR; vD = aD; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aR >= 1.0 ? 0.0 : aS * (0.7 + aR * 0.9) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    /* 물에 누운 납작한 덩이(카메라 높이만큼 세로로 눌러 그림). 가장자리는 울퉁불퉁, 하늘색 테두리, 늙을수록 가운데부터 구멍 */
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      uniform float uFlat; varying float vR; varying float vD;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; q.y /= uFlat; float d = length(q); if (d > 1.0) discard;
        float an = atan(q.y, q.x);
        float edge = 0.8 + 0.12 * sin(an * 5.0 + vD * 20.0) + 0.07 * sin(an * 9.0 + vD * 7.0);
        float hole = vR * 0.9 * (0.8 + 0.2 * sin(an * 4.0 + vD * 13.0));
        if (d > edge || d < hole) discard;
        float rim = smoothstep(edge - 0.2, edge - 0.06, d) + (1.0 - smoothstep(hole, hole + 0.1, d)) * step(0.01, vR);
        vec3 c = mix(vec3(1.0), vec3(0.68, 0.88, 1.0), min(1.0, rim) * 0.85);
        gl_FragColor = vec4(c, (1.0 - vR * vR) * 0.95);
        gl_FragColor.rgb *= uTint; /* b12 시간대 빛 */
        #include <colorspace_fragment>
      }`,
  });
  const foamPts = new THREE.Points(fg, fm);
  foamPts.frustumCulled = false; foamPts.renderOrder = 2.5;
  scene.add(foamPts);
  let fhead = 0;
  function foam(x, z, vx, vz, lf, sz) {
    const i = fhead; fhead = (fhead + 1) % FN;
    fpos[i * 3] = x; fpos[i * 3 + 2] = z; fvel[i * 2] = vx; fvel[i * 2 + 1] = vz; flife[i] = lf; fage[i] = 0; fsize[i] = sz;
  }
  const wf = {};

  /* ===== ② 웨이크 띠 ===== */
  const M = mobile ? 40 : 56, MAXAGE = 2.6;
  const tx = new Float32Array(M), tz = new Float32Array(M), tage = new Float32Array(M).fill(1e9), tw = new Float32Array(M);
  const wpos = new Float32Array(M * 2 * 3), wa = new Float32Array(M * 2 * 2);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.BufferAttribute(wpos, 3).setUsage(THREE.DynamicDrawUsage));
  wg.setAttribute('aW', new THREE.BufferAttribute(wa, 2).setUsage(THREE.DynamicDrawUsage)); /* (가로 -1~1, 나이 0~1) */
  const idx = [];
  for (let i = 0; i < M - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; idx.push(a, c, b, b, c, d); }
  wg.setIndex(idx);
  const wm = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uTint: TINT },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */`
      attribute vec2 aW; varying vec2 vW; varying vec3 vP;
      void main(){ vW = aW; vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    /* 두 가장자리가 밝은 V자 물살 + 가운데 성긴 거품, 거품 무늬로 끊어 보이게 */
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      uniform float uTime; varying vec2 vW; varying vec3 vP;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      /* 거품 레이스: 칸(보로노이) 경계만 남겨 그물처럼 — 늙을수록 그물이 가늘어지며 끊김 */
      vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
      float cell(vec2 p){ vec2 i = floor(p), f = fract(p); float m1 = 9.0, m2 = 9.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y)), r = g + h2(i + g) - f; float d = dot(r, r);
          if (d < m1) { m2 = m1; m1 = d; } else if (d < m2) m2 = d; }
        return sqrt(m2) - sqrt(m1); }
      void main(){ if (vW.y >= 1.0) discard;
        float ac = abs(vW.x), edge = smoothstep(0.55, 0.92, ac) * (1.0 - smoothstep(0.96, 1.0, ac));
        float n = vn(vP.xz * 2.3 + uTime * 0.4) * 0.65 + vn(vP.xz * 6.0) * 0.35;
        float core = (1.0 - smoothstep(0.0, 0.5, ac)) * 0.55 * (1.0 - vW.y);
        float a = max(edge, core) * step(0.38 + vW.y * 0.35, n) * (1.0 - vW.y) * smoothstep(0.0, 0.06, vW.y + 0.02);
        float lace = 1.0 - step(0.06 + 0.22 * (1.0 - vW.y) * n, cell(vP.xz * 3.2));
        a = max(a, lace * (1.0 - smoothstep(0.1, 1.0, ac)) * (1.0 - vW.y) * 0.85 * smoothstep(0.0, 0.06, vW.y + 0.02));
        if (a < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(1.0), vec3(0.8, 0.94, 1.0), vW.y), a * 0.9);
        gl_FragColor.rgb *= uTint; /* b12 시간대 빛 */
        #include <colorspace_fragment>
      }`,
  });
  const wake = new THREE.Mesh(wg, wm);
  wake.frustumCulled = false; wake.renderOrder = 2;
  scene.add(wake);
  let accS = 0, lastS = -1;
  let thead = 0, tcount = 0, lastX = 1e9, lastZ = 1e9, lastAir = false, lastMode = '';
  const w = {};

  return {
    /* 매 프레임: S = 놀이 상태, board = 보드(위치·방향), latA = 옆 가속도, pxH = 그리는 화면 높이 px */
    update(dt, t, r, S, board, latA, camera, pxH) {
      const riding = S.mode === 'ride' && !S.air;
      /* 앞뒤 가속도(속도 변화, 부드럽게) — 가속 거품에 씀 */
      accS += ((riding && dt > 0 && lastS >= 0 ? (S.s - lastS) / dt : 0) - accS) * Math.min(1, dt * 4); lastS = riding ? S.s : -1;
      const hx = Math.cos(S.th), hz = Math.sin(S.th), sx = -hz, sz = hx; /* 노즈 · 가슴 쪽 */
      const bx = board.position.x, by = board.position.y, bz = board.position.z;
      /* 물보라 내기 — 빈도는 프레임 간격에 비례(fps 가 달라도 양이 같게) */
      const many = (n, f) => { const c = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); for (let k = 0; k < c; k++) f(); }; /* 소수 몫은 확률로 */
      const q = mobile ? 0.65 : 1;
      if (riding) {
        const sp = S.s;
        /* 꼬리: 뒤로 튀는 물보라 + 고운 물안개 */
        many(sp * dt * 8 * q, () => { const side = rnd(-0.22, 0.22);
          emit(bx - hx * 0.9 + sx * side, by - 0.02, bz - hz * 0.9 + sz * side,
            -hx * sp * rnd(0.05, 0.25) + sx * side * 3, rnd(0.6, 1.6) + sp * 0.08, -hz * sp * rnd(0.05, 0.25) + sz * side * 3, rnd(0.35, 0.7), rnd(0.06, 0.14)); });
        many(sp * dt * 10 * q, () => { const side = rnd(-0.3, 0.3);
          emit(bx - hx * 0.95 + sx * side, by + 0.02, bz - hz * 0.95 + sz * side,
            -hx * sp * rnd(0.1, 0.35) + sx * side * 4, rnd(0.8, 2.2), -hz * sp * rnd(0.1, 0.35) + sz * side * 4, rnd(0.25, 0.45), rnd(0.025, 0.05)); });
        /* 노즈·레일: 빠를수록 앞쪽 양옆으로 갈라지는 낮은 물보라 */
        if (sp > 5) many((sp - 5) * dt * 7 * q, () => { const o = Math.random() < 0.5 ? -1 : 1, al = rnd(0.2, 0.75);
          emit(bx + hx * al + sx * o * 0.22, by - 0.03, bz + hz * al + sz * o * 0.22,
            sx * o * rnd(0.8, 2) + hx * sp * 0.15, rnd(0.5, 1.3), sz * o * rnd(0.8, 2) + hz * sp * 0.15, rnd(0.25, 0.45), rnd(0.03, 0.07)); });
        /* 카빙: 도는 바깥쪽 레일에서 부채꼴로 크게(큰 덩이 + 작은 물방울 섞어서) */
        const out = latA > 0 ? -1 : 1, ka = Math.min(1, Math.abs(latA) / 10);
        many(ka * dt * 120 * q, () => { const along = rnd(-0.75, 0.15), sw = rnd(2, 4.5) * ka + 1, big = Math.random() < 0.3;
          emit(bx + hx * along + sx * out * 0.3, by, bz + hz * along + sz * out * 0.3,
            sx * out * sw - hx * rnd(0.5, 2), rnd(1.8, 3.8) * (0.5 + ka), sz * out * sw - hz * rnd(0.5, 2), rnd(0.45, 0.9), big ? rnd(0.14, 0.26) : rnd(0.04, 0.1)); });

        /* 물 위 거품: 꼬리 뒤 소용돌이, 양 레일을 따라 바깥으로 밀려남, 카빙 바깥 레일에 진하게, 노즈 앞 작은 거품 */
        many(sp * dt * 6 * q, () => { const side = rnd(-0.3, 0.3);
          foam(bx - hx * rnd(0.8, 1.1) + sx * side, bz - hz * rnd(0.8, 1.1) + sz * side, -hx * rnd(0.2, 0.8) + sx * side * 1.5, -hz * rnd(0.2, 0.8) + sz * side * 1.5, rnd(1.2, 2.4), rnd(0.12, 0.28)); });
        many(sp * dt * 5 * q, () => { const o = Math.random() < 0.5 ? -1 : 1, al = rnd(-0.85, 0.6);
          foam(bx + hx * al + sx * o * 0.3, bz + hz * al + sz * o * 0.3, sx * o * rnd(0.3, 0.9), sz * o * rnd(0.3, 0.9), rnd(0.9, 1.8), rnd(0.08, 0.18)); });
        many(ka * dt * 45 * q, () => { const al = rnd(-0.8, 0.3);
          foam(bx + hx * al + sx * out * 0.35, bz + hz * al + sz * out * 0.35, sx * out * rnd(0.6, 1.6), sz * out * rnd(0.6, 1.6), rnd(1.2, 2.2), rnd(0.15, 0.32)); });
        if (sp > 4) many(dt * 9 * q, () => foam(bx + hx * 1.0 + sx * rnd(-0.15, 0.15), bz + hz * 1.0 + sz * rnd(-0.15, 0.15), sx * rnd(-0.5, 0.5), sz * rnd(-0.5, 0.5), rnd(0.6, 1.1), rnd(0.06, 0.12)));
        /* b15 가속 거품: 속도가 붙는 만큼(펌핑·내리막) 보드 밑에서 흰 거품이 뭉텅뭉텅 밀려 나와 보드 둘레로 퍼진다.
           보드 바로 밑·양 레일·꼬리 쪽에 큰 덩이를 깔고 천천히 바깥·뒤로 밀어 냄(덩이는 나이 들수록 커지다 가운데부터 터짐) */
        const accN = Math.max(0, Math.min(1, (accS - 0.6) / 5)) + (S.pumpT < 0.25 ? 0.7 : 0);
        if (accN > 0.02) many(accN * dt * 70 * q, () => { const al = rnd(-1.05, 0.55), o = rnd(-1, 1), side = o * rnd(0.05, 0.42);
          foam(bx + hx * al + sx * side, bz + hz * al + sz * side,
            sx * Math.sign(o) * rnd(0.3, 1.3) - hx * rnd(0.3, 1.4) * (0.5 + accN), sz * Math.sign(o) * rnd(0.3, 1.3) - hz * rnd(0.3, 1.4) * (0.5 + accN),
            rnd(0.7, 1.5), rnd(0.22, 0.42) * (0.75 + 0.5 * Math.min(1, accN))); });
        if (accN > 0.2) many(accN * dt * 30 * q, () => { const side = rnd(-0.3, 0.3);
          emit(bx - hx * rnd(0.3, 1) + sx * side, by - 0.04, bz - hz * rnd(0.3, 1) + sz * side, sx * side * 3 - hx * rnd(0.5, 1.5), rnd(0.3, 0.9), sz * side * 3 - hz * rnd(0.5, 1.5), rnd(0.25, 0.45), rnd(0.08, 0.16)); });
        /* 펌핑: 보드가 물을 누르며 짧게 터짐 */
        if (S.pumpT < dt * 1.5) for (let k = 0; k < 14; k++) { const a = rnd(0, 6.283); emit(bx + Math.cos(a) * 0.4, by, bz + Math.sin(a) * 0.4, Math.cos(a) * rnd(0.8, 2), rnd(1, 2.2), Math.sin(a) * rnd(0.8, 2), rnd(0.3, 0.55), rnd(0.05, 0.12)); foam(bx + Math.cos(a) * 0.5, bz + Math.sin(a) * 0.5, Math.cos(a) * 0.7, Math.sin(a) * 0.7, rnd(0.8, 1.4), rnd(0.1, 0.2)); }
      }
      /* 착지·넘어짐: 한꺼번에(물보라 + 둘레로 퍼지는 거품 고리) */
      if (lastAir && !S.air && S.mode === 'ride') for (let k = 0; k < 40; k++) { const a = rnd(0, 6.283), v = rnd(1, 3.5); emit(bx, by, bz, Math.cos(a) * v, rnd(1.5, 3.5), Math.sin(a) * v, rnd(0.4, 0.8), rnd(0.05, 0.2)); foam(bx + Math.cos(a) * 0.5, bz + Math.sin(a) * 0.5, Math.cos(a) * v * 0.5, Math.sin(a) * v * 0.5, rnd(1, 2), rnd(0.12, 0.28)); }
      if (S.mode === 'fall' && lastMode !== 'fall') for (let k = 0; k < 80; k++) { const a = rnd(0, 6.283), v = rnd(1, 4.5); emit(bx + rnd(-0.5, 0.5), by, bz + rnd(-0.5, 0.5), Math.cos(a) * v, rnd(2, 5.5), Math.sin(a) * v, rnd(0.6, 1.1), rnd(0.06, 0.32)); if (k % 2) foam(bx + Math.cos(a) * rnd(0.3, 1), bz + Math.sin(a) * rnd(0.3, 1), Math.cos(a) * v * 0.4, Math.sin(a) * v * 0.4, rnd(1.5, 2.8), rnd(0.18, 0.38)); }
      lastAir = S.air; lastMode = S.mode;

      /* 물보라 움직이기: 중력·공기 저항, 처음 높이 아래로 떨어지면 끝 */
      const drag = Math.exp(-dt * 1.4);
      for (let i = 0; i < N; i++) {
        if (age[i] >= life[i]) { ratio[i] = 1; continue; }
        age[i] += dt; vel[i * 3 + 1] -= 9.8 * dt;
        vel[i * 3] *= drag; vel[i * 3 + 2] *= drag;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < floor[i] && vel[i * 3 + 1] < 0) age[i] = life[i];
        ratio[i] = Math.min(1, age[i] / life[i]);
      }
      pg.attributes.position.needsUpdate = true; pg.attributes.aR.needsUpdate = true; pg.attributes.aS.needsUpdate = true;
      if (camera) pm.uniforms.uScale.value = fm.uniforms.uScale.value = pxH * 0.5 / Math.tan(camera.fov * Math.PI / 360); /* 크기(m) → 화면 px */

      /* 거품 덩이: 물결 높이를 따라 뜨고, 처음 밀린 힘이 줄며 천천히 퍼짐 */
      const fdrag = Math.exp(-dt * 1.6);
      for (let i = 0; i < FN; i++) {
        if (fage[i] >= flife[i]) { fr[i] = 1; continue; }
        fage[i] += dt; fvel[i * 2] *= fdrag; fvel[i * 2 + 1] *= fdrag;
        fpos[i * 3] += fvel[i * 2] * dt; fpos[i * 3 + 2] += fvel[i * 2 + 1] * dt;
        waterAt(fpos[i * 3], fpos[i * 3 + 2], t, r, wf); fpos[i * 3 + 1] = wf.y + 0.035;
        fr[i] = Math.min(1, fage[i] / flife[i]);
      }
      fg.attributes.position.needsUpdate = true; fg.attributes.aR.needsUpdate = true; fg.attributes.aS.needsUpdate = true;
      if (camera) { const dy = camera.position.y - by, dd = Math.hypot(camera.position.x - bx, dy, camera.position.z - bz) || 1; fm.uniforms.uFlat.value = Math.max(0.28, Math.min(1, dy / dd)); }

      /* 웨이크: 꼬리 자리를 일정 간격마다 남긴다(타는 중일 때만) */
      for (let i = 0; i < M; i++) tage[i] += dt;
      const ex = bx - hx * 0.85, ez = bz - hz * 0.85;
      if (riding && (ex - lastX) ** 2 + (ez - lastZ) ** 2 > 0.3 * 0.3) {
        thead = (thead + 1) % M; tcount = Math.min(M, tcount + 1);
        tx[thead] = ex; tz[thead] = ez; tage[thead] = 0; tw[thead] = 0.22 + Math.min(0.25, S.s * 0.02); lastX = ex; lastZ = ez;
      }
      if (!riding) { lastX = 1e9; }
      /* 새 점부터 오래된 점 순서로 띠를 세운다. 가로 방향 = 이웃 점을 잇는 선에 수직, 폭은 나이만큼 벌어짐 */
      for (let k = 0; k < M; k++) {
        const i = ((thead - k) % M + M) % M, j = ((thead - k - 1) % M + M) % M, p = ((thead - k + 1) % M + M) % M;
        const o = k * 6, oa = k * 4;
        const live = k < tcount && tage[i] < MAXAGE && (k === 0 ? riding : true);
        if (!live) { for (let q = 0; q < 6; q++) wpos[o + q] = k ? wpos[o - 6 + q] : 0; wa[oa] = -1; wa[oa + 1] = 1; wa[oa + 2] = 1; wa[oa + 3] = 1; continue; }
        const ax = k + 1 < tcount ? tx[j] : tx[i], az = k + 1 < tcount ? tz[j] : tz[i], cx = k > 0 ? tx[p] : (riding ? ex : tx[i]), cz = k > 0 ? tz[p] : (riding ? ez : tz[i]);
        let dx = cx - ax, dz = cz - az; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        const x0 = k === 0 && riding ? ex : tx[i], z0 = k === 0 && riding ? ez : tz[i], ag = k === 0 ? 0 : tage[i];
        const wd = tw[i] + ag * 0.9;
        waterAt(x0, z0, t, r, w);
        const y = w.y + 0.03;
        wpos[o] = x0 - dz * wd; wpos[o + 1] = y; wpos[o + 2] = z0 + dx * wd;
        wpos[o + 3] = x0 + dz * wd; wpos[o + 4] = y; wpos[o + 5] = z0 - dx * wd;
        const an = Math.min(0.999, ag / MAXAGE);
        wa[oa] = -1; wa[oa + 1] = an; wa[oa + 2] = 1; wa[oa + 3] = an;
      }
      wg.attributes.position.needsUpdate = true; wg.attributes.aW.needsUpdate = true;
      wm.uniforms.uTime.value = t;
    },
    dispose() {
      scene.remove(points, wake, foamPts);
      pg.dispose(); pm.dispose(); wg.dispose(); wm.dispose(); fg.dispose(); fm.dispose();
    },
  };
}
