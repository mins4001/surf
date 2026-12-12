/* rider.js — 선수 모델(맞드라이브 인게임 선수: stick.glb + 3D 머리·표정·헤어·몸 색 바꾸기) + 서핑보드 + 서핑 자세.
   인게임 조립(p3d-stick.js build·prepBody·partsSet)을 기본 선수(꾸미기 없음) 기준으로 옮겼다. 부품은 p3d-parts.js 사본.
   모델은 자동 리깅이라 뼈마다 로컬 축이 제각각이다 → 각도를 숫자로 돌리지 않고
   「이 뼈가 월드에서 저 방향을 향하게」 겨누기(aim) + 다리 2관절 IK로 자세를 만든다.
   보드 좌표: +x 노즈, +y 위, +z 선수 가슴 방향(해변 쪽). 왼발이 노즈 쪽(레귤러). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mkParts, mkRecolor, texStats, headFit, hemSplit, shoeLine } from './p3d-parts.js?v=1';

const MODEL_URL = './assets/p3d/stick.glb?v=1';
const HEIGHT = 1.5;        /* 발~머리 가운데 높이 m (원래 머리는 숨기고 구형 머리를 얹으므로 키는 약 1.7) */
const DECK = 0.045;        /* 보드 윗면 높이 */
const ANKLE = 0.08;        /* 발목 뼈 높이(발바닥에서) m */

