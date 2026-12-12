/* ocean.js — 파도 메시(천) + 게르스트너 너울 + 타는 파도 + 셀 셰이딩.
   셰이더와 CPU 높이 계산이 같은 상수(SWELL, RIDE)를 쓴다. */
import * as THREE from 'three';

/* 바탕 너울: dir(x,z), 파장 L(m), 가파름 s. s 합 < 1 (넘으면 마루가 뒤집힘) */
export const SWELL = [
  { dir: [0.0, 1.0], L: 34, s: 0.12 },
  { dir: [0.3, 0.95], L: 21, s: 0.12 },
  { dir: [-0.4, 0.92], L: 13, s: 0.10 },
  { dir: [0.7, 0.7], L: 7.5, s: 0.08 },
  { dir: [-0.8, 0.6], L: 4.2, s: 0.06 },
  { dir: [0.55, 0.83], L: 5.2, s: 0.05 },   /* 잔파도: 메시 격자(모바일 0.62m)로 그릴 수 있는 가장 짧은 축 */
  { dir: [-0.3, 0.95], L: 3.1, s: 0.035 },
].map(w => {
  const n = Math.hypot(w.dir[0], w.dir[1]);
  const k = 2 * Math.PI / w.L;
  return { dx: w.dir[0] / n, dz: w.dir[1] / n, k, s: w.s, a: w.s / k, c: Math.sqrt(9.8 / k) };
});

/* 타는 파도: +z(해변) 쪽으로 밀려오고, +x 쪽으로 부서져 나간다(필). */
export const RIDE = {
  H: 3.6,         /* 최대 높이 m */
  wf: 3.6,        /* 앞면 폭(작을수록 가파름) */
  wb: 15,         /* 뒷면 폭 */
  speed: 6,       /* 밀려오는 속도 m/s */
  peel: 6.5,      /* 부서짐이 옆으로 나가는 속도 m/s */
  peelBlend: 3,   /* 부서진 곳/안 부서진 곳 경계 폭 m */
  broken: 0.55,   /* 부서진 구간 높이 감소 비율 */
  life: 24,       /* 파도 하나가 사는 시간 s */
  gap: 4,         /* 다음 파도까지 쉬는 시간 s */
  z0: -40,        /* 시작 마루 위치 */
  x0: -30,        /* 시작 부서짐 위치 */
  lip: 0.55,      /* 마루를 해변 쪽으로 밀어 앞면을 가파르게(말려 오는 느낌) — 기울기 < 1 이라 겹치지 않음 */
};

/* 하늘 색(바다 비침·안개·하늘 돔이 같이 씀) */
export const SKY = { top: '#3f93e6', hor: '#d6effc', sun: [0.35, 0.8, 0.45] };

const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

/* 시간 t의 타는 파도 상태 */
export function rideState(t) {
  const P = RIDE.life + RIDE.gap;
  const idx = Math.floor(t / P);
  const lt = t - idx * P;
  const env = lt > RIDE.life ? 0 : sstep(0, 4, lt) * (1 - sstep(RIDE.life - 3, RIDE.life, lt));
  return { idx, lt, A: RIDE.H * env, zc: RIDE.z0 + RIDE.speed * lt, xb: RIDE.x0 + RIDE.peel * lt, active: env > 0.01 };
}

