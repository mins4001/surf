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
};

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
  vec3 N = normalize(vN);
  float l = dot(N, uSun) * 0.5 + 0.5;
  vec3 col = l > 0.80 ? uLight : (l > 0.55 ? uMid : uDeep);
  /* 큰 파도 앞면: 높이 비율로 3단(아래 진함 → 위 밝음) — 카툰 파도 벽이 읽히게 */
  float hr = vH / max(uRideA, 0.01);
  if (vH > 0.25) col = hr > 0.72 ? uLight : (hr > 0.38 ? uMid : uDeep);
  float nz = vnoise(vW.xz * 0.55 + vec2(uTime * 0.3, uTime * 0.7)) * 0.6 + vnoise(vW.xz * 1.7) * 0.4;
  float foam = step(0.62 - vFoam * 0.55, nz) * step(0.08, vFoam);
  foam = max(foam, step(0.5, vLip));
  vec3 fc = l > 0.5 ? uFoamCol : uFoamCol * vec3(0.82, 0.9, 0.98);
  col = mix(col, fc, foam);
  float dist = length(vW - cameraPosition);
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
    uRideA: { value: 0 },
    uSun: { value: new THREE.Vector3(0.35, 0.8, 0.45).normalize() },
    uDeep: { value: new THREE.Color('#1d4fa0') },
    uMid: { value: new THREE.Color('#2b86d8') },
    uLight: { value: new THREE.Color('#5fc8f0') },
    uFoamCol: { value: new THREE.Color('#ffffff') },
    uFog: { value: new THREE.Color('#bfe9ff') },
    uFogRange: { value: new THREE.Vector2(90, 230) },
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