/* 3단 툰 명암 — 출처: 맞드라이브 p3d-stick.js ramp. 바닷가 햇빛에서 카툰 명암이 읽히게 단계 차이를 키움(인게임 205·232 → 172·218) */
const ramp = (() => { const d = new Uint8Array([172, 172, 172, 255, 218, 218, 218, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();

/* 옷 명암: 짙은 색만 빛 반대쪽을 2단으로 어둡게 — 출처: 맞드라이브 p3d-stick.js clothShade */
function clothShade(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#if NUM_DIR_LIGHTS > 0
  { vec3 c3 = diffuseColor.rgb; float mx = max(c3.r, max(c3.g, c3.b)), mn = min(c3.r, min(c3.g, c3.b));
    float ck = mix(.6, 1., smoothstep(.3, .5, mx > .02 ? (mx - mn) / mx : 0.)), nl = dot(normalize(normal), directionalLights[0].direction);
    outgoingLight *= mix(1., nl < -.05 ? .68 : (nl < .35 ? .85 : 1.), ck); }
  #endif
  #include <opaque_fragment>`);
}

/* 몸 색 바꾸기(피부·옷·신발) — 인게임과 같은 셰이더 */
const { RU, recolor } = mkRecolor(THREE);

/* 반바지 가랑이 안쪽 먹색 — 출처: 맞드라이브 p3d-stick.js innerShade·inShade */
function innerShade(o, hem) {
  const sk = o.skeleton, ga = o.geometry.attributes, pur = o.geometry.userData.pur, ys = ga.aY && ga.aY.array; if (!pur || !ys || !ga.normal) return;
  const pi = sk.bones.findIndex(b => b.name === 'Pelvis'); if (pi < 0) return;
  let bot = Infinity; for (let i = 0; i < ys.length; i++) if (pur[i] && ys[i] <= hem && ga.aPart.getX(i) === 3) bot = Math.min(bot, ys[i]); if (!isFinite(bot) || bot >= hem) return;
  const lo = bot - .1 * (hem - bot), px = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[pi].clone().invert()).x, p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(o.bindMatrix);
  let W = 0; for (let i = 0; i < ys.length; i++) if (ys[i] <= hem && ys[i] >= lo && ga.aPart.getX(i) === 3) W = Math.max(W, Math.abs(p.fromBufferAttribute(ga.position, i).applyMatrix4(o.bindMatrix).x - px)); if (W < 1e-6) return;
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, inn = new Float32Array(ys.length);
  for (let i = 0; i < ys.length; i++) { if (ys[i] > hem || ys[i] < lo || ga.aPart.getX(i) !== 3) continue;
    p.fromBufferAttribute(ga.position, i).applyMatrix4(o.bindMatrix); n.fromBufferAttribute(ga.normal, i).applyMatrix3(nm).normalize();
    const dx = p.x - px, zone = ss(.55, .2, Math.abs(dx) / W) * ss(.15, .6, (hem - ys[i]) / (hem - bot)), face = Math.max(-Math.sign(dx) * n.x, -n.y);
    inn[i] = Math.min(1, Math.max(0, face * 1.6)) * zone; }
  o.geometry.setAttribute('aIn', new THREE.BufferAttribute(inn, 1)); o.material.side = THREE.DoubleSide;
}
const inShade = sh => {
  sh.vertexShader = 'attribute float aIn;\nvarying float vIn;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvIn = aIn;');
  sh.fragmentShader = 'varying float vIn;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, vec3(.007, .006, .011), gl_FrontFacing ? smoothstep(.45, .55, vIn) : 1.);\n#include <opaque_fragment>');
};
const bodyShade = sh => { clothShade(sh); recolor(sh); inShade(sh); };
const pmat = (col, o = {}) => { const m = new THREE.MeshToonMaterial({ color: col, gradientMap: ramp, map: o.map || null, side: THREE.DoubleSide }); m.onBeforeCompile = clothShade; return m; };

/* 정점 부위 표시(aPart) + 셔츠 밑단·신발 선 + 모델 머리 재기 → 모델 머리 정점은 가운데로 모아 숨긴다(새 3D 머리가 덮음)
   출처: 맞드라이브 p3d-stick.js prepBody */
function prepBody(o) {
  const sk = o.skeleton, ga = o.geometry.attributes, n = ga.position.count, nm = sk.bones.map(b => b.name);
  const cls = nm.map(s => /Head/.test(s) ? 5 : /(Foot|Toe)/.test(s) ? 4 : /(Pelvis|Thigh|Calf)/.test(s) ? 3 : /Upperarm/.test(s) ? 2 : /(Waist|Spine|Clavicle)/.test(s) ? 1 : 0);
  const part = new Float32Array(n), hi = nm.indexOf('Head'), hv = [];
  for (let i = 0; i < n; i++) { let bw = -1, bb = 0, hw = 0; for (let c = 0; c < 4; c++) { const w = ga.skinWeight.getComponent(i, c), j = ga.skinIndex.getComponent(i, c); if (w > bw) { bw = w; bb = j; } if (j === hi) hw += w; } part[i] = cls[bb] || 0; if (hw > .5) hv.push(i); }
  o.geometry.setAttribute('aPart', new THREE.BufferAttribute(part, 1));
  try { const im = o.material.map && o.material.map.image; if (im) { const h = hemSplit(THREE, o.geometry, o.bindMatrix, im); if (h != null) { RU.uHem.value = h; innerShade(o, h); } } } catch (e) { }
  try { const sl = shoeLine(THREE, o.geometry, o.bindMatrix); RU.uShoeY.value = sl == null ? -1e9 : sl; RU.uShoeB.value = shoeLine.f0 || 0; } catch (e) { RU.uShoeY.value = -1e9; }
  if (hi < 0 || hv.length < 20) return null;
  const HS_ = headFit(THREE, hv.map(i => new THREE.Vector3().fromBufferAttribute(ga.position, i).applyMatrix4(o.bindMatrix))); if (!HS_) return null;
  const { c, r } = HS_, ci = c.clone().applyMatrix4(o.bindMatrixInverse), p = new THREE.Vector3();
  for (const i of hv) if (p.fromBufferAttribute(ga.position, i).applyMatrix4(o.bindMatrix).distanceTo(c) < r * 1.6) ga.position.setXYZ(i, ci.x, ci.y, ci.z);
  ga.position.needsUpdate = true; o.geometry.boundingBox = null; o.geometry.boundingSphere = null;
  const ib = sk.boneInverses[hi], bi = n => sk.bones.findIndex(b => b.name === n), bp = n => new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[bi(n)].clone().invert());
  const rq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(ib)), fw = bi('L_ToeBase') >= 0 && bi('L_Foot') >= 0 ? bp('L_ToeBase').sub(bp('L_Foot')) : new THREE.Vector3(0, 0, 1); fw.y = 0; fw.normalize();
  const Y = new THREE.Vector3(0, 1, 0).applyQuaternion(rq).normalize(), Z = fw.applyQuaternion(rq); Z.addScaledVector(Y, -Z.dot(Y)).normalize();
  return { lc: c.clone().applyMatrix4(ib), rl: r * new THREE.Vector3().setFromMatrixScale(ib).x, Y, Z, X: new THREE.Vector3().crossVectors(Y, Z) };
}