/* 원래 자리 (x0,z0)의 변위와 법선 — 셰이더 main과 같은 식 */
function displace(x0, z0, t, r, out) {
  let dx = 0, dy = 0, dz = 0, nx = 0, ny = 1, nz = 0;
  for (const w of SWELL) {
    const f = w.k * (w.dx * x0 + w.dz * z0 - w.c * t);
    const C = Math.cos(f), S = Math.sin(f);
    dx += w.dx * w.a * C; dz += w.dz * w.a * C; dy += w.a * S;
    nx -= w.dx * w.s * C; nz -= w.dz * w.s * C; ny -= w.s * S;
  }
  const sz = z0 - r.zc, wd = sz >= 0 ? RIDE.wf : RIDE.wb;
  const P = Math.exp(-(sz / wd) * (sz / wd)), dP = -2 * sz / (wd * wd) * P;
  const bw = RIDE.peelBlend, u = Math.min(1, Math.max(0, (x0 - r.xb + bw) / (2 * bw)));
  const b = 1 - u * u * (3 - 2 * u), dsm = 6 * u * (1 - u) / (2 * bw) * (u > 0 && u < 1 ? 1 : 0);
  const M = 1 - RIDE.broken * b, dM = RIDE.broken * dsm;
  dy += r.A * P * M;
  nx -= r.A * P * dM; nz -= r.A * dP * M;
  /* 마루 밀기: 높은 곳일수록(P³) 해변 쪽으로 → 앞면이 오목하고 가팔라짐 */
  const L3 = RIDE.lip * r.A * M;
  dz += L3 * P * P * P; ny += L3 * 3 * P * P * dP;
  out.dx = dx; out.dy = dy; out.dz = dz;
  const n = Math.hypot(nx, ny, nz); out.nx = nx / n; out.ny = ny / n; out.nz = nz / n;
  out.broken = b * P;
  return out;
}

/* 월드 (X,Z)의 물 높이·법선. 너울이 옆으로도 움직이므로 고정점 반복 3번. */
const _o = {};
export function waterAt(X, Z, t, r = rideState(t), out = {}) {
  let x0 = X, z0 = Z;
  for (let i = 0; i < 3; i++) { displace(x0, z0, t, r, _o); x0 = X - _o.dx; z0 = Z - _o.dz; }
  displace(x0, z0, t, r, _o);
  out.y = _o.dy; out.nx = _o.nx; out.ny = _o.ny; out.nz = _o.nz; out.broken = _o.broken;
  return out;
}

