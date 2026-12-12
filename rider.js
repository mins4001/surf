/* rider.js — 선수 모델(맞드라이브 인게임 선수: stick.glb + 3D 머리·표정·헤어·몸 색 바꾸기) + 서핑보드 + 서핑 자세.
   인게임 조립(p3d-stick.js build·prepBody·partsSet)을 기본 선수(꾸미기 없음) 기준으로 옮겼다. 부품은 p3d-parts.js 사본.
   모델은 자동 리깅이라 뼈마다 로컬 축이 제각각이다 → 각도를 숫자로 돌리지 않고
   「이 뼈가 월드에서 저 방향을 향하게」 겨누기(aim) + 다리 2관절 IK로 자세를 만든다.
   보드 좌표: +x 노즈, +y 위, +z 선수 가슴 방향(해변 쪽). 왼발이 노즈 쪽(레귤러). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { mkParts, mkRecolor, texStats, headFit, hemSplit, shoeLine, hairReady } from './p3d-parts.js?v=1';

const MODEL_URL = './assets/p3d/stick.glb?v=1';
const HEIGHT = 1.5;        /* 발~머리 가운데 높이 m (원래 머리는 숨기고 구형 머리를 얹으므로 키는 약 1.7) */
const DECK = 0.045;        /* 보드 윗면 높이 */
const ANKLE = 0.08;        /* 처음 바닥 맞춤용 발목 뼈 높이 어림 m — 실제 발 맞춤은 불러온 뒤 신발 정점으로 잰다(FT) */
const DECKTOP = 0.037;     /* 보드 윗면 높이(보드 좌표) */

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
/* b14 꾸미기: 유니폼 색. black = 기본(구운 무늬 t8), 나머지는 모델 기본 그림에 색만 바꿔 입힘(셔츠·소매·테두리·반바지) */
export const UNIS = [
  { id: 'black', name: '블랙', shirt: '#0d0d0f', sleeve: '#141416', trim: '#f2f2f2', shorts: '#3a3f52' },
  { id: 'red', name: '빨강', shirt: '#d8262e', sleeve: '#c41f27', trim: '#ffffff', shorts: '#1f2130' },
  { id: 'blue', name: '파랑', shirt: '#1f4fd1', sleeve: '#1a45bb', trim: '#ffffff', shorts: '#17214a' },
  { id: 'sky', name: '하늘', shirt: '#5cbcf2', sleeve: '#4aa9e0', trim: '#ffffff', shorts: '#23507c' },
  { id: 'yellow', name: '노랑', shirt: '#ffd02a', sleeve: '#f2c11c', trim: '#1b1b22', shorts: '#1b1b22' },
  { id: 'green', name: '초록', shirt: '#1f9b5a', sleeve: '#198a4f', trim: '#ffffff', shorts: '#133c2b' },
  { id: 'orange', name: '주황', shirt: '#ff7a1f', sleeve: '#ef6c12', trim: '#ffffff', shorts: '#2a2a33' },
  { id: 'pink', name: '분홍', shirt: '#ff86b4', sleeve: '#f272a4', trim: '#ffffff', shorts: '#3b2a42' },
  { id: 'purple', name: '보라', shirt: '#7a4ad8', sleeve: '#6a3dc4', trim: '#ffffff', shorts: '#251a45' },
  { id: 'white', name: '화이트', shirt: '#f4f4f6', sleeve: '#e6e6ec', trim: '#1b1b22', shorts: '#2c3040' },
];

