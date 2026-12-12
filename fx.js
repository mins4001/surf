/* fx.js — 보드 뒤 물살: ① 물보라 입자(꼬리에서 뒤로, 카빙 때 레일 바깥으로 크게, 착지·넘어짐 땐 한꺼번에)
   ② 물 위에 남는 하얀 V자 자국(웨이크) — 지나간 자리(월드 좌표)를 띠로 이어 물 높이에 붙이고 시간이 지나면 넓어지며 사라짐.
   입자 수·띠 점 수는 처음부터 상한(모바일 더 적게), 나갈 때 dispose. */
import * as THREE from 'three';
import { waterAt } from './ocean.js?v=5';

export function createWake(scene, { mobile }) {
  /* ===== ① 물보라 ===== */
  const N = mobile ? 240 : 400;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), life = new Float32Array(N), age = new Float32Array(N).fill(1e9), size = new Float32Array(N), floor = new Float32Array(N);
  const ratio = new Float32Array(N).fill(1);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aR', new THREE.BufferAttribute(ratio, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aS', new THREE.BufferAttribute(size, 1));
  const pm = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 } },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aR; attribute float aS; uniform float uScale; varying float vR;
      void main(){ vR = aR; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aR >= 1.0 ? 0.0 : aS * (1.0 + aR * 1.3) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    /* 카툰 물방울: 흰 속 + 하늘색 테두리, 끝은 딱 끊고 늙을수록 옅어짐 */
    fragmentShader: /* glsl */`
      varying float vR;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
        vec3 c = mix(vec3(1.0), vec3(0.72, 0.9, 1.0), smoothstep(0.45, 0.8, d) * 0.8 + vR * 0.3);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.85, 1.0, d)) * pow(1.0 - vR, 1.3) * 0.95);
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
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */`
      attribute vec2 aW; varying vec2 vW; varying vec3 vP;
      void main(){ vW = aW; vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`,
    /* 두 가장자리가 밝은 V자 물살 + 가운데 성긴 거품, 거품 무늬로 끊어 보이게 */
    fragmentShader: /* glsl */`
      uniform float uTime; varying vec2 vW; varying vec3 vP;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){ if (vW.y >= 1.0) discard;
        float ac = abs(vW.x), edge = smoothstep(0.55, 0.92, ac) * (1.0 - smoothstep(0.96, 1.0, ac));
        float n = vn(vP.xz * 2.3 + uTime * 0.4) * 0.65 + vn(vP.xz * 6.0) * 0.35;
        float core = (1.0 - smoothstep(0.0, 0.5, ac)) * 0.55 * (1.0 - vW.y);
        float a = max(edge, core) * step(0.38 + vW.y * 0.35, n) * (1.0 - vW.y) * smoothstep(0.0, 0.06, vW.y + 0.02);
        if (a < 0.02) discard;
        gl_FragColor = vec4(mix(vec3(1.0), vec3(0.8, 0.94, 1.0), vW.y), a * 0.9);
        #include <colorspace_fragment>
      }`,
  });
  const wake = new THREE.Mesh(wg, wm);
  wake.frustumCulled = false; wake.renderOrder = 2;
  scene.add(wake);
  let thead = 0, tcount = 0, lastX = 1e9, lastZ = 1e9, lastAir = false, lastMode = '';
  const w = {};

  return {
    /* 매 프레임: S = 놀이 상태, board = 보드(위치·방향), latA = 옆 가속도, pxH = 그리는 화면 높이 px */
    update(dt, t, r, S, board, latA, camera, pxH) {
      const riding = S.mode === 'ride' && !S.air;
      const hx = Math.cos(S.th), hz = Math.sin(S.th), sx = -hz, sz = hx; /* 노즈 · 가슴 쪽 */
      const bx = board.position.x, by = board.position.y, bz = board.position.z;
      /* 물보라 내기 */
      if (riding) {
        const sp = S.s, nT = sp * dt * (mobile ? 5 : 8); /* 꼬리: 속도만큼 */
        for (let k = 0; k < nT || (k === 0 && Math.random() < nT); k++) {
          const side = rnd(-0.22, 0.22);
          emit(bx - hx * 0.9 + sx * side, by - 0.02, bz - hz * 0.9 + sz * side,
            -hx * sp * rnd(0.05, 0.25) + sx * side * 3, rnd(0.6, 1.6) + sp * 0.08, -hz * sp * rnd(0.05, 0.25) + sz * side * 3, rnd(0.35, 0.7), rnd(0.07, 0.15));
        }
        /* 카빙: 도는 바깥쪽 레일에서 부채꼴로 크게 */
        const out = latA > 0 ? -1 : 1, ka = Math.min(1, Math.abs(latA) / 10), nC = ka * dt * (mobile ? 70 : 110);
        for (let k = 0; k < nC; k++) {
          const along = rnd(-0.7, 0.1), sw = rnd(2, 4.5) * ka + 1;
          emit(bx + hx * along + sx * out * 0.3, by, bz + hz * along + sz * out * 0.3,
            sx * out * sw - hx * rnd(0.5, 2), rnd(1.8, 3.6) * (0.5 + ka), sz * out * sw - hz * rnd(0.5, 2), rnd(0.5, 0.9), rnd(0.12, 0.26));
        }
      }
      /* 착지·넘어짐: 한꺼번에 */
      if (lastAir && !S.air && S.mode === 'ride') for (let k = 0; k < 40; k++) { const a = rnd(0, 6.283), v = rnd(1, 3.5); emit(bx, by, bz, Math.cos(a) * v, rnd(1.5, 3.5), Math.sin(a) * v, rnd(0.4, 0.8), rnd(0.1, 0.22)); }
      if (S.mode === 'fall' && lastMode !== 'fall') for (let k = 0; k < 80; k++) { const a = rnd(0, 6.283), v = rnd(1, 4.5); emit(bx + rnd(-0.5, 0.5), by, bz + rnd(-0.5, 0.5), Math.cos(a) * v, rnd(2, 5.5), Math.sin(a) * v, rnd(0.6, 1.1), rnd(0.15, 0.32)); }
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
      pg.attributes.position.needsUpdate = true; pg.attributes.aR.needsUpdate = true;
      if (camera) pm.uniforms.uScale.value = pxH * 0.5 / Math.tan(camera.fov * Math.PI / 360); /* 크기(m) → 화면 px */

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
      scene.remove(points, wake);
      pg.dispose(); pm.dispose(); wg.dispose(); wm.dispose();
    },
  };
}