/* 기본 얼굴(face:std, 힘·기분 0) — 출처: 맞드라이브 index.html drawFace 의 기본 갈래 */
function drawFace(g, x, y, hr) {
  const lw = hr / 3, ey = y - hr * .05, ery = hr * .15;
  g.save(); g.lineCap = 'round'; g.strokeStyle = '#111'; g.fillStyle = '#111';
  [-1, 1].forEach(sd => { g.beginPath(); g.ellipse(x + sd * hr * .36, ey, hr * .11, Math.max(hr * .025, ery), 0, 0, 7); g.fill(); });
  const my = y + hr * .42, mw = hr * .26, curve = hr * .2;
  g.lineWidth = Math.max(1.5, lw * .6);
  g.beginPath(); g.moveTo(x - mw, my - curve * .3); g.quadraticCurveTo(x, my + curve, x + mw, my - curve * .3); g.stroke();
  g.restore();
}

/* 기본 선수 꾸미기 = 인게임 기본 장착(DEF_EQ): 헤어 hair:std · 머리색 hcol:std(기본 흑갈색) · 유니폼 uni:t8(검정, TEAMS.t8 색 + 구운 무늬 uni-stick/t8.png) · 흰 신발
   출처: 맞드라이브 index.html DEF_EQ·TEAMS.t8, p3d-stick.js partsSet·uniTex */
const LOOK = { hairId: 'hair:std', hairCol: '#2a211e', skin: '#fffaf2', shoe: '#f2f2f4',
  uni: { url: './assets/p3d/uni-stick/t8.png?v=1127s', shirt: '#0d0d0f', sleeve: '#141416', trim: '#f2f2f2', shorts: '#3a3f52' } };

/* 서핑보드: 뾰족한 노즈·둥근 테일 평면도를 두께만큼 밀어낸 판 + 잉크 껍데기 */
function makeBoard(disposables) {
  const Lh = 1.0, W = 0.27, s = new THREE.Shape();
  s.moveTo(Lh, 0);
  s.bezierCurveTo(Lh * 0.7, W * 0.75, Lh * 0.1, W, -Lh * 0.35, W * 0.95);
  s.bezierCurveTo(-Lh * 0.85, W * 0.85, -Lh, W * 0.4, -Lh, 0);
  s.bezierCurveTo(-Lh, -W * 0.4, -Lh * 0.85, -W * 0.85, -Lh * 0.35, -W * 0.95);
  s.bezierCurveTo(Lh * 0.1, -W, Lh * 0.7, -W * 0.75, Lh, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.02, bevelSegments: 2, curveSegments: 18 });
  geo.translate(0, 0, -0.025); geo.rotateX(-Math.PI / 2); /* 평면도 y → 월드 -z, 두께는 y */
  const body = new THREE.MeshToonMaterial({ color: '#ffd23f', gradientMap: ramp });
  const stripe = new THREE.MeshToonMaterial({ color: '#ff5a3d', gradientMap: ramp });
  const sgeo = new THREE.BoxGeometry(1.5, 0.004, 0.07);
  disposables.push(geo, sgeo, body, stripe);
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, body);
  const st = new THREE.Mesh(sgeo, stripe); st.position.set(-0.05, DECK + 0.002, 0);
  g.add(m, st);
  return g;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion();