const VERT = /* glsl */`
uniform float uTime;
uniform vec4 uSw[${SWELL.length}];
uniform vec4 uRide;   /* zc, A, xb, - */
uniform vec4 uShape;  /* wf, wb, broken, peelBlend */
uniform float uLip;
varying vec3 vW;
varying vec3 vN;
varying float vFoam;
varying float vLip;
varying float vH;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p0 = wp.xz;
  vec3 d = vec3(0.0);
  float nx = 0.0, ny = 1.0, nz = 0.0;
  for (int i = 0; i < ${SWELL.length}; i++) {
    vec2 D = uSw[i].xy; float k = uSw[i].z; float s = uSw[i].w; float a = s / k;
    float f = k * (dot(D, p0) - sqrt(9.8 / k) * uTime);
    float C = cos(f), S = sin(f);
    d.x += D.x * a * C; d.z += D.y * a * C; d.y += a * S;
    nx -= D.x * s * C; nz -= D.y * s * C; ny -= s * S;
  }
  float sz = p0.y - uRide.x;
  float wd = sz >= 0.0 ? uShape.x : uShape.y;
  float P = exp(-(sz / wd) * (sz / wd));
  float dP = -2.0 * sz / (wd * wd) * P;
  float bw = uShape.w;
  float u = clamp((p0.x - uRide.z + bw) / (2.0 * bw), 0.0, 1.0);
  float b = 1.0 - u * u * (3.0 - 2.0 * u);
  float dsm = (u > 0.0 && u < 1.0) ? 6.0 * u * (1.0 - u) / (2.0 * bw) : 0.0;
  float M = 1.0 - uShape.z * b;
  float h = uRide.y * P * M;
  d.y += h;
  nx -= uRide.y * P * uShape.z * dsm;
  nz -= uRide.y * dP * M;
  float L3 = uLip * uRide.y * M;
  d.z += L3 * P * P * P; ny += L3 * 3.0 * P * P * dP;
  vec3 n = normalize(vec3(nx, ny, nz));
  float swellCrest = (1.0 - smoothstep(0.70, 0.86, n.y)) * step(h, 0.3);
  float on = step(0.05, uRide.y);
  float white = on * b * smoothstep(0.06, 0.3, P) * (sz < 0.0 ? 1.0 : (1.0 - smoothstep(0.0, uShape.x * 1.6, sz)));
  vFoam = max(swellCrest * 0.8, white);
  vLip = on * (1.0 - b) * smoothstep(0.93, 0.99, P) * smoothstep(1.2, 2.2, uRide.y);
  vH = h;
  vN = n;
  wp.xyz += d;
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
uniform float uTime;
uniform vec3 uSun;
uniform float uRideA;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uSSS;
uniform vec3 uSkyTop;
uniform vec3 uSkyHor;
uniform vec3 uFoamCol;
uniform vec3 uFog;
uniform vec2 uFogRange;
varying vec3 vW;
varying vec3 vN;
varying float vFoam;
varying float vLip;
varying float vH;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main(){
  vec3 V = normalize(cameraPosition - vW);
  float dist = length(vW - cameraPosition);
  /* 잔물결: 방향·빠르기가 다른 사인 물결 넷 + 흐르는 노이즈로 법선만 흔든다(메시로는 못 그리는 작은 물결). 멀수록 약하게 */
  vec2 p = vW.xz; float T = uTime;
  vec2 g = vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 2.6 + T * 2.0) * 0.5
         + vec2(-0.6, 0.8) * cos(dot(p, vec2(-0.6, 0.8)) * 4.1 - T * 2.6) * 0.35
         + vec2(0.3, -0.95) * cos(dot(p, vec2(0.3, -0.95)) * 6.3 + T * 3.3) * 0.25
         + vec2(-0.95, -0.3) * cos(dot(p, vec2(-0.95, -0.3)) * 9.7 + T * 4.4) * 0.15;
  g += (vec2(vnoise(p * 1.3 + T * 0.25), vnoise(p * 1.3 + vec2(3.1, 1.7) - T * 0.2)) - 0.5) * 0.7;
  float rip = 0.2 * (1.0 - smoothstep(20.0, 80.0, dist));
  vec3 N = normalize(normalize(vN) + vec3(g.x, 0.0, g.y) * rip);
  /* 바탕: 빛 받는 정도로 깊은 파랑 → 중간 → 밝은 하늘색 (부드럽게, 살짝 단을 남김) */
  float l = dot(N, uSun) * 0.5 + 0.5;
  vec3 base = mix(uDeep, uMid, smoothstep(0.38, 0.72, l));
  base = mix(base, uLight, smoothstep(0.8, 0.93, l) * 0.55);
  /* 큰 파도 앞면: 아래는 진하고, 위로 갈수록 얇은 물에 햇빛이 비쳐 청록으로 */
  float hr = vH / max(uRideA, 0.01), face = step(0.15, vH);
  base = mix(base, mix(uDeep, uMid, smoothstep(0.0, 0.45, hr)), face * 0.55);
  base = mix(base, uSSS, smoothstep(0.42, 0.95, hr) * face * 0.75);
  /* 하늘 비침: 비스듬히 볼수록 하늘이 많이 비침(프레넬) */
  vec3 Rf = reflect(-V, N);
  vec3 sky = mix(uSkyHor, uSkyTop, smoothstep(0.0, 0.55, Rf.y));
  float F = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 col = mix(base, sky, clamp(F, 0.0, 0.7));
  /* 햇빛 반짝임: 해 쪽 반사는 딱 끊긴 흰 점, 가까운 물엔 잔물결 꼭대기에서 반짝이는 점 */
  float spec = pow(max(dot(Rf, uSun), 0.0), 90.0);
  float sp2 = vnoise(p * 4.5 + T * vec2(1.3, -0.9)) * vnoise(p * 2.2 - T * 0.7);
  float glint = max(step(0.5, spec), smoothstep(0.5, 0.56, sp2) * (1.0 - smoothstep(8.0, 40.0, dist)) * 0.8);
  col = mix(col, vec3(1.0), glint * (1.0 - vFoam));
  /* 거품 */
  float nz = vnoise(vW.xz * 0.55 + vec2(T * 0.3, T * 0.7)) * 0.6 + vnoise(vW.xz * 1.7) * 0.4;
  float foam = step(0.62 - vFoam * 0.55, nz) * step(0.08, vFoam);
  foam = max(foam, step(0.5, vLip));
  vec3 fc = mix(uFoamCol * vec3(0.8, 0.9, 0.98), uFoamCol, smoothstep(0.4, 0.6, dot(normalize(vN), uSun) * 0.5 + 0.5));
  col = mix(col, fc, foam);
  col = mix(col, uFog, smoothstep(uFogRange.x, uFogRange.y, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/* 둘레 링(LOD)용: 가운데 구멍 뚫린 성긴 격자 */
function ringGeometry(size, segs, hole) {
  const g = new THREE.PlaneGeometry(size, size, segs, segs);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, idx = g.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    if (Math.abs(cx) < hole && Math.abs(cz) < hole) continue;
    keep.push(a, b, c);
  }
  g.setIndex(keep);
  return g;
}

export function createOcean({ mobile }) {
  const NEAR = 75, SEGS = mobile ? 120 : 180;
  const FAR = 500, FSEGS = 80, STEP = FAR / FSEGS; /* 6.25m — 두 메시 모두 이 간격으로만 옮긴다 */
  const uniforms = {
    uTime: { value: 0 },
    uSw: { value: SWELL.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.s)) },
    uRide: { value: new THREE.Vector4() },
    uShape: { value: new THREE.Vector4(RIDE.wf, RIDE.wb, RIDE.broken, RIDE.peelBlend) },
    uLip: { value: RIDE.lip },
    uRideA: { value: 0 },
    uSun: { value: new THREE.Vector3(...SKY.sun).normalize() },
    uDeep: { value: new THREE.Color('#134a8e') },
    uMid: { value: new THREE.Color('#1f86c9') },
    uLight: { value: new THREE.Color('#5fcbe8') },
    uSSS: { value: new THREE.Color('#58e0d2') },
    uSkyTop: { value: new THREE.Color(SKY.top) },
    uSkyHor: { value: new THREE.Color(SKY.hor) },
    uFoamCol: { value: new THREE.Color('#ffffff') },
    uFog: { value: new THREE.Color(SKY.hor) },
    uFogRange: { value: new THREE.Vector2(80, 240) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG });
  const ringMat = mat.clone();
  ringMat.uniforms = uniforms;
  ringMat.polygonOffset = true; ringMat.polygonOffsetFactor = 2; ringMat.polygonOffsetUnits = 2;

  const nearGeo = new THREE.PlaneGeometry(NEAR, NEAR, SEGS, SEGS);
  nearGeo.rotateX(-Math.PI / 2);
  const near = new THREE.Mesh(nearGeo, mat);
  const ring = new THREE.Mesh(ringGeometry(FAR, FSEGS, NEAR / 2 - STEP), ringMat);
  near.frustumCulled = false; ring.frustumCulled = false; /* 꼭짓점이 셰이더에서 움직이므로 */
  near.renderOrder = 0; ring.renderOrder = 1;
  const group = new THREE.Group();
  group.add(near, ring);

  return {
    group,
    uniforms,
    /* 매 프레임: 시간·파도 값 넘기고, 바다 조각을 따라갈 점 근처로 격자 간격 단위 이동 */
    update(t, r, fx, fz) {
      uniforms.uTime.value = t;
      uniforms.uRide.value.set(r.zc, r.A, r.xb, 0); uniforms.uRideA.value = r.A;
      group.position.set(Math.round(fx / STEP) * STEP, 0, Math.round(fz / STEP) * STEP);
    },
    dispose() {
      nearGeo.dispose(); ring.geometry.dispose(); mat.dispose(); ringMat.dispose();
    },
  };
}
