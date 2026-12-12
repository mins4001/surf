/* rider.js — 선수 모델(맞드라이브 stick.glb 사본) + 서핑보드 + 서핑 자세.
   모델은 자동 리깅이라 뼈마다 로컬 축이 제각각이다 → 각도를 숫자로 돌리지 않고
   「이 뼈가 월드에서 저 방향을 향하게」 겨누기(aim) + 다리 2관절 IK로 자세를 만든다.
   보드 좌표: +x 노즈, +y 위, +z 선수 가슴 방향(해변 쪽). 왼발이 노즈 쪽(레귤러). */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_URL = './assets/p3d/stick.glb?v=1';
const HEIGHT = 1.7;        /* 선수 키 m */
const DECK = 0.045;        /* 보드 윗면 높이 */
const OUTLINE_W = 0.012;   /* 윤곽선 두께 m */
const ANKLE = 0.08;        /* 발목 뼈 높이(발바닥에서) m */

/* 3단 툰 명암 — 출처: 맞드라이브 p3d-stick.js ramp */
const ramp = (() => { const d = new Uint8Array([205, 205, 205, 255, 232, 232, 232, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();

/* 옷 명암: 짙은 색만 빛 반대쪽을 2단으로 어둡게 — 출처: 맞드라이브 p3d-stick.js clothShade */
function clothShade(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `#if NUM_DIR_LIGHTS > 0
  { vec3 c3 = diffuseColor.rgb; float mx = max(c3.r, max(c3.g, c3.b)), mn = min(c3.r, min(c3.g, c3.b));
    float ck = mix(.6, 1., smoothstep(.3, .5, mx > .02 ? (mx - mn) / mx : 0.)), nl = dot(normalize(normal), directionalLights[0].direction);
    outgoingLight *= mix(1., nl < -.05 ? .68 : (nl < .35 ? .85 : 1.), ck); }
  #endif
  #include <opaque_fragment>`);
}

/* 뼈대로 움직인 뒤 법선 방향으로 부풀린 검은 껍데기(뒷면만) — 출처: 맞드라이브 p3d-stick.js outlineMat */
function outlineMat(th) {
  const m = new THREE.MeshBasicMaterial({ color: 0x0c0614, side: THREE.BackSide });
  m.onBeforeCompile = sh => { sh.uniforms.th = { value: th }; sh.vertexShader = 'uniform float th;\n' + sh.vertexShader.replace('#include <skinning_vertex>', '#include <skinning_vertex>\ntransformed += normalize(objectNormal) * th;'); };
  return m;
}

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
  const ink = new THREE.MeshBasicMaterial({ color: '#0c0614', side: THREE.BackSide });
  const sgeo = new THREE.BoxGeometry(1.5, 0.004, 0.07);
  disposables.push(geo, sgeo, body, stripe, ink);
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, body);
  const o = new THREE.Mesh(geo, ink); o.scale.set(1.025, 1.4, 1.06);
  const st = new THREE.Mesh(sgeo, stripe); st.position.set(-0.05, DECK + 0.002, 0);
  g.add(m, o, st);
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

  let ready = false, B = {}, REST = {}, model = null, crouch0 = 0, ankleH = 0.08, LT = 0, LC = 0;
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();

  new GLTFLoader().load(MODEL_URL, gl => {
    model = gl.scene;
    let skinned = null;
    model.traverse(o => {
      if (o.isBone) B[o.name] = o;
      if (o.isSkinnedMesh) {
        skinned = o;
        const map = o.material.map;
        o.material.dispose();
        o.material = new THREE.MeshToonMaterial({ map, gradientMap: ramp });
        o.material.onBeforeCompile = clothShade;
        o.frustumCulled = false;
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

    if (skinned) {
      const sc = new THREE.Vector3().setFromMatrixScale(skinned.matrixWorld).x;
      const hull = new THREE.SkinnedMesh(skinned.geometry, outlineMat(OUTLINE_W / sc));
      hull.bind(skinned.skeleton, skinned.bindMatrix); hull.frustumCulled = false;
      skinned.parent.add(hull); disposables.push(hull.material);
    }
    for (const n in B) REST[n] = B[n].quaternion.clone();
    ankleH = ANKLE;
    LT = P('L_Calf').distanceTo(P('L_Thigh'));
    LC = P('L_Foot').distanceTo(P('L_Calf'));
    crouch0 = model.position.y;
    ready = true;
  }, undefined, e => console.warn('rider load', e));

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

  return {
    root,
    get ready() { return ready; },
    /* 자세: crouch 0~1(무릎 굽힘), lean -1~1(+ = 가슴 쪽으로 기울기), t 시간(팔 흔들림) */
    pose(crouch, lean, t) {
      if (!ready) return;
      for (const n in REST) B[n].quaternion.copy(REST[n]);
      model.position.y = crouch0 - (0.3 + 0.3 * crouch);
      root.updateMatrixWorld(true);

      /* 상체: 앞으로 숙이고 노즈 쪽으로 살짝 비틀기 · lean 은 무게중심(가슴/등 쪽) */
      const torso = dir(0.12, 1, 0.2 + 0.2 * crouch + 0.6 * lean);
      aim(B.Spine01, B.Spine02, torso);
      aim(B.Spine02, B.NeckTwist01, dir(0.18, 1, 0.12 + 0.15 * crouch + 0.5 * lean));
      aim(B.NeckTwist01, B.Head, dir(0.25, 1, 0.1));

      /* 팔: 앞팔은 노즈 쪽, 뒷팔은 테일 쪽으로 벌려 균형 */
      const sw = Math.sin(t * 1.7) * 0.12;
      aim(B.L_Upperarm, B.L_Forearm, dir(1, -0.45 + sw, 0.35));
      aim(B.L_Forearm, B.L_Hand, dir(1, -0.15 + sw, 0.55));
      aim(B.R_Upperarm, B.R_Forearm, dir(-1, -0.35 - sw, 0.2));
      aim(B.R_Forearm, B.R_Hand, dir(-0.8, -0.55 - sw, 0.45));

      /* 다리: 발목 목표는 보드 위 앞뒤, 무릎은 가슴 쪽, 발끝은 가슴 쪽(앞발은 노즈로 조금) */
      fL.set(0.34, ankleH, -0.02); fR.set(-0.34, ankleH, -0.02);
      const pole = dir(0, 0, 1);
      leg('L_', fL, pole, dir(0.35, 0, 1));
      leg('R_', fR, pole, dir(-0.1, 0, 1));
    },
    dispose() {
      scene.remove(root);
      disposables.forEach(d => d.dispose());
    },
  };
}
