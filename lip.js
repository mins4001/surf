/* lip.js — b9 「파도를 가로지르는 그림」: 부서지는 곳 둘레에서 마루가 해변 쪽으로 말려 떨어지는 립(배럴) + 부서진 뒤로 터져 오르는 흰 물보라.
   바다 메시는 높이 지도라 위로 겹쳐 말리는 모양을 못 그리므로, 마루 줄(crestAt)을 따라 따로 휘어진 띠를 매 프레임 CPU 로 잇는다.
   립 세기 k: 부서지는 곳 바로 앞이 가장 크게 말리고(배럴), 앞으로 7m 가면 0(아직 안 말린 숄더), 부서진 뒤로는 무너지며 흰 거품이 된다. */
import * as THREE from 'three';
import { TINT } from './daytime.js?v=15';
import { crestAt } from './ocean.js?v=15';

const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

export function createLip(scene, { mobile }) {
  /* ===== 립 띠: 열(옆 x) × 줄(말리는 각) ===== */
  const NC = mobile ? 56 : 76, NR = 16, U0 = -7; let U1 = 11; /* 끝 열(U1)은 선수 앞 1.5m 까지 매 프레임 늘어남 */
  const pos = new Float32Array(NC * NR * 3), aF = new Float32Array(NC * NR), aB = new Float32Array(NC * NR);
  const idx = [];
  for (let i = 0; i < NC - 1; i++) for (let j = 0; j < NR - 1; j++) {
    const a = i * NR + j, b = a + NR;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  for (let i = 0; i < NC; i++) for (let j = 0; j < NR; j++) aF[i * NR + j] = j / (NR - 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aF', new THREE.BufferAttribute(aF, 1));
  g.setAttribute('aB', new THREE.BufferAttribute(aB, 1).setUsage(THREE.DynamicDrawUsage));
  g.setIndex(idx);
  /* 카툰: 바깥(하늘 쪽)은 햇빛 비친 청록 → 끝은 흰 거품, 안쪽(배럴 속)은 진한 파랑. 끝 가장자리는 노이즈로 들쭉날쭉 */
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uTint: TINT },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute float aF; attribute float aB; varying float vF; varying float vB; varying vec3 vW;
      void main(){ vF = aF; vB = aB; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      uniform float uTime; varying float vF; varying float vB; varying vec3 vW;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main(){
        float n = vnoise(vec2(vW.x * 1.6 - uTime * 0.8, vF * 3.0 + uTime * 1.5)) * 0.6 + vnoise(vec2(vW.x * 4.0, vF * 8.0 - uTime * 3.0)) * 0.4;
        if (vF > 0.86 + 0.12 * n) discard;                         /* 립 끝: 들쭉날쭉 부서지는 가장자리 */
        vec3 out1 = mix(vec3(0.345, 0.878, 0.824), vec3(0.373, 0.796, 0.91), step(0.35, vF));  /* 청록 → 밝은 하늘색 띠 */
        vec3 inn = mix(vec3(0.075, 0.29, 0.557), vec3(0.122, 0.525, 0.788), step(0.5, vF));   /* 배럴 속 진한 파랑 */
        vec3 col = gl_FrontFacing ? out1 : inn;
        float foam = step(0.62 - 0.18 * n, vF);                     /* 끝쪽 흰 거품 */
        foam = max(foam, step(0.45, vB + n * 0.35) * step(0.2, vB)); /* 부서진 쪽은 통째로 흰 거품 */
        float rim = step(0.55 - 0.18 * n, vF) * (1.0 - foam);       /* 거품 둘레 하늘색 테두리 */
        col = mix(col, vec3(0.78, 0.93, 1.0), rim * 0.8);
        col = mix(col, vec3(1.0), foam);
        gl_FragColor = vec4(col, 1.0);
        gl_FragColor.rgb *= uTint; /* b12 시간대 빛 */
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 2;
  scene.add(mesh);

  /* ===== 부서진 뒤로 터져 오르는 흰 물보라(큰 덩이) + 립 끝에서 떨어지는 물보라(작은 덩이) ===== */
  const N = mobile ? 260 : 420;
  const pp = new Float32Array(N * 3), pv = new Float32Array(N * 3), life = new Float32Array(N), age = new Float32Array(N).fill(1e9), size = new Float32Array(N), ratio = new Float32Array(N).fill(1);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pp, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aR', new THREE.BufferAttribute(ratio, 1).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('aS', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const pm = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 400 }, uTint: TINT },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute float aR; attribute float aS; uniform float uScale; varying float vR;
      void main(){ vR = aR; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aR >= 1.0 ? 0.0 : aS * (0.6 + aR * 1.4) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv; }`,
    /* 카툰 뭉게 물보라: 흰 속 + 아래쪽 하늘색 그늘, 끝은 딱 끊고 늙으면 옅어짐 */
    fragmentShader: /* glsl */`
      uniform vec3 uTint;
      varying float vR;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float d = dot(q, q); if (d > 1.0) discard;
        vec3 c = mix(vec3(1.0), vec3(0.74, 0.89, 0.99), step(0.25, q.y + d * 0.35) * 0.85);
        gl_FragColor = vec4(c, (1.0 - smoothstep(0.9, 1.0, d)) * (1.0 - smoothstep(0.55, 1.0, vR)) * 0.95);
        gl_FragColor.rgb *= uTint; /* b12 시간대 빛 */
        #include <colorspace_fragment>
      }`,
  });
  const pts = new THREE.Points(pg, pm);
  pts.frustumCulled = false; pts.renderOrder = 4;
  scene.add(pts);
  let head = 0, acc = 0, acc2 = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function emit(x, y, z, vx, vy, vz, lf, sz) {
    const i = head; head = (head + 1) % N;
    pp[i * 3] = x; pp[i * 3 + 1] = y; pp[i * 3 + 2] = z; pv[i * 3] = vx; pv[i * 3 + 1] = vy; pv[i * 3 + 2] = vz;
    life[i] = lf; age[i] = 0; size[i] = sz;
  }

  const c = {}, upC = new Float32Array(NC), cols = new Float32Array(NC * 4); /* 열마다 마루 자리·말림 세기 — 물보라 내보낼 때 다시 씀 */
  return {
    mesh,
    update(dt, t, r, uR = 4, xR = 0, hR = -99, zR = 0) { /* uR: 선수가 부서지는 곳보다 앞선 거리 — 선수 머리 위까지 터널로 덮음 */
      mat.uniforms.uTime.value = t;
      const A = r.A, on = sstep(1.2, 2.6, A) * (r.barrel || 0); /* b12: 평소엔 립 없음(b8 파도), 배럴 변주 때만 */
      U1 = Math.max(4, uR + 1.5);
      for (let i = 0; i < NC; i++) {
        const u = U0 + (U1 - U0) * i / (NC - 1);
        crestAt(r.xb + u, t, r, c);
        /* 말림(b11 터널): 부서지는 곳부터 선수 바로 앞(uR+0.5)까지 끝까지 말려 선수 머리 위를 덮고, 그 앞 4.5m 에 걸쳐 풀림(터널 입구).
           뒤로는 무너지며 흰 거품. 립은 위로 솟았다가(up) 선수 머리 위 ~0.5m 를 지나 해변 쪽 1.8m 앞 물에 떨어짐 */
        /* b12: 터널은 선수 바로 뒤에서 풀림 → 선수는 터널 입구에서 빠져나오는 모습, 앞쪽 카메라가 지붕에 막히지 않음(b11 은 82% 가림) */
        const k = on * (u >= 0 ? 1 - sstep(uR - 1.2, uR + 0.8, u) : sstep(-6.5, 0, u));
        const br = 1 - sstep(-2, 0.6, u);
        const fm = Math.PI * (0.22 + 0.4 * k), Rz = 0.7 * A * k, Ry = 0.78 * A * k;
        let up = 0.32 * A * k;
        /* 선수 둘레 열: 립이 머리(hR) 위 0.45m 를 지나도록 들어 올림(선수가 마루 가까이 올라가도 머리를 뚫지 않게) */
        const wc = 1 - sstep(1.5, 3.5, Math.abs(c.x - xR)), dz = zR - c.z;
        if (wc > 0 && Rz > 0.1 && dz > 0 && dz < Rz) {
          const sp = dz / Rz, ph = Math.asin(sp), need = hR + 0.45 - (c.y + Ry * (Math.cos(ph) - 1) + up * sp);
          if (need > 0) up += need / Math.max(0.3, sp) * wc;
        }
        cols[i * 4] = c.x; cols[i * 4 + 1] = c.y; cols[i * 4 + 2] = c.z; cols[i * 4 + 3] = k; upC[i] = up;
        for (let j = 0; j < NR; j++) {
          const f = j / (NR - 1), ph = fm * f, o = (i * NR + j) * 3;
          pos[o] = c.x - 0.25 * Math.sin(ph) * k;                    /* 끝이 조금 뒤(부서지는 쪽)로 처짐 */
          pos[o + 1] = c.y + Ry * (Math.cos(ph) - 1) + up * Math.sin(ph) - 0.02;
          pos[o + 2] = c.z + Rz * Math.sin(ph) - 0.05;
          aB[i * NR + j] = br;
        }
      }
      g.attributes.position.needsUpdate = true; g.attributes.aB.needsUpdate = true;

      /* 물보라 내보내기: 부서진 줄(u < 0.5)에서 크게 위·뒤로, 말린 립 끝(u 0~4)에서 작게 떨어짐. 파도와 같이 해변 쪽(+z)으로 밀림 */
      acc += dt * (mobile ? 55 : 85) * on; acc2 += dt * (mobile ? 30 : 45) * on;
      while (acc >= 1) {
        acc -= 1;
        const i = Math.floor(rnd(0, (NC - 1) * (0.5 - U0) / (U1 - U0)));
        const x = cols[i * 4], y = cols[i * 4 + 1], z = cols[i * 4 + 2];
        emit(x + rnd(-0.4, 0.4), y + rnd(-0.3, 0.6), z + rnd(-0.2, 1.4), rnd(-2.2, -0.4), rnd(1.6, 4.2) * (0.6 + 0.4 * A / 4.6), 6 + rnd(0.5, 2.5), rnd(1.0, 1.9), rnd(0.9, 2.1) * (A / 4.6));
      }
      while (acc2 >= 1) {
        acc2 -= 1;
        const i = Math.floor(rnd((NC - 1) * (0 - U0) / (U1 - U0), NC - 1)); /* 터널 전체의 립 끝에서 물 커튼이 떨어짐 */
        const k = cols[i * 4 + 3]; if (k < 0.3) continue;
        const ph = Math.PI * (0.22 + 0.4 * k) * 0.92;
        emit(cols[i * 4] + rnd(-0.3, 0.3), cols[i * 4 + 1] + 0.78 * A * k * (Math.cos(ph) - 1) + upC[i] * Math.sin(ph), cols[i * 4 + 2] + 0.7 * A * k * Math.sin(ph), rnd(-1.5, 0), rnd(-1, 1.5), 6 + rnd(0, 1.5), rnd(0.5, 0.9), rnd(0.25, 0.6));
      }
      for (let i = 0; i < N; i++) {
        if (age[i] > life[i]) { ratio[i] = 1; continue; }
        age[i] += dt; const o = i * 3;
        pv[o + 1] -= 6.5 * dt; const dr = Math.exp(-dt * 1.4); pv[o] *= dr; pv[o + 2] = 6 + (pv[o + 2] - 6) * dr;
        pp[o] += pv[o] * dt; pp[o + 1] += pv[o + 1] * dt; pp[o + 2] += pv[o + 2] * dt;
        ratio[i] = Math.min(1, age[i] / life[i]);
      }
      pg.attributes.position.needsUpdate = true; pg.attributes.aR.needsUpdate = true; pg.attributes.aS.needsUpdate = true;
    },
    setScale(px) { pm.uniforms.uScale.value = px; },
    dispose() { scene.remove(mesh, pts); g.dispose(); mat.dispose(); pg.dispose(); pm.dispose(); },
  };
}