/* bone→child 방향이 월드 dir 을 향하도록 bone 을 돌린다 */
function aim(bone, child, dir) {
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _c.subVectors(_b, _a).normalize();
  _q.setFromUnitVectors(_c, _d.copy(dir).normalize());
  bone.getWorldQuaternion(_qw); _qw.premultiply(_q);
  bone.parent.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(_qw));
  bone.updateMatrixWorld(true);
}

export function createRider(scene) {
  const disposables = [];
  const root = new THREE.Group();          /* 보드 위치·기울기 */
  const board = makeBoard(disposables);
  root.add(board);
  const body = new THREE.Group();          /* 선수: 보드 좌표계 */
  body.position.y = DECK;
  root.add(body);
  scene.add(root);

  let MX0 = 0, MZ0 = 0, bodyMesh = null, ready = false, B = {}, REST = {}, model = null, crouch0 = 0, ankleH = 0.08, LT = 0, LC = 0, HM = null, BASEC = null, parts = null;

  new GLTFLoader().load(MODEL_URL, gl => {
    model = gl.scene;
        model.traverse(o => {
      if (o.isBone) B[o.name] = o;
      if (o.isSkinnedMesh) {
        const map = o.material.map; if (map) map.colorSpace = THREE.SRGBColorSpace;
        o.material.dispose();
        o.material = new THREE.MeshToonMaterial({ map, gradientMap: ramp });
        o.material.onBeforeCompile = bodyShade;
        try { HM = prepBody(o); if (map && map.image) BASEC = texStats(map.image); } catch (e) { HM = null; console.warn('prepBody', e); }
        o.frustumCulled = false; bodyMesh = o;
        disposables.push(o.material, o.geometry); if (map) disposables.push(map);
      }
    });
    body.add(model);
    model.updateMatrixWorld(true);

    /* 모델 방향 재기: 위 = 골반→목, 왼쪽 = 오른 어깨→왼 어깨, 앞 = 왼쪽×위 (발끝 방향으로 부호 확인) */
    const P = n => B[n].getWorldPosition(new THREE.Vector3());
    const up = P('NeckTwist01').sub(P('Pelvis')).normalize();
    const left = P('L_Upperarm').sub(P('R_Upperarm')); left.addScaledVector(up, -left.dot(up)).normalize();
    const fwd = new THREE.Vector3().crossVectors(left, up);
    if (fwd.dot(P('L_ToeBase').sub(P('L_Foot'))) < 0) { fwd.negate(); left.negate(); }
    /* 모델의 (왼쪽, 위, 앞) → 보드의 (+x 노즈, +y, +z 가슴) */
    const basis = new THREE.Matrix4().makeBasis(left, up, fwd);
    model.quaternion.setFromRotationMatrix(basis).invert();
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const k = HEIGHT / (box.max.y - box.min.y);
    model.scale.setScalar(k);
    model.updateMatrixWorld(true);
    /* 바닥 맞춤: 상자는 묶음 자세 기준이라 발보다 낮게 잡힐 수 있어, 발목 뼈가 ANKLE 높이에 오도록 맞춘다 */
    model.position.y -= P('L_Foot').y - body.getWorldPosition(new THREE.Vector3()).y - ANKLE;
    model.position.x -= P('Pelvis').x - body.getWorldPosition(new THREE.Vector3()).x;
    model.position.z -= P('Pelvis').z - body.getWorldPosition(new THREE.Vector3()).z;
    model.updateMatrixWorld(true);

    /* 3D 머리 틀을 Head 뼈에 붙이고 인게임 부품(구형 머리 + 표정 + 헤어)을 얹는다 */
    if (HM && B.Head) {
      const HG = new THREE.Group();
      HG.position.copy(HM.lc); HG.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(HM.X, HM.Y, HM.Z)); HG.scale.setScalar(HM.rl);
      B.Head.add(HG);
      parts = mkParts(THREE, pmat, { load: u => new GLTFLoader().loadAsync(u), clone: o => SkeletonUtils.clone(o) });
      HG.add(parts.root);
      parts.set(PSET);
    }
    /* 몸 색: 유니폼은 그림 색 평균 그대로, 피부·신발만 지정 */
    if (BASEC) {
      const B0 = BASEC, lc = (u, a) => RU[u].value.setRGB(a[0], a[1], a[2]);
      lc('uShirt', B0.p.c); lc('uSleeve', B0.p.c); lc('uShorts', B0.p.c); lc('uTrim', B0.o.c);
      RU.uShoe.value.set(LOOK.shoe); RU.uShoeS.value.set('#d6d6dc'); RU.uShoeA.value.set('#000'); RU.uShoeX.value = 0; RU.uShoeG.value = 0;
      RU.uSkin.value.set(LOOK.skin);
      RU.uPurL.value = B0.p.l; RU.uOrgL.value = B0.o.l; RU.uWhtL.value = B0.w.l; RU.uRc.value = 1;
      const U = LOOK.uni;
      RU.uShirt.value.set(U.shirt); RU.uSleeve.value.set(U.sleeve); RU.uTrim.value.set(U.trim); RU.uShorts.value.set(U.shorts);
      wearUni(bodyMesh, U.url);
    }
    for (const n in B) REST[n] = B[n].quaternion.clone();
    ankleH = ANKLE;
    LT = P('L_Calf').distanceTo(P('L_Thigh'));
    LC = P('L_Foot').distanceTo(P('L_Calf'));
    crouch0 = model.position.y; MX0 = model.position.x; MZ0 = model.position.z;
    ready = true;
  }, undefined, e => console.warn('rider load', e));

  /* 구운 유니폼 입히기: 모델 기본 그림 위에 유니폼 무늬(로고·테두리)를 겹쳐 그린 한 장을 몸 그림으로, 무늬 칸은 색 바꾸기를 끈다
     출처: 맞드라이브 p3d-stick.js uniTex(겹 그림 합성 · uUm/uUn) */
  function wearUni(o, url) {
    if (!o || !o.material.map || !o.material.map.image) return;
    const base = o.material.map, im = new Image();
    im.onload = () => {
      if (!o.material) return;
      const w = Math.min(2048, Math.max(base.image.width, im.width)), h = Math.min(2048, Math.max(base.image.height, im.height));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const x = c.getContext('2d'); x.drawImage(base.image, 0, 0, w, h); x.drawImage(im, 0, 0, w, h);
      const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = base.wrapS; t.wrapT = base.wrapT; t.anisotropy = 4;
      const mt = new THREE.Texture(im); mt.flipY = false; mt.needsUpdate = true;
      o.material.map = t; o.material.needsUpdate = true;
      RU.uUm.value = mt; RU.uUn.value = 1;
      disposables.push(t, mt);
    };
    im.onerror = () => console.warn('uni load', url);
    im.src = url;
  }

  /* 다리 2관절 IK: 엉덩이에서 발목 목표까지, 무릎은 pole 쪽으로 */
  const _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _h = new THREE.Vector3(), _f = new THREE.Vector3(), _k = new THREE.Vector3(), _p = new THREE.Vector3(), _dir = new THREE.Vector3();
  function leg(side, footLocal, pole, toeDir) {
    const T = B[side + 'Thigh'], C = B[side + 'Calf'], F = B[side + 'Foot'];
    T.getWorldPosition(_h);
    _f.copy(footLocal); body.localToWorld(_f);
    _dir.subVectors(_f, _h); let d = _dir.length(); _dir.divideScalar(d);
    d = Math.min(d, (LT + LC) * 0.999);
    const cosA = Math.max(-1, Math.min(1, (LT * LT + d * d - LC * LC) / (2 * LT * d)));
    _p.copy(pole).addScaledVector(_dir, -pole.dot(_dir)).normalize();
    _k.copy(_h).addScaledVector(_dir, LT * cosA).addScaledVector(_p, LT * Math.sqrt(1 - cosA * cosA));
    aim(T, C, _t1.subVectors(_k, _h));
    C.getWorldPosition(_k);
    aim(C, F, _t2.subVectors(_f, _k));
    aim(F, B[side + 'ToeBase'], toeDir);
  }

  const dir = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(body.getWorldQuaternion(_qw)).normalize();
  const fL = new THREE.Vector3(), fR = new THREE.Vector3();
  /* 꾸미기 값: 인게임처럼 매 프레임 set 을 부른다 — 헤어 모델이 늦게 오면(WAIT) 그때 기본 헤어로 다시 꾸며짐 */
  const PSET = { hairId: LOOK.hairId, hairCol: LOOK.hairCol, skin: LOOK.skin, headSkin: LOOK.skin, faceKey: 'std', drawFace: drawFace };

  /* 자연스러운 움직임: 입력값은 바로 쓰지 않고 스프링(임계 감쇠)으로 0.15~0.3초에 걸쳐 따라가게 한다 → 자세가 툭툭 바뀌지 않음
     [값, 속도, 빠르기 w] — w 가 클수록 빨리 따라감 */
  const SP = { crouch: [0.5, 0, 10], lean: [0, 0, 7], turn: [0, 0, 6], pump: [0, 0, 16], air: [0, 0, 8], fall: [0, 0, 5] };
  const spring = (k, x, dt) => { const s = SP[k], w = s[2]; s[1] += (w * w * (x - s[0]) - 2 * w * s[1]) * dt; s[0] += s[1] * dt; return s[0]; };
  /* 상체·팔은 앞 프레임 자세와 한 번 더 섞어 잔떨림(물 높이·너울)을 거른다 */
  const UPPER = ['Spine01', 'Spine02', 'NeckTwist01', 'L_Upperarm', 'L_Forearm', 'R_Upperarm', 'R_Forearm'], PREV = {};
  /* 숨 쉬듯 불규칙한 작은 흔들림(서로 안 맞는 주기 둘을 섞음) */
  const wob = (t, a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.3) * 0.4;
  const mix3 = (a, b, k) => a.lerp(b, k).normalize();

  return {
    root,
    get ready() { return ready; },
    /* 자세. g = { crouch 0~1 무릎 굽힘, lean -1~1 무게중심(+ = 가슴 쪽), turn -1~1 도는 쪽(+ = 가슴 쪽으로 돎), pump 0~1, air bool, fall bool }
       t 시간, dt 프레임 간격 */
    pose(g, t, dt) {
      if (!ready) return;
      dt = Math.min(dt || 1 / 60, 0.05);
      const c = spring('crouch', g.crouch, dt), ln = spring('lean', g.lean, dt), tn = spring('turn', g.turn, dt);
      const pm = spring('pump', g.pump, dt), ai = spring('air', g.air ? 1 : 0, dt), fl = Math.max(0, Math.min(1, spring('fall', g.fall ? 1 : 0, dt)));
      for (const n in REST) B[n].quaternion.copy(REST[n]);
      /* 엉덩이: 굽힐수록 내려가고, 무게중심 쪽(가슴/등)으로 옮기고, 도는 쪽 발에 조금 더 실음 → 다리 IK 가 무릎을 알아서 다르게 굽힘 */
      model.position.y = crouch0 - (0.28 + 0.32 * c);
      model.position.z = MZ0 + 0.09 * ln - 0.04 * fl;
      model.position.x = MX0 + 0.05 * tn;
      root.updateMatrixWorld(true);

      /* 상체: 숙임 + 무게중심 + 도는 쪽으로 어깨를 먼저 돌림(노즈 쪽 x) · 넘어지면 등 쪽으로 젖혀짐 */
      const n1 = wob(t, 1.1, 2.7) * 0.04;
      const torso = dir(0.12 + 0.12 * tn, 1, 0.22 + 0.22 * c + 0.55 * ln + n1 - 0.9 * fl);
      aim(B.Spine01, B.Spine02, torso);
      aim(B.Spine02, B.NeckTwist01, dir(0.2 + 0.15 * tn, 1, 0.12 + 0.15 * c + 0.45 * ln - 0.6 * fl));
      /* 머리: 가는 쪽(노즈)을 보며 몸이 기울어도 수평을 지키려 함 */
      aim(B.NeckTwist01, B.Head, dir(0.3 + 0.2 * tn, 1, 0.05 - 0.25 * ln));

      /* 팔: 앞팔은 노즈 쪽, 뒷팔은 테일 쪽으로 벌려 균형. 도는 쪽으로 앞팔이 먼저 감(리드), 펌핑 땐 팔이 내려갔다 올라옴,
         공중에선 양팔을 위로 벌림, 넘어지면 허우적거림 */
      const sw = wob(t, 1.7, 3.1) * 0.1, up = 0.55 * ai - 0.35 * pm;
      const la = dir(1, -0.45 + sw + up, 0.3 + 0.55 * tn), lf = dir(1, -0.12 + sw + up * 0.8, 0.5 + 0.5 * tn);
      const ra = dir(-1, -0.35 - sw + up, 0.2 - 0.35 * tn), rf = dir(-0.8, -0.5 - sw + up * 0.8, 0.4 - 0.3 * tn);
      if (fl > 0.01) {
        const f1 = Math.sin(t * 9) * 0.8, f2 = Math.cos(t * 7.3) * 0.8;
        mix3(la, dir(0.6 + f1 * 0.3, 1, -0.3 + f2), fl); mix3(lf, dir(0.5, 0.8 + f2 * 0.4, f1), fl);
        mix3(ra, dir(-0.6 + f2 * 0.3, 1, -0.3 - f1), fl); mix3(rf, dir(-0.5, 0.8 - f1 * 0.4, f2), fl);
      }
      aim(B.L_Upperarm, B.L_Forearm, la); aim(B.L_Forearm, B.L_Hand, lf);
      aim(B.R_Upperarm, B.R_Forearm, ra); aim(B.R_Forearm, B.R_Hand, rf);

      const k = 1 - Math.exp(-dt * 16);
      for (const n of UPPER) { const b = B[n]; if (!b) continue; if (PREV[n]) b.quaternion.slerpQuaternions(PREV[n], b.quaternion, k); else PREV[n] = new THREE.Quaternion(); PREV[n].copy(b.quaternion); }
      root.updateMatrixWorld(true);

      /* 다리: 발목 목표는 보드 위 앞뒤(공중에선 보드째 끌어올려 무릎이 더 접힘), 무릎은 가슴 쪽, 발끝은 가슴 쪽(앞발은 노즈로 조금) */
      fL.set(0.34, ankleH, -0.02); fR.set(-0.34, ankleH, -0.02);
      const pole = dir(0.08 * tn, 0, 1);
      leg('L_', fL, pole, dir(0.35, 0, 1));
      leg('R_', fR, pole, dir(-0.1, 0, 1));
    },
    tick(now) { if (parts) try { parts.set(PSET); parts.tick(now); } catch (e) { } },
    dispose() {
      scene.remove(root);
      if (parts) try { parts.free(); } catch (e) { }
      disposables.forEach(d => d.dispose());
    },
  };
}