/* b17 보드 색: 판(body) + 가운데 줄(stripe). 첫 칸이 기본 */
export const BOARDS = [
  { id: 'yellow', name: '노랑', body: '#ffd23f', stripe: '#ff5a3d' },
  { id: 'red', name: '빨강', body: '#e8333b', stripe: '#ffffff' },
  { id: 'blue', name: '파랑', body: '#2f6fe0', stripe: '#ffd23f' },
  { id: 'sky', name: '하늘', body: '#6fcfff', stripe: '#ffffff' },
  { id: 'green', name: '초록', body: '#35b86a', stripe: '#f7f3e3' },
  { id: 'orange', name: '주황', body: '#ff8a2a', stripe: '#1b1b22' },
  { id: 'pink', name: '분홍', body: '#ff8fb8', stripe: '#ffffff' },
  { id: 'purple', name: '보라', body: '#7a4ad8', stripe: '#ffd23f' },
  { id: 'white', name: '화이트', body: '#f4f4f6', stripe: '#2f6fe0' },
  { id: 'black', name: '블랙', body: '#1d1d24', stripe: '#ff5a3d' },
];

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
  g.userData.mats = { body, stripe };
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

  let PELH = 0.8;
  let boardId = 'yellow';
  let uniId = 'black', baseMap = null, uniMap = null;
  let calibN = 0, FT = { L_: { sole: ANKLE, down: 0 }, R_: { sole: ANKLE, down: 0 } }, MX0 = 0, MZ0 = 0, bodyMesh = null, ready = false, B = {}, REST = {}, model = null, crouch0 = 0, ankleH = 0.08, LT = 0, LC = 0, HM = null, BASEC = null, parts = null, HGr = null;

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
    /* b15: 재는 동안 보드를 원점·수평에 둔다(월드 Y 로 높이를 재므로, 불러온 순간 보드가 파도 비탈에 기울어 있으면 엉덩이·발 자리가 틀어졌음) */
    const rp0 = root.position.clone(), rq0 = root.quaternion.clone();
    root.position.set(0, 0, 0); root.quaternion.identity(); body.quaternion.identity(); root.updateMatrixWorld(true);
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
      B.Head.add(HG); HGr = HG;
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
      baseMap = bodyMesh.material.map;
      applyUni();
      wearUni(bodyMesh, LOOK.uni.url);
    }
    for (const n in B) REST[n] = B[n].quaternion.clone();
    const LT0 = P('L_Calf').distanceTo(P('L_Thigh')) / body.getWorldScale(new THREE.Vector3()).y;
    /* 발 맞춤 재기(쉬는 자세): 발목 뼈 → 신발 바닥 높이(sole), 발목→발끝 뼈가 바닥면에서 아래로 기운 각(down).
       이걸 모르면 발끝을 수평으로 겨눌 때 앞꿈치가 들리고, 발목 높이 어림이 틀려 발이 보드에서 뜸 */
    try {
      /* 쉬는 자세는 오른발이 들려 있어서(6cm) 바인드 자세(양발 평평)에서 잰다: 뼈 바인드 자리 = boneInverses 의 역, 정점 = 위치 × bindMatrix */
      const sk = bodyMesh.skeleton, bi = n => sk.bones.findIndex(b => b.name === n), bm = n => sk.boneInverses[bi(n)].clone().invert();
      const bp = n => new THREE.Vector3().setFromMatrixPosition(bm(n)), br = n => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(bm(n)));
      const upB = bp('NeckTwist01').sub(bp('Pelvis')).normalize(), sc = LT0 / bp('L_Calf').distanceTo(bp('L_Thigh'));
      const fp = { L_: bp('L_Foot'), R_: bp('R_Foot') }, lo = { L_: 1e9, R_: 1e9 }, ga = bodyMesh.geometry.attributes, v = new THREE.Vector3();
      for (let i = 0; i < ga.position.count; i++) { if (ga.aPart.getX(i) !== 4) continue;
        v.fromBufferAttribute(ga.position, i).applyMatrix4(bodyMesh.bindMatrix);
        const sd = v.distanceToSquared(fp.L_) < v.distanceToSquared(fp.R_) ? 'L_' : 'R_'; lo[sd] = Math.min(lo[sd], v.dot(upB)); }
      for (const sd of ['L_', 'R_']) { const d = bp(sd + 'ToeBase').sub(fp[sd]), dy = d.dot(upB), dh = d.addScaledVector(upB, -dy).length();
        /* up: 바닥 위쪽이 발 뼈 안에서 어느 방향인지 — 발 롤 맞춤에 씀 */
        FT[sd] = { sole: lo[sd] < 1e8 ? (fp[sd].dot(upB) - lo[sd]) * sc : ANKLE, down: Math.atan2(-dy, dh), up: upB.clone().applyQuaternion(br(sd + 'Foot').invert()) }; }
      if (/[?&]sole/.test(location.search)) console.log('FT', JSON.stringify({ L: [FT.L_.sole, FT.L_.down], R: [FT.R_.sole, FT.R_.down] }));
    } catch (e) { console.warn('foot fit', e); }
    ankleH = ANKLE;
    LT = P('L_Calf').distanceTo(P('L_Thigh'));
    LC = P('L_Foot').distanceTo(P('L_Calf'));
    crouch0 = model.position.y; MX0 = model.position.x; MZ0 = model.position.z;
    PELH = body.worldToLocal(P('Pelvis')).y - crouch0; /* b15 엎드릴 때 엉덩이 자리 맞춤용(발 기준 엉덩이 높이, 몸 안 좌표) */
    root.position.copy(rp0); root.quaternion.copy(rq0); root.updateMatrixWorld(true);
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
      uniMap = t; RU.uUm.value = mt; applyUni();
      disposables.push(t, mt);
    };
    im.onerror = () => console.warn('uni load', url);
    im.src = url;
  }

  /* b14 유니폼 색 입히기: black 은 구운 무늬 그림(uniMap, 무늬 칸은 색 바꾸기 끔), 다른 색은 기본 그림(baseMap)에 색만 바꿈.
     그림만 바꿔 끼우므로 셰이더를 다시 만들지 않는다(썸네일 찍을 때 잠깐 바꿨다 돌려도 됨) */
  function applyUni() {
    const U = UNIS.find(u => u.id === uniId) || UNIS[0], blk = U.id === 'black';
    RU.uShirt.value.set(U.shirt); RU.uSleeve.value.set(U.sleeve); RU.uTrim.value.set(U.trim); RU.uShorts.value.set(U.shorts);
    if (!bodyMesh) return;
    const m = blk && uniMap ? uniMap : baseMap;
    if (m && bodyMesh.material.map !== m) bodyMesh.material.map = m;
    RU.uUn.value = blk && uniMap ? 1 : 0;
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
  /* 발 롤 맞춤: 발끝 축을 중심으로 발을 돌려 발바닥 위쪽이 보드 위와 나란하게(안 하면 발 모서리가 보드에 박히거나 뜸) */
  const _fa = new THREE.Vector3(), _fu = new THREE.Vector3(), _fw = new THREE.Vector3(), _fq = new THREE.Quaternion();
  function levelFoot(sd) {
    const F = B[sd + 'Foot'], T = B[sd + 'ToeBase']; if (!F || !T || !FT[sd].up) return;
    F.getWorldPosition(_a); T.getWorldPosition(_b); _fa.subVectors(_b, _a).normalize();
    F.getWorldQuaternion(_qw); _fu.copy(FT[sd].up).applyQuaternion(_qw);
    body.getWorldQuaternion(_fq); _fw.set(0, 1, 0).applyQuaternion(_fq);
    _fu.addScaledVector(_fa, -_fu.dot(_fa)).normalize(); _fw.addScaledVector(_fa, -_fw.dot(_fa)).normalize();
    _q.setFromUnitVectors(_fu, _fw); _qw.premultiply(_q);
    F.parent.getWorldQuaternion(_qp); F.quaternion.copy(_qp.invert().multiply(_qw)); F.updateMatrixWorld(true);
  }
  /* 균형: 보드 좌표 방향이지만 「위」만 보드 위와 진짜 하늘 위를 k 만큼 섞는다 → 보드가 물결에 기울어도 상체는 하늘 쪽으로 버팀 */
  const _ax = new THREE.Vector3(), _ay = new THREE.Vector3(), _az = new THREE.Vector3(), UPW = new THREE.Vector3(0, 1, 0);
  const dirU = (x, y, z, k) => { body.getWorldQuaternion(_qw); _ax.set(1, 0, 0).applyQuaternion(_qw); _az.set(0, 0, 1).applyQuaternion(_qw); _ay.set(0, 1, 0).applyQuaternion(_qw).lerp(UPW, k).normalize();
    return new THREE.Vector3().addScaledVector(_ax, x).addScaledVector(_ay, y).addScaledVector(_az, z).normalize(); };
  /* 신발 바닥 재기(뼈대로 움직인 정점): 발 부위(aPart 4) 정점을 보드 좌표로 → 발마다 발끝 방향 세 칸의 가장 낮은 높이 − 보드 윗면 */
  const _sv = new THREE.Vector3(), _si = new THREE.Matrix4();
  function soleBins() {
    if (!bodyMesh) return null;
    const ga = bodyMesh.geometry.attributes, P2 = [[], []];
    root.updateMatrixWorld(true); _si.copy(root.matrixWorld).invert();
    for (let i = 0; i < ga.position.count; i += 2) { if (ga.aPart.getX(i) !== 4) continue;
      bodyMesh.getVertexPosition(i, _sv); _sv.applyMatrix4(bodyMesh.matrixWorld).applyMatrix4(_si); P2[_sv.x > 0 ? 0 : 1].push(_sv.x, _sv.y, _sv.z); }
    return P2.map(a => { if (!a.length) return [0, 0, 0]; let z0 = 1e9, z1 = -1e9; for (let i = 2; i < a.length; i += 3) { z0 = Math.min(z0, a[i]); z1 = Math.max(z1, a[i]); }
      const lo = [1e9, 1e9, 1e9]; for (let i = 0; i < a.length; i += 3) { const k = Math.min(2, Math.floor((a[i + 2] - z0) / (z1 - z0 + 1e-6) * 3)); lo[k] = Math.min(lo[k], a[i + 1]); }
      return lo.map(y => +(y - DECKTOP).toFixed(3)); });
  }
  const soleMin = () => { const b = soleBins(); return b && b.map(f => Math.min(...f)); };
  /* 발끝 방향: 보드 위 수평 방향(hx, hz)에서 쉬는 자세의 발 기울기(down)만큼 아래로 */
  const toe = (sd, hx, hz) => { const n = Math.hypot(hx, hz), d = FT[sd].down; return dir(hx / n * Math.cos(d), -Math.sin(d), hz / n * Math.cos(d)); };
  const fL = new THREE.Vector3(), fR = new THREE.Vector3();
  /* 꾸미기 값: 인게임처럼 매 프레임 set 을 부른다 — 헤어 모델이 늦게 오면(WAIT) 그때 기본 헤어로 다시 꾸며짐 */
  const PSET = { hairId: LOOK.hairId, hairCol: LOOK.hairCol, skin: LOOK.skin, headSkin: LOOK.skin, faceKey: 'std', drawFace: drawFace };

  /* 자연스러운 움직임: 입력값은 바로 쓰지 않고 스프링(임계 감쇠)으로 0.15~0.3초에 걸쳐 따라가게 한다 → 자세가 툭툭 바뀌지 않음
     [값, 속도, 빠르기 w] — w 가 클수록 빨리 따라감 */
  const SP = { crouch: [0.5, 0, 10], lean: [0, 0, 6], fore: [0, 0, 5], turn: [0, 0, 6], pump: [0, 0, 16], air: [0, 0, 8], fall: [0, 0, 5], look: [0, 0, 4], foam: [0, 0, 3] };
  const spring = (k, x, dt) => { const s = SP[k], w = s[2]; s[1] += (w * w * (x - s[0]) - 2 * w * s[1]) * dt; s[0] += s[1] * dt; return s[0]; };
  /* 상체는 앞 프레임 자세와 한 번 더 섞어 잔떨림(물 높이·너울)을 거른다. 팔은 따로 방향 스프링(아래 armSp)으로 */
  const UPPER = ['Spine01', 'Spine02', 'NeckTwist01', 'Head'], PREV = {};
  /* 팔 방향 스프링: 살짝 덜 감쇠(z<1)라 몸이 휙 돌거나 보드가 출렁이면 팔이 늦게 따라오다 조금 넘쳤다 돌아온다(여운).
     월드 방향으로 따라가므로 보드가 기울어도 팔은 관성으로 버팀 */
  const AS = {}, _sa = new THREE.Vector3();
  const armSp = (k, tgt, dt, w, z) => {
    let a = AS[k]; if (!a) a = AS[k] = { p: tgt.clone(), v: new THREE.Vector3(), o: new THREE.Vector3() };
    _sa.subVectors(tgt, a.p).multiplyScalar(w * w).addScaledVector(a.v, -2 * z * w);
    a.v.addScaledVector(_sa, dt); a.p.addScaledVector(a.v, dt);
    if (a.p.lengthSq() < 1e-6) a.p.copy(tgt);
    return a.o.copy(a.p).normalize();
  };
  /* 뼈를 자기 방향(뼈→자식) 축으로 비튼다 — 겨눈 방향은 그대로 두고 어깨·가슴만 돌림 */
  const _tw = new THREE.Vector3();
  function twist(bone, child, ang) {
    bone.getWorldPosition(_a); child.getWorldPosition(_b); _tw.subVectors(_b, _a).normalize();
    _q.setFromAxisAngle(_tw, ang); bone.getWorldQuaternion(_qw); _qw.premultiply(_q);
    bone.parent.getWorldQuaternion(_qp); bone.quaternion.copy(_qp.invert().multiply(_qw)); bone.updateMatrixWorld(true);
  }
  /* 시선: 얼굴 앞(HG 의 +Z)을 보드 좌표의 (yaw, pitch) 쪽으로 돌린다. yaw 0 = 가슴 쪽(해변), + = 노즈 쪽 */
  const _fz = new THREE.Vector3(), _gz = new THREE.Vector3();
  function gaze(yaw, pitch) {
    if (!HGr || !B.Head) return;
    HGr.getWorldQuaternion(_qw); _fz.set(0, 0, 1).applyQuaternion(_qw);
    _gz.copy(dirU(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch), 0.85));
    _q.setFromUnitVectors(_fz, _gz);
    B.Head.getWorldQuaternion(_qw); _qw.premultiply(_q);
    B.Head.parent.getWorldQuaternion(_qp); B.Head.quaternion.copy(_qp.invert().multiply(_qw)); B.Head.updateMatrixWorld(true);
  }
  /* 시선 고르기: 1~2.6초 머물다 다음 볼 곳으로 빠르게 옮김(사람 눈처럼). 거품이 가까우면 가끔 뒤를 힐끗 */
  const GZ = { t: 0, ny: 0, np: 0, glance: 0, yaw: [0.7, 0, 13], pitch: [-0.1, 0, 13] };
  const sp2 = (s, x, dt) => { const w = s[2]; s[1] += (w * w * (x - s[0]) - 2 * w * s[1]) * dt; s[0] += s[1] * dt; return s[0]; };
  let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /* 숨 쉬듯 불규칙한 작은 흔들림(서로 안 맞는 주기 둘을 섞음) */
  const wob = (t, a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.3) * 0.4;
  const mix3 = (a, b, k) => a.lerp(b, k).normalize();

  function standPose(g, t, dt) {
    const c = spring('crouch', g.crouch, dt), ln = spring('lean', g.lean, dt), tn = spring('turn', g.turn, dt), fo = spring('fore', g.fore || 0, dt);
    const pm = spring('pump', g.pump, dt), ai = spring('air', g.air ? 1 : 0, dt), fl = Math.max(0, Math.min(1, spring('fall', g.fall ? 1 : 0, dt)));
    for (const n in REST) B[n].quaternion.copy(REST[n]);
    /* 무게중심 = 엉덩이 자리. 굽힐수록 내려가고, 도는 안쪽으로 크게 옮겨(몸 전체가 기움), 가속하면 앞발 쪽으로.
       발은 보드에 붙어 있으니 다리 IK 가 무릎을 저절로 다르게 굽힘(안쪽 무릎이 더 접힘) */
    model.position.y = crouch0 - (0.28 + 0.32 * c);
    model.position.z = MZ0 + 0.24 * ln - 0.05 * fl;
    model.position.x = MX0 + 0.08 * fo + 0.03 * tn;
    root.updateMatrixWorld(true);
    /* 다리가 닿지 않을 만큼 엉덩이가 멀면 그만큼 낮춘다(발이 보드에서 뜨지 않게) */
    fL.set(0.34, DECKTOP - DECK + FT.L_.sole - 0.01, -0.02); fR.set(-0.34, DECKTOP - DECK + FT.R_.sole - 0.01, -0.02);
    let over = 0;
    for (const [sd, f] of [['L_', fL], ['R_', fR]]) { B[sd + 'Thigh'].getWorldPosition(_h); _f.copy(f); body.localToWorld(_f); over = Math.max(over, _h.distanceTo(_f) - (LT + LC) * 0.97); }
    if (over > 0) { model.position.y -= over / model.parent.getWorldScale(_t1).y; root.updateMatrixWorld(true); }

    /* 상체: 하늘 위를 6할 따라 균형(보드가 물결에 기울어도 버팀) + 숙임 + 안쪽 기울기의 나머지 + 앞뒤 무게 · 넘어지면 등 쪽으로 젖혀짐 */
    const lk = spring('look', g.look || 0, dt), fm = spring('foam', g.foam || 0, dt), spd = Math.min(1, (g.speed || 0) / 12);
    const n1 = wob(t, 1.1, 2.7) * 0.04;
    aim(B.Spine01, B.Spine02, dirU(0.1 + 0.14 * fo + 0.1 * tn, 1, 0.2 + 0.22 * c + 0.3 * ln + n1 - 0.9 * fl, 0.6));
    aim(B.Spine02, B.NeckTwist01, dirU(0.18 + 0.1 * fo + 0.12 * tn, 1, 0.1 + 0.15 * c + 0.2 * ln - 0.6 * fl, 0.7));
    /* 어깨가 도는 쪽으로 먼저 돈다(서핑 턴은 시선 → 어깨 → 보드 순서). 기본은 노즈 쪽으로 조금 열어 둠 */
    twist(B.Spine02, B.NeckTwist01, (0.22 + 0.3 * tn + 0.1 * lk) * (1 - fl));
    aim(B.NeckTwist01, B.Head, dirU(0.2 + 0.15 * tn, 1, 0.02 - 0.15 * ln, 0.85));

    /* 시선: 기본은 노즈 쪽 앞(가는 곳). 위로 갈 땐 마루를 올려다보고, 내려갈 땐 앞쪽 아래를, 공중에선 착지할 물을 본다.
       1~2.6초마다 살짝 다른 곳으로 옮기고, 거품이 가까우면 가끔 뒤(가슴 쪽)를 힐끗 본다 */
    GZ.t -= dt;
    if (GZ.t <= 0) {
      GZ.t = 1 + rnd() * 1.6; GZ.ny = (rnd() - 0.5) * 0.4; GZ.np = (rnd() - 0.5) * 0.22;
      GZ.glance = fm > 0.4 && rnd() < 0.45 ? 0.6 + rnd() * 0.3 : 0;
    }
    if (GZ.glance > 0) GZ.glance -= dt;
    let yawT = 0.75 + 0.35 * tn - 0.25 * lk + GZ.ny, pitT = -0.12 - 0.22 * lk - 0.08 * c + GZ.np;
    if (GZ.glance > 0) { yawT = -0.35; pitT = -0.05; }
    yawT = yawT * (1 - ai) + 0.4 * ai; pitT = pitT * (1 - ai) - 0.5 * ai;
    if (fl > 0.01) { yawT = yawT * (1 - fl) + Math.sin(t * 5.3) * 0.5 * fl; pitT = pitT * (1 - fl) + 0.5 * fl; }
    gaze(sp2(GZ.yaw, yawT, dt), sp2(GZ.pitch, pitT, dt));

    /* 팔: 앞팔(왼팔)은 노즈 쪽, 뒷팔(오른팔)은 테일 쪽으로 벌려 균형.
       - 도는 쪽으로 앞팔이 먼저 감(리드), 뒷팔은 반대로 감아 몸을 비튼다
       - 위로 갈 땐 앞손이 마루 쪽(등 뒤)으로, 내려갈 땐 해변 쪽으로 가리킴
       - 세게 돌면 원심력처럼 팔이 바깥으로 쏠리고, 크게 기울면 바깥 팔이 들려 균형
       - 빠르면 팔을 낮게 모음, 펌핑 땐 내렸다 휙 올림, 공중에선 양팔을 위로 벌림, 넘어지면 허우적
       - 팔꿈치는 힘을 빼면 아래로 처지고 동작할 땐 펴짐. 손끝은 느린 두 흔들림으로 떠다님 */
    const sw = wob(t, 1.7, 3.1) * 0.1, up = 0.55 * ai - 0.35 * pm, lift = 0.4 * Math.abs(ln), low = 0.18 * spd * (1 - ai);
    const act = Math.min(1, Math.abs(tn) + Math.abs(ln) * 0.6 + pm), droop = 0.25 * (1 - act);
    const hdL = wob(t + 3.7, 0.9, 2.3) * 0.08, hdR = wob(t + 1.3, 1.05, 2.1) * 0.08;
    const la = dirU(1 - 0.15 * spd, -0.45 + sw + up + lift * 0.5 - low, 0.3 + 0.55 * tn + 0.3 * ln + 0.25 * lk + hdL, 0.4);
    const lf = dirU(1, -0.12 + sw + up * 0.8 - droop - low, 0.5 + 0.5 * tn + 0.3 * ln + 0.3 * lk + hdL, 0.4);
    const ra = dirU(-1 + 0.15 * spd, -0.35 - sw + up + lift - low, 0.2 - 0.35 * tn - 0.2 * ln + hdR, 0.4);
    const rf = dirU(-0.8, -0.5 - sw + up * 0.8 + lift - droop * 0.6 - low, 0.4 - 0.3 * tn + hdR, 0.4);
    if (fl > 0.01) {
      const f1 = Math.sin(t * 9) * 0.8, f2 = Math.cos(t * 7.3) * 0.8;
      mix3(la, dir(0.6 + f1 * 0.3, 1, -0.3 + f2), fl); mix3(lf, dir(0.5, 0.8 + f2 * 0.4, f1), fl);
      mix3(ra, dir(-0.6 + f2 * 0.3, 1, -0.3 - f1), fl); mix3(rf, dir(-0.5, 0.8 - f1 * 0.4, f2), fl);
    }
    /* 위팔은 조금 무겁게(느리게), 아래팔은 더 가볍게 흔들려 채찍처럼 늦게 따라옴 */
    aim(B.L_Upperarm, B.L_Forearm, armSp('la', la, dt, 9, 0.6)); aim(B.L_Forearm, B.L_Hand, armSp('lf', lf, dt, 11, 0.45));
    aim(B.R_Upperarm, B.R_Forearm, armSp('ra', ra, dt, 9, 0.6)); aim(B.R_Forearm, B.R_Hand, armSp('rf', rf, dt, 11, 0.45));

    const k = 1 - Math.exp(-dt * 16);
    for (const n of UPPER) { const b = B[n]; if (!b) continue; if (PREV[n]) b.quaternion.slerpQuaternions(PREV[n], b.quaternion, k); else PREV[n] = new THREE.Quaternion(); PREV[n].copy(b.quaternion); }
    root.updateMatrixWorld(true);

    /* 다리: 발은 보드 위에 붙임(신발 바닥 = 보드 윗면), 무릎은 가슴 쪽 + 기우는 쪽, 발끝은 쉬는 자세 기울기 그대로 가슴 쪽(앞발은 노즈로 조금) */
    const pole = dir(0.08 * tn, 0, 1 + 0.3 * ln);
    leg('L_', fL, pole, toe('L_', 0.35, 1)); levelFoot('L_');
    leg('R_', fR, pole, toe('R_', -0.1, 1)); levelFoot('R_');
    /* 발 높이 보정: 자동 리깅이라 발목 뼈와 신발 바닥 사이가 발마다 다름(오른발 ±5cm) → 처음 몇 번은 실제로 그려진 신발 바닥을 재서 맞춘다 */
    if (calibN < 4) { calibN++; const g = soleMin(); if (g) { FT.L_.sole -= g[0] + 0.008; FT.R_.sole -= g[1] + 0.008; } /* 신발 바닥이 보드 윗면에 8mm 눌리게 */ }
  }

  /* b15 엎드린 자세: 몸 전체를 돌려(머리 → 노즈 +x, 가슴 → 보드 -y) 보드 위에 눕히고, 고개를 들어 앞을 보며
     두 팔은 번갈아 앞 → 물속으로 당김 → 뒤 → 물 위로 크게 돌려 앞으로(크롤 패들링), 다리는 테일 쪽으로 뻗고 발끝이 살짝 찰랑 */
  const QPR = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));
  const _q0 = new THREE.Quaternion(), QS_ = {}, _ms = new THREE.Vector3(), _rq = new THREE.Quaternion();
  const dirB = (x, y, z) => { root.getWorldQuaternion(_rq); return new THREE.Vector3(x, y, z).applyQuaternion(_rq).normalize(); };
  function pronePose(t, dt) {
    for (const n in REST) B[n].quaternion.copy(REST[n]);
    body.quaternion.copy(QPR);
    /* 몸 안 좌표: +y(위) → 보드 +x, +z(가슴) → 보드 -y. 엉덩이가 보드 가운데 조금 뒤(-0.22), 몸통 두께 반만큼 띄움 */
    model.position.set(MX0, -0.22 - PELH, MZ0 - 0.11);
    root.updateMatrixWorld(true);
    const ph = t * 4.6; /* 한 팔 한 바퀴 ≈ 1.37초, 두 팔은 반 바퀴 어긋남 */
    const br = Math.sin(ph * 2) * 0.03; /* 팔 저을 때 몸이 살짝 들썩 */
    /* b17 가슴·턱을 더 들어 앞을 봄 — 카메라가 머리보다 약 18° 위라 얼굴이 수평이면 고개 숙인 듯 보였음 */
    aim(B.Spine01, B.Spine02, dirB(1, 0.2 + br, 0));
    aim(B.Spine02, B.NeckTwist01, dirB(1, 0.45 + br, 0));
    aim(B.NeckTwist01, B.Head, dirB(1, 1.0, 0));
    gazeW(dirB(1, 0.5 + 0.04 * Math.sin(t * 0.9), 0.12 * Math.sin(t * 0.7)));
    for (const [sd, zs, off] of [['L_', -1, 0], ['R_', 1, Math.PI]]) {
      const a = ph + off, c = Math.cos(a), sn = Math.sin(a);
      /* 위팔: 앞(c=1) → 아래 물속(sn=1) → 뒤 → 위(돌려 오기, 높이를 줄이고 바깥으로 벌림) */
      const rec = Math.max(0, -sn); /* 물 위로 돌려 오는 몫 */
      const ua = dirB(c, -sn * (sn > 0 ? 1 : 0.45), zs * (0.28 + 0.35 * rec));
      /* 아래팔: 당길 땐 위팔과 거의 일직선, 돌려 올 땐 팔꿈치를 굽혀 손이 앞으로 먼저 */
      const fa = dirB(c * (1 - rec) + 0.8 * rec, -sn * (sn > 0 ? 1.1 : 0.2) - 0.1 * rec, zs * (0.15 + 0.15 * rec));
      aim(B[sd + 'Upperarm'], B[sd + 'Forearm'], ua); aim(B[sd + 'Forearm'], B[sd + 'Hand'], fa);
      const kick = Math.sin(t * 3.1 + off) * 0.12;
      aim(B[sd + 'Thigh'], B[sd + 'Calf'], dirB(-1, -0.03, zs * 0.08));
      aim(B[sd + 'Calf'], B[sd + 'Foot'], dirB(-1, 0.1 + kick, zs * 0.05));
      if (B[sd + 'ToeBase']) aim(B[sd + 'Foot'], B[sd + 'ToeBase'], dirB(-1, -0.25, 0));
    }
    root.updateMatrixWorld(true);
  }
  /* 시선을 월드 방향 그대로(gaze 는 보드 좌표 + 하늘 섞기라 몸을 눕히면 못 씀) */
  function gazeW(v) {
    if (!HGr || !B.Head) return;
    HGr.getWorldQuaternion(_qw); _fz.set(0, 0, 1).applyQuaternion(_qw);
    _q.setFromUnitVectors(_fz, v);
    B.Head.getWorldQuaternion(_qw); _qw.premultiply(_q);
    B.Head.parent.getWorldQuaternion(_qp); B.Head.quaternion.copy(_qp.invert().multiply(_qw)); B.Head.updateMatrixWorld(true);
  }

  return {
    root,
    get ready() { return ready; },
    /* b14 꾸미기 */
    get uni() { return uniId; },
    get hair() { return PSET.hairId; },
    setUni(id) { uniId = id; applyUni(); },
    get board() { return boardId; },
    setBoard(id) { const b = BOARDS.find(x => x.id === id) || BOARDS[0]; boardId = b.id; board.userData.mats.body.color.set(b.body); board.userData.mats.stripe.color.set(b.stripe); },
    get boardGroup() { return board; },
    setHair(id) { PSET.hairId = id; if (parts) try { parts.set(PSET); } catch (e) { } },
    hairReady: id => hairReady(id),
    get hasHead() { return !!HGr; },
    headWorld(v) { return HGr ? HGr.getWorldPosition(v) : v.set(0, 1.6, 0); },
    get headGroup() { return HGr; },
    get bodyGroup() { return body; },
    /* 자세. g = { crouch 0~1 무릎 굽힘, lean -1~1 몸 전체가 도는 안쪽으로 기우는 정도(+ = 가슴 쪽, 옆 가속도에서 옴),
       fore -1~1 앞발/뒷발 무게(+ = 앞발, 가속할 때), turn -1~1 도는 빠르기, pump 0~1, air bool, fall bool,
       look -1~1 가는 쪽(+ 아래), foam 0~1 거품이 가까운 정도, speed m/s }  t 시간, dt 프레임 간격 */
    /* b15 g.prone 0~1: 1 = 보드에 엎드려 패들링(파도 기다림), 0 = 서서 탐. 사이 값은 일어서는 중 —
       서는 자세와 엎드린 자세를 둘 다 만들어 뼈마다 섞는다(엎드림 → 상체를 밀어 올리며 무릎을 당겨 섬) */
    pose(g, t, dt) {
      if (!ready) return;
      dt = Math.min(dt || 1 / 60, 0.05);
      const pr = Math.max(0, Math.min(1, g.prone || 0));
      body.quaternion.identity(); root.updateMatrixWorld(true);
      standPose(g, t, dt);
      if (pr < 0.001) return;
      for (const n in B) (QS_[n] || (QS_[n] = new THREE.Quaternion())).copy(B[n].quaternion);
      _ms.copy(model.position);
      pronePose(t, dt);
      if (pr > 0.999) return;
      /* 섞기: 일어설 때는 먼저 상체·팔(엎드림 쪽 몫이 빨리 줄고), 다리는 조금 늦게 당겨짐 */
      const e = pr * pr * (3 - 2 * pr), eL = Math.min(1, e * 1.25);
      for (const n in B) { const leg = /Thigh|Calf|Foot|Toe/.test(n); B[n].quaternion.slerpQuaternions(QS_[n], B[n].quaternion, leg ? eL : e); }
      model.position.lerpVectors(_ms, model.position, e);
      body.quaternion.slerpQuaternions(_q0, QPR, e);
      root.updateMatrixWorld(true);
    },
    /* 시험용: 양발 신발 바닥이 보드 윗면에서 뜬 높이 m — 발마다 [뒤꿈치, 가운데, 앞꿈치] */
    soleGap() { return soleBins(); },
    tick(now) { if (parts) try { parts.set(PSET); parts.tick(now); } catch (e) { } },
    dispose() {
      scene.remove(root);
      if (parts) try { parts.free(); } catch (e) { }
      disposables.forEach(d => d.dispose());
    },
  };
}
