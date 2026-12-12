/* sky.js — 하늘 돔(위 파랑 → 수평선 옅은 하늘색, 해와 햇무리, b12 달·별) + 3D 뭉게구름 + 3D 갈매기.
   b12: 색·해 방향은 daytime.js DAY(새벽~밤)를 따른다. 구름·갈매기 수를 늘림(구름 가까운 것도 섞음, 갈매기 무리를 넓게).
   하늘·구름은 카메라를 따라다니고(멀리 있는 것처럼), 구름은 바람에 천천히 흐르며 카메라 둘레로 감아 돈다.
   갈매기는 선수 앞 위쪽 하늘을 빙빙 돌며 날갯짓·활공을 섞는다. 모든 형상·재질은 dispose 목록에 모은다. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DAY } from './daytime.js?v=15';

export function createSky(scene, { mobile }) {
  const own = [];
  const SUN = DAY.dir;

  /* ===== 하늘 돔 ===== */
  const domeGeo = new THREE.SphereGeometry(520, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    uniforms: { uTop: { value: DAY.top }, uHor: { value: DAY.hor }, uSun: { value: SUN }, uSunC: { value: DAY.lc }, uSunA: { value: 1 }, uMoonA: { value: 0 }, uStars: { value: 0 }, uTime: { value: 0 } },
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uTop, uHor, uSun, uSunC; uniform float uSunA, uMoonA, uStars, uTime; varying vec3 vD;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 c = mix(uHor, uTop, pow(smoothstep(0.0, 0.75, h), 0.7));
        c = mix(c, mix(uHor, vec3(1.0, 0.98, 0.92), 0.6), (1.0 - smoothstep(0.0, 0.08, h)) * 0.35); /* 수평선 바로 위 밝은 띠 */
        /* 별: 방향을 칸으로 나눠 드문드문, 반짝임 */
        vec3 q = floor(d * 260.0); float st = step(0.9982, h3(q)) * smoothstep(0.04, 0.3, d.y) * (0.6 + 0.4 * sin(uTime * 2.0 + h3(q + 1.0) * 40.0));
        c = mix(c, vec3(1.0), st * uStars);
        float s = max(dot(d, uSun), 0.0);
        c += mix(uSunC, vec3(1.0, 0.93, 0.75), 0.4) * (pow(s, 12.0) * 0.3 + pow(s, 120.0) * 0.5) * uSunA; /* 햇무리(노을이면 주황) */
        c = mix(c, mix(uSunC, vec3(1.0, 0.99, 0.9), 0.5), smoothstep(0.9993, 0.9996, s) * uSunA); /* 해 */
        c += vec3(0.6, 0.7, 1.0) * pow(s, 60.0) * 0.18 * uMoonA; /* 달무리 */
        c = mix(c, vec3(0.93, 0.95, 1.0), smoothstep(0.99955, 0.99975, s) * uMoonA); /* 달 */
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  scene.add(dome); own.push(domeGeo, domeMat);

  /* ===== 3D 뭉게구름: 공 여러 개를 합친 덩어리. 위는 햇빛에 하얗고 아래는 푸르스름한 그늘(카툰 2단 + 부드러운 경계) ===== */
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN }, uHor: { value: DAY.hor }, uLit: { value: DAY.cl }, uShade: { value: DAY.cs } },
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`
      uniform vec3 uSun, uHor, uLit, uShade; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n = normalize(vN); float l = dot(n, uSun) * 0.5 + 0.5;
        vec3 c = mix(uShade, uLit, smoothstep(0.42, 0.55, l));
        c = mix(c, mix(uShade, uLit, 0.5), (1.0 - smoothstep(-0.6, 0.1, n.y)) * 0.4);
        float rim = pow(1.0 - max(dot(n, normalize(cameraPosition - vW)), 0.0), 3.0);
        c += rim * 0.12 * uLit;
        c = mix(c, uHor, smoothstep(250.0, 480.0, length(vW.xz - cameraPosition.xz)) * 0.7); /* 먼 구름은 하늘에 녹아듦 */
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  own.push(cloudMat);
  const rng = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  function cloudGeo() {
    const parts = [], n = 6 + Math.floor(rng() * 5), len = 16 + rng() * 22;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5, r = (6 + rng() * 6) * (1 - Math.abs(u) * 0.9);
      const g = new THREE.IcosahedronGeometry(r, mobile ? 2 : 3);
      g.translate(u * len + (rng() - 0.5) * 4, r * 0.35 + rng() * 3, (rng() - 0.5) * 8);
      parts.push(g);
    }
    for (let i = 0; i < 3; i++) { const g = new THREE.IcosahedronGeometry(4 + rng() * 3, mobile ? 1 : 2); g.translate((rng() - 0.5) * len * 0.7, 9 + rng() * 4, (rng() - 0.5) * 5); parts.push(g); } /* 위로 솟은 봉우리 */
    const m = mergeGeometries(parts); parts.forEach(p => p.dispose());
    m.scale(1, 0.75, 1); /* 바닥은 납작하게 */
    const p = m.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.25);
    m.computeVertexNormals();
    return m;
  }
  const NC = mobile ? 18 : 28, SPAN = 900; /* 카메라 둘레 900m 안에서 감아 돈다 */
  const clouds = [];
  for (let i = 0; i < NC; i++) {
    const g = cloudGeo(); own.push(g);
    const m = new THREE.Mesh(g, cloudMat);
    const a = i / NC * Math.PI * 2 + rng() * 0.5, d = 110 + rng() * 330;
    const c = { m, x: Math.cos(a) * d, z: Math.sin(a) * d, y: 35 + rng() * 70, s: 0.6 + rng() * 1.1 };
    m.scale.setScalar(c.s); m.rotation.y = rng() * Math.PI;
    clouds.push(c); scene.add(m);
  }
  const wrap = v => ((v + SPAN / 2) % SPAN + SPAN) % SPAN - SPAN / 2;

  /* ===== 3D 갈매기: 몸통·머리·부리·꼬리 + 날개 두 마디(안쪽·바깥, 바깥 끝은 검정). 날개는 어깨·팔꿈치를 돌려 날갯짓 ===== */
  const gullWhite = new THREE.MeshToonMaterial({ color: '#ffffff' }), gullGrey = new THREE.MeshToonMaterial({ color: '#b9c3cf' });
  const gullBlack = new THREE.MeshToonMaterial({ color: '#23252b' }), gullBeak = new THREE.MeshToonMaterial({ color: '#f5b52e' });
  own.push(gullWhite, gullGrey, gullBlack, gullBeak);
  const bodyG = new THREE.SphereGeometry(0.16, 10, 8); bodyG.scale(1, 0.8, 2.6);
  const headG = new THREE.SphereGeometry(0.12, 10, 8);
  const beakG = new THREE.ConeGeometry(0.035, 0.16, 6); beakG.rotateX(Math.PI / 2);
  const tailG = new THREE.ConeGeometry(0.12, 0.3, 4); tailG.rotateX(-Math.PI / 2); tailG.scale(1, 0.25, 1);
  const wingIn = new THREE.BoxGeometry(0.62, 0.03, 0.3); wingIn.translate(0.31, 0, 0);
  const wingOut = new THREE.BoxGeometry(0.62, 0.025, 0.24); wingOut.translate(0.31, 0, -0.03);
  { const p = wingOut.attributes.position; for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.4) p.setZ(i, p.getZ(i) * 0.45 - 0.05); wingOut.computeVertexNormals(); } /* 끝이 뾰족 */
  const tipG = new THREE.BoxGeometry(0.2, 0.027, 0.1); tipG.translate(0.55, 0, -0.07);
  own.push(bodyG, headG, beakG, tailG, wingIn, wingOut, tipG);
  function makeGull() {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(bodyG, gullWhite));
    const h = new THREE.Mesh(headG, gullWhite); h.position.set(0, 0.08, 0.42); g.add(h);
    const b = new THREE.Mesh(beakG, gullBeak); b.position.set(0, 0.06, 0.58); g.add(b);
    const t = new THREE.Mesh(tailG, gullWhite); t.position.set(0, 0.02, -0.5); g.add(t);
    const wings = [];
    for (const sd of [1, -1]) {
      const sh = new THREE.Group(); sh.position.set(0.1 * sd, 0.05, 0.05); sh.scale.x = sd; g.add(sh);
      sh.add(new THREE.Mesh(wingIn, gullGrey));
      const el = new THREE.Group(); el.position.x = 0.6; sh.add(el);
      el.add(new THREE.Mesh(wingOut, gullGrey), new THREE.Mesh(tipG, gullBlack));
      wings.push({ sh, el, sd });
    }
    g.scale.setScalar(1.5);
    return { g, wings };
  }
  const NG = mobile ? 9 : 14, gulls = [];
  for (let i = 0; i < NG; i++) {
    const q = makeGull(); scene.add(q.g);
    const far = i >= NG * 0.55; /* 절반쯤은 더 멀고 높이 나는 무리 */
    gulls.push({ ...q, a: rng() * 6.28, rad: far ? 18 + rng() * 26 : 9 + rng() * 14, h: far ? 14 + rng() * 18 : 7 + rng() * 12, w: (0.14 + rng() * 0.18) * (rng() < 0.5 ? 1 : -1), ph: rng() * 6.28, glide: 0, gT: rng() * 3, ox: (rng() - 0.5) * (far ? 50 : 24), oz: (rng() - 0.5) * (far ? 30 : 12) });
  }
  const gc = new THREE.Vector3(), prev = new THREE.Vector3();

  return {
    /* 매 프레임: 카메라(하늘·구름 기준), focus = 선수 자리(갈매기가 따라오는 중심) */
    update(t, dt, camera, focus) {
      dome.position.copy(camera.position);
      const U = domeMat.uniforms; U.uSunA.value = DAY.sun; U.uMoonA.value = DAY.moon; U.uStars.value = DAY.stars; U.uTime.value = t;
      for (const c of clouds) {
        c.x += 1.2 * dt; /* 바람 */
        c.m.position.set(camera.position.x + wrap(c.x - camera.position.x), c.y, camera.position.z + wrap(c.z - camera.position.z));
      }
      /* 갈매기 무리 중심: 선수 앞(필이 나가는 쪽)·바다 쪽 위, 천천히 따라옴 */
      gc.lerp(prev.set(focus.x + 14, focus.y, focus.z - 6), Math.min(1, dt * 0.6));
      if (gc.lengthSq() === 0 || gc.distanceTo(focus) > 80) gc.set(focus.x + 14, focus.y, focus.z - 6);
      for (const q of gulls) {
        q.a += q.w * dt;
        q.gT -= dt; if (q.gT < 0) { q.glide = q.glide ? 0 : 1; q.gT = q.glide ? 1.5 + rng() * 2.5 : 1 + rng() * 2; }
        const x = gc.x + q.ox + Math.cos(q.a) * q.rad, z = gc.z + q.oz + Math.sin(q.a) * q.rad, y = gc.y + q.h + Math.sin(t * 0.7 + q.ph) * 1.2;
        q.g.position.set(x, y, z);
        /* 나는 방향(원의 접선)을 보고, 도는 안쪽으로 기울임 */
        const dx = -Math.sin(q.a) * Math.sign(q.w), dz = Math.cos(q.a) * Math.sign(q.w);
        q.g.rotation.set(0, Math.atan2(dx, dz), 0);
        q.g.rotateZ(-0.35 * Math.sign(q.w));
        /* 날개: 날갯짓(어깨 크게, 팔꿈치 늦게 따라옴) ↔ 활공(살짝 들린 채 고정) */
        q.ph += dt * (q.glide ? 0 : 7.5);
        const fl = q.glide ? 0.12 + Math.sin(t * 1.3 + q.a) * 0.03 : Math.sin(q.ph) * 0.65;
        const fe = q.glide ? -0.08 : Math.sin(q.ph - 0.9) * 0.5;
        for (const wg of q.wings) { wg.sh.rotation.z = fl * wg.sd; wg.el.rotation.z = fe * wg.sd; } /* 왼쪽은 거울(scale.x -1)이라 각도 부호를 뒤집음 */
      }
    },
    dispose() {
      scene.remove(dome); clouds.forEach(c => scene.remove(c.m)); gulls.forEach(q => scene.remove(q.g));
      own.forEach(o => o.dispose());
    },
  };
}
