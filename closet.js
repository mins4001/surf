/* closet.js — b14 꾸미기: 유니폼 색 · 헤어스타일 · (b17) 보드 색. 고른 값은 폰에 저장(surf.look).
   썸네일은 그림 파일이 아니라 지금 선수 모델을 그 착장으로 잠깐 바꿔 찍은 실제 착장 샷이다:
   보드째 선수를 원점으로 옮겨 썸네일 장면(고정 낮 조명)에서 화면 한 귀퉁이에 그리고, 같은 순간 2D 캔버스로 복사한 뒤 원래대로 돌린다.
   (메인 화면은 이어서 전체를 다시 그리므로 깜빡임 없음) 헤어는 모델(glb)이 다 온 뒤에 찍는다.
   헤어 목록 = 맞드라이브 상점 헤어(이름 그대로, 선수 전용 pro* 제외), 모델은 assets/p3d/hair 사본 */
import * as THREE from 'three';
import { UNIS, BOARDS } from './rider.js?v=17';

export const HAIRS = [
  ['hair:std', '기본 짧은 머리'], ['hair:crop', '크롭컷'], ['hair:twoblock', '투블럭'], ['hair:part', '가르마펌'], ['hair:regent', '리젠트'],
  ['hair:pompadour', '로큰롤'], ['hair:spike', '스파이크'], ['hair:mohawk', '모히칸'], ['hair:bowl', '바가지'], ['hair:thunder', '천둥 날개'],
  ['hair:afro', '뭉게구름'], ['hair:bald', '반짝 민머리'], ['hair:bob', '단발'], ['hair:wolf', '울프컷'], ['hair:long', '사이드뱅 장발'],
  ['hair:straight', '긴 생머리'], ['hair:hime', '히메컷'], ['hair:wave', '웨이브 장발'], ['hair:bun', '번'], ['hair:topknot', '닌자 상투'],
  ['hair:pony', '하이 포니테일'], ['hair:lowpony', '로우 포니테일'], ['hair:twin', '양갈래'], ['hair:twintail', '트윈테일'], ['hair:braid', '땋은 머리'],
  ['hair:dumpling', '쌍경단'], ['hair:drill', '공주 드릴'],
].map(([id, name]) => ({ id, name }));

const KEY = 'surf.look';
const TW = 168; /* 썸네일 캔버스 px */
export function loadLook() {
  let L = {}; try { L = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (_) { }
  return { uni: UNIS.some(u => u.id === L.uni) ? L.uni : 'black', hair: HAIRS.some(h => h.id === L.hair) ? L.hair : 'hair:std', board: BOARDS.some(b => b.id === L.board) ? L.board : BOARDS[0].id };
}

export function createCloset({ renderer, rider, scene, root: el }) {
  const look = loadLook();
  rider.setUni(look.uni); rider.setHair(look.hair); rider.setBoard(look.board);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(look)); } catch (_) { } };

  /* ---- 화면: 탭(유니폼·헤어) + 썸네일 칸 ---- */
  const grid = el.querySelector('.grid'), tabs = [...el.querySelectorAll('.tab')];
  let tab = 'uni';
  const cells = { uni: new Map(), hair: new Map(), board: new Map() };
  const LISTS = { uni: UNIS, hair: HAIRS, board: BOARDS };
  function build() {
    grid.textContent = '';
    const list = LISTS[tab], cur = look[tab];
    for (const it of list) {
      let c = cells[tab].get(it.id);
      if (!c) {
        c = document.createElement('button'); c.className = 'cell';
        c.innerHTML = `<span class="ph"><canvas width="${TW}" height="${TW}"></canvas>${tab !== 'hair' ? `<i class="sw" style="background:${it.shirt || it.body}"></i>` : ''}</span><span class="nm"></span>`;
        c.querySelector('.nm').textContent = it.name;
        c.addEventListener('click', () => pick(it.id));
        cells[tab].set(it.id, c);
      }
      c.classList.toggle('on', it.id === cur);
      grid.appendChild(c);
    }
    tabs.forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
  }
  for (const k of ['board', 'hair', 'uni']) { tab = k; build(); } /* 칸은 미리 다 만들어 둔다(안 보이는 탭 썸네일도 미리 찍게) */
  tabs.forEach(t => t.addEventListener('click', () => { if (tab !== t.dataset.tab) { tab = t.dataset.tab; build(); grid.scrollTop = 0; } }));
  function pick(id) {
    const k = tab;
    if (look[k] === id) return;
    look[k] = id;
    if (k === 'uni') { rider.setUni(id); queueAll('hair'); queueAll('board'); }
    else if (k === 'hair') { rider.setHair(id); queueAll('uni'); queueAll('board'); }
    else { rider.setBoard(id); queueAll('uni'); } /* 유니폼 썸네일(몸 전체)에도 발밑 보드가 걸려 보이므로 다시 찍음 */
    save();
    for (const [i, c] of cells[k]) c.classList.toggle('on', i === id);
  }

  /* ---- 썸네일 찍기 ---- */
  const tScene = new THREE.Scene();
  tScene.add(new THREE.HemisphereLight('#ffffff', '#cfe6ff', 2.2));
  const tSun = new THREE.DirectionalLight('#ffffff', 1.4); tSun.position.set(4, 7, 6); tScene.add(tSun);
  const tCam = new THREE.PerspectiveCamera(26, 1, 0.05, 50);
  const BG = new THREE.Color('#dcebf6');
  const _q2 = new THREE.Quaternion(), _f = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _z1 = new THREE.Vector3(0, 0, 1), _box = new THREE.Box3(), _c = new THREE.Vector3(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _d = new THREE.Vector3(), _vp = new THREE.Vector4(), _sz = new THREE.Vector2(), _cc = new THREE.Color();
  let queue = [], open = false;
  function queueAll(k) {
    const list = LISTS[k];
    queue = queue.filter(q => q.k !== k);
    for (const it of list) queue.push({ k, id: it.id, tries: 0 });
  }
  queueAll('uni'); queueAll('hair'); queueAll('board');

  function shot(job) {
    const cell = cells[job.k].get(job.id); if (!cell) return true; /* 칸이 아직 없으면 나중에 */
    const keepU = rider.uni, keepH = rider.hair, keepB = rider.board;
    if (job.k !== 'hair') { if (!rider.hairReady(keepH)) return false; if (job.k === 'uni') rider.setUni(job.id); else rider.setBoard(job.id); } /* 지금 헤어 모델이 오기 전엔 기다림 */
    else {
      if (!rider.hairReady(job.id)) { if (!job.tries) { rider.setHair(job.id); rider.setHair(keepH); } return false; } /* 처음 한 번만 끼워 봐서 모델 받기 시작 */
      rider.setHair(job.id);
    }
    const root = rider.root, par = root.parent;
    _p.copy(root.position); _q.copy(root.quaternion);
    root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
    /* 구도: 상자를 재서 맞춤 — 유니폼은 선수 몸 전체(보드 빼고), 헤어는 머리(+머리카락) 상자에 어깨까지 조금 더.
       선수는 가슴(+z)이 앞, 고개는 노즈(+x) 쪽 → 앞에서 노즈 쪽으로 돌아 본다 */
    const hair = job.k === 'hair', brd = job.k === 'board';
    _box.setFromObject(hair ? rider.headGroup : brd ? rider.root : rider.bodyGroup, true);
    if (hair) _box.min.y -= (_box.max.y - _box.min.y) * 0.35;
    _box.getCenter(_c); _box.getSize(_s);
    const half = brd ? Math.max(_s.y, _s.x * 0.62, _s.z * 0.62) * 0.5 * 1.04 : Math.max(_s.y, _s.x * 0.8, _s.z * 0.8) * 0.5 * (hair ? 1.12 : 1.08);
    /* 얼굴 방향 = 머리 틀 +Z(시선). 헤어는 얼굴 정면에서 옆으로 25° 돈 3/4 구도, 유니폼은 얼굴과 가슴(+z) 사이 */
    rider.headGroup.getWorldQuaternion(_q2); _f.set(0, 0, 1).applyQuaternion(_q2); _f.y = 0; _f.normalize();
    if (hair) _d.copy(_f).applyAxisAngle(_up, 0.45); else _d.copy(_f).add(_z1).normalize();
    _d.y = hair ? 0.12 : 0.16; _d.normalize();
    if (brd) _d.set(0.25, 0.55, 1).normalize(); /* 보드: 선수째 가슴 쪽 위에서 비스듬히 — 보드 윗면과 착장이 함께 보이게 */
    tCam.position.copy(_c).addScaledVector(_d, half / Math.tan(THREE.MathUtils.degToRad(tCam.fov / 2)) + _s.z * 0.5);
    tCam.lookAt(_c);
    tScene.add(root);
    const px = Math.min(TW * 2, renderer.getDrawingBufferSize(_sz).x, _sz.y), pr = renderer.getPixelRatio(), w = px / pr;
    renderer.getViewport(_vp); renderer.getClearColor(_cc); const ca = renderer.getClearAlpha();
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, w, w); renderer.setScissor(0, 0, w, w); renderer.setScissorTest(true);
    renderer.setClearColor(BG, 1); renderer.clear();
    renderer.render(tScene, tCam);
    const g = cell.querySelector('canvas').getContext('2d');
    g.drawImage(renderer.domElement, 0, _sz.y - px, px, px, 0, 0, TW, TW);
    renderer.setScissorTest(false); renderer.setViewport(_vp); renderer.setClearColor(_cc, ca);
    if (par) par.add(root);
    root.position.copy(_p); root.quaternion.copy(_q); root.updateMatrixWorld(true);
    if (job.k === 'uni') rider.setUni(keepU); else if (job.k === 'board') rider.setBoard(keepB); else rider.setHair(keepH);
    cell.classList.add('ok');
    return true;
  }

  return {
    look,
    get open() { return open; },
    show(v) { open = v; el.classList.toggle('off', !v); if (v) build(); },
    /* 매 프레임(메인 그리기 전): 열려 있을 때 썸네일 몇 장씩. 선수 모델이 준비된 뒤에만 */
    tick() {
      if (!open || !rider.ready || !rider.hasHead || !queue.length) return;
      queue.sort((a, b) => (b.k === tab) - (a.k === tab)); /* b17 보고 있는 탭부터(안정 정렬이라 탭 안 순서는 그대로) */
      for (let n = 0, i = 0; n < 2 && i < queue.length;) {
        const j = queue[i];
        if (shot(j)) { queue.splice(i, 1); n++; } else { if (!j.tries) n++; j.tries++; i++; }
      }
    },
  };
}
