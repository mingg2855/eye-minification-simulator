/* app.js — 화면 조작과 그리기 연결
 *
 * 상태(state)가 바뀌면 한 프레임에 한 번 update() 가 돌면서
 *   계산(Sim) → 착용 전후 그림(Render) → 결과 숫자·표·그래프 순서로 다시 그린다.
 * 사진은 이 기기 안의 캔버스에서만 다루고 어디로도 보내지 않는다.
 */
(function () {
  'use strict';

  var Optics = window.Optics, Frames = window.Frames, FaceDetect = window.FaceDetect, SampleFace = window.SampleFace;
  var Render = window.Render, Sim = window.Sim, Charts = window.Charts, Live = window.Live;

  var MINUS = '\u2212';
  var STORE_KEY = 'eyeMinifSim.v2', OLD_STORE_KEY = 'eyeMinifSim.v1';   // v2(12/22): 보는 거리 기본 1 m, 렌즈와 눈 사이 거리 자동 추정
  var VD_DEFAULT = 12;                 // 얼굴 모양을 읽을 수 없을 때 쓰는 렌즈와 눈 사이 거리(mm)
  var MAX_SIDE = 1400;                 // 작업용 사진의 긴 변(px)
  var C_BEFORE = '#3fc3f5', C_AFTER = '#ffcf33';   // 눈 윤곽선 색(쓰기 전 / 쓴 후)
  var IRIS_MM = 11.7;   // 사람 홍채 가로 지름 평균(face-detect.js와 같은 값)
  var LENS_HINT = { '156': '기본', '160': '얇게', '167': '더 얇게', '174': '아주 얇게', '180': '유리' };   // 굴절률 단추 아래의 쉬운 말
  /* 결과 카드(저장용 그림)에 쓰는 색. 스타일시트의 --mist, --mint, --lemon, --tangerine, --blush 등과 같은 값 */
  var STICKER = ['#E6EAF6', '#7DEBC3', '#FFE14A', '#FFB65C', '#FF8FB4'];
  var CARD = { hero: '#2F5BFF', bg: '#EDF2FF', paper: '#FFFFFF', ink: '#171B33', ink2: '#4A5170', ink3: '#646B89', pop: '#FF5C93', lemon: '#FFE14A' };
  var FONT_BODY = '"Gothic A1", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';
  var displayReady = false;            // 제목 글꼴(Bagel Fat One)을 받아 왔는지

  var DEFAULTS = {
    rx: { R: { S: -4, C: 0, axis: 180 }, L: { S: -4, C: 0, axis: 180 } },
    linked: true, lensKey: '160', frameId: 's5', frameColor: 'black',
    frameScale: 1, frameDy: 0, vd: 12, vdAuto: true, camDist: 1000, pdMode: 'iris', pdMm: 63, mirrored: false,
    view: { mode: 'side', zoom: '', outline: false, pos: 50 },
    opts: { edgeBand: true, depth: true, beforeFrame: false, bevel: 1 / 3 },
    calib: {}
  };

  /* 새 화면(카메라 영상이 화면을 가득 채우고 단추가 그 위에 뜬다)을 쓴다. 예전 화면의 코드는 남겨 두었고, 아래 값을 false로 바꾸면 그 화면이 나온다 */
  var SIMPLE = true;
  document.documentElement.setAttribute('data-ui', SIMPLE ? 'simple' : 'classic');

  var state = clone(DEFAULTS);
  var photo = null;                    // { canvas, geom, kind('sample'|'user'|'camera'), irisMmPerPx, guess, detecting, flip }
  var wearPicked = {};                 // 이번에 들어와서 안경테를 직접 골랐는지, 종류(안경·선글라스)마다(고른 뒤로는 추천이 테를 바꾸지 않는다)
  var camAuto = false, camResume = false, camBlocked = false, camFailed = false;   // 시작하자마자 켜려는 중 / 화면을 떠나 꺼져서 돌아오면 다시 켤지 / 카메라를 내주지 않는 곳 / 켜다가 실패
  var statusNow = '';                  // 지금 띄운 안내 문구(카메라를 못 켰을 때의 화면에도 쓴다)
  var live = null, camStarting = false; // 카메라가 켜져 있는 동안 { prev, crop, follow, key, seen, lastDom, tPrev, said }
  var sim = null, tableRows = null;
  var geomRev = 0, loadToken = 0;
  var adjust = null;                   // 눈 위치 직접 맞추기 중일 때 { a, b, r, crop }
  var blinkTimer = null, saveTimer = null, saveNoteTimer = null, saver = null;
  var INFO_KEY = 'eyeMinifSim.shopInfo', ADMIN_PW = '0000';   // 관리자 칸에서 고친 안경 정보(이 기기에만 저장)와 그 칸의 비밀번호(시연용 잠금)
  var shopInfo = {}, shot = null;                              // shot: 찍은 뒤 화면이 떠 있는 동안 { t }. 그동안 카메라 그림은 멈춘다
  var real = null, realToken = 0, lastMeasure = null, clearArmed = null;   // 실제 안경과 비교: 안경 쓴 사진 { canvas, geom }
  var dirty = false, chartSig = '';
  var beforeCanvas = document.createElement('canvas'), afterCanvas = document.createElement('canvas');

  /* ── 작은 도구 ─────────────────────────────────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function num(v, lo, hi, def) { v = +v; return isFinite(v) ? clamp(v, lo, hi) : def; }
  function quarter(v) { return Math.round(v * 4) / 4; }
  function cent(v) { return Math.round(v * 100) / 100 || 0; }
  /* SVG 요소에는 hidden 속성(property)이 없어서 attribute 로 다룬다 */
  function setHidden(el, on) { if (on) el.setAttribute('hidden', ''); else el.removeAttribute('hidden'); }
  function narrow() { return window.matchMedia && window.matchMedia('(max-width: 699px)').matches; }
  function twoColumns() { return window.matchMedia && window.matchMedia('(min-width: 1000px)').matches; }   /* 스타일시트의 PC 배치 기준과 같다 */

  function h(tag, attrs, kids) {
    var e = document.createElement(tag), k;
    for (k in (attrs || {})) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function em(text) { return h('em', { text: text }); }

  function fmtD(v) { return Charts.fmtD(v); }
  function fmtNum(v) { return (v < 0 ? MINUS : '') + Math.abs(v).toFixed(2); }
  /* 축소율(0~1)을 "−6.9%" 꼴로. 음수(확대)면 + 로 적는다. */
  function fmtChange(minif, digits) {
    var d = digits == null ? 1 : digits, p = minif * 100, lim = 0.5 * Math.pow(10, -d);
    if (Math.abs(p) < lim) return (0).toFixed(d) + '%';
    return (p > 0 ? MINUS : '+') + Math.abs(p).toFixed(d) + '%';
  }
  function fmtPct(minif, digits) { return (minif * 100).toFixed(digits == null ? 1 : digits) + '%'; }

  function rxFor(key) { return Sim.rxOf(state, key); }
  /* 계산에 넘기는 상태. 카메라 화면과 거기서 찍은 사진은 거울처럼 좌우가 뒤집혀 있으므로,
     '좌우가 뒤집힌 셀카' 설정을 반대로 읽어야 화면 왼쪽 눈에 맞는 쪽 처방이 들어간다. */
  function S() {
    var st = {};
    for (var k in state) st[k] = state[k];
    st.vd = vdNow();
    if (photo && photo.flip) st.mirrored = !state.mirrored;
    return st;
  }
  /* 지금 계산에 쓰는 렌즈와 눈 사이 거리(mm). 자동이면 얼굴 모양에서 어림한 값(face-detect.js의 vdFromBridge)을 1 mm 단위로 쓴다.
     어림값이라 소수점까지 보여 주면 실제보다 정확해 보이기 때문이다. 얼굴 점이 없는 사진(예시 얼굴, 눈 위치를 직접 찍은 사진)은 12 mm.
     직접 넣었으면 그 값 */
  function vdEstimate() {
    if (!photo || !photo.geom) return 0;
    if (photo.kind === 'camera') return (live && live.vd) || 0;
    if (photo.vdCarry > 0) return photo.vdCarry;
    return photo.geom.vdEst > 0 ? Math.round(photo.geom.vdEst) : 0;
  }
  function vdNow() {
    if (!state.vdAuto) return state.vd;
    var est = vdEstimate();
    return est > 0 ? est : VD_DEFAULT;
  }
  function mmText(v) { return v.toFixed(1).replace('.0', ''); }
  /* 보는 거리(mm) → '50 cm', '1 m', '2.5 m' */
  function distText(mm) {
    var cm = Math.round(mm / 10);
    return cm < 100 ? cm + ' cm' : String(Math.round(cm / 10) / 10) + ' m';
  }
  function meanSE() { var r = rxFor('R'), l = rxFor('L'); return (r.S + r.C / 2 + l.S + l.C / 2) / 2; }
  function sameRx() { var r = rxFor('R'), l = rxFor('L'); return r.S === l.S && r.C === l.C && (r.C === 0 || r.axis === l.axis); }
  function rxText(r) { return fmtNum(r.S) + (r.C ? ' ' + fmtNum(r.C) + ' ×' + r.axis : ''); }

  /* ── 저장·복원 ─────────────────────────────────────────────────────── */
  function sanitize(s) {
    var d = clone(DEFAULTS);
    if (!s || typeof s !== 'object') return d;
    ['R', 'L'].forEach(function (k) {
      var r = s.rx && s.rx[k];
      if (!r) return;
      d.rx[k].S = -cent(num(-r.S, 0, 12, 4));
      d.rx[k].C = -cent(num(-r.C, 0, 4, 0));
      d.rx[k].axis = clamp(Math.round(num(r.axis, 1, 180, 180)), 1, 180);
    });
    d.linked = s.linked !== false;
    if (Optics.LENSES.some(function (l) { return l.key === s.lensKey; })) d.lensKey = s.lensKey;
    if (Frames.has(s.frameId)) d.frameId = s.frameId;
    var fr = Frames.byId(d.frameId);
    d.frameColor = fr.colors.indexOf(s.frameColor) >= 0 ? s.frameColor : fr.colors[0];
    d.frameScale = num(s.frameScale, 0.86, 1.16, 1);
    d.frameDy = num(s.frameDy, -6, 6, 0);
    d.vd = num(s.vd, 6, 18, 12);
    d.vdAuto = s.vdAuto !== false;
    d.camDist = num(s.camDist, 500, 5000, 1000);
    d.pdMode = s.pdMode === 'pd' ? 'pd' : 'iris';
    d.pdMm = num(s.pdMm, 48, 78, 63);
    d.mirrored = !!s.mirrored;
    var v = s.view || {};
    d.view.mode = ['side', 'slider', 'blink'].indexOf(v.mode) >= 0 ? v.mode : 'side';
    d.view.zoom = ['face', 'eyes'].indexOf(v.zoom) >= 0 ? v.zoom : '';
    d.view.outline = !!v.outline;
    d.view.pos = num(v.pos, 0, 100, 50);
    var o = s.opts || {};
    ['edgeBand', 'depth', 'beforeFrame'].forEach(function (k) { if (typeof o[k] === 'boolean') d.opts[k] = o[k]; });
    if (isFinite(+o.bevel) && o.bevel !== null && o.bevel !== '') d.opts.bevel = BEVELS[bevelIndex(+o.bevel)];
    if (s.calib && typeof s.calib === 'object') {
      Optics.LENSES.forEach(function (l) { var x = +s.calib[l.key]; if (isFinite(x) && x !== 0) d.calib[l.key] = clamp(x, -9, 20); });
    }
    return d;
  }
  /* 산각 위치 선택지: 가장자리 두께의 앞에서 0, 1/3, 1/2 */
  var BEVELS = [0, 1 / 3, 0.5];
  function bevelIndex(v) { var best = 0; BEVELS.forEach(function (b, i) { if (Math.abs(b - v) < Math.abs(BEVELS[best] - v)) best = i; }); return best; }
  function exportState() { return clone(state); }
  /* 예전 판(v1)에서 저장한 설정을 읽을 때: 기본값이 바뀐 두 가지만 새 기본으로 돌린다(직접 바꿔 둔 값은 살린다) */
  function upgradeOld(s) {
    if (!s || typeof s !== 'object') return null;
    if (+s.camDist === 600) delete s.camDist;                    // 예전 기본 60 cm → 새 기본 1 m
    s.vdAuto = !(isFinite(+s.vd) && +s.vd !== VD_DEFAULT);       // 12 mm 그대로였으면 자동 추정으로
    return s;
  }
  function loadLocal() {
    try {
      var t = window.localStorage.getItem(STORE_KEY);
      if (t) return JSON.parse(t);
      t = window.localStorage.getItem(OLD_STORE_KEY);
      return t ? upgradeOld(JSON.parse(t)) : null;
    } catch (e) { return null; }
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(exportState())); } catch (e) { /* 저장을 못 해도 동작에는 지장 없음 */ } }, 400);
  }

  /* ── 조작 패널 만들기 ──────────────────────────────────────────────── */
  /* 도수 칸에 친 글자 → 값. 오목렌즈만 다루므로 부호 없이 넣어도 음수로 읽는다. 읽을 수 없으면 null(앞의 값을 그대로 둔다) */
  function readDiopter(text, max) {
    var n = parseFloat(String(text).replace(',', '.').replace('\u2212', '-'));
    if (!isFinite(n)) return null;
    return -cent(Math.min(max, Math.abs(n))) || 0;
  }
  function readAxis(text) {
    var n = Math.round(parseFloat(String(text).replace(',', '.')));
    if (!isFinite(n)) return null;
    n = ((n % 180) + 180) % 180;
    return n || 180;
  }
  function buildControls() {
    var seg = $('lensSeg');
    Optics.LENSES.forEach(function (l) {
      seg.appendChild(h('button', { type: 'button', 'data-key': l.key, 'aria-pressed': 'false' }, [
        h('b', { text: l.n.toFixed(2) }), h('span', { text: LENS_HINT[l.key] || l.grade })
      ]));
    });

    var grid = $('frameGrid');
    Frames.LIST.forEach(function (f) {
      var cv = h('canvas', { width: '168', height: '84', 'aria-hidden': 'true' });
      grid.appendChild(h('button', { type: 'button', class: 'frame-btn', 'data-id': f.id, 'aria-pressed': 'false', title: f.note }, [cv, h('span', { text: f.name })]));
    });
  }

  function swatchCss(c) {
    if (c.kind === 'tortoise') return 'radial-gradient(circle at 28% 30%, #c98a3c 0 17%, transparent 18%), radial-gradient(circle at 72% 58%, #241208 0 22%, transparent 23%), radial-gradient(circle at 38% 82%, #c98a3c 0 12%, transparent 13%), #5b3417';
    if (c.kind === 'metal') return 'linear-gradient(135deg, ' + c.hi + ', ' + c.base + ' 46%, ' + c.lo + ')';
    if (c.kind === 'clear') return 'linear-gradient(135deg, #ffffff, #d5dfe4)';
    return c.base;
  }
  function buildSwatches() {
    var row = $('colorRow'), frame = Frames.byId(state.frameId);
    row.textContent = '';
    frame.colors.forEach(function (key) {
      var c = Frames.COLORS[key];
      var b = h('button', { type: 'button', class: 'swatch', 'data-color': key, 'aria-label': c.name, title: c.name, 'aria-pressed': String(key === state.frameColor) });
      b.style.background = swatchCss(c);
      row.appendChild(b);
    });
  }
  function drawThumbs() {
    Array.prototype.forEach.call($('frameGrid').children, function (btn) {
      var f = Frames.byId(btn.getAttribute('data-id')), on = f.id === state.frameId;
      btn.setAttribute('aria-pressed', String(on));
      Render.drawThumb(btn.querySelector('canvas'), f, on ? state.frameColor : f.colors[0]);
    });
  }

  /* 상태 → 화면(입력 칸) */
  function syncRx() {
    var linked = state.linked;
    ['R', 'L'].forEach(function (k) {
      var r = linked ? state.rx.R : state.rx[k], lock = linked && k === 'L';
      $('rx' + k + 'S').value = r.S.toFixed(2);
      $('rx' + k + 'C').value = r.C.toFixed(2);
      $('rx' + k + 'A').value = String(r.axis);
      $('rx' + k + 'S').disabled = lock; $('rx' + k + 'C').disabled = lock;
      $('rx' + k + 'A').disabled = lock || !r.C;
    });
    $('rxLinked').checked = linked;
    setHidden($('quickBox'), !linked);
    setHidden($('cylPicks'), !linked);
    $('rxQuick').value = String(-state.rx.R.S);
    $('cylQuick').value = state.rx.R.C.toFixed(2);
    $('axisQuick').value = String(state.rx.R.axis);
    $('axisQuick').disabled = !state.rx.R.C;
    var rxNow = $('rxQuickOut'), rr = rxFor('R'), rl = rxFor('L');
    rxNow.textContent = '';
    if (sameRx()) rxNow.textContent = rr.C ? rxText(rr) : fmtD(rr.S);
    else {                                       // 양쪽이 다르면 눈마다 한 덩어리로(줄이 바뀌어도 가운뎃점에서만 바뀐다)
      rxNow.appendChild(h('span', { text: 'R ' + rxText(rr) + ' ·' }));
      rxNow.appendChild(document.createTextNode(' '));
      rxNow.appendChild(h('span', { text: 'L ' + rxText(rl) }));
    }
    if (rxNow.textContent.length > 9) rxNow.setAttribute('data-long', '1'); else rxNow.removeAttribute('data-long');   // 길면 작은 글씨로
    paintRange($('rxQuick'));
    Array.prototype.forEach.call($('rxPresets').children, function (b) { b.setAttribute('aria-pressed', String(-state.rx.R.S === +b.getAttribute('data-s'))); });
    hudSync();
    if (!linked) $('rxMore').open = true;        // 빠른 선택 칸이 숨겨지므로 처방전 칸을 펼쳐 둔다
    var r = rxFor('R'), l = rxFor('L'), dial = $('axisDial'), axes = [];
    if (r.C) axes.push({ deg: r.axis, dash: false });
    if (l.C && (!r.C || l.axis !== r.axis)) axes.push({ deg: l.axis, dash: !!r.C });
    setHidden(dial, !axes.length);
    setHidden($('cylRow'), !linked && !axes.length);          // 양쪽을 따로 넣고 난시도 없으면 빈 줄이 된다
    if (axes.length) {
      Charts.axisDial(dial, axes);
      dial.setAttribute('aria-label', '난시 축 방향: ' + axes.map(function (a) { return a.deg + '도'; }).join(', '));
    }
  }
  /* 밀어서 고르는 막대의 채워진 길이(스타일시트의 --p) */
  function paintRange(el) {
    var lo = +el.min || 0, hi = +el.max || 100, v = +el.value;
    el.style.setProperty('--p', hi > lo ? clamp((v - lo) / (hi - lo), 0, 1).toFixed(4) : '0');
  }
  function paintRanges() { Array.prototype.forEach.call(document.querySelectorAll('input[type="range"]:not(.slider-input)'), paintRange); }
  function syncUI() {
    syncRx();
    Array.prototype.forEach.call($('lensSeg').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-key') === state.lensKey)); });
    buildSwatches(); drawThumbs();
    $('frameSize').value = String(state.frameScale);
    $('vd').value = String(vdNow());
    $('vdAuto').checked = state.vdAuto;
    $('frameDy').value = String(state.frameDy);
    $('camDist').value = String(Math.round(state.camDist / 10));
    $('pdModeIris').checked = state.pdMode !== 'pd'; $('pdModePd').checked = state.pdMode === 'pd';
    $('pdMm').value = String(state.pdMm);
    $('optDepth').checked = state.opts.depth; $('optEdge').checked = state.opts.edgeBand;
    $('optBeforeFrame').checked = state.opts.beforeFrame;
    var bi = bevelIndex(state.opts.bevel);
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bevel"]'), function (r) { r.checked = +r.value === bi; });
    $('optMirror').checked = state.mirrored;
    $('optOutline').checked = state.view.outline;
    paintRanges();
    applyView();
  }

  /* ── 비교 화면 ─────────────────────────────────────────────────────── */
  /* 카메라를 켠 동안의 보기 방식은 따로 둔다(끄면 사진을 보던 방식으로 돌아가고, 저장되지도 않는다).
     카메라는 거울처럼 얼굴 전체를 보는 것이 먼저라서 '얼굴'로 시작하고, 좁은 화면에서는 한 장을 크게 보여 준다. */
  function wide() { return window.matchMedia && window.matchMedia('(min-width: 1000px) and (min-aspect-ratio: 5/4)').matches; }
  function paneAr() { var p = $('paneAfter'), w = p.clientWidth, hh = p.clientHeight; return w > 0 && hh > 0 ? w / hh : 0.5; }
  function viewMode() { if (SIMPLE) return wide() ? 'side' : 'blink'; return live ? live.mode : state.view.mode; }
  function viewZoom() { if (SIMPLE) return 'face'; return live ? live.zoom : state.view.zoom; }
  function liveFaceAr() { if (SIMPLE) return Math.round(paneAr() * 200) / 200; return narrow() && viewMode() !== 'side' ? 1 : 0.8; }
  function applyView() {
    var v = $('viewer'), mode = adjust ? 'adjust' : viewMode();
    v.setAttribute('data-mode', mode);
    v.setAttribute('data-zoom', viewZoom());
    if (live) $('viewerCard').setAttribute('data-live', '1'); else $('viewerCard').removeAttribute('data-live');
    setHidden($('blinkBar'), mode !== 'blink' || !!live);
    setHidden($('flipBtn'), mode !== 'blink' || !live);
    if (SIMPLE) { setHidden($('blinkBar'), true); setHidden($('flipBtn'), true); setHidden($('hudBefore'), mode !== 'blink'); setHidden($('hud'), mode === 'adjust'); }
    setHidden($('adjustBar'), mode !== 'adjust');
    setHidden($('adjustLayer'), mode !== 'adjust');
    setHidden($('outlineLegend'), !state.view.outline || mode === 'adjust');
    if (mode !== 'blink') { stopBlink(); v.setAttribute('data-show', 'after'); }
    Array.prototype.forEach.call($('modeSeg').children, function (b) { b.setAttribute('aria-pressed', String(!adjust && b.getAttribute('data-mode') === viewMode())); });
    Array.prototype.forEach.call($('zoomSeg').children, function (b) { b.setAttribute('aria-pressed', String(!adjust && b.getAttribute('data-zoom') === viewZoom())); });
    v.style.setProperty('--pos', state.view.pos + '%');
    $('sliderPos').value = String(state.view.pos);
    $('blinkBtn').textContent = $('flipBtn').textContent = v.getAttribute('data-show') === 'before' ? '쓴 후 보기' : '쓰기 전 보기';
    if (photo) paint();
    updateSticky();
    hudSync();
  }
  /* 아래 값을 바꾸면서 바로 볼 수 있게, 비교 사진을 화면 위에 붙여 둘지 정한다.
     휴대폰·태블릿(한 칸): 사진 칸이 화면 높이의 60%보다 낮으면 붙인다(그보다 크면 고르는 칸을 가린다).
     PC(두 칸): 왼쪽 칸 전체가 창에 들어오면 칸을 통째로, 아니면 사진만 붙인다. */
  function updateSticky() {
    var card = $('viewerCard'), stage = card.parentNode;
    if (SIMPLE) return;
    card.removeAttribute('data-sticky'); stage.removeAttribute('data-sticky');
    if (twoColumns()) {
      var room = window.innerHeight - 24, gap = parseFloat(window.getComputedStyle(stage).rowGap) || 0, total = 0, shown = 0;
      Array.prototype.forEach.call(stage.children, function (el) { if (el.offsetHeight) { total += el.offsetHeight; shown++; } });
      total += gap * Math.max(0, shown - 1);
      if (total <= room) stage.setAttribute('data-sticky', '1');
      else if (!adjust && card.offsetHeight <= room) card.setAttribute('data-sticky', '1');
    } else if (!adjust && card.offsetHeight < window.innerHeight * (live ? 0.72 : 0.66)) {
      card.setAttribute('data-sticky', '1');
    }
    updateStuck();
  }
  /* 사진만 붙어 있는 동안에는 둘레를 바탕색으로 가린다(스타일시트의 data-stuck) */
  function updateStuck() {
    var card = $('viewerCard'), on = false;
    if (card.hasAttribute('data-sticky') && (window.pageYOffset || 0) > 0) {
      var top = parseFloat(window.getComputedStyle(card).top);
      on = card.getBoundingClientRect().top <= (isFinite(top) ? top : 6) + 0.5;
    }
    if (on) card.setAttribute('data-stuck', '1'); else card.removeAttribute('data-stuck');
  }
  function stopBlink() { if (blinkTimer) { clearInterval(blinkTimer); blinkTimer = null; } $('blinkAuto').checked = false; }
  function startBlink() { if (blinkTimer) clearInterval(blinkTimer); blinkTimer = setInterval(toggleBlink, 900); $('blinkAuto').checked = true; }
  function calmMotion() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function toggleBlink() {
    var v = $('viewer'), next = v.getAttribute('data-show') === 'before' ? 'after' : 'before';
    v.setAttribute('data-show', next);
    $('blinkBtn').textContent = $('flipBtn').textContent = next === 'before' ? '쓴 후 보기' : '쓰기 전 보기';
    hudSync();
  }

  /* 새 화면의 카메라: 확대하지 않는다(12/28). 기본 카메라처럼 카메라가 보낸 장면 전체를 그대로 보여 준다.
     두 장을 나란히 놓는 넓은 화면과 더보기를 연 동안에만 칸을 채우는데, 이때도 장면의 짧은 쪽은 다 보이는 크기까지만이고
     (전체 화면으로 볼 때와 같은 배율), 얼굴이 칸 밖으로 나가지 않게 보여 주는 자리만 옮긴다. */
  function cameraRect() {
    var W = photo.canvas.width, H = photo.canvas.height;
    if (viewMode() !== 'side' && !sheetOpen()) return { x: 0, y: 0, w: W, h: H };
    var ar = paneAr(), w = Math.min(W, H * ar), hh = Math.min(H, w / ar), g = photo.geom, lost = photo.detecting;
    return { x: clamp((lost ? W / 2 : g.mid.x) - w / 2, 0, W - w), y: clamp((lost ? H / 2 : g.mid.y) - hh * 0.46, 0, H - hh), w: w, h: hh };
  }
  /* 찍은 뒤 화면(12/28): 멈춘 장면에서 얼굴과 안경만 크게 보여 준다. 머리카락 위부터 턱 아래까지, 좌우는 귀와 안경다리까지.
     한 장만 보는 화면(휴대폰)에서는 그림을 안경 정보 칸 위쪽에 꽉 채우고(칸의 둥근 모서리 밑으로 조금 들어간다),
     두 장을 나란히 보는 넓은 화면에서는 칸 전체에 채우되 얼굴이 아래 가운데의 정보 칸에 가리지 않게 위쪽에 둔다.
     멈춰 둔 원본 장면에서 그 범위를 바로 그리므로(paint) 화면에 맞게 한 번만 늘어난다. 너무 멀리 있는 얼굴은 3배까지만 당긴다. */
  var SHOT_TUCK = 24;
  function shotRect() {
    var W = photo.canvas.width, H = photo.canvas.height, g = photo.geom;
    var p = $('paneAfter'), pw = p.clientWidth || 320, ph = p.clientHeight || 480, panel = $('shotPanel').offsetHeight || 0;
    var side = viewMode() === 'side';
    var boxH = side ? ph : Math.max(160, ph - panel + SHOT_TUCK);              // 그림이 놓이는 높이(화면 화소)
    var seeH = Math.max(120, side ? ph - panel - 30 : boxH - SHOT_TUCK);       // 그중 정보 칸에 가리지 않는 높이
    var faceW = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y);
    if (!(faceW > g.pdPx * 1.4)) faceW = g.pdPx * 2.2;
    var headW = faceW * 1.45, up = faceW * 1.0, down = faceW * 0.9;           // 눈높이에서 위로(머리카락), 아래로(턱)
    var k = Math.max(headW / pw, (up + down) / seeH, Math.min(W, H) / 3 / pw); // 원본 화소 ÷ 화면 화소
    k = Math.min(k, W / pw, H / boxH);                                         // 장면보다 넓게는 못 잡는다
    var w = pw * k, hh = boxH * k, spare = Math.max(0, seeH * k - up - down);
    return { x: clamp(g.mid.x - w / 2, 0, W - w), y: clamp(g.mid.y - up - spare / 2, 0, H - hh), w: w, h: hh };
  }
  function cropRect(zoom) {
    if (SIMPLE && photo.kind === 'camera') return cameraRect();
    var g = photo.geom, W = photo.canvas.width, H = photo.canvas.height;
    var faceW = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y);
    if (!(faceW > g.pdPx * 1.4)) faceW = g.pdPx * 2.2;
    var ar, w, cy;
    if (SIMPLE) {
      /* 올린 사진: 화면을 가득 채운다. 아래쪽은 단추들이 덮으므로 눈높이를 위쪽 36% 자리에 두고, 머리 전체가 단추 위에 들어오게 넉넉히 잡는다.
         사진이 그만큼 크지 않으면 조금(20%까지) 당겨 잡고, 그래도 사진 폭이 모자라면 사진 폭 전체가 화면 폭에 차도록 더 당긴다(좌우는 비우지 않는다).
         위아래는 단추들에 가리지 않는 곳에 빈 데가 없도록 범위를 민다. 사진이 낮아서 그곳을 다 덮지 못하면 사진 전체가 그 안에 보이게 민다.
         이때 범위가 사진 위나 아래로 나가는데, 나간 곳은 drawPane 이 화면 바탕색으로 둔다
         (12/28 18시 판까지는 사진의 맨 가장자리 줄을 늘여서 채웠는데, 머리카락이나 옷이 사진 끝에 닿아 있는 사진에서는 세로 줄무늬로 보였다).
         다만 눈이 사진 위쪽에 바짝 붙은 사진은 다 밀어 올리면 눈과 안경이 위쪽 단추와 결과 문장에 가리므로, 눈높이가 eyeMin 보다 올라가지
         않는 데까지만 밀고 그 위는 비워 둔다(더보기를 열면 사진 칸이 낮아서 거의 밀지 않는다).
         더보기를 열었을 때의 값(눈높이 46%)은 사진 칸이 낮아지는 좁은 화면에만 쓴다. 넓은 화면에서는 더보기가 옆에 열리고 사진 칸 높이와
         아래 단추들이 그대로라, 눈높이를 내리면 입과 턱이 단추들에 가린다 */
      ar = paneAr();
      var open = sheetOpen() && viewMode() === 'blink';
      var eyeAt = open ? 0.46 : 0.36, eyeMin = open ? 0.44 : 0.24, w0 = faceW * Math.max(1.7, (open ? 1.9 : 2.6) * ar), h0 = w0 / ar;
      var k0 = Math.min(1, W / w0, H / h0);
      if (k0 < 1) k0 = Math.max(k0, 0.8);
      w0 = Math.min(w0 * k0, W); h0 = w0 / ar;
      var x0 = clamp(g.mid.x - w0 / 2, 0, W - w0), y0 = g.mid.y - h0 * eyeAt;
      var ph = $('paneAfter').clientHeight, seen = 1;                           // 화면 높이 가운데 아래 단추들에 가리지 않는 몫
      if (ph > 0 && viewMode() === 'blink' && !sheetOpen()) seen = clamp((ph - $('hudBottom').offsetHeight) / ph, 0.4, 1);
      var room = H - h0 * seen;                                                 // 0 이상이면 사진이 보이는 곳을 다 덮을 수 있다
      y0 = clamp(y0, Math.min(0, room), Math.max(0, room));
      y0 = Math.min(y0, g.mid.y - h0 * eyeMin);
      return { x: x0, y: y0, w: w0, h: h0 };
    }
    if (zoom === 'eyes') { ar = 2.4; w = faceW * 1.06; cy = g.mid.y + faceW * 0.025; }
    else if (live && photo.kind === 'camera') {       // 카메라: 머리 전체(머리카락 위부터 턱 아래까지)가 들어오게 넉넉히
      ar = liveFaceAr(); w = faceW * (ar >= 1 ? 2.1 : 1.8); cy = g.mid.y - faceW * 0.04;
    }
    else { ar = 0.8; w = faceW * 1.5; cy = g.mid.y + faceW * 0.14; }
    var hh = w / ar;
    if (w > W) { w = W; hh = w / ar; }
    if (hh > H) { hh = H; w = hh * ar; }
    return { x: clamp(g.mid.x - w / 2, 0, W - w), y: clamp(cy - hh / 2, 0, H - hh), w: w, h: hh };
  }
  function currentCrop() {
    if (adjust) return adjust.crop;
    if (shot && SIMPLE && photo.kind === 'camera' && !photo.detecting) return shotRect();   // 찍은 뒤: 얼굴과 안경만
    if (live && live.crop && photo.kind === 'camera') return live.crop;
    if (photo.detecting) return { x: 0, y: 0, w: photo.canvas.width, h: photo.canvas.height };
    return cropRect(viewZoom());
  }
  function drawPane(cv, src, crop) {
    var cssW = cv.parentNode.clientWidth || 320;
    /* 그림은 한 번만 늘이거나 줄인다. 화면이 더 촘촘하면 원래 화소 그대로 그려 두고 늘이는 일은 브라우저에 맡기고(두 번 늘이면 흐려진다),
       원본이 더 촘촘할 때만 여기서 화면 화소 수에 맞춰 줄인다 */
    var dpr = clamp(window.devicePixelRatio || 1, 1, 3);
    var w = Math.max(160, Math.round(Math.min(cssW * dpr, crop.w)));
    var hh = Math.max(2, Math.round(w * crop.h / crop.w));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    var sw = src.width, sh = src.height;
    if (crop.x >= -0.5 && crop.y >= -0.5 && crop.x + crop.w <= sw + 0.5 && crop.y + crop.h <= sh + 0.5) {
      ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, w, hh);
      return;
    }
    /* 보여 줄 범위가 사진 밖으로 나간다(새 화면에서 올린 사진이 화면보다 낮을 때). 바깥은 화면 바탕색(style.css 의 --stage)으로 둔다.
       12/28 18시 판까지는 사진의 맨 가장자리 줄을 늘여서 채웠다. 머리카락이나 옷이 사진 끝에 닿은 사진에서 세로 줄무늬로 보여서 그만두었다 */
    var k = w / crop.w;
    ctx.fillStyle = '#06140C'; ctx.fillRect(0, 0, w, hh);
    ctx.drawImage(src, 0, 0, sw, sh, -crop.x * k, -crop.y * k, sw * k, sh * k);
  }
  /* 새 화면: 장면 전체를 보여 주면 세로로 남는 곳이 생길 수 있다(가로로 긴 PC 카메라를 세로로 긴 창에서 볼 때 등).
     그림이 아래 단추들 위의 빈 곳보다 낮으면 그 빈 곳의 가운데에 두고, 아니면 맨 위에 붙인다(남는 곳과 그림 아래쪽은 단추들이 덮는다). */
  var fitTopNow = -1;
  function fitTop(crop) {
    var p = $('paneAfter'), pw = p.clientWidth, ph = p.clientHeight, top = 0;
    if (pw > 0 && ph > 0 && viewMode() === 'blink' && !sheetOpen() && !(shot && photo.kind === 'camera')) {   // 찍은 뒤의 얼굴 그림은 맨 위부터 정보 칸까지 채운다
      var dh = Math.min(ph, pw * crop.h / crop.w), free = ph - $('hudBottom').offsetHeight;
      if (dh < free) top = Math.round((free - dh) / 2);
    }
    if (top !== fitTopNow) { fitTopNow = top; $('viewer').style.setProperty('--fit-top', top + 'px'); }
  }
  function paint() {
    if (!photo || !beforeCanvas.width) return;
    var crop = currentCrop();
    if (SIMPLE) fitTop(crop);
    $('viewer').style.setProperty('--ar', (crop.w / crop.h).toFixed(4));
    drawPane($('cvBefore'), beforeCanvas, crop);
    drawPane($('cvAfter'), afterCanvas, crop);
  }

  /* ── 착용 전후 그림 만들기 ─────────────────────────────────────────── */
  function depthGridFor(key) {
    var g = photo.geom, e = g.eyes[key], s = 1 / g.mmPerPx;
    if (photo.kind === 'camera') {                  // 장면마다 새로 만들어야 하니 조금 성기게, 보관하지 않고
      var coarse = Math.max(6, Math.round(2.4 * s));
      return Render.depthGrid(e.depth, e.pupil.x - 44 * s, e.pupil.y - 36 * s, e.pupil.x + 44 * s, e.pupil.y + 36 * s, coarse, null);
    }
    var cell = Math.max(4, Math.round(1.6 * s));
    return Render.depthGrid(e.depth, e.pupil.x - 50 * s, e.pupil.y - 42 * s, e.pupil.x + 50 * s, e.pupil.y + 42 * s, cell, geomRev + ':' + key);
  }
  /* 두 렌즈를 넉넉히 감싸는 범위(카메라에서는 장면마다 이만큼만 화소를 읽는다) */
  function lensWindow(W, H) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ['L', 'R'].forEach(function (key) {
      sim.eyes[key].outlinePx.forEach(function (p) {
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
      });
    });
    var mx = (x1 - x0) * 0.3 + 4, my = (y1 - y0) * 0.6 + 4;
    x0 = clamp(Math.floor(x0 - mx), 0, W - 2); y0 = clamp(Math.floor(y0 - my), 0, H - 2);
    x1 = clamp(Math.ceil(x1 + mx), x0 + 2, W); y1 = clamp(Math.ceil(y1 + my), y0 + 2, H);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function compose() {
    if (shot && photo.kind === 'camera') return;      // 찍은 뒤 화면: 멈춘 그림을 새 장면으로 덮지 않는다
    var W = photo.canvas.width, H = photo.canvas.height, g = photo.geom;
    [beforeCanvas, afterCanvas].forEach(function (c) { if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } });
    var bctx = beforeCanvas.getContext('2d'), actx = afterCanvas.getContext('2d');
    var from = sourceCanvas(), patch = livePatch();  // 다듬은 그림(사진) 또는 덧그릴 얼굴 조각(카메라)
    bctx.drawImage(from, 0, 0);
    actx.drawImage(from, 0, 0);
    if (patch) { Skin.draw(bctx, patch); Skin.draw(actx, patch); }
    if (photo.detecting || !sim) return;

    var src, win = null;
    if (photo.kind === 'camera') {
      win = lensWindow(W, H);
      if (patch) {                                  // 렌즈 안쪽 그림도 보정한 화소로 만든다
        var sc = skinLive || (skinLive = document.createElement('canvas'));
        if (sc.width !== win.w || sc.height !== win.h) { sc.width = win.w; sc.height = win.h; }
        var sx = sc.getContext('2d', { willReadFrequently: true });
        sx.drawImage(from, win.x, win.y, win.w, win.h, 0, 0, win.w, win.h);
        Skin.draw(sx, patch, win.x, win.y);
        src = sx.getImageData(0, 0, win.w, win.h);
      } else src = from.getContext('2d', { willReadFrequently: true }).getImageData(win.x, win.y, win.w, win.h);
    } else src = Render.sourceData(from);
    ['L', 'R'].forEach(function (key) {
      var eye = sim.eyes[key];
      Render.warpLens(actx, src, win ? win.w : W, win ? win.h : H, {
        poly: eye.outlinePx, c: eye.center, inv: eye.mat.inv,
        depth: state.opts.depth ? { grid: depthGridFor(key), cfg: eye.depthCfg } : null,
        ox: win ? win.x : 0, oy: win ? win.y : 0
      });
    });
    var temples = { L: g.templeL, R: g.templeR };
    Render.drawGlasses(actx, sim.layout, state.frameColor, {
      temples: temples, shadow: true, edgeBand: state.opts.edgeBand, tint: lensNow(),
      fx: { L: { et: sim.eyes.L.et }, R: { et: sim.eyes.R.et } }
    });
    if (state.opts.beforeFrame) {
      Render.drawGlasses(bctx, sim.layout, state.frameColor, { temples: temples, shadow: true, edgeBand: false });
    }
    if (state.view.outline) {
      var lw = Math.max(1.5, 0.35 / g.mmPerPx), dash = [lw * 3, lw * 2.4];
      ['L', 'R'].forEach(function (key) {
        var before = g.eyes[key].contour, after = sim.eyes[key].contourAfter;
        Render.drawContour(bctx, before, C_BEFORE, lw, dash);
        Render.drawContour(actx, before, C_BEFORE, lw, dash);
        Render.drawContour(actx, after, C_AFTER, lw);
      });
    }
  }

  /* ── 결과 숫자 ─────────────────────────────────────────────────────── */
  function tagText() {
    var lens = Optics.lensByKey(state.lensKey), r = rxFor('R'), l = rxFor('L');
    var rx = sameRx() ? rxText(r) : 'R ' + rxText(r) + ' / L ' + rxText(l);
    return '도수 ' + rx + ' · 렌즈 ' + lens.label;
  }
  /* 난시: 축이 가로·세로에 가까우면 가로/세로로, 비스듬하면 축 방향과 그 직각 방향으로 말한다 */
  function astigNote(s) {
    var e = sim.byRx.R, ax = ((e.rx.axis % 180) + 180) % 180, off = Math.min(ax, 180 - ax, Math.abs(ax - 90));
    if (off <= 15) return '난시: 가로 ' + fmtChange(s.minifH) + ' · 세로 ' + fmtChange(s.minifV);
    return '난시: 축(' + e.rx.axis + '°) 방향 ' + fmtChange(1 - e.mag.Ma) + ' · 직각 방향 ' + fmtChange(1 - e.mag.Mp);
  }
  var DEGREE = ['차이가 거의 없어요', '거의 티가 안 나요', '살짝 달라 보여요', '눈에 띄게 달라 보여요', '차이가 큰 편이에요'];   // 새 화면의 결과 아래 줄(Sim.verdict의 단계 0~4)
  function renderResults() {
    var s = sim.summary;
    $('heroValue').textContent = fmtChange(s.minif);
    var note = '', plano = Math.abs(meanSE()) < 0.125 && !s.astig;
    if (!s.same) note = '오른쪽 ' + fmtChange(1 - sim.byRx.R.mag.Mmean) + ' · 왼쪽 ' + fmtChange(1 - sim.byRx.L.mag.Mmean);
    else if (s.astig) note = astigNote(s);
    $('heroNote').textContent = note;
    var v = Sim.verdict(s.minif), box = $('verdict');
    $('heroPill').setAttribute('data-level', String(v.level));
    var pct = Math.abs(s.minif * 100).toFixed(1) + '%';
    var irisLine = '눈동자 ' + IRIS_MM.toFixed(1) + ' → ' + (IRIS_MM * (1 - s.minif)).toFixed(1) + '\u00a0mm';
    if (!SIMPLE) { $('heroPillText').textContent = v.text; $('heroPillMm').textContent = irisLine; }
    else {                                          // 새 화면: "눈이 5.4% 작아 보여요"에서 숫자만 크게, 아래 줄에 어느 정도인지
      var flat = v.level === 0, pill = $('heroPillText'), pillKey = flat ? '0' : pct + (s.minif > 0 ? '-' : '+');     // 0.2%가 안 되면(도수가 거의 없으면) 숫자 대신 그대로라고만 한다
      if (pill.getAttribute('data-key') !== pillKey) {
        pill.setAttribute('data-key', pillKey);
        pill.textContent = '';
        if (flat) pill.appendChild(document.createTextNode('눈 크기가 거의 그대로예요'));
        else {
          pill.appendChild(document.createTextNode('눈이 '));
          pill.appendChild(h('b', { text: pct }));
          pill.appendChild(document.createTextNode(s.minif > 0 ? ' 작아 보여요' : ' 커 보여요'));
        }
      }
      $('heroPillMm').textContent = (flat ? '' : DEGREE[v.level] + ' · ') + irisLine;
    }
    $('sizeAfter').style.width = clamp((1 - s.minif) * 100, 0, 100).toFixed(2) + '%';   // 막대 끝의 분홍만큼 작아짐
    if (box.getAttribute('data-level') !== String(v.level)) {
      box.setAttribute('data-level', String(v.level));
      var st = $('heroValue');
      st.classList.remove('pop'); void st.offsetWidth; st.classList.add('pop');
    }
    $('tileIris').textContent = '';
    $('tileIris').appendChild(document.createTextNode((100 - s.minif * 100).toFixed(1) + '% '));
    $('tileIris').appendChild(h('small', { text: '원래 크기 대비' }));
    $('tileIrisSub').textContent = plano
      ? '도수가 없으면 눈 크기는 거의 그대로예요. 렌즈가 앞으로 볼록한 모양이라 계산상 아주 조금 커 보일 뿐이에요.'
      : '눈동자 지름 기준 ' + fmtChange(s.minif) + ', 넓이로는 ' + fmtChange(s.minifArea) + '.';

    var f = s.fissure;
    if (f && f.w0 > 0) {
      $('tileFissure').textContent = f.w0.toFixed(1) + ' → ' + f.w1.toFixed(1) + ' mm';
      var fm = 1 - f.w1 / f.w0;
      $('tileFissureSub').textContent = state.opts.depth
        ? '눈 앞머리에서 눈꼬리까지 ' + fmtChange(fm) + '. 눈꼬리는 눈동자보다 깊어서 더 줄어요.'
        : '눈 앞머리에서 눈꼬리까지 ' + fmtChange(fm) + '. 얼굴 굴곡 반영을 꺼서 눈동자와 같은 비율이에요.';
    } else { $('tileFissure').textContent = '-'; $('tileFissureSub').textContent = ''; }

    $('tileEdge').textContent = '';
    $('tileEdge').appendChild(document.createTextNode(s.etMax.toFixed(1) + ' mm '));
    $('tileEdge').appendChild(h('small', { text: '가장 두꺼운 곳' }));
    $('tileEdgeSub').textContent = '가장 얇은 곳 ' + s.etMin.toFixed(1) + ' mm, 중심 ' + s.ct.toFixed(1) + ' mm';
    $('tileMass').textContent = '';
    $('tileMass').appendChild(document.createTextNode(s.mass.toFixed(1) + ' g '));
    $('tileMass').appendChild(h('small', { text: '두 알' }));
    $('tileMassSub').textContent = sim.lens.material + ' ' + sim.lens.label.replace('유리 ', '') + ', 비중 ' + sim.lens.density.toFixed(2) + '. 테 무게는 빼고 계산했어요.';
  }

  /* 입력 칸 옆의 값 표시 */
  function renderOutputs() {
    var g = photo.geom, lay = sim.layout, frame = sim.frame, lens = sim.lens, s = sim.summary;
    $('frameSizeOut').textContent = lay.A.toFixed(0) + ' mm';
    var faceMm = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y) * g.mmPerPx;
    var gp = goodsById(frame.id), totalMm = gp && gp.total > 0 && gp.A > 0 ? gp.total * lay.A / gp.A : 2 * lay.A + frame.DBL + 6;     // 실제 제품은 표에 적힌 전체 폭(테 크기를 바꾸면 그 비율로)
    $('frameNote').textContent = '렌즈 가로 ' + lay.A.toFixed(0) + ' · 브리지 ' + frame.DBL + ' mm · 테 전체 폭 약 ' + Math.round(totalMm) + ' mm · 얼굴 폭 약 ' + Math.round(faceMm) + ' mm';
    var vdv = vdNow(), vdEst = vdEstimate();
    $('vdOut').textContent = mmText(vdv) + ' mm' + (state.vdAuto ? (vdEst > 0 ? ' · 자동' : ' · 기본') : ' · 직접');
    if (state.vdAuto && +$('vd').value !== vdv) { $('vd').value = String(vdv); paintRange($('vd')); }
    $('vdNote').textContent = !state.vdAuto ? '직접 넣은 값이에요. 멀수록 눈이 더 작아 보여요. 보통 10~14 mm.'
      : (vdEst > 0 ? '얼굴의 코 높이와 눈 깊이로 어림한 값이에요. 실제로 잰 값이 있으면 막대로 고쳐요.'
        : '얼굴 모양을 읽지 못해서 보통 값 12 mm로 뒀어요.');
    $('frameDyOut').textContent = state.frameDy === 0 ? '기본' : (Math.abs(state.frameDy) + ' mm ' + (state.frameDy > 0 ? '아래로' : '위로'));
    $('camDistOut').textContent = distText(state.camDist);
    $('pdAuto').textContent = '사진에서 잰 PD ' + (g.pdPx * photo.irisMmPerPx).toFixed(1) + ' mm';

    $('lensNow').textContent = '두께 ' + s.etMax.toFixed(1) + ' mm · 무게 ' + s.mass.toFixed(1) + ' g';
    $('frameNow').textContent = frame.name;

    var txt = '지금 고른 렌즈는 ' + (lens.material === '유리' ? '고굴절 ' + lens.design + ' 유리' : lens.grade + ' ' + lens.design + ' ' + lens.material) + ' 렌즈예요.';
    if (Math.abs(s.shift) >= 0.05) txt += ' 렌즈 모양 때문에 뒷면이 기준(1.60)보다 눈에서 ' + Math.abs(s.shift).toFixed(1) + ' mm ' + (s.shift > 0 ? '멀어요.' : '가까워요.');
    if (lens.est) txt += ' 곡률과 중심 두께는 추정값이에요.';
    if (s.extraShift) txt += ' 실측 보정 ' + (s.extraShift > 0 ? '+' : MINUS) + Math.abs(s.extraShift).toFixed(1) + ' mm 적용 중.';
    $('lensSummary').textContent = txt;
  }

  /* ── 굴절률 비교표 ─────────────────────────────────────────────────── */
  function sectionPoints(row, lz) {
    var lg = row.eye.lensGeom, form = row.eye.mag.form, oc = lz.oc, out = lz.outlineMm, n = out.length, xs = [], i;
    for (i = 0; i < n; i++) {
      var p = out[i], q = out[(i + 1) % n];
      if ((p[1] > oc.y) !== (q[1] > oc.y)) xs.push(p[0] + (q[0] - p[0]) * (oc.y - p[1]) / (q[1] - p[1]));
    }
    if (xs.length < 2) return null;
    var xa = Math.min.apply(null, xs), xb = Math.max.apply(null, xs), pts = [], N = 44;
    for (i = 0; i <= N; i++) {
      var x = xa + (xb - xa) * i / N, zf = Optics.sagSphere(form.R1, Math.abs(x - oc.x));
      pts.push({ x: lz.side * x, zf: zf, zb: zf + lg.thicknessAt(x, oc.y) });   // 귀 쪽이 +
    }
    if (lz.side < 0) pts.reverse();
    return pts;
  }
  function renderLensTable() {
    var rows = tableRows = Sim.lensTable(S(), photo.geom, sim.layout), lz = sim.layout.lenses.L;
    var body = $('lensRows'), active = document.activeElement, refocus = active && active.classList && active.classList.contains('pickrow') ? active.getAttribute('data-key') : null;
    var sections = rows.map(function (r) { return sectionPoints(r, lz); });
    var span = { min: Infinity, max: -Infinity }, zMax = 1, etTop = 0.1;
    sections.forEach(function (pts) {
      (pts || []).forEach(function (p) { if (p.x < span.min) span.min = p.x; if (p.x > span.max) span.max = p.x; if (p.zb > zMax) zMax = p.zb; });
    });
    rows.forEach(function (r) { if (r.etMax > etTop) etTop = r.etMax; });
    var sc = span.max > span.min ? 168 / (span.max - span.min) : 3;
    var tableSE = meanSE(), anyEst = false, anyOut = false;
    body.textContent = '';
    rows.forEach(function (r, i) {
      var on = r.key === state.lensKey;
      var btn = h('button', { type: 'button', class: 'pickrow', 'data-key': r.key, 'aria-pressed': String(on) }, [
        h('b', { text: r.lens.label }), h('span', { text: r.lens.grade + ' · ' + r.lens.design })
      ]);
      var name = h('th', { scope: 'row', class: 'name' }, [btn]);
      if (r.lens.est) { btn.querySelector('b').appendChild(h('i', { class: 'est', text: '추정' })); anyEst = true; }
      else if (!Optics.inSpecRange(r.lens, tableSE)) { btn.querySelector('b').appendChild(h('i', { class: 'est', text: '범위 밖' })); anyOut = true; }
      var sect = h('td');
      if (sections[i]) sect.appendChild(Charts.sectionSvg(sections[i], span, zMax, sc));
      var bar = h('i', { class: 'bar', 'aria-hidden': 'true' });
      bar.style.width = Math.round(r.etMax / etTop * 64) + 'px';
      var tr = h('tr', { 'data-key': r.key, 'data-selected': String(on) }, [
        name, sect,
        h('td', { class: 'num', 'data-label': '가장자리 두께' }, [bar, r.etMax.toFixed(1) + ' mm']),
        h('td', { class: 'num', 'data-label': '무게(두 알)', text: r.mass.toFixed(1) + ' g' }),
        h('td', { class: 'num', 'data-label': '눈 축소율', text: fmtPct(r.minif, 2) }),
        h('td', { class: 'num', 'data-label': '아베수', text: String(r.lens.abbe) })
      ]);
      body.appendChild(tr);
    });
    if (refocus) { var again = body.querySelector('.pickrow[data-key="' + refocus + '"]'); if (again) again.focus(); }

    var a = rows[0], b = rows[3], lead = $('lensLead');
    lead.textContent = '';
    if (Math.abs(meanSE()) < 0.125) {
      lead.textContent = '도수가 0에 가까우면 어느 굴절률이든 얇고, 눈 크기도 그대로예요. 도수를 넣으면 차이가 보여요.';
    } else {
      var thin = 1 - b.etMax / a.etMax, light = 1 - b.mass / a.mass, dPt = (a.minif - b.minif) * 100;
      var minifPart = Math.abs(dPt) < 0.05 ? '로 거의 그대로예요. '
        : (dPt > 0 ? '로 ' + dPt.toFixed(2) + '%p 줄어드는 데 그쳐요. ' : '로 ' + (-dPt).toFixed(2) + '%p 늘지만 차이는 아주 작아요. ');
      var parts = [
        '지금 도수와 테에서 굴절률을 1.56에서 1.74로 올리면 렌즈 가장자리는 ', em(a.etMax.toFixed(1) + ' → ' + b.etMax.toFixed(1) + ' mm'),
        '로 ' + Math.round(thin * 100) + '% 얇아지고, 무게는 ', em(a.mass.toFixed(1) + ' → ' + b.mass.toFixed(1) + ' g'),
        light >= 0.005 ? '으로 ' + Math.round(light * 100) + '% 가벼워져요. ' : (light <= -0.005 ? '으로 조금 늘어요. ' : '으로 거의 같아요. '),
        '반면 눈 축소율은 ', em(fmtPct(a.minif, 2) + ' → ' + fmtPct(b.minif, 2)), minifPart
      ];
      if (vdNow() > 6.5) {
        var near1 = Sim.compute(S(), photo.geom, { patch: { vd: vdNow() - 1 }, light: true, layout: sim.layout }).summary.minif;
        parts.push('같은 렌즈를 눈 쪽으로 1 mm만 당겨도 ', em(((sim.summary.minif - near1) * 100).toFixed(2) + '%p'), ' 줄어드니, 눈이 작아 보이는 정도는 굴절률보다 도수와 렌즈~눈 거리가 좌우해요.');
      } else {
        parts.push('눈이 작아 보이는 정도는 굴절률보다 도수와 렌즈~눈 거리가 좌우해요.');
      }
      parts.forEach(function (c) { lead.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    }
    var foot = '단면은 위에서 내려다본 모습이에요(위가 바깥쪽, 아래가 눈 쪽, 눈동자 높이에서 자른 면). 눈동자가 렌즈 중심보다 코 쪽에 있어서 보통 귀 쪽 가장자리가 가장 두꺼워요. '
      + '굴절률별 축소율 차이는 굴절률 자체보다 렌즈 모양에서 나와요. 가장자리가 두꺼운 렌즈일수록 테에 끼웠을 때 렌즈 뒷면이 눈에서 조금 더 멀어지기 때문이에요(세부 조정의 "렌즈를 테에 끼우는 위치"). '
      + '고굴절 렌즈가 눈이 덜 작아 보인다는 인상에는 얇아진 가장자리, 줄어든 테두리 왜곡, 코받침 조정으로 달라진 렌즈~눈 거리가 함께 들어 있을 수 있어서, 실제 렌즈로 확인이 필요해요.';
    if (anyEst) foot += ' "추정"은 공개 사양서가 없어 일반적인 값으로 둔 렌즈예요.';
    if (anyOut) foot += ' "범위 밖"은 그 굴절률의 완제품 사양서에 없는 도수라 추세를 이어 쓴 값이에요.';
    $('lensFoot').textContent = foot;
  }

  /* ── 도수별 그래프 ─────────────────────────────────────────────────── */
  function renderChart(force) {
    var xMax = Math.max(12, Math.ceil(-meanSE() / 2) * 2);                   // 난시까지 더한 도수가 −12 D 를 넘으면 가로축을 늘린다
    var box = $('chartBox'), half = sim.layout.A / 2, se = clamp(meanSE(), -xMax, 0), y = sim.summary.minif * 100;
    var sig = [state.lensKey, state.camDist, JSON.stringify(state.calib), half.toFixed(1), se.toFixed(3), y.toFixed(2), xMax, sim.summary.astig ? 1 : 0, vdNow(), box.clientWidth].join('|');
    if (!force && sig === chartSig) return;
    chartSig = sig;
    var rows = Sim.curve(state, half, xMax), lens = sim.lens;
    Charts.lineChart(box, {
      rows: rows, xMax: xMax,
      series: [
        { key: 'v8', name: '8 mm', color: 'var(--ramp-1)' },
        { key: 'v12', name: '12 mm', color: 'var(--ramp-2)' },
        { key: 'v16', name: '16 mm', color: 'var(--ramp-3)' }
      ],
      now: { S: se, y: y },
      label: '근시 도수 0에서 ' + MINUS + xMax + ' D까지의 눈 축소율 그래프. 렌즈와 눈 사이 거리 8, 12, 16 mm 세 가지.'
    });
    var lead = $('chartLead');
    lead.textContent = '';
    ['같은 도수라도 렌즈가 눈에서 멀수록 더 작아 보여요. 선 세 개는 렌즈와 눈 사이 거리예요. 지금 조건(', em((sim.summary.astig ? '난시 절반을 더한 도수 ' : '') + fmtD(se) + ', ' + mmText(vdNow()) + ' mm'), ')은 ', em(fmtChange(sim.summary.minif)), '예요.']
      .forEach(function (c) { lead.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });

    var table = h('table', { class: 'plain-table' }), head = h('tr', {}, [h('th', { scope: 'col', text: '도수' })]);
    Sim.CURVE_VDS.forEach(function (vd) { head.appendChild(h('th', { scope: 'col', text: '거리 ' + vd + ' mm' })); });
    table.appendChild(h('thead', {}, [head]));
    var tb = h('tbody');
    rows.forEach(function (r, i) {
      if (i % 4) return;
      var tr = h('tr', {}, [h('th', { scope: 'row', text: fmtD(r.S) })]);
      Sim.CURVE_VDS.forEach(function (vd) { tr.appendChild(h('td', { text: r['v' + vd].toFixed(1) + '%' })); });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    var holder = $('chartTable');
    holder.textContent = '';
    holder.appendChild(table);
    holder.appendChild(h('p', { class: 'fine', text: lens.label + ' 렌즈, 보는 거리 ' + distText(state.camDist) + ' 기준.' }));
  }

  /* ── 덜 작아 보이게 하는 방법 ──────────────────────────────────────── */
  function renderTips() {
    var list = $('tipsList'), s = sim.summary, se = meanSE();
    list.textContent = '';
    function tip(title, parts) {
      var span = h('span');
      parts.forEach(function (c) { span.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
      list.appendChild(h('li', {}, [h('strong', { text: title }), span]));
    }
    if (Math.abs(se) < 0.125) { tip('도수를 넣어 보세요', ['도수가 0이면 눈 크기 변화가 없어요. 도수를 넣으면 방법마다 얼마나 달라지는지 계산해 보여 드려요.']); return; }

    var vd0 = vdNow(), vd2 = Math.max(6, vd0 - 2);
    if (vd2 < vd0) {
      var near = Sim.compute(S(), photo.geom, { patch: { vd: vd2 }, light: true, layout: sim.layout }).summary.minif;
      tip('렌즈를 눈에 더 가깝게', ['코받침을 조정하거나 얼굴에 가깝게 앉는 테를 고르면 렌즈와 눈 사이가 줄어요. ', em(mmText(vd0) + ' → ' + mmText(vd2) + ' mm'), '로 줄이면 ', em(fmtChange(s.minif) + ' → ' + fmtChange(near)), '가 돼요.']);
    } else {
      tip('렌즈를 눈에 더 가깝게', ['지금 값이 이미 가장 가까운 거리예요. 속눈썹이 렌즈에 닿지 않는 선까지가 한계예요.']);
    }

    var sc2 = Math.max(0.86, Math.round((state.frameScale - 0.1) * 100) / 100);
    if (sc2 < state.frameScale - 0.005) {
      var small = Sim.compute(S(), photo.geom, { patch: { frameScale: sc2 } }).summary;
      tip('렌즈가 작은 테 고르기', ['렌즈가 작고 눈동자가 렌즈 가운데에 올수록 가장자리가 얇아져요. 지금 테를 10% 작게 하면 가장 두꺼운 곳이 ', em(s.etMax.toFixed(1) + ' → ' + small.etMax.toFixed(1) + ' mm'), ', 무게는 ', em(s.mass.toFixed(1) + ' → ' + small.mass.toFixed(1) + ' g'), '이 돼요. 눈 크기는 그대로지만 얼굴선이 꺾여 보이는 부분이 줄어요.']);
    } else {
      tip('렌즈가 작은 테 고르기', ['렌즈가 작고 눈동자가 렌즈 가운데에 올수록 가장자리가 얇아지고, 얼굴선이 꺾여 보이는 부분도 줄어요.']);
    }

    if (tableRows) {
      var cur = null, hi = tableRows[3];
      tableRows.forEach(function (r) { if (r.key === state.lensKey) cur = r; });
      if (cur && (cur.key === '174' || cur.key === '180')) cur = tableRows[0];
      if (cur) {
        var dm = hi.mass / cur.mass - 1, massPart;
        if (dm < -0.02) massPart = ['무게도 ', em(cur.mass.toFixed(1) + ' → ' + hi.mass.toFixed(1) + ' g'), '으로 가벼워져요. '];
        else if (dm <= 0.02) massPart = ['무게는 ', em(cur.mass.toFixed(1) + ' → ' + hi.mass.toFixed(1) + ' g'), '으로 비슷해요. '];
        else massPart = ['무게는 ', em(cur.mass.toFixed(1) + ' → ' + hi.mass.toFixed(1) + ' g'), '으로 조금 늘어요(고굴절 소재일수록 재질이 무거워서요). '];
        tip('얇은 렌즈는 두께를 줄이는 선택', [cur.lens.label + '에서 1.74로 바꾸면 가장자리가 ', em(cur.etMax.toFixed(1) + ' → ' + hi.etMax.toFixed(1) + ' mm'), '로 얇아지고, ']
          .concat(massPart, ['눈 축소율은 ', em(fmtPct(cur.minif, 2) + ' → ' + fmtPct(hi.minif, 2)), Math.abs(cur.minif - hi.minif) < 0.0005 ? '로 거의 같아요.' : '로 조금 달라질 뿐이에요.']));
      }
    }

    tip('콘택트렌즈와 비교하면', ['콘택트렌즈는 눈에 붙어 있어서 같은 교정에서도 ', em(fmtChange(Sim.contactMinif(se))), ' 정도만 작아 보여요. 안경은 ', em(fmtChange(s.minif)), '예요.']);
  }

  /* ── 계산 근거의 실제 대입값 ───────────────────────────────────────── */
  function renderBasis() {
    var e = sim.byRx.R, f = e.mag.form, g = photo.geom, list = $('basisLive');
    var thin = Math.sqrt(e.mag.thinA * e.mag.thinP);
    var src = g.source === 'sample' ? '예시 그림' : (state.pdMode === 'pd' ? '입력한 PD 기준' : '홍채 지름 기준');
    var rows = [
      ['도수 F' + (f.C ? ' (오른쪽 눈, 근시 + 난시의 절반)' : ' (오른쪽 눈)'), fmtD(f.se)],
      ['렌즈 뒷면에서 눈동자까지 d' + (Math.abs(e.mag.vd - vdNow()) >= 0.05 ? ' (렌즈 모양·보정으로 ' + (e.mag.vd - vdNow() > 0 ? '+' : MINUS) + Math.abs(e.mag.vd - vdNow()).toFixed(1) + ' mm)' : ''),
        e.mag.vd.toFixed(1) + ' + 3.0 = ' + e.mag.d.toFixed(1) + ' mm'],
      ['위 공식(얇은 렌즈)으로 구한 M', thin.toFixed(4) + ' (' + fmtChange(1 - thin, 2) + ')'],
      ['렌즈 두께·곡률·보는 거리까지 넣은 M', e.mag.Mmean.toFixed(4) + ' (' + fmtChange(1 - e.mag.Mmean, 2) + ')'],
      ['렌즈 앞면 곡률, 중심 두께' + (f.lens.est ? ' (추정)' : (Optics.inSpecRange(f.lens, f.se) ? ' (사양서)' : ' (사양서 범위 밖)')), '+' + f.bc153.toFixed(2) + ' D, ' + f.t.toFixed(1) + ' mm'],
      ['사진 축척', (1 / g.mmPerPx).toFixed(2) + ' px/mm (' + src + ')']
    ];
    list.textContent = '';
    rows.forEach(function (r) { list.appendChild(h('li', {}, [h('span', { text: r[0] }), h('b', { text: r[1] })])); });
  }

  /* ── 한 번의 갱신 ──────────────────────────────────────────────────── */
  function applyScale() {
    var g = photo.geom, target = state.pdMode === 'pd' ? state.pdMm / g.pdPx : photo.irisMmPerPx;
    if (Math.abs(target - g.mmPerPx) > 1e-9) { FaceDetect.rescale(g, target); geomRev++; }
  }
  function update() {
    dirty = false;
    if (!photo) return;
    if (photo.detecting) { compose(); paint(); return; }
    applyScale();
    sim = Sim.compute(S(), photo.geom);
    compose(); paint();
    renderResults(); renderOutputs(); renderLensThickness();
    if ($('deep').open) renderDeep();
    renderReal();
    paintRanges();
    if (wantTone()) { if (!tone) toneStart(); else if (tone.res) recoMaybe(); }
    queueSave();
  }
  /* 굴절률 단추 아래에 지금 도수·테에서의 가장자리 두께를 적어, 굴절률을 바꾸면 무엇이 달라지는지 바로 보이게 한다 */
  function renderLensThickness() {
    var rows = Sim.lensTable(S(), photo.geom, sim.layout), byKey = {};
    rows.forEach(function (r) { byKey[r.key] = r; });
    Array.prototype.forEach.call($('lensSeg').children, function (b) {
      var r = byKey[b.getAttribute('data-key')];
      if (!r) return;
      var t = r.etMax.toFixed(1) + ' mm';
      b.querySelector('span').textContent = t;
      b.setAttribute('aria-label', b.querySelector('b').textContent + ' ' + (LENS_HINT[r.key] || '') + ', 가장자리 두께 ' + t);
    });
  }
  /* 자세히 보기 안쪽: 굴절률 비교표, 그래프, 덜 작아 보이는 방법, 계산 근거 */
  function renderDeep() {
    if (!sim || !photo || photo.detecting) return;
    renderLensTable(); renderChart(false); renderTips(); renderBasis();
  }
  function schedule() {
    if (dirty) return;
    dirty = true;
    window.requestAnimationFrame(function () {
      try { update(); } catch (err) { dirty = false; if (window.console) console.error(err); }
    });
  }

  /* ── 사진 ──────────────────────────────────────────────────────────── */
  function setStatus(text, tone) {
    var s = $('photoStatus');
    s.textContent = text;
    if (tone) s.setAttribute('data-tone', tone); else s.removeAttribute('data-tone');
    $('hudStatus').textContent = text;              // 새 화면에서는 사진 위에 띄운다
    statusNow = text || '';
    gateSync();
  }
  function setNow(text) { $('photoNow').textContent = text; }
  var BUSY_TEXT = '얼굴을 찾는 중…';
  function photoLabel() { return photo && photo.kind === 'user' ? '내 사진' : (photo && photo.kind === 'camera' ? '카메라' : (SIMPLE ? '사진 없음' : '예시 얼굴')); }
  function setPhoto(canvas, geom, kind, flags) {
    if (photo && photo.canvas !== canvas) Render.forgetSource(photo.canvas);
    photo = { canvas: canvas, geom: geom, kind: kind, irisMmPerPx: geom.mmPerPx, guess: !!(flags && flags.guess), detecting: !!(flags && flags.detecting), flip: !!(flags && flags.flip) };
    geomRev++;
    setHidden($('sampleChip'), kind !== 'sample');
    $('busyChip').textContent = BUSY_TEXT;
    setHidden($('busyChip'), !photo.detecting);
    setHidden($('btnAdjust'), kind !== 'user' || photo.detecting);     // 눈 위치 맞추기는 내 사진일 때만
    $('viewer').setAttribute('data-busy', photo.detecting ? '1' : '0');
    toneReset(); hudSync(); gateSync();
    schedule();
  }
  /* 새 화면에서는 예시 얼굴을 화면에 내보내지 않는다. 카메라나 사진이 오기 전까지 계산이 돌 자리만 채워 둔다(그동안은 gate 화면이 덮는다) */
  function useSample() {
    endLive();
    loadToken++;
    exitAdjust();
    clearReal();
    var c = document.createElement('canvas');
    SampleFace.draw(c);
    setPhoto(c, FaceDetect.finalize(SampleFace.geometry()), 'sample');
    setStatus(''); setNow(photoLabel());
  }
  function decodeViaImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function decode(file) {
    if (window.createImageBitmap) {
      return window.createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return decodeViaImg(file); });
    }
    return decodeViaImg(file);
  }
  /* 원본의 한 영역을 작업용 캔버스로 옮긴다 */
  function workingCanvas(src, sx, sy, sw, sh, k) {
    var c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d', { willReadFrequently: true }).drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  }
  /* 줄여서 본 사진(배율 k)에서 얼굴이 작게 잡혔을 때, 원본(bw×bh)에서 다시 자를 영역을 정한다.
   * 화면에 보이는 범위(얼굴 폭의 1.5배 × 1.9배)보다 조금 넉넉한 얼굴 폭의 2.1배 × 2.6배를 자른다.
   * 원본에 남는 해상도가 없거나 얻는 게 25% 미만이면 null */
  function closeUpPlan(g, k, bw, bh) {
    if (!(k < 1)) return null;
    var faceW = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y);
    if (!(faceW > g.pdPx * 1.4)) faceW = g.pdPx * 2.2;
    var w = Math.min(bw, Math.round(faceW * 2.1 / k)), h = Math.min(bh, Math.round(faceW * 2.6 / k));
    var k2 = Math.min(1, MAX_SIDE / Math.max(w, h));
    if (!(w > 8 && h > 8) || k2 < k * 1.25) return null;
    var cx = g.mid.x / k, cy = (g.mid.y + faceW * 0.14) / k;
    return { x: Math.round(clamp(cx - w / 2, 0, bw - w)), y: Math.round(clamp(cy - h / 2, 0, bh - h)), w: w, h: h, k: k2 };
  }
  /* 사진에서 잰 눈동자 사이 거리가 보통 범위를 벗어났을 때만 알린다 */
  function pdWarning(g) {
    var pd = g.pdMm;
    if (!(pd < 52 || pd > 74)) return '';
    return '눈 사이 거리가 약 ' + pd.toFixed(0) + ' mm로 나왔어요. 보통(54~72 mm)과 달라서 크기가 어긋났을 수 있어요. 세부 조정에서 내 PD를 넣으면 정확해져요.';
  }
  async function handleFile(file) {
    if (!file) return;
    var token = ++loadToken;
    if (!live) { exitAdjust(); clearReal(); }
    setStatus(''); setNow('여는 중…');
    var bmp;
    function unreadable() { setNow(photoLabel()); setStatus('이 파일은 열 수 없어요. JPG나 PNG 사진으로 올려 주세요.', 'warn'); }
    try { bmp = await decode(file); }
    catch (e) { if (token === loadToken) unreadable(); return; }
    if (token !== loadToken) return;
    var bw = bmp.naturalWidth || bmp.width, bh = bmp.naturalHeight || bmp.height;
    if (!(bw > 0 && bh > 0)) { unreadable(); return; }
    if (live) {                             // 카메라를 보던 중이면 사진을 다 연 지금 끈다(전에 보던 사진으로 돌아가지 않고 바로 새 사진으로)
      var was = endLive();
      camFailed = false; camResume = false;
      if (was && was.prev && was.prev.canvas !== photo.canvas) Render.forgetSource(was.prev.canvas);
      clearReal();
    }
    await usePicture(bmp, bw, bh, token, false);
  }
  /* 원본 그림(파일에서 푼 것, 또는 카메라에서 찍은 장면)을 내 사진으로 쓴다. flip: 좌우가 뒤집힌 그림인지 */
  async function usePicture(bmp, bw, bh, token, flip, carry) {
    var k = Math.min(1, MAX_SIDE / Math.max(bw, bh));
    var c = workingCanvas(bmp, 0, 0, bw, bh, k);
    function done() { if (bmp && bmp.close) bmp.close(); bmp = null; }

    setPhoto(c, FaceDetect.guessGeometry(c.width, c.height), 'user', { guess: true, detecting: true, flip: flip });
    setNow('얼굴 찾는 중…');
    setStatus(FaceDetect.loadedFrom() ? '' : '처음에는 얼굴 인식 엔진(약 13 MB)을 받아오느라 조금 걸려요.');
    var geom = null, failed = false, map = { x: 0, y: 0, k: k };
    try { geom = await FaceDetect.detect(c); } catch (e) { failed = true; if (window.console) console.warn('얼굴 인식 실패', e); }
    if (token !== loadToken) { done(); return; }

    /* 얼굴이 사진의 일부만 차지하면, 원본에서 얼굴 둘레만 다시 잘라 더 선명한 사진으로 한 번 더 찾는다 */
    var plan = geom && closeUpPlan(geom, k, bw, bh);
    if (plan) {
      var c2 = workingCanvas(bmp, plan.x, plan.y, plan.w, plan.h, plan.k), geom2 = null;
      try { geom2 = await FaceDetect.detect(c2); } catch (e) { /* 처음 찾은 결과를 그대로 쓴다 */ }
      if (token !== loadToken) { done(); return; }
      if (geom2) { c = c2; geom = geom2; map = { x: plan.x, y: plan.y, k: plan.k }; }
    }
    var patches = geom ? eyePatches(bmp, geom, map) : null;     // '실제 안경과 비교하기'에서 눈동자 지름을 원본 해상도로 잴 때 쓴다
    done();

    if (geom) {
      setPhoto(c, geom, 'user', { flip: flip });
      photo.patches = patches;
      if (carry && carry.vd > 0) photo.vdCarry = carry.vd;       // 카메라에서 찍은 장면은 그동안 여러 장면에서 어림해 둔 값을 이어 쓴다
      setNow('내 사진');
      setStatus([pdWarning(geom)].concat(geom.warnings).filter(Boolean).join(' '), 'warn');     // 알릴 일이 없으면 빈 줄(숨김)
    } else {
      setPhoto(c, FaceDetect.guessGeometry(c.width, c.height), 'user', { guess: true, flip: flip });
      setNow('내 사진');
      setStatus(failed
        ? '얼굴 인식 엔진을 불러오지 못했어요(처음 한 번은 인터넷이 필요해요). 동그라미 두 개를 눈동자에 맞춰 주세요.'
        : '얼굴을 못 찾았어요. 동그라미 두 개를 눈동자에 맞춰 주세요.', 'warn');
      enterAdjust();
    }
  }

  /* ── 카메라 실시간 ─────────────────────────────────────────────────────
   * 카메라 영상의 장면마다 얼굴을 따라가며(live.js) 쓰기 전·후 그림을 다시 그린다.
   * 도수·렌즈·테를 바꾸면 평소처럼 update()가 돌고, 그 사이 장면들은 그림만 새로 그린다(숫자 칸은 가끔만 고친다). */
  var CAM_ASK_KEY = 'eyeMinifSim.camAsk', camAsked = false;
  function camSupported() { return !!(Live && Live.supported()); }
  function camButton(on) {                   // 카메라를 쓸 수 있는 곳에서는 카메라가 첫 번째 단추
    setHidden($('btnCam'), !on || (SIMPLE && !!live));
    if (!SIMPLE) setHidden($('hudCam'), !on);
    $('photoRow').classList.toggle('has-cam', on);
    $('btnUpload').classList.toggle('btn-primary', !on);
  }
  function camUsable() { return camSupported() && !camBlocked; }
  /* 카메라를 아예 내주지 않는 곳(휴대폰 앱 등)이라고 화면이 알려 주면 단추를 감춘다. 알 수 없으면 그대로 둔다 */
  function camBlock() {
    if (live || camStarting) return;
    camBlocked = true; camAuto = false;
    camButton(false); hudSync(); gateSync();
  }
  function camCheck() {
    var c = window.claude;
    if (!c || typeof c.use !== 'function') return;
    Promise.resolve().then(function () { return c.use('permissions'); }).then(function (p) {
      return p && typeof p.state === 'function' ? p.state('camera') : null;
    }).then(function (s) {
      if (s === 'unavailable') camBlock();
    }).catch(function () { /* 알 수 없으면 단추를 둔다. 눌렀을 때 안 되면 그때 알려 준다 */ });
  }
  /* 새 화면: 들어오자마자 카메라를 켠다. 카메라를 내주지 않는 곳인지 먼저 물어보고(답이 늦으면 그냥 켜 본다), 아니면 바로 켠다 */
  function autoCamera() {
    var c = window.claude, settled = false, wait = null;
    function go() {
      if (settled) return;
      settled = true; clearTimeout(wait);
      camAuto = false;
      startCamera();
      gateSync();
    }
    bootNote('카메라를 준비하고 있어요');
    if (!c || typeof c.use !== 'function') { go(); return; }
    wait = setTimeout(go, 1500);
    Promise.resolve().then(function () { return c.use('permissions'); }).then(function (p) {
      return p && typeof p.state === 'function' ? p.state('camera') : null;
    }).then(function (st) {
      if (st !== 'unavailable') { go(); return; }
      settled = true; clearTimeout(wait);
      camBlock();
    }, go);
  }
  function camFlag(on) {
    try { if (on) window.localStorage.setItem(CAM_ASK_KEY, String(Date.now())); else window.localStorage.removeItem(CAM_ASK_KEY); } catch (e) { /* 없어도 동작한다 */ }
  }
  function camUI(on) {
    setHidden($('photoRow'), on && !SIMPLE); setHidden($('camRow'), !on);     // 새 화면의 더보기에서는 카메라를 보는 중에도 사진을 올릴 수 있게 둔다
    if (SIMPLE) setHidden($('btnCam'), on || !camUsable());
    setHidden($('liveChip'), !on);
    if (on) { setHidden($('sampleChip'), true); setHidden($('btnAdjust'), true); }
    hudSync(); gateSync();
  }
  /* 다른 앱 안에서 열린 화면(카카오톡 등)인지. 이런 곳은 허용해도 카메라가 안 켜지거나 응답이 없는 일이 있다 */
  function inAppName() {
    var ua = (window.navigator && window.navigator.userAgent) || '';
    if (/KAKAOTALK/i.test(ua)) return '카카오톡';
    if (/NAVER\(inapp/i.test(ua)) return '네이버 앱';
    if (/Instagram/i.test(ua)) return '인스타그램';
    if (/FBAN|FBAV|FB_IAB|Line\/|DaumApps|BAND\//i.test(ua)) return '앱';
    return '';
  }
  function inAppHint(app) { return app + ' 안에서 연 화면이라 카메라가 막혔을 수 있어요. 오른쪽 아래 ⋮(아이폰은 공유 단추)에서 다른 브라우저로 열어 주세요.'; }
  function onClaude() { return !!(window.claude && typeof window.claude.use === 'function'); }
  function camErrorText(err) {
    var name = err && err.name, app = inAppName();
    if (err && err.stage === 'play') return '아래 단추를 누르면 카메라가 켜져요.';          // 허용은 됐는데 브라우저가 단추를 누른 뒤에만 영상을 틀어 주는 경우
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return '카메라를 찾지 못했어요. 사진을 올려서 볼 수 있어요.';
    if (name === 'NotReadableError' || name === 'TrackStartError') return '카메라를 열지 못했어요. 다른 앱이 카메라를 쓰고 있는지 확인해 주세요.';
    if ((name === 'NotAllowedError' || name === 'SecurityError') && app) return inAppHint(app);
    if ((name === 'NotAllowedError' || name === 'SecurityError') && !onClaude())    // 보통 웹사이트: 허용 창에서 거절했거나 브라우저 설정에서 막혀 있다
      return '카메라가 막혀 있어요. 주소창의 자물쇠(사이트 설정)에서 카메라를 허용한 뒤 다시 눌러 주세요.';
    if ((name === 'NotAllowedError' || name === 'SecurityError') && !camAsked)      // 처음: 허용을 묻는 창이 떠 있을 수 있다(허용하면 화면이 새로 열리는 곳도 있다)
      return '카메라를 아직 쓸 수 없어요. 허용할지 묻는 창이 뜨면 허용한 뒤 \'카메라 켜기\'를 한 번 더 눌러 주세요.';
    return '여기서는 카메라를 쓸 수 없어요. 사진을 올려서 볼 수 있어요.';
  }
  async function startCamera() {
    if (live || camStarting || !camSupported()) return;
    camStarting = true; camAuto = false; camFailed = false; camResume = false;
    var token = ++loadToken, prev = photo;
    exitAdjust();
    setStatus(''); setNow('카메라 켜는 중…');
    hudSync();
    camFlag(true);                           // 허용 창에서 허용하면 화면이 새로 열리는 곳이 있다. 그때 다시 켜려고 적어 둔다
    var slow = setTimeout(function () {      // 한참 응답이 없으면(허용 창을 못 봤거나, 앱 안 브라우저가 답을 안 주는 경우) 무엇을 하면 되는지 알려 준다
      if (!camStarting || token !== loadToken) return;
      var app = inAppName();
      setStatus(app ? inAppHint(app) : '카메라를 써도 되는지 묻는 창이 보이면 허용을 눌러 주세요.');
    }, 7000);
    var ask = setTimeout(function () {       // 로딩 화면에서 기다리는 중이면 거기에도 알려 준다
      if (camStarting && token === loadToken) bootNote('카메라 허용을 눌러 주세요 · 영상은 내 기기에서만 써요');
    }, 1200);
    try {
      await Live.start({ onFrame: liveFrame, onEnd: liveEnded });
    } catch (err) {
      clearTimeout(slow); clearTimeout(ask);
      var refused = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      camStarting = false;
      if (!refused || camAsked) camFlag(false);                 // 처음 거절된 것이면 적어 둔 채로 둔다(허용 뒤 새로 열린 화면에서 안내하려고)
      if (token === loadToken) { camFailed = true; setNow(photoLabel()); setStatus(camErrorText(err), 'warn'); }
      if (refused) camAsked = true;
      hudSync(); gateSync();
      return;
    }
    clearTimeout(slow); clearTimeout(ask);
    camStarting = false; camFlag(false);
    if (token !== loadToken) { Live.stop(); hudSync(); gateSync(); return; }          // 켜지는 사이에 다른 사진을 골랐다
    live = { prev: prev, crop: null, follow: false, key: '', seen: 0, lastDom: 0, tPrev: 0, said: null, pd: 0, vd: 0, ready: 0, t0: 0, zoom: 'face', mode: narrow() ? 'blink' : state.view.mode };
    stopBlink(); $('viewer').setAttribute('data-show', 'after');
    toneReset();
    camUI(true); applyView();
    setNow('카메라'); setStatus('');
    bootNote('얼굴 인식을 준비하고 있어요');
    if (!SIMPLE && !twoColumns() && $('viewerCard').scrollIntoView) $('viewerCard').scrollIntoView({ block: 'nearest' });
  }
  /* 카메라를 끄고 단추들을 사진 모드로 돌려놓는다. 무엇을 보여 줄지는 부른 쪽이 정한다 */
  function endLive() {
    if (!live) return null;
    if (shot) endShot();                              // 카메라가 꺼지면(화면을 떠남, 끄기) 찍은 뒤 화면도 닫는다
    var was = live;
    live = null;
    Live.stop();
    camUI(false); stopBlink(); $('viewer').setAttribute('data-show', 'after'); applyView();
    $('busyChip').textContent = BUSY_TEXT; setHidden($('busyChip'), true);
    return was;
  }
  function restorePhoto(prev) {
    if (prev && prev.kind === 'user' && !prev.detecting) {
      if (photo && photo.canvas !== prev.canvas) Render.forgetSource(photo.canvas);
      photo = prev; geomRev++;
      setHidden($('sampleChip'), true); setHidden($('btnAdjust'), false);
      setNow('내 사진');
      toneReset(); hudSync(); gateSync();
      schedule();
    } else useSample();
  }
  function stopCamera() {                    // 끄기 단추: 켜기 전에 보던 사진으로 돌아간다(새 화면에서 보던 사진이 없으면 '카메라가 꺼져 있어요' 화면)
    var was = endLive();
    if (!was) return;
    loadToken++;
    camFailed = false; camResume = false;
    restorePhoto(was.prev);
    setStatus('');
  }
  function liveEnded(reason) {               // 화면을 떠났거나 카메라 연결이 끊겼을 때
    var was = endLive();
    if (!was) return;
    loadToken++;
    restorePhoto(was.prev);
    if (SIMPLE && (reason === 'hidden' || document.hidden)) camResume = true;     // 새 화면: 돌아오면 다시 켠다
    if (reason === 'hidden') setStatus('화면을 떠나서 카메라를 껐어요.');
    else setStatus('카메라 연결이 끊겼어요.', 'warn');
  }
  function camBack() {                       // 화면으로 돌아왔을 때
    if (!SIMPLE || document.hidden || !camResume) return;
    camResume = false;
    if (!live && !camStarting) startCamera();
  }
  function shootCamera() {                   // 지금 장면을 내 사진으로(저장하거나 실제 안경과 비교할 때)
    if (!live) return;
    var shot = Live.snapshot(), was = endLive();
    if (!shot) { loadToken++; restorePhoto(was.prev); return; }
    var token = ++loadToken;
    clearReal();
    setStatus('');
    usePicture(shot, shot.width, shot.height, token, true, { vd: was.vd });
  }
  function liveSay(text) {
    if (live.said === text) return;
    live.said = text;
    $('busyChip').textContent = text || BUSY_TEXT;
    setHidden($('busyChip'), !text);
  }
  /* 카메라 화면에서 보여 줄 범위. 얼굴을 장면마다 정확히 가운데로 당기면 배경이 떨리고, 고개를 움직여도 화면이 그대로라 어색하다.
     그래서 범위를 붙잡아 두고, 얼굴이 가운데에서 꽤 벗어나거나 크기가 많이 달라졌을 때만 부드럽게 다시 맞춘다. */
  function liveCrop(dt) {
    var W = photo.canvas.width, H = photo.canvas.height, zoom = viewZoom(), far = liveFaceAr(), key = zoom + ':' + far + ':' + W + 'x' + H, c = live.crop;
    if (SIMPLE) key += ':' + viewMode() + (sheetOpen() ? ':s' : '');
    if (photo.detecting) {
      if (c && live.key === key) return;                         // 얼굴을 놓친 동안에는 보던 범위 그대로
      if (SIMPLE) { live.crop = cameraRect(); live.key = key; live.follow = true; return; }
      var ar = zoom === 'eyes' ? 2.4 : far, w = Math.min(W, H * ar), hh = w / ar;
      live.crop = { x: (W - w) / 2, y: (H - hh) / 2, w: w, h: hh }; live.key = key; live.follow = true;
      return;
    }
    var t = cropRect(zoom);
    if (!c || live.key !== key) { live.crop = t; live.key = key; live.follow = false; return; }
    var dx = (t.x + t.w / 2 - c.x - c.w / 2) / c.w, dy = (t.y + t.h / 2 - c.y - c.h / 2) / c.h, ds = Math.log(t.w / c.w);
    if (!live.follow && (Math.abs(dx) > 0.12 || Math.abs(dy) > 0.12 || Math.abs(ds) > 0.14)) live.follow = true;
    if (!live.follow) return;
    var a = 1 - Math.exp(-dt / 0.3);
    c.x += (t.x - c.x) * a; c.y += (t.y - c.y) * a; c.w += (t.w - c.w) * a; c.h += (t.h - c.h) * a;
    if (Math.abs(dx) < 0.015 && Math.abs(dy) < 0.015 && Math.abs(ds) < 0.02) live.follow = false;
  }
  function liveFrame(canvas, geom, info) {
    if (!live) return;
    if (shot) { if (live.seen) live.seen = info.t; return; }     // 찍은 뒤 화면이 떠 있는 동안은 그림과 숫자를 멈춘다(그동안은 얼굴이 없던 시간으로 치지 않는다)
    if (info.engine === 'failed') {
      stopCamera(); camFailed = true;
      setStatus('얼굴 인식 엔진을 불러오지 못했어요(처음 한 번은 인터넷이 필요해요). 사진을 올려서 볼 수 있어요.', 'warn');
      return;
    }
    var W = canvas.width, H = canvas.height;
    if (!live.t0) live.t0 = info.t;
    if (!photo || photo.kind !== 'camera' || photo.canvas !== canvas) {
      var g0 = FaceDetect.guessGeometry(W, H);
      photo = { canvas: canvas, geom: g0, kind: 'camera', irisMmPerPx: g0.mmPerPx, guess: false, detecting: true, flip: true };
      $('viewer').setAttribute('data-busy', '0');
      gateSync();
    }
    if (geom) {
      if (SIMPLE && live.seen && info.t - live.seen > TONE_AWAY) toneReset();     // 한동안 얼굴이 없었으면 다른 사람일 수 있다. 얼굴 색을 다시 재서 줄을 다시 세운다
      /* 한 사람의 두 눈 사이 거리는 변하지 않는다. 장면마다 조금씩 다르게 재어지는 값을 그대로 쓰면 두께·무게 숫자가 0.1씩 흔들리므로,
         숫자 계산에는 붙잡아 둔 값을 쓰고(0.5 mm 넘게 벗어날 때만 바꾼다), 그림의 축척은 장면마다 잰 대로 부드럽게 따라간다. */
      var pd = geom.pdPx * geom.mmPerPx;
      if (!live.pd || Math.abs(pd - live.pd) > 0.5) live.pd = pd;
      photo.geom = geom; photo.irisMmPerPx = geom.mmPerPx; photo.detecting = false; live.seen = info.t;
    } else if (photo.detecting || info.t - live.seen > 250 || photo.geom.W !== W) {    // 한두 장면 놓친 것은 앞 장면 자리 그대로 둔다
      if (photo.geom.W !== W || photo.geom.H !== H) { photo.geom = FaceDetect.guessGeometry(W, H); photo.irisMmPerPx = photo.geom.mmPerPx; }
      photo.detecting = true;
      if (info.t - live.seen > 1500) { live.pd = 0; live.vd = 0; }   // 한동안 얼굴이 없었으면 다른 사람일 수 있다
      if (SIMPLE && tone && live.seen && info.t - live.seen > TONE_AWAY) toneReset();     // 얼굴이 없는데 앞사람의 추천이 남아 있지 않게 톤 한 줄과 번호표를 지운다
    }
    geomRev++;
    liveSay(info.engine !== 'ready' ? '얼굴 인식 준비 중…' : (photo.detecting ? '얼굴을 화면 가운데에 비춰 주세요' : ''));
    if (!bootOver) {                                            // 로딩 화면: 얼굴을 찾았거나, 엔진이 준비되고도 한동안 얼굴이 없으면 걷는다. 톤은 화면이 걷혀 얼굴이 보인 뒤에 잰다(toneFeed)
      if (info.engine === 'ready' && !live.ready) { live.ready = info.t; bootNote('얼굴을 찾고 있어요'); }
      var waited = live.ready ? info.t - live.ready : 0;
      if (!photo.detecting) { bootNote('얼굴을 찾았어요 · 톤은 하얀 빛에서 더 잘 맞아요'); bootDone(); }
      else if (waited > 2500) bootDone();
    }
    var dt = live.tPrev ? clamp((info.t - live.tPrev) / 1000, 0.001, 0.2) : 0.033;
    live.tPrev = info.t;
    if (photo.detecting) { liveCrop(dt); compose(); paint(); return; }
    applyScale();
    photo.geom.pdFit = state.pdMode === 'pd' ? photo.geom.pdMm : live.pd;
    /* 렌즈와 눈 사이 거리 어림도 붙잡아 둔다(1 mm 단위, 0.7 mm 넘게 벗어날 때만 바꾼다). 그러지 않으면 축소율 숫자가 흔들린다 */
    var ve = photo.geom.vdEst;
    if (ve > 0 && (!live.vd || Math.abs(ve - live.vd) > 0.7)) live.vd = Math.round(ve);
    sim = Sim.compute(S(), photo.geom);
    liveCrop(dt);
    compose(); paint();
    if (wantTone()) {
      if (!tone) tone = toneNew();
      toneFeed(canvas, info);
      if (SIMPLE && !tone.res && !tone.hinted) { tone.hinted = true; renderReco(); }     // '찾는 중' 한 줄
    }
    if (info.t - live.lastDom > 1000) {                         // 숫자 칸은 가끔만(도수 등을 바꾸면 update()가 바로 고친다)
      live.lastDom = info.t;
      renderResults(); renderOutputs(); renderLensThickness();
      if ($('deep').open) renderDeep();
      if (wantTone() && tone && tone.res) recoMaybe();
    }
  }

  /* ── 눈 위치 직접 맞추기 ───────────────────────────────────────────── */
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function svgEl(name, attrs) { var e = document.createElementNS(SVG_NS, name); for (var k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function enterAdjust() {
    if (!photo || photo.detecting) return;
    if (SIMPLE && sheetOpen()) setSheet(false);        // 새 화면: 더보기를 연 채로 맞추면 휴대폰에서는 낮아진 사진 칸의 눈 자리를 안내 칸이 덮는다. 닫고 화면 전체에서 맞춘다
    var g = photo.geom, W = photo.canvas.width, H = photo.canvas.height;
    var crop = photo.guess ? { x: 0, y: 0, w: W, h: H } : cropRect('face');
    adjust = {
      a: { x: g.eyes.L.pupil.x, y: g.eyes.L.pupil.y }, b: { x: g.eyes.R.pupil.x, y: g.eyes.R.pupil.y },
      r: (g.eyes.L.irisR + g.eyes.R.irisR) / 2, crop: crop
    };
    var sl = $('adjustIris');
    sl.min = '2'; sl.max = String(Math.max(20, Math.round(crop.w * 0.1))); sl.step = '0.25'; sl.value = String(adjust.r);
    paintRange(sl);
    buildAdjustLayer();
    applyView();
    Array.prototype.forEach.call($('adjustLayer').querySelectorAll('.ring'), function (r) { r._place(); });
    if ($('viewerCard').scrollIntoView) $('viewerCard').scrollIntoView({ block: 'nearest' });
  }
  function exitAdjust() {
    if (!adjust) return;
    adjust = null;
    applyView();
    schedule();
  }
  function buildAdjustLayer() {
    var svg = $('adjustLayer'), c = adjust.crop, W = photo.canvas.width, H = photo.canvas.height;
    svg.textContent = '';
    svg.setAttribute('viewBox', c.x + ' ' + c.y + ' ' + c.w + ' ' + c.h);
    /* 새 화면에서는 그림(캔버스)이 칸 안에 비율 그대로, 위쪽 가운데에 놓인다(object-fit: contain. 맞추는 동안 --fit-top 은 0).
       보여 주는 범위와 칸의 모양이 다르면(PC 에서 두 칸을 한 칸으로 볼 때, 얼굴을 못 찾아 사진 전체를 보여 줄 때, 사진이 화면보다 낮을 때)
       칸 전체에 늘여 놓으면 동그라미가 그림과 어긋나므로, 동그라미도 그림과 같은 식으로 놓는다 */
    svg.setAttribute('preserveAspectRatio', SIMPLE ? 'xMidYMin meet' : 'none');
    function fit() {                                   // 그림이 놓인 자리(화면 좌표)와 배율(화면 화소 ÷ 사진 화소)
      var r = svg.getBoundingClientRect(), sx = (r.width || 480) / c.w, sy = (r.height || 480) / c.h, ox = 0;
      if (SIMPLE) { sx = sy = Math.min(sx, sy); ox = (r.width - c.w * sx) / 2; }
      return { left: r.left + ox, top: r.top, sx: sx, sy: sy };
    }
    function toImage(e) {
      var f = fit();
      return { x: c.x + (e.clientX - f.left) / f.sx, y: c.y + (e.clientY - f.top) / f.sy };
    }
    ['a', 'b'].forEach(function (k, i) {
      var hit = svgEl('circle', { class: 'hit' });     // 손가락으로 잡기 쉽게 동그라미보다 넓은 투명 영역
      var ring = svgEl('circle', { class: 'ring', tabindex: '0', role: 'button', 'aria-label': (i ? '오른쪽' : '왼쪽') + ' 동그라미. 방향키로 옮길 수 있어요.' });
      var dot = svgEl('circle', { class: 'dot', r: Math.max(1.2, c.w / 280) });
      var grab = null;
      function place() {
        [hit, ring, dot].forEach(function (el) { el.setAttribute('cx', adjust[k].x); el.setAttribute('cy', adjust[k].y); });
        ring.setAttribute('r', adjust.r);
        hit.setAttribute('r', Math.max(adjust.r * 1.15, 24 / fit().sx));
      }
      ring._place = place;
      hit.addEventListener('pointerdown', function (e) {
        var p = toImage(e);
        grab = { dx: adjust[k].x - p.x, dy: adjust[k].y - p.y };
        try { hit.setPointerCapture(e.pointerId); } catch (err) { /* 일부 브라우저는 SVG 요소에서 지원하지 않음 */ }
        e.preventDefault();
      });
      hit.addEventListener('pointermove', function (e) {
        if (!grab || !adjust) return;
        var p = toImage(e);
        adjust[k].x = clamp(p.x + grab.dx, 0, W); adjust[k].y = clamp(p.y + grab.dy, 0, H);
        place();
      });
      function release() { grab = null; }
      hit.addEventListener('pointerup', release);
      hit.addEventListener('pointercancel', release);
      ring.addEventListener('keydown', function (e) {
        var step = (e.shiftKey ? 5 : 1) * Math.max(1, c.w / 600), moved = true;
        if (e.key === 'ArrowLeft') adjust[k].x -= step; else if (e.key === 'ArrowRight') adjust[k].x += step;
        else if (e.key === 'ArrowUp') adjust[k].y -= step; else if (e.key === 'ArrowDown') adjust[k].y += step; else moved = false;
        if (moved) { adjust[k].x = clamp(adjust[k].x, 0, W); adjust[k].y = clamp(adjust[k].y, 0, H); place(); e.preventDefault(); }
      });
      svg.appendChild(hit); svg.appendChild(ring); svg.appendChild(dot);
      place();
    });
  }
  function applyAdjust() {
    if (!adjust || !photo) return;
    var g = FaceDetect.manualGeometry(photo.canvas.width, photo.canvas.height, adjust.a, adjust.b, adjust.r);
    if (photo.geom && photo.geom.bridgeAhead != null) {          // 얼굴 모양에서 어림한 렌즈와 눈 사이 거리는 눈 위치를 고쳐도 그대로 쓴다(축척이 바뀐 만큼만 고친다)
      g.bridgeAhead = photo.geom.bridgeAhead * g.mmPerPx / photo.geom.mmPerPx; g.vdEst = FaceDetect.vdFromBridge(g.bridgeAhead);
    }
    photo.geom = g; photo.irisMmPerPx = g.mmPerPx; photo.guess = false;
    photo.patches = null; photo.fits = null;
    geomRev++;
    adjust = null;
    applyView();
    setStatus(pdWarning(g), 'warn');
    schedule();
  }

  /* ── 결과 카드 저장 ────────────────────────────────────────────────── */
  function roundRect(ctx, x, y, w, hh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function displayFont(px) { return displayReady ? '400 ' + px + 'px "Bagel Fat One", ' + FONT_BODY : '800 ' + px + 'px ' + FONT_BODY; }
  function bodyFont(weight, px) { return weight + ' ' + px + 'px ' + FONT_BODY; }
  /* 글자가 칸을 넘치면 들어갈 때까지 크기를 줄인다 */
  function fitFont(ctx, text, weight, px, maxW, minPx) {
    var size = px;
    ctx.font = bodyFont(weight, size);
    while (size > minPx && ctx.measureText(text).width > maxW) { size -= 1; ctx.font = bodyFont(weight, size); }
  }
  /* 저장용 그림은 그리는 순간에 글꼴이 준비돼 있어야 해서, 카드에 나올 글자를 미리 받아 둔다 */
  function warmFonts() {
    if (!document.fonts || !document.fonts.load) return;
    var words = ['안구 축소율 시뮬레이터', '안경 쓰면 내 눈은?', '쓰기 전', '쓴 후', '눈 크기 변화 눈동자 기준 원래 크기의 로 보여요 거의 그대로예요',
      '도수 렌즈 유리 가장자리 두께 무게 렌즈와 눈 사이', '광학 계산으로 얻은 예측값이에요. 실제 모습과 다를 수 있어요.', '예시 얼굴 그림',
      '0123456789.%+×°·/() RL mm g ' + MINUS];
    [0, 0.01, 0.04, 0.07, 0.1].forEach(function (m) { words.push(Sim.verdict(m).text); });
    Frames.LIST.forEach(function (f) { words.push(f.name); });
    var text = words.join(' ');
    try {
      document.fonts.load('400 40px "Bagel Fat One"', '안경 쓰면 내 눈은? 0123456789.%+' + MINUS).then(function (faces) { displayReady = faces.length > 0; }, function () {});
      ['800', '700', '600'].forEach(function (w) { document.fonts.load(w + ' 24px "Gothic A1"', text).then(function () {}, function () {}); });
    } catch (e) { /* 글꼴을 못 받아도 기기에 있는 글꼴로 그린다 */ }
  }
  /* 시력검사표의 고리(란돌트 고리): 가운데 (x, y), 고리 중심선 반지름 r, 트인 방향 deg */
  function landoltRing(ctx, x, y, r, deg, color) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(deg * Math.PI / 180);
    ctx.strokeStyle = color; ctx.lineWidth = r / 2; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.arc(0, 0, r, 0.2527, Math.PI * 2 - 0.2527); ctx.stroke();
    ctx.restore();
  }
  /* 화면과 같은 모양의 세로 카드: 머리띠 → 인화지(쓰기 전후 사진 + 결과 스티커) → 고른 조건 */
  /* 저장하는 결과 카드는 두 눈을 견주어 보는 그림이다. 새 화면의 카메라는 장면 전체를 보여 주지만(확대 없음), 카드에는 전처럼 얼굴 둘레(4:5)만 담는다 */
  function shareCrop() {
    if (!(SIMPLE && photo.kind === 'camera')) return currentCrop();
    var g = photo.geom, W = photo.canvas.width, H = photo.canvas.height;
    var faceW = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y);
    if (!(faceW > g.pdPx * 1.4)) faceW = g.pdPx * 2.2;
    var w = Math.min(W, faceW * 1.9, H * 0.8), hh = w / 0.8;
    return { x: clamp(g.mid.x - w / 2, 0, W - w), y: clamp(g.mid.y - hh * 0.42, 0, H - hh), w: w, h: hh };
  }
  function buildShareCanvas() {
    var crop = shareCrop(), stacked = crop.w / crop.h > 1.4, s = sim.summary, v = Sim.verdict(s.minif);
    var W = 1080, M = 48, pad = 18, gap = 12, capH = 176;
    var innerW = W - 2 * M - 2 * pad;
    var pw = stacked ? innerW : Math.round((innerW - gap) / 2), ph = Math.round(pw * crop.h / crop.w);
    var photosH = stacked ? ph * 2 + gap : ph;
    var goods = SIMPLE ? goodsById(sim.frame.id) : null, ginfo = goods ? infoOf(goods) : null, extra = ginfo ? 48 : 0;   // 새 화면: 제품명·가격 한 줄이 더 들어간다
    var printY = 212, printH = pad + photosH + capH, H = printY + printH + 196 + extra;
    var cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = CARD.bg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = CARD.hero; ctx.fillRect(0, 0, W, printY + 124);
    landoltRing(ctx, M + 15, 66, 12, 0, CARD.lemon);
    ctx.fillStyle = '#EEF2FF'; ctx.font = bodyFont('700', 27);
    ctx.fillText('안구 축소율 시뮬레이터', M + 42, 76);
    var rx = W - M - 8, radii = [5, 6.6, 8.6, 11.2, 14.4], turns = [90, 270, 180, 90, 0];
    radii.forEach(function (r, i) {
      rx -= r * 1.25;
      landoltRing(ctx, rx, 66, r, turns[i], i === 0 ? CARD.lemon : 'rgba(255, 255, 255, 0.55)');
      rx -= r * 1.25 + 15;
    });
    ctx.fillStyle = '#FFFFFF'; ctx.font = displayFont(66);
    ctx.fillText('안경 쓰면 내 눈은?', M, 164);

    var px0 = M, pw0 = W - 2 * M;
    ctx.save();
    ctx.shadowColor = 'rgba(20, 30, 90, 0.24)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 14;
    ctx.fillStyle = CARD.paper; roundRect(ctx, px0, printY, pw0, printH, 40); ctx.fill();
    ctx.restore();

    function pane(src, x, y, label, after) {
      ctx.save();
      roundRect(ctx, x, y, pw, ph, 24); ctx.clip();
      ctx.fillStyle = '#10142B'; ctx.fillRect(x, y, pw, ph);
      ctx.drawImage(src, crop.x, crop.y, crop.w, crop.h, x, y, pw, ph);
      ctx.restore();
      ctx.font = bodyFont('800', 25);
      var tw = ctx.measureText(label).width + 36;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
      ctx.fillStyle = after ? CARD.pop : '#FFFFFF';
      roundRect(ctx, x + 16, y + 16, tw, 46, 23); ctx.fill();
      ctx.restore();
      ctx.fillStyle = CARD.ink; ctx.textBaseline = 'middle';
      ctx.fillText(label, x + 34, y + 40);
      ctx.textBaseline = 'alphabetic';
    }
    var x0 = px0 + pad, y0 = printY + pad;
    pane(beforeCanvas, x0, y0, '쓰기 전', false);
    pane(afterCanvas, stacked ? x0 : x0 + pw + gap, stacked ? y0 + ph + gap : y0, '쓴 후', true);

    /* 결과 스티커: 사진 아래 가장자리에 걸쳐 비스듬히 붙인다 */
    var big = fmtChange(s.minif), capY = y0 + photosH;
    ctx.font = displayFont(92);
    var sw = ctx.measureText(big).width + 64, sh = 124;
    ctx.save();
    ctx.translate(x0 + 12 + sw / 2, capY + 62); ctx.rotate(-4 * Math.PI / 180);
    ctx.fillStyle = CARD.ink; roundRect(ctx, -sw / 2 + 7, -sh / 2 + 7, sw, sh, 30); ctx.fill();
    ctx.fillStyle = STICKER[v.level] || CARD.lemon; roundRect(ctx, -sw / 2, -sh / 2, sw, sh, 30); ctx.fill();
    ctx.strokeStyle = CARD.ink; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = CARD.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(big, 0, displayReady ? 8 : 4);
    ctx.restore();

    var tx = x0 + 12 + sw + 36, tw2 = px0 + pw0 - pad - 8 - tx;
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = CARD.ink3; fitFont(ctx, '눈 크기 변화 · 눈동자 기준', '700', 23, tw2, 16);
    ctx.fillText('눈 크기 변화 · 눈동자 기준', tx, capY + 54);
    ctx.fillStyle = CARD.ink; fitFont(ctx, v.text, '800', 40, tw2, 24);
    ctx.fillText(v.text, tx, capY + 102);
    var note = Math.abs(s.minif) * 100 >= 0.05 ? '원래 크기의 ' + (100 - s.minif * 100).toFixed(1) + '%로 보여요' : '눈 크기는 거의 그대로예요';
    ctx.fillStyle = CARD.ink2; fitFont(ctx, note, '600', 26, tw2, 18);
    ctx.fillText(note, tx, capY + 142);

    var by = printY + printH + 60;
    if (ginfo) {
      var prod = ginfo.name + (ginfo.price ? ' · ' + won(ginfo.price) : '');
      ctx.fillStyle = CARD.ink; fitFont(ctx, prod, '800', 33, W - 2 * M, 18);
      ctx.fillText(prod, M, by);
      by += extra;
    }
    var spec = tagText() + ' · ' + (SIMPLE ? simpleName(sim.frame) + (goods ? ' · ' + sizeText(goods) : '') : sim.frame.name);
    ctx.fillStyle = ginfo ? CARD.ink2 : CARD.ink; fitFont(ctx, spec, ginfo ? '700' : '800', ginfo ? 27 : 30, W - 2 * M, 18);
    ctx.fillText(spec, M, by);
    var more = '렌즈 가장자리 두께 ' + s.etMax.toFixed(1) + ' mm · 렌즈 무게 ' + s.mass.toFixed(1) + ' g · 렌즈와 눈 사이 ' + mmText(vdNow()) + ' mm';
    ctx.fillStyle = CARD.ink2; fitFont(ctx, more, '600', 25, W - 2 * M, 16);
    ctx.fillText(more, M, by + 44);
    var foot = '광학 계산으로 얻은 예측값이에요. 실제 모습과 다를 수 있어요.' + (photo.kind === 'sample' ? ' (예시 얼굴 그림)' : '');
    ctx.fillStyle = CARD.ink3; fitFont(ctx, foot, '600', 21, W - 2 * M, 14);
    ctx.fillText(foot, M, by + 94);
    return cv;
  }
  /* 새 화면에서 저장하는 사진(12/28): 안경을 쓴 얼굴만 담는다. 그전에는 쓰기 전·후 사진과 숫자, 제품 글이 들어간 결과 카드(buildShareCanvas)였다.
     찍은 뒤 화면처럼 얼굴 둘레만(가로는 귀와 안경다리까지, 세로는 머리카락 위부터 턱 아래까지, 4:5) 담는다.
     원본 화소 그대로 담고, 너무 작으면 가로 720화소까지만 늘린다. 글자나 스티커는 넣지 않는다. */
  function photoCrop() {
    var g = photo.geom, W = photo.canvas.width, H = photo.canvas.height;
    var faceW = Math.hypot(g.faceR.x - g.faceL.x, g.faceR.y - g.faceL.y);
    if (!(faceW > g.pdPx * 1.4)) faceW = g.pdPx * 2.2;
    var w = Math.min(W, faceW * 1.5, H * 0.8), hh = w / 0.8;
    return { x: clamp(g.mid.x - w / 2, 0, W - w), y: clamp(g.mid.y - hh * 0.53, 0, H - hh), w: w, h: hh };
  }
  function buildPhotoCanvas() {
    var crop = photoCrop(), w = Math.round(clamp(crop.w, 720, 1600)), hh = Math.round(w * crop.h / crop.w);
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = hh;
    var ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(afterCanvas, crop.x, crop.y, crop.w, crop.h, 0, 0, w, hh);
    return cv;
  }
  function canvasBlob(cv) {
    var b64 = cv.toDataURL('image/png').split(',')[1], bin = window.atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: 'image/png' });
  }
  function initSave() {
    var c = window.claude;
    function show() { setHidden($('saveRow'), false); setHidden($('hudShot'), false); setHidden($('shotSave'), false); }
    if (c && typeof c.use === 'function') {
      Promise.resolve().then(function () { return c.use('downloads'); }).then(function (dl) {
        if (!dl || typeof dl.save !== 'function') return;
        saver = function (blob, name) { return dl.save({ filename: name, data: blob }); };
        show();
      }).catch(function () { /* 저장 기능이 없는 환경이면 단추를 숨긴 채 둔다 */ });
    } else {
      saver = function (blob, name) {
        var url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        return Promise.resolve();
      };
      show();
    }
  }
  function saveImage() {
    if (!saver || !sim || !photo || photo.detecting) return;
    function say(text) {
      var note = $('saveNote'), note2 = $('shotNote');
      note.textContent = text; note2.textContent = text;
      clearTimeout(saveNoteTimer);
      saveNoteTimer = setTimeout(function () { note.textContent = ''; note2.textContent = ''; }, 4000);
    }
    try {
      var what = SIMPLE ? '사진' : '결과 카드';            // 새 화면: 안경 쓴 얼굴 사진만. 예전 화면: 결과 카드
      var blob = canvasBlob(SIMPLE ? buildPhotoCanvas() : buildShareCanvas());
      Promise.resolve(saver(blob, 'eye-size-preview.png')).then(function () { say(what + (SIMPLE ? '을' : '를') + ' 저장했어요.'); }, function (err) {
        say(err && err.code === 'declined' ? '저장을 취소했어요.' : what + (SIMPLE ? '을' : '를') + ' 저장하지 못했어요.');
      });
    } catch (e) { say(what + (SIMPLE ? '을' : '를') + ' 만들지 못했어요.'); }
  }

  /* ── 실제 안경과 비교 ──────────────────────────────────────────────── */
  /* 1번 칸의 안경 벗은 사진과, 같은 자리에서 안경을 쓰고 찍은 사진에서 눈동자 지름을 재서 실제로 얼마나 줄었는지 구한다.
   * 눈동자 지름을 두 눈동자 사이 거리(PD)로 나눈 값끼리 비교한다. PD는 렌즈 중심이 눈동자 앞에 있으면 렌즈를 써도 그대로라서
   * 두 사진의 크기·촬영 거리가 조금 달라도 상관없다. 렌즈 중심이 눈동자에서 o mm 어긋나면 잰 값이 약 2(1−M)o/PD 만큼 틀어진다. */
  var REC_KEY = 'eyeMinifSim.records.v1';
  var records = loadRecords();
  function loadRecords() {
    try { var t = window.localStorage.getItem(REC_KEY), a = t ? JSON.parse(t) : []; return Array.isArray(a) ? a.slice(-200) : []; }
    catch (e) { return []; }
  }
  function saveRecords() { try { window.localStorage.setItem(REC_KEY, JSON.stringify(records)); } catch (e) { /* 저장을 못 해도 CSV로 받을 수 있다 */ } }
  function setRealStatus(text, tone) {
    var s = $('realStatus');
    s.textContent = text;
    if (tone) s.setAttribute('data-tone', tone); else s.removeAttribute('data-tone');
  }
  function clearReal() {
    realToken++; real = null; lastMeasure = null;
    setRealStatus('');
    renderReal();
  }
  /* 1번 칸 사진이 비교 기준으로 쓸 수 있는 상태인지 */
  function bareReady() { return !!(photo && photo.kind === 'user' && !photo.detecting && !photo.guess); }

  async function handleRealFile(file) {
    if (!file) return;
    var token = ++realToken;
    if (!bareReady()) {
      setRealStatus(photo && photo.kind === 'user' && photo.detecting ? '1번 사진에서 얼굴을 찾는 중이에요. 끝난 뒤에 올려 주세요.' : '먼저 1번 사진 칸에 안경을 벗고 찍은 사진을 올려 주세요.', 'warn');
      return;
    }
    real = null; lastMeasure = null; renderReal();
    setRealStatus('얼굴 찾는 중…');
    var bmp;
    try { bmp = await decode(file); }
    catch (e) { if (token === realToken) setRealStatus('이 파일은 열 수 없어요. JPG나 PNG 사진으로 올려 주세요.', 'warn'); return; }
    function done() { if (bmp && bmp.close) bmp.close(); bmp = null; }
    if (token !== realToken) { done(); return; }
    var bw = bmp.naturalWidth || bmp.width, bh = bmp.naturalHeight || bmp.height;
    if (!(bw > 0 && bh > 0)) { done(); setRealStatus('이 파일은 열 수 없어요. JPG나 PNG 사진으로 올려 주세요.', 'warn'); return; }
    /* 1번 사진과 같은 방법으로 찾는다: 줄여서 찾고, 얼굴이 작게 찍혔으면 원본에서 얼굴 둘레를 다시 잘라 찾는다 */
    var k = Math.min(1, MAX_SIDE / Math.max(bw, bh)), c = workingCanvas(bmp, 0, 0, bw, bh, k), geom = null, failed = false, map = { x: 0, y: 0, k: k };
    try { geom = await FaceDetect.detect(c); } catch (e) { failed = true; }
    if (token !== realToken) { done(); return; }
    var plan = geom && closeUpPlan(geom, k, bw, bh);
    if (plan) {
      var c2 = workingCanvas(bmp, plan.x, plan.y, plan.w, plan.h, plan.k), g2 = null;
      try { g2 = await FaceDetect.detect(c2); } catch (e) { /* 처음 찾은 결과를 쓴다 */ }
      if (token !== realToken) { done(); return; }
      if (g2) { c = c2; geom = g2; map = { x: plan.x, y: plan.y, k: plan.k }; }
    }
    var patches = geom ? eyePatches(bmp, geom, map) : null;
    done();
    if (!geom) {
      setRealStatus(failed ? '얼굴 인식 엔진을 불러오지 못했어요(처음 한 번은 인터넷이 필요해요).' : '안경 쓴 사진에서 얼굴을 못 찾았어요. 정면에서 조금 더 가까이 찍어 보세요.', 'warn');
      return;
    }
    if (!bareReady()) { setRealStatus('먼저 1번 사진 칸에 안경을 벗고 찍은 사진을 올려 주세요.', 'warn'); return; }
    real = { canvas: c, geom: geom, patches: patches };
    renderReal();
  }

  /* 눈마다 원본 해상도로 눈 둘레를 잘라 둔다. map: 작업 사진 좌표 → 원본 좌표(원본 = 작업 / k + (x, y)).
   * 눈동자 반지름이 PATCH_R보다 크게 찍혔으면 그 크기로 줄인다(합성 사진 시험에서 반지름 25 px 이상이면 오차 0.1%p 미만). */
  var PATCH_R = 100;
  function eyePatches(src, geom, map) {
    try {
      var sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, out = {};
      ['L', 'R'].forEach(function (key) {
        var e = geom.eyes[key], r0 = e.irisR / map.k, cx = e.pupil.x / map.k + map.x, cy = e.pupil.y / map.k + map.y;
        var half = 2.3 * r0, x0 = Math.max(0, Math.floor(cx - half)), y0 = Math.max(0, Math.floor(cy - half));
        var x1 = Math.min(sw, Math.ceil(cx + half)), y1 = Math.min(sh, Math.ceil(cy + half));
        if (!(r0 > 1 && x1 - x0 > 4 && y1 - y0 > 4)) { out[key] = null; return; }
        var s = Math.min(1, PATCH_R / r0), w = Math.max(2, Math.round((x1 - x0) * s)), hh = Math.max(2, Math.round((y1 - y0) * s));
        var cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
        var ctx = cv.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(src, x0, y0, x1 - x0, y1 - y0, 0, 0, w, hh);
        out[key] = { img: ctx.getImageData(0, 0, w, hh), x0: x0, y0: y0, sx: w / (x1 - x0), sy: hh / (y1 - y0), cx: cx, cy: cy, r0: r0 };
      });
      return out;
    } catch (e) { return null; }
  }
  /* 두 눈의 홍채 테두리를 재서 원본 좌표로 돌려준다 */
  function measureEyes(patches) {
    var out = {};
    ['L', 'R'].forEach(function (key) {
      var p = patches && patches[key];
      if (!p) { out[key] = { ok: false, r: NaN }; return; }
      var sc = (p.sx + p.sy) / 2, f = IrisMeasure.limbus(p.img, (p.cx - p.x0) * p.sx, (p.cy - p.y0) * p.sy, p.r0 * sc);
      out[key] = { ok: f.ok, x: f.ok ? p.x0 + f.x / p.sx : p.cx, y: f.ok ? p.y0 + f.y / p.sy : p.cy, r: f.r / sc };
    });
    return out;
  }
  function fitsOf(ph) {
    if (!ph.fits) ph.fits = measureEyes(ph.patches || eyePatches(ph.canvas, ph.geom, { x: 0, y: 0, k: 1 }));
    return ph.fits;
  }
  /* 눈동자 반지름을 두 눈동자 사이 거리로 나눈 값을 두 사진에서 비교한다(촬영 거리가 달라도 됨).
   * 두 사진 모두에서 테두리를 잡은 눈만 쓰고, 예측도 그 눈의 값과 비교한다. */
  function measureReal() {
    var f1 = fitsOf(photo), f2 = fitsOf(real), out = { eyes: { L: NaN, R: NaN }, used: [], minif: NaN, pred: NaN, iris: NaN };
    var pd1 = Math.hypot(f1.R.x - f1.L.x, f1.R.y - f1.L.y), pd2 = Math.hypot(f2.R.x - f2.L.x, f2.R.y - f2.L.y);
    if (!(pd1 > 0 && pd2 > 0)) return out;
    var accM = 0, accP = 0, minR = Infinity;
    ['L', 'R'].forEach(function (key) {
      if (!(f1[key].ok && f2[key].ok)) return;
      var m = (f2[key].r / pd2) / (f1[key].r / pd1);
      out.eyes[key] = 1 - m; out.used.push(key);
      accM += 1 - m; accP += 1 - sim.eyes[key].mag.Mmean;
      minR = Math.min(minR, f1[key].r, f2[key].r);
    });
    if (out.used.length) { out.minif = accM / out.used.length; out.pred = accP / out.used.length; out.iris = minR; }
    return out;
  }
  /* 눈마다(본인 기준 오른쪽·왼쪽) 값 */
  function byPersonEye(vals) { var o = {}; ['L', 'R'].forEach(function (key) { o[sim.eyes[key].rxKey] = vals[key]; }); return o; }   // 사진 속 왼쪽·오른쪽 → 본인 기준 오른눈·왼눈
  /* 화면에는 줄어든 값이 −로 보이므로, 차이도 보이는 값끼리 뺀 값으로 쓴다(실제가 더 줄었으면 −) */
  function fmtGap(measMinif, predMinif) {
    var p = (predMinif - measMinif) * 100;
    return (Math.abs(p) < 0.05 ? '0.0' : (p > 0 ? '+' : MINUS) + Math.abs(p).toFixed(1)) + '%p';
  }

  function renderReal() {
    var has = !!(real && sim && bareReady());
    setHidden($('realCompare'), !has);
    renderRecords();
    var m = has ? measureReal() : null, okNum = !!(m && m.used.length);
    setHidden($('realResult'), !okNum); setHidden($('realActions'), !okNum);
    lastMeasure = okNum ? m : null;
    if (!has) return;
    if ($('verify').open) drawReal();
    if (!okNum) {
      setRealStatus('두 사진에서 눈동자 테두리를 또렷하게 찾지 못했어요. 밝은 곳에서 정면을 보고, 렌즈에 빛이 비치지 않게 더 가까이 찍어 주세요.', 'warn');
      return;
    }
    var me = byPersonEye(m.eyes), pe = byPersonEye({ L: 1 - sim.eyes.L.mag.Mmean, R: 1 - sim.eyes.R.mag.Mmean });
    function eyeText(v) { return v === v ? fmtChange(v) : '못 잼'; }
    $('realMeasured').textContent = fmtChange(m.minif);
    $('realMeasuredSub').textContent = '오른쪽 ' + eyeText(me.R) + ' · 왼쪽 ' + eyeText(me.L);
    $('realPredicted').textContent = fmtChange(m.pred);
    $('realPredictedSub').textContent = tagText() + ' · 렌즈~눈 ' + mmText(vdNow()) + ' mm' + (state.vdAuto ? '(' + (vdEstimate() > 0 ? '자동 추정' : '기본값') + ')' : '');
    var d = m.minif - m.pred;
    $('realDiff').textContent = fmtGap(m.minif, m.pred);
    $('realDiffSub').textContent = Math.abs(d) < 0.005 ? '거의 같아요' : (d > 0 ? '실제가 더 작아 보여요' : '실제가 덜 작아 보여요');

    var warn = [];
    if (m.used.length === 1) warn.push('한쪽 눈은 테두리를 못 찾아서 다른 쪽 눈만 썼어요.');
    if (m.iris < 20) warn.push('눈동자가 작게 찍혔어요(반지름 약 ' + Math.round(m.iris) + ' px). 더 가까이 찍으면 정확해져요.');
    if (m.used.length === 2 && Math.abs((me.R - pe.R) - (me.L - pe.L)) > 0.025) warn.push('두 눈에서 잰 값이 많이 달라요. 고개를 똑바로 하고 렌즈 중심이 눈동자 앞에 오게 다시 찍어 보세요.');
    real.geom.warnings.forEach(function (w) { if (/옆으로/.test(w) && warn.indexOf(w) < 0) warn.push(w); });
    setRealStatus(warn.join(' '), warn.length ? 'warn' : '');
  }
  function drawReal() {
    if (!real || !sim || !bareReady() || !$('verify').open) return;
    var crop = cropRect('eyes');
    $('realCompare').style.setProperty('--ar', (crop.w / crop.h).toFixed(4));
    drawPane($('cvRealBefore'), beforeCanvas, crop);
    drawPane($('cvRealPred'), afterCanvas, crop);
    drawAligned($('cvRealPhoto'), real.canvas, real.geom, photo.geom, crop);
  }
  /* 안경 쓴 사진을 1번 사진의 두 눈동자 위치에 맞춰(돌리고 키우고 옮겨서) 같은 범위로 그린다 */
  function drawAligned(cv, src, gFrom, gTo, crop) {
    var cssW = cv.parentNode.clientWidth || 320, dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    var w = Math.max(160, Math.round(Math.min(cssW * dpr, crop.w * 1.5))), hh = Math.max(2, Math.round(w * crop.h / crop.w));
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    var ctx = cv.getContext('2d'), k = w / crop.w;
    var a1 = gTo.eyes.L.pupil, b1 = gTo.eyes.R.pupil, a2 = gFrom.eyes.L.pupil, b2 = gFrom.eyes.R.pupil;
    var sc = Math.hypot(b1.x - a1.x, b1.y - a1.y) / Math.hypot(b2.x - a2.x, b2.y - a2.y);
    var th = Math.atan2(b1.y - a1.y, b1.x - a1.x) - Math.atan2(b2.y - a2.y, b2.x - a2.x);
    var c = Math.cos(th) * sc, d = Math.sin(th) * sc;
    var m1x = (a1.x + b1.x) / 2, m1y = (a1.y + b1.y) / 2, m2x = (a2.x + b2.x) / 2, m2y = (a2.y + b2.y) / 2;
    var tx = m1x - (c * m2x - d * m2y), ty = m1y - (d * m2x + c * m2y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#10142B'; ctx.fillRect(0, 0, w, hh);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(k * c, k * d, -k * d, k * c, k * (tx - crop.x), k * (ty - crop.y));
    ctx.drawImage(src, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function addRecord() {
    if (!lastMeasure || !sim) return;
    var m = lastMeasure, me = byPersonEye(m.eyes), lens = Optics.lensByKey(state.lensKey);
    var r = rxFor('R'), l = rxFor('L');
    records.push({
      t: new Date().toISOString(),
      rx: sameRx() ? rxText(r) : 'R ' + rxText(r) + ' / L ' + rxText(l),
      lens: lens.label, frame: sim.frame.name, vd: vdNow(), cam: Math.round(state.camDist / 10),
      meas: +(m.minif * 100).toFixed(2), measR: me.R === me.R ? +(me.R * 100).toFixed(2) : null, measL: me.L === me.L ? +(me.L * 100).toFixed(2) : null,
      pred: +(m.pred * 100).toFixed(2), iris: +m.iris.toFixed(1)
    });
    saveRecords(); renderRecords();
    setRealStatus('기록에 넣었어요. 지금까지 ' + records.length + '개예요.');
  }
  function renderRecords() {
    var box = $('records'), body = $('recRows');
    setHidden(box, !records.length);
    disarmClear();
    body.textContent = '';
    if (!records.length) return;
    var sum = 0;
    records.forEach(function (rec, i) {
      var d = rec.meas - rec.pred;
      sum += Math.abs(d);
      body.appendChild(h('tr', {}, [
        h('th', { scope: 'row', text: String(i + 1) }), h('td', { text: rec.rx }), h('td', { text: rec.lens }), h('td', { text: rec.vd + ' mm' }),
        h('td', { text: fmtChange(rec.meas / 100) }), h('td', { text: fmtChange(rec.pred / 100) }), h('td', { text: fmtGap(rec.meas / 100, rec.pred / 100) })
      ]));
    });
    $('recordsSummary').textContent = records.length + '개 · 평균 차이 ' + (sum / records.length).toFixed(1) + '%p';
  }
  function csvCell(v) { var t = String(v == null ? '' : v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
  function saveCsv() {
    if (!records.length) return;
    if (!saver) { setRealStatus('이 화면에서는 파일을 저장할 수 없어요. 아래 표를 옮겨 적어 주세요.', 'warn'); return; }
    var head = ['번호', '시각', '도수', '렌즈', '안경테', '렌즈와 눈 사이(mm)', '보는 거리(cm)', '실측 축소율(%)', '실측 오른쪽(%)', '실측 왼쪽(%)', '예측 축소율(%)', '차이 실측-예측(%p)', '눈동자 반지름(px)'];
    var rows = records.map(function (r, i) {
      return [i + 1, r.t, r.rx.replace(/\u2212/g, '-'), r.lens, r.frame, r.vd, r.cam, r.meas, r.measR, r.measL, r.pred, +(r.meas - r.pred).toFixed(2), r.iris];
    });
    var text = '\ufeff' + [head].concat(rows).map(function (row) { return row.map(csvCell).join(','); }).join('\r\n') + '\r\n';
    Promise.resolve(saver(new Blob([text], { type: 'text/csv' }), 'eye-minif-records.csv')).then(function () {
      setRealStatus('기록을 CSV로 저장했어요.');
    }, function (err) {
      setRealStatus(err && err.code === 'declined' ? '저장을 취소했어요.' : 'CSV를 저장하지 못했어요.', err && err.code === 'declined' ? '' : 'warn');
    });
  }
  /* 기록 지우기는 두 번 눌러야 지워진다(실수로 지우지 않게) */
  function disarmClear() { if (clearArmed) { clearTimeout(clearArmed); clearArmed = null; } $('recClear').textContent = '기록 지우기'; }
  function clearRecords() {
    if (!clearArmed) {
      $('recClear').textContent = '한 번 더 누르면 지워요';
      clearArmed = setTimeout(disarmClear, 4000);
      return;
    }
    records = []; saveRecords(); renderRecords();
    setRealStatus('기록을 지웠어요.');
  }
  function calibFromReal() {
    if (!lastMeasure) return;
    $('calibMeasured').value = (lastMeasure.minif * 100).toFixed(1);
    document.querySelector('.calib-box').open = true;
    applyCalib();
  }

  /* ── 실측 보정 ─────────────────────────────────────────────────────── */
  function calibText() {
    var keys = Object.keys(state.calib);
    if (!keys.length) return '';
    return '보정 중: ' + keys.map(function (k) { var x = state.calib[k]; return Optics.lensByKey(k).label + ' ' + (x > 0 ? '+' : MINUS) + Math.abs(x).toFixed(1) + ' mm'; }).join(', ') + '.';
  }
  function applyCalib() {
    var v = parseFloat($('calibMeasured').value), note = $('calibNote');
    if (!isFinite(v) || v <= 0) { note.textContent = '실제로 잰 축소율을 0보다 큰 숫자로 넣어 주세요.'; note.setAttribute('data-tone', 'warn'); return; }
    if (Math.abs(meanSE()) < 0.125) { note.textContent = '도수가 0이면 보정할 수 없어요. 실측한 렌즈의 도수를 먼저 넣어 주세요.'; note.setAttribute('data-tone', 'warn'); return; }
    var x = Sim.solveShift(S(), photo.geom, v / 100);
    if (x == null) {
      note.textContent = '이 값은 렌즈 위치 조정만으로는 맞출 수 없어요. 지금 조건의 계산값은 ' + fmtPct(sim.summary.minif) + '예요. 도수와 렌즈~눈 거리를 먼저 확인해 주세요.';
      note.setAttribute('data-tone', 'warn'); return;
    }
    x = Math.round(x * 100) / 100;
    var before = fmtPct(sim.summary.minif);
    if (x === 0) delete state.calib[state.lensKey]; else state.calib[state.lensKey] = x;
    note.removeAttribute('data-tone');
    note.textContent = Optics.lensByKey(state.lensKey).label + ' 렌즈의 위치를 ' + (x >= 0 ? '+' : MINUS) + Math.abs(x).toFixed(1) + ' mm 보정해서, 예측값을 ' + before + '에서 실측값 ' + v.toFixed(1) + '%로 맞췄어요. ' + calibText();
    schedule();
  }

  /* ── 이벤트 연결 ───────────────────────────────────────────────────── */
  /* ── 얼굴 그림 다듬기 ─────────────────────────────────────────────────────── */
  var SKIN_K = 0.7, skinCopy = null, skinLive = null;
  /* 그림을 그릴 때 바탕으로 쓰는 사진. 다듬은 사본(사진은 한 번 만들어 두고, 카메라는 장면마다 만든다) */
  function sourceCanvas() {
    if (!photo || photo.detecting || photo.kind === 'sample' || !photo.geom.mesh || !window.Skin) return photo.canvas;
    var W = photo.canvas.width, H = photo.canvas.height;
    if (photo.kind === 'camera') return photo.canvas;        // 카메라는 장면 전체를 베끼지 않고 얼굴 조각만 덧그린다(livePatch)
    if (!skinCopy || skinCopy.from !== photo.canvas || skinCopy.geom !== photo.geom) {
      if (skinCopy) Render.forgetSource(skinCopy.canvas);
      var k = document.createElement('canvas');
      k.width = W; k.height = H;
      k.getContext('2d', { willReadFrequently: true }).drawImage(photo.canvas, 0, 0);
      Skin.apply(k, photo.geom, SKIN_K, 900);
      skinCopy = { from: photo.canvas, geom: photo.geom, canvas: k };
    }
    return skinCopy.canvas;
  }
  function livePatch() {
    if (!photo || photo.kind !== 'camera' || photo.detecting || !photo.geom.mesh || !window.Skin) return null;
    return Skin.patch(photo.canvas, photo.geom, SKIN_K, 240);
  }

  /* ── 퍼스널컬러와 안경 추천 ────────────────────────────────────────────
   * 얼굴의 피부·머리·눈 색을 재서 네 계절의 비중을 구하고(personal-color.js: 색 자료로 배운 판정식, 머리카락 자리는 MediaPipe Hair Segmentation),
   * 실제 안경테 목록에서 색·크기·렌즈 두께가 맞는 것을 고른다(tone.js의 rank). 색 점수는 계절 하나가 아니라 비중으로 섞어서 낸다.
   * 그 모듈이 없거나 돌지 않으면 예전 규칙(tone.js의 measure·classify)으로 잰다.
   * 화면에는 '어울리는 톤 추천'으로만 적고, 하얀 빛에서 재야 잘 맞는다는 안내를 함께 보여 준다(노란 조명에서는 결과가 자주 달라진다). */
  var tone = null, toneAsked = false, recoSig = '', recoRows = null, rankTimer = null, autoPick = false;
  var PC = typeof PersonalColor !== 'undefined' ? PersonalColor : null, pcOff = false;     // pcOff: 새 판정이 오류를 내면 예전 규칙으로 돌아간다
  var hair = { state: '', t: 0 };      // 머리카락 모델: '' 아직 안 부름 | 'loading' | 'ready' | 'failed'(없어도 피부와 눈 색으로 잰다)
  var PC_SHOTS = 4, PC_MORE = 8, PC_GAP = 350, HAIR_WAIT = 2500;      // 카메라: 0.35초 간격으로 네 번 재서 평균(재는 동안 결과가 많이 흔들리면 여덟 번까지)
  var toneWhy = '';                    // 사진에서 못 쟀을 때의 까닭('small' 얼굴이 작음, 'gray' 색이 거의 없음)
  var TONE_AWAY = 2500, TONE_SETTLE = 500;     // 얼굴이 이만큼(ms) 없으면 추천을 지우고 다음 얼굴에서 새로 잰다 / 로딩 화면이 걷히고 이만큼 지난 뒤부터 잰다
  var WATCH_GAP = 1000, WATCH_DE = 7, WATCH_HITS = 3;      // 잰 뒤에도 1초에 한 번 볼 색을 본다. 잴 때와 이만큼 다른 것이 세 번 이어지면 다시 잰다
  var bootOutAt = 0, cueTimer = null;  // 로딩 화면이 실제로 걷힌 때(performance.now)
  var toneKeep = null;                 // 카메라에서 지난번에 잰 결과. 다시 쟀을 때 값이 거의 같으면(같은 사람이면) 그대로 써서, 경계에 있는 얼굴의 추천이 오락가락하지 않게 한다
  var Goods = (typeof Shop !== 'undefined' && Shop.LIST.length) ? Shop : Catalog;     // 추천할 상품: 매장 안경테
  /* ── 안경 | 선글라스(12/28) ────────────────────────────────────────────
     안경테 줄 위의 두 단추로 종류를 고른다. 고르면 줄이 그 종류의 테로 바뀌고, 테는 그대로 옆으로 밀어서 고른다.
     종류마다 마지막에 쓴 테를 기억했다가 돌아오면 다시 씌운다. 다시 열면 늘 안경에서 시작한다(종류와 렌즈 색은 저장하지 않는다).
     선글라스도 도수는 그대로 적용된다(도수 선글라스): 렌즈 안쪽은 똑같이 줄여 그리고 그 위에 렌즈 색을 곱한다(render.js 의 tintOf).
     렌즈는 테마다 처음 들어 있는 것이 있고(sun.js 의 lens), 찍기 단추 오른쪽의 "렌즈 색" 단추나 더보기의 "선글라스 렌즈" 칸에서 색과 농도를 바꾼다.
     다른 테를 고르면 그 테에 처음 들어 있는 렌즈로 돌아간다. */
  var SunGoods = (SIMPLE && typeof Sun !== 'undefined' && Sun.LIST.length) ? Sun : null;
  var wear = 'glasses', wearPick = {};                       // 지금 고른 종류, 종류마다 마지막에 쓴 테
  var SUN_KEYS = ['smoke', 'brown', 'green'], SUN_SWATCH = 0.6, sunKey = '', sunDens = 0, lensMemo = null;     // sunKey '' · sunDens 0 = 그 테에 처음 들어 있는 렌즈
  var sunDrag = false, picMemo = { key: '', url: '' };
  function goodsNow() { return wear === 'sun' && SunGoods ? SunGoods : Goods; }
  function goodsById(id) { return Goods.byId(id) || (SunGoods ? SunGoods.byId(id) : null); }
  /* 지금 그릴 선글라스 렌즈(안경이면 null). 색을 바꾼 렌즈는 미러 없이 그 색만 */
  function lensNow() {
    if (wear !== 'sun') return null;
    var def = Frames.byId(state.frameId).lens;
    if (!def) return null;
    var key = sunKey || def.tint, dens = sunDens || def.dens, mirror = sunKey ? '' : (def.mirror || ''), sig = key + '|' + dens + '|' + mirror;
    if (!lensMemo || lensMemo.sig !== sig) lensMemo = { sig: sig, t: Render.tintOf(key, dens / 100, mirror) };
    return lensMemo.t;
  }
  function swatchOf(key, mirror) { return mirror === 'blue' ? '#3D6FD8' : Render.tintOf(key, SUN_SWATCH).css; }     // 색 점은 농도 60%일 때의 색으로(진하면 다 검게 보인다)
  function sunSet(key, dens, dragging) {
    if (wear !== 'sun') return;
    if (key != null) { sunKey = SUN_KEYS.indexOf(key) >= 0 ? key : ''; if (!sunKey) sunDens = 0; }      // 처음 렌즈로 돌아가면 농도도 처음 값으로
    if (dens != null) sunDens = clamp(Math.round(dens / 5) * 5, 20, 90);
    sunDrag = !!dragging;                    // 농도 막대를 끄는 동안에는 고르는 줄의 그림을 다시 그리지 않는다(손을 떼면 그린다)
    railSync(); schedule();
  }
  /* 선글라스 그림 한 장(고르는 줄·찍은 뒤 화면): 오려 낸 테에 그 렌즈 색을 입혀 제품 사진과 같은 바탕색·같은 크기로 그린다 */
  function sunDraw(p, lens) {
    var c = document.createElement('canvas');
    c.width = 380; c.height = 230;
    try { Render.drawThumb(c, Frames.byId(p.id), p.color, { bg: p.bg || '#ECEEE9', pad: 30, span: p.span || 0, mid: p.mid || 0, shadow: true, tint: lens }); return c.toDataURL('image/png'); }
    catch (e) { return ''; }
  }
  /* 지금 쓴 선글라스의 그림: 처음 렌즈면 제품 사진, 렌즈를 바꿨으면 그 렌즈로 다시 그린 것. 관리자 칸에서 넣은 사진이 있으면 그 사진 */
  function sunPic(p, lens) {
    var o = shopInfo[p.id];
    if (o && typeof o.photo === 'string' && o.photo.indexOf('data:image/') === 0) return o.photo;
    if (!sunKey && !sunDens) return p.thumb || '';
    var key = p.id + '|' + lens.key + '|' + Math.round(lens.dens * 100) + '|' + lens.mirror;
    if (picMemo.key !== key) picMemo = { key: key, url: sunDraw(p, lens) || p.thumb || '' };
    return picMemo.url;
  }
  function sunNext() {                       // 처음 렌즈 → 스모크 → 브라운 → 그린 → 처음 렌즈. 처음 렌즈와 똑같은 색은 건너뛴다
    var def = Frames.byId(state.frameId).lens || {};
    var keys = [''].concat(SUN_KEYS.filter(function (k) { return k !== def.tint || def.mirror; }));
    sunSet(keys[(keys.indexOf(sunKey) + 1) % keys.length]);
  }
  function sunSync() {
    if (!SIMPLE) return;
    var t = lensNow(), on = !!t, b = $('hudSun');
    setHidden(b, !on); setHidden($('sunCard'), !on);
    if (!on) return;
    var def = Frames.byId(state.frameId).lens, pct = Math.round(t.dens * 100);
    b.style.setProperty('--sun', swatchOf(t.key, t.mirror));
    b.setAttribute('aria-label', '렌즈 색 바꾸기. 지금 ' + t.name);
    $('sunNow').textContent = t.name + ' ' + pct + '%';
    Array.prototype.forEach.call($('sunPicks').children, function (c) {
      var k = c.getAttribute('data-tint');
      c.setAttribute('aria-pressed', String(k === sunKey));
      c.querySelector('i').style.setProperty('--c', k ? swatchOf(k, '') : swatchOf(def.tint, def.mirror));
      if (!k) c.querySelector('span').textContent = '처음 렌즈';
    });
    var range = $('sunDens');
    if (+range.value !== pct) range.value = String(pct);
    $('sunDensOut').textContent = pct + '%';
    paintRange(range);
    if (sunDrag) return;
    Array.prototype.forEach.call($('hudRail').children, function (rb) {      // 고른 테의 그림은 지금 렌즈 색으로, 나머지는 처음 그림으로
      var p = SunGoods.byId(rb.getAttribute('data-id')), im = rb.querySelector('img');
      if (!p || !im) return;
      var src = p.id === state.frameId ? sunPic(p, t) : infoOf(p).photo;
      if (src && im.getAttribute('src') !== src) im.setAttribute('src', src);
    });
  }
  function wearSync() {
    if (!SIMPLE) return;
    var tabs = $('wearTabs');
    setHidden(tabs, !SunGoods);
    document.documentElement.setAttribute('data-wear', wear);
    Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-wear') === wear)); });
    $('hudRail').setAttribute('aria-label', wear === 'sun' ? '선글라스' : '매장 안경테');
    sunSync();
  }
  function setWear(w) {
    if (!SunGoods || (w !== 'sun' && w !== 'glasses') || w === wear) return;
    wearPick[wear] = state.frameId;
    wear = w;
    buildRail();
    var id = wearPick[w] && goodsNow().byId(wearPick[w]) ? wearPick[w] : goodsNow().LIST[0].id;
    pickFrame(id, goodsById(id).color);
    wearSync();
    autoPick = !wearPicked[w];              // 이 종류에서 아직 직접 고르지 않았으면 어울리는 1위를 씌운다
    recoRows = null; recoSig = '';
    renderReco();
  }
  /* 고르는 줄과 찍은 뒤 화면에는 선글라스의 제품 사진(sun.js 의 thumb)을 보여 준다. 사진이 없는 것만 그 자리에서 그려 둔다 */
  function sunThumbs() {
    if (!SunGoods) return;
    SunGoods.LIST.forEach(function (p) {
      if (p.thumb && !p.drawn) return;
      p.thumb = sunDraw(p, Render.tintOf(p.lens.tint, p.lens.dens / 100, p.lens.mirror)); p.drawn = true;
    });
  }
  if (typeof Shop !== 'undefined') Shop.onTex = function () { schedule(); };          // 오려 낸 테 그림이 풀리면 다시 그린다
  if (SunGoods) SunGoods.onTex = function () {                                       // 선글라스도 같다. 렌즈 색을 바꿔 그려 둔 그림도 다시 그린다
    picMemo = { key: '', url: '' };
    sunThumbs();
    if (wear === 'sun' && $('hudRail').children.length) { railPics(); sunSync(); }
    schedule();
  };
  if (typeof Custom !== 'undefined') Custom.onTex = function () { picMemo = { key: '', url: '' }; schedule(); };     // 관리자 칸에서 등록한 테도 같다
  function wantTone() { return SIMPLE || toneAsked; }                // 새 화면에서는 묻지 않고 늘 잰다
  function toneReset() { tone = null; recoSig = ''; clearTimeout(rankTimer); rankTimer = null; if (wantTone()) renderReco(); }
  function median(list) { var a = list.slice().sort(function (x, y) { return x - y; }); return a.length ? a[a.length >> 1] : 0; }
  function usePC() { return !!PC && !pcOff; }
  /* 머리카락 모델은 얼굴 인식 엔진이 뜬 뒤에 한 번만 읽는다. 못 읽어도 판정은 한다 */
  function hairStart() {
    if (!usePC() || hair.state) return;
    hair.state = 'loading'; hair.t = performance.now();
    var job;
    try { job = FaceDetect.hairKit().then(function (kit) { return PC.loadHair(kit); }); } catch (err) { job = Promise.reject(err); }
    job.then(function () { hair.state = 'ready'; }, function () { hair.state = 'failed'; }).then(hairSettled);
  }
  function hairSettled() {
    if (!tone) return;
    if (tone.pending) { tone = null; schedule(); return; }                    // 사진: 모델을 기다리던 판정을 이제 한다
    if (hair.state !== 'ready' || !tone.res || !tone.res.pc || tone.res.hair) return;
    /* 모델이 늦어서 머리카락 없이 쟀다면 한 번 더 잰다. 카메라에서는 새 결과가 나올 때까지 화면의 결과를 그대로 둔다 */
    if (photo && photo.kind === 'camera') { toneKeep = null; tone.list = []; tone.fw = []; tone.bad = 0; }
    else { tone = null; schedule(); }
  }
  function toneNew() { hairStart(); return { list: [], fw: [], t: 0, res: null, bad: 0, why: '', ref: null, refs: [], hits: 0, wt: 0 }; }
  /* '다시 재기': 지난 결과를 버리고 처음부터 잰다 */
  function toneRetry() { toneKeep = null; toneReset(); if (photo && photo.kind !== 'camera') schedule(); }
  /* 여러 번 잰 것을 하나로: 계절의 비중 평균, 잰 색(피부·머리)의 평균 */
  function pcResult(list) {
    var b = list.length > 1 ? PC.blend(list) : { mix: list[0].mix, order: list[0].order, spread: 0, n: 1 };
    var key = b.order[0], s = Tone.SEASONS[key], un = PC.unsure(b.mix), dyed = 0;
    function seen(name) {
      var L = 0, A = 0, B = 0, n = 0;
      list.forEach(function (j) { var g = j.regions[name]; if (g) { L += g[0]; A += g[2]; B += g[4]; n++; } });
      return n ? { hex: Tone.labHex(L / n, A / n, B / n), lab: [L / n, A / n, B / n] } : null;
    }
    list.forEach(function (j) { dyed += j.dyed / list.length; });
    var f = { skin: seen('skin'), hair: seen('hair') };
    return { pc: true, key: key, name: s.name, line: s.line, palette: s.palette, mix: b.mix, order: b.order, unsure: un, spread: b.spread, n: b.n,
             warm: b.mix.spring + b.mix.autumn, light: b.mix.spring + b.mix.summer, dyed: dyed, hair: !!f.hair,
             near: !un && b.mix[key] - b.mix[b.order[1]] < 0.1 ? Tone.SEASONS[b.order[1]] : null, features: f };
  }
  /* 사진 한 장 */
  function toneOnce(canvas, geom) {
    toneWhy = '';
    if (usePC()) {
      try {
        var r = PC.analyze(canvas, geom);
        if (r.ok) return pcResult([r]);
        toneWhy = r.why; return null;
      } catch (err) { pcOff = true; if (window.console) console.warn(err); }
    }
    return Tone.classify(Tone.measure(canvas, geom));
  }
  function toneStart() {
    if (!photo) return;
    if (photo.kind === 'camera') { tone = toneNew(); renderReco(); return; }
    var can = !((SIMPLE && photo.kind === 'sample') || photo.detecting || !photo.geom.mesh);
    if (can && usePC()) {
      hairStart();
      if (hair.state === 'loading' && performance.now() - hair.t < HAIR_WAIT) {        // 머리카락 모델을 잠깐 기다렸다가 잰다
        tone = { list: null, res: null, pending: true };
        setTimeout(function () { if (tone && tone.pending) { tone = null; schedule(); } }, HAIR_WAIT - (performance.now() - hair.t) + 40);
        renderReco(); return;
      }
    }
    var res = can ? toneOnce(photo.canvas, photo.geom) : null;                         // 보정하지 않은 원래 사진에서 잰다
    tone = { list: null, res: res, faceW: res ? faceWidthMm() : 0, why: res ? '' : toneWhy };      // 못 쟀어도 적어 둔다(값을 바꿀 때마다 다시 재지 않게)
    recoSig = ''; autoPick = !!res; renderReco();
  }
  /* 다시 쟀을 때 지난번과 거의 같으면(같은 사람이면) 지난 결과를 그대로 쓴다 */
  function tonePublish(res, faceW) {
    var same = res.pc ? 0.15 : 0.3;
    if (toneKeep && !!toneKeep.pc === !!res.pc && Math.abs(res.warm - toneKeep.warm) < same && Math.abs(res.light - toneKeep.light) < same) {
      toneKeep.features = res.features; toneKeep.hair = res.hair; res = toneKeep;
    } else toneKeep = res;
    var was = tone.res;
    tone.res = res; tone.faceW = faceW; tone.list = null; tone.bad = 0; tone.why = ''; tone.ref = null; tone.refs = []; tone.hits = 0;
    if (was === res) { renderTone(); return; }               // 지켜보다 다시 쟀는데 같은 결과: 줄과 쓴 테는 그대로 둔다
    recoSig = ''; autoPick = true; renderReco(); toneCue();
  }
  /* 순서가 방금 새로 정해졌다는 것이 보이게, 번호표와 톤 한 줄이 잠깐 커졌다 돌아온다(style.css 의 data-fresh) */
  function toneCue() {
    if (!SIMPLE) return;
    var box = $('hudBottom');
    box.removeAttribute('data-fresh');
    void box.offsetWidth;                                      // 이어서 또 불려도 처음부터 다시 움직이게
    box.setAttribute('data-fresh', '1');
    clearTimeout(cueTimer);
    cueTimer = setTimeout(function () { box.removeAttribute('data-fresh'); }, 1500);
  }
  /* 두 볼의 평균 색(Lab). 화소 몇백 개만 읽어서 1 ms 쯤이다 */
  function cheekLab(canvas, geom) {
    var m = geom.mesh, W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d', { willReadFrequently: true });
    var r = Math.max(3, Math.round(Math.hypot(geom.faceR.x - geom.faceL.x, geom.faceR.y - geom.faceL.y) * 0.05)), sum = [0, 0, 0], n = 0;
    [m.cheekA, m.cheekB].forEach(function (c) {
      var x0 = clamp(Math.round(c.x - r), 0, W - 1), y0 = clamp(Math.round(c.y - r), 0, H - 1), w = Math.min(2 * r, W - x0), hh = Math.min(2 * r, H - y0);
      if (w < 2 || hh < 2) return;
      var d = ctx.getImageData(x0, y0, w, hh).data, step = Math.max(1, Math.round(r / 6));
      for (var y = 0; y < hh; y += step) for (var x = 0; x < w; x += step) { var i = (y * w + x) * 4; sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; }
    });
    return n ? Tone.rgbToLab(sum[0] / n, sum[1] / n, sum[2] / n) : null;
  }
  /* 톤을 잰 뒤에도 지켜본다: 1초에 한 번 볼 색을 보고, 잰 직후와 한동안 계속 다르면(다른 사람이 앉았거나 빛이 달라졌다) 조용히 다시 잰다.
     다시 잰 값이 지난번과 비슷하면 화면은 그대로고(tonePublish), 다르면 줄을 다시 세운다. 화면의 결과는 새 결과가 나올 때까지 그대로 둔다 */
  function toneWatch(canvas, info) {
    if (!SIMPLE || !tone.res || !tone.refs || info.t - tone.wt < WATCH_GAP) return;
    tone.wt = info.t;
    var lab = cheekLab(canvas, photo.geom);
    if (!lab) return;
    if (!tone.ref) {                                           // 잰 직후 세 번의 평균이 기준
      tone.refs.push(lab);
      if (tone.refs.length >= 3) tone.ref = [0, 1, 2].map(function (i) { return (tone.refs[0][i] + tone.refs[1][i] + tone.refs[2][i]) / 3; });
      return;
    }
    var d = Math.hypot((lab[0] - tone.ref[0]) * 0.6, lab[1] - tone.ref[1], lab[2] - tone.ref[2]);      // 밝기는 고개만 돌려도 달라지므로 덜 센다
    if (d < WATCH_DE) { tone.hits = 0; return; }
    if (++tone.hits < WATCH_HITS) return;
    tone.list = []; tone.fw = []; tone.bad = 0; tone.hits = 0;
  }
  /* 카메라: 0.35초마다 한 번씩 네 번 재서 비중을 평균한다(얼굴 폭도 같이). 한 번 재는 데 시간이 걸려서 장면마다 재지 않는다.
     카메라가 막 켜진 1초 동안은 밝기와 색을 맞추는 중이라 재지 않고, 로딩 화면이 덮고 있는 동안에도 재지 않는다.
     잰 뒤에는 볼 색만 가볍게 지켜보다가 달라지면 다시 잰다(toneWatch). 얼굴이 2.5초 넘게 없으면 추천을 지우고 다음 얼굴에서 새로 잰다(liveFrame) */
  function toneFeed(canvas, info) {
    if (!tone || info.predicted || !photo.geom.mesh) return;
    if (live && info.t - live.t0 < 1000) return;
    if (SIMPLE && !(bootOutAt && performance.now() - bootOutAt >= TONE_SETTLE)) return;      // 로딩 화면 뒤에서 미리 재지 않는다. 화면에 얼굴이 보인 뒤에 재서, 재는 것과 줄이 서는 것이 눈에 보이게 한다
    if (!tone.list) { toneWatch(canvas, info); return; }
    if (!usePC()) { toneFeedOld(canvas, info); return; }
    if (info.t - tone.t < (tone.bad >= 6 ? 2000 : PC_GAP)) return;                      // 계속 못 재면 2초에 한 번만 다시 해 본다
    if (hair.state === 'loading' && performance.now() - hair.t < HAIR_WAIT) return;     // 머리카락 모델을 잠깐 기다린다(끝내 없으면 피부와 눈 색으로 잰다)
    tone.t = info.t;
    var r, t0 = performance.now();
    try { r = PC.analyze(canvas, photo.geom); }
    catch (err) { pcOff = true; tone.list = []; tone.fw = []; if (window.console) console.warn(err); return; }
    if (Live.aside) Live.aside(performance.now() - t0);                                 // 색 재는 시간은 카메라 속도 맞추기에서 뺀다
    if (!r.ok) { tone.why = r.why; if (++tone.bad === 6 && !tone.res) renderReco(); return; }
    if (tone.bad >= 6 && !tone.res) { tone.bad = 0; renderReco(); }
    tone.bad = 0; tone.why = '';
    tone.list.push(r); tone.fw.push(faceWidthMm());
    if (tone.list.length < PC_SHOTS) return;
    var res = pcResult(tone.list);
    if (res.spread > 0.2 && tone.list.length < PC_MORE) return;                         // 재는 동안 결과가 많이 흔들렸으면(카메라가 색을 맞추는 중일 수 있다) 더 잰다
    tonePublish(res, median(tone.fw));
  }
  /* 예전 규칙: 0.14초마다 여섯 번 재서 가운데값 */
  function toneFeedOld(canvas, info) {
    if (info.t - tone.t < 140) return;
    tone.t = info.t;
    var f = Tone.measure(canvas, photo.geom);
    if (f) { tone.list.push(f); tone.fw.push(faceWidthMm()); }
    if (tone.list.length >= 6) {
      var res = Tone.classify(Tone.merge(tone.list));
      if (res) tonePublish(res, median(tone.fw));
      else { tone.list = []; tone.fw = []; }
    }
  }
  function faceWidthMm() {
    var g = photo.geom;
    return Math.hypot(g.templeR.x - g.templeL.x, g.templeR.y - g.templeL.y) * g.mmPerPx;
  }
  function recoCompute() {
    var g = photo.geom, faceW = (tone && tone.faceW) || faceWidthMm(), se = meanSE(), st = S();
    var items = goodsNow().LIST.map(function (p) {
      var et = null;
      if (Math.abs(se) >= 0.75) {
        var s2 = {}, k;
        for (k in st) s2[k] = st[k];
        s2.frameId = p.id; s2.frameScale = 1;
        try { et = Sim.compute(s2, g).summary.etMax; } catch (e) { et = null; }
      }
      return { id: p.id, color: p.color, total: p.total, et: et };
    });
    var seen = {}, out = [];
    var ctx = { season: tone.res.key, faceW: faceW, se: se }, mix = tone.res.pc ? tone.res.mix : null;
    if (mix) ctx.colorScore = function (c) { return PC.frameScore(mix, c); };
    Tone.rank(items, ctx).forEach(function (r) {
      var c = goodsById(r.id).color;
      seen[c] = (seen[c] || 0) + 1;
      if (seen[c] <= 4 && out.length < 10) out.push(r);
    });
    return out;
  }
  function recoSigNow() {
    return SIMPLE ? [tone.res.key, JSON.stringify(state.rx), state.opts.bevel, wear].join('|')       // 카메라에서 얼굴 폭 어림이 조금씩 흔들려도 줄 순서는 그대로 둔다
      : [tone.res.key, state.lensKey, JSON.stringify(state.rx), vdNow(), Math.round(faceWidthMm() / 2), state.opts.bevel].join('|');
  }
  function recoMaybe() {
    if (!tone || !tone.res || !sim || !photo || photo.detecting) return;
    var sig = recoSigNow();
    if (sig === recoSig) return;
    if (SIMPLE && recoRows) {                // 도수를 바꾸는 동안에는 줄을 건드리지 않고, 손을 떼고 조금 뒤에 다시 세운다
      clearTimeout(rankTimer);
      rankTimer = setTimeout(function () {
        rankTimer = null;
        if (!tone || !tone.res || !sim || !photo || photo.detecting) return;
        renderReco();
      }, 500);
      return;
    }
    recoSig = sig;
    renderReco();
  }
  function won(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원'; }
  function renderReco() {
    if (SIMPLE) { renderRank(); return; }
    var line = $('toneLine'), rail = $('recoRail');
    line.textContent = '';
    if (!tone || !tone.res || !sim || !photo || photo.detecting) {
      rail.textContent = ''; $('recoLabel').textContent = ''; recoRows = null;
      line.textContent = (photo && (photo.kind === 'camera' ? !photo.detecting : !!photo.geom.mesh && !photo.detecting))
        ? '얼굴 색을 재는 중…' : '얼굴을 찾으면 얼굴 색을 재서 골라 드려요';
      if (!SIMPLE) $('recoNow').textContent = '';
      return;
    }
    var r = tone.res, vague = r.pc && r.unsure;
    toneDots(line, r);
    line.appendChild(h('b', { text: vague ? '여러 톤에 걸쳐 있어요' : r.name }));
    line.appendChild(h('span', { text: vague ? '고루 어울리는 순서예요' : r.line + (r.near ? ' · ' + r.near.name + '에도 가까워요' : '') }));
    if (!SIMPLE) $('recoNow').textContent = vague ? '' : r.name;
    recoRows = recoCompute();
    rail.textContent = '';
    recoRows.forEach(function (row, i) {
      var p = Goods.byId(row.id), cv = p.thumb ? h('img', { src: p.thumb, alt: '' }) : h('canvas', { width: '132', height: '66' });
      var b = h('button', { type: 'button', class: 'rail-btn', 'data-id': p.id, 'aria-pressed': String(state.frameId === p.id), 'aria-label': p.brand + ' ' + p.model, title: p.brand + ' ' + p.model }, [cv]);
      if (i < 3) b.appendChild(h('em', { text: String(i + 1) }));
      if (!p.thumb) Render.drawThumb(cv, Frames.byId(p.id), p.color);
      rail.appendChild(b);
    });
    renderRecoLabel();
  }
  /* 새 화면: 추천 칸을 따로 두지 않는다. 매장 안경테 줄을 얼굴에 어울리는 순서로 세우고 1~3위에 번호를 붙인다.
     얼굴 색을 새로 잰 직후에는(이번에 테를 직접 고른 적이 없으면) 1위를 씌워 준다 */
  function renderRank() {
    var line = $('hudTone'), rail = $('hudRail');
    line.textContent = '';
    Array.prototype.forEach.call(rail.children, function (b) {
      var badge = b.querySelector('em');
      if (badge) b.removeChild(badge);
      b.setAttribute('aria-label', b.getAttribute('data-name'));
    });
    if (!tone || !tone.res || !sim || !photo || photo.detecting) {
      recoRows = null;
      if (toneBusy()) line.appendChild(h('span', { text: tone.bad >= 6 ? toneFailText() : '톤을 찾는 중… 하얀 빛에서 더 잘 맞아요' }));
      railSync(); renderTone();
      return;
    }
    var r = tone.res, vague = r.pc && r.unsure;
    var go = h('button', { type: 'button', class: 'tone-go', 'aria-label': (vague ? '여러 톤에 걸쳐 있어요' : r.name + ' 톤에 어울리는 순서예요') + '. 자세히 보기' });
    toneDots(go, r);
    go.appendChild(h('b', { text: vague ? '여러 톤에 걸쳐 있어요' : r.name }));
    go.appendChild(h('span', { text: vague ? '고루 어울리는 순서예요' : '톤에 어울리는 순서예요' }));
    go.appendChild(h('i', { class: 'tone-chev', 'aria-hidden': 'true' }));
    line.appendChild(go);
    renderTone();
    recoRows = recoCompute();
    recoSig = recoSigNow();
    var order = [];
    recoRows.forEach(function (row, i) {
      var b = rail.querySelector('[data-id="' + row.id + '"]');
      if (!b) return;
      order.push(b);
      if (i < 3) { b.appendChild(h('em', { text: String(i + 1), 'aria-hidden': 'true' })); b.setAttribute('aria-label', b.getAttribute('data-name') + ', 추천 ' + (i + 1) + '위'); }
    });
    Array.prototype.forEach.call(rail.children, function (b) { if (order.indexOf(b) < 0) order.push(b); });
    if (!order.every(function (b, i) { return rail.children[i] === b; })) order.forEach(function (b) { rail.appendChild(b); });
    var top = autoPick && !wearPicked[wear] && recoRows.length ? goodsById(recoRows[0].id) : null;
    autoPick = false;
    if (top && top.id !== state.frameId) pickFrame(top.id, top.color);       // 줄 표시(railSync)까지 같이 고친다
    else railSync();
  }
  /* 잰 색을 점으로: 새 판정은 피부·머리, 예전 규칙은 피부·눈썹·눈동자 */
  var DOT_NAMES = { skin: '피부', hair: '머리', brow: '눈썹', iris: '눈동자' };
  function toneDots(box, r) {
    ['skin', 'hair', 'brow', 'iris'].forEach(function (k) {
      var f = r.features[k];
      if (f) box.appendChild(h('i', { class: 'dot', style: 'background:' + f.hex, title: DOT_NAMES[k] + ' 색' }));
    });
  }
  function toneBusy() { return !!(tone && !tone.res && (tone.list || tone.pending) && photo && !photo.detecting); }
  function toneFailText() { return tone.why === 'small' ? '얼굴이 작게 보여요. 조금 더 가까이 와 주세요' : '얼굴 색이 잘 안 보여요. 밝은 곳에서 다시 해 보세요'; }
  /* 네 비중을 더해서 100이 되게 반올림한다 */
  function sharePct(mix, order) {
    var raw = order.map(function (k) { return mix[k] * 100; }), out = raw.map(Math.floor), left = 100 - out.reduce(function (a, b) { return a + b; }, 0);
    raw.map(function (v, i) { return [v - out[i], i]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, Math.max(0, left)).forEach(function (q) { out[q[1]]++; });
    return out;
  }
  /* 더보기의 '어울리는 톤' 칸: 계절 비중 막대, 잰 색, 빛 안내 */
  function renderTone() {
    if (!SIMPLE) return;
    var body = $('toneBody'), r = (tone && sim && photo && !photo.detecting) ? tone.res : null, busy = toneBusy();
    body.textContent = '';
    $('toneNow').textContent = r ? (r.pc && r.unsure ? '뚜렷하지 않아요' : r.name) : (busy && tone.bad < 6 ? '재는 중…' : '');
    setHidden($('toneRetry'), !(photo && photo.kind === 'camera' && (r || busy)));
    if (!r) {
      var why = tone && !busy && tone.why ? tone.why : '';
      body.appendChild(h('p', { class: 'tone-say', text: busy ? (tone.bad >= 6 ? toneFailText() + '.' : '얼굴 색을 재고 있어요…')
        : (why ? (why === 'small' ? '얼굴이 작게 보여서 색을 재지 못했어요.' : '색이 잘 안 보이는 사진이라 재지 못했어요.') : '얼굴이 보이면 색을 재서 어울리는 톤을 알려 드려요.') }));
      return;
    }
    if (!r.pc) {                                                   // 예전 규칙으로 쟀을 때
      body.appendChild(h('p', { class: 'tone-say', text: r.name + ' · ' + r.line + (r.near ? ' · ' + r.near.name + '에도 가까워요' : '') }));
      var old = h('p', { class: 'tone-seen' }); toneDots(old, r); old.appendChild(h('span', { text: '잰 색(피부·눈썹·눈동자)' })); body.appendChild(old);
      return;
    }
    var names = r.order.map(function (k) { return Tone.SEASONS[k].name; }), pct = sharePct(r.mix, r.order);
    body.appendChild(h('p', { class: 'tone-say', text: r.unsure ? '어느 한 톤으로 뚜렷하게 기울지 않았어요. 안경테는 고루 어울리는 순서로 세웠어요.'
      : names[0] + '에 가장 가깝고, 다음은 ' + names[1] + '이에요. 이 비중에 맞춰 안경테 순서를 세웠어요.' }));
    var bars = h('div', { class: 'tone-bars', role: 'list' });
    r.order.forEach(function (k, i) {
      bars.appendChild(h('div', { class: 'tone-row', role: 'listitem', 'data-top': i === 0 && !r.unsure ? '1' : '0' }, [
        h('span', { class: 'tone-name', text: names[i] }),
        h('span', { class: 'tone-track', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + Math.max(2, r.mix[k] * 100).toFixed(1) + '%' })]),
        h('span', { class: 'tone-pct', text: pct[i] + '%' })
      ]));
    });
    body.appendChild(bars);
    var seen = h('p', { class: 'tone-seen' });
    ['skin', 'hair'].forEach(function (k) {
      var f = r.features[k];
      if (f) { seen.appendChild(h('i', { class: 'dot', style: 'background:' + f.hex, 'aria-hidden': 'true' })); seen.appendChild(h('span', { text: DOT_NAMES[k] })); }
    });
    seen.appendChild(h('small', { text: !r.hair ? '머리카락은 재지 못해서 피부와 눈 색으로 봤어요' : (r.dyed < 0.5 ? '검은 머리는 머리색을 빼고 피부와 눈 색으로 봐요' : '눈 색도 함께 봤어요') }));
    body.appendChild(seen);
    if (r.spread > 0.2) body.appendChild(h('p', { class: 'tone-warn', text: '재는 동안 빛이 달라졌어요. 조명을 확인하고 다시 재 보세요.' }));
  }
  /* 톤 한 줄을 누르면 더보기를 열고 그 칸을 보여 준다 */
  function openTone() {
    setSheet(true);
    var card = $('toneCard');
    if (card.scrollIntoView) card.scrollIntoView({ block: 'start' });
  }
  function renderRecoLabel() {
    var label = $('recoLabel'), p = Goods.byId(state.frameId), row = null;
    label.textContent = '';
    (recoRows || []).forEach(function (r) { if (p && r.id === p.id) row = r; });
    if (!p || !row) { if (recoRows && recoRows.length) label.appendChild(h('span', { text: '눌러서 써 보세요' })); return; }
    var why = [];
    if (row.color >= 0.8) why.push('색이 잘 맞아요');
    why.push(row.fit === 'good' ? '얼굴 폭에 맞아요' : (row.fit === 'wide' ? '얼굴보다 조금 넓어요' : '얼굴보다 조금 좁아요'));
    if (row.et > 0) why.push('렌즈 가장자리 ' + row.et.toFixed(1) + ' mm');
    label.appendChild(h('b', { text: p.brand + ' ' + p.model }));
    label.appendChild(h('span', { text: (p.price ? won(p.price) + ' · ' : '') + '테 폭 ' + mmText(p.total) + ' mm · ' + why.join(' · ') }));
    if (p.url) label.appendChild(h('a', { href: p.url, target: '_blank', rel: 'noopener', text: '상품 보기' }));
  }

  /* ── 안경 고르기(아래에서 옆으로 넘기는 줄) ─────────────────────────── */
  function pickFrame(id, color) {
    if (id !== state.frameId) { sunKey = ''; sunDens = 0; }      // 다른 테를 고르면 그 테에 처음 들어 있는 렌즈부터
    state.frameId = id;
    var f = Frames.byId(id);
    state.frameColor = color && f.colors.indexOf(color) >= 0 ? color : (f.colors.indexOf(state.frameColor) >= 0 ? state.frameColor : f.colors[0]);
    if (f.product) { state.frameScale = 1; $('frameSize').value = '1'; }     // 실제 상품은 표의 치수 그대로
    buildSwatches(); drawThumbs(); railSync(); schedule();
  }
  /* 새 화면에서 안경테를 부르는 이름: 제품명과 가격 대신 간단한 이름 하나(12/28). 매장 안경테가 아니면 원래 이름 */
  function simpleName(frame) {
    var p = goodsById(frame.id);
    return p ? (p.short || p.kind || p.brand + ' ' + p.model) : frame.name;
  }
  /* 테 크기를 글로 쓴다: "렌즈 가로 50 · 브리지 20 mm". 안경테 안쪽에 적힌 표기(50□20)는 처음 보는 사람에게 깨진 글자처럼 보여서 쓰지 않는다.
     치수가 적혀 있지 않아 어림한 테는 1 mm 단위로 '약'을 붙인다 */
  function sizeText(p) {
    return p.est ? '렌즈 가로 약 ' + Math.round(p.A) + ' · 브리지 약 ' + Math.round(p.DBL) + ' mm' : '렌즈 가로 ' + p.A + ' · 브리지 ' + p.DBL + ' mm';
  }
  function buildRail() {                     // 지금 고른 종류의 테만: 매장 안경테 8종 또는 선글라스 4종
    var rail = $('hudRail');
    rail.textContent = '';
    goodsNow().LIST.forEach(function (p) {
      var name = p.short || p.kind || p.brand + ' ' + p.model;
      var photoSrc = infoOf(p).photo;
      var pic = photoSrc ? h('img', { src: photoSrc, alt: '' }) : h('canvas', { width: '132', height: '66' });
      rail.appendChild(h('button', { type: 'button', class: 'rail-btn rail-photo', 'data-id': p.id, 'data-name': name, 'aria-pressed': 'false', 'aria-label': name, title: name }, [pic]));
      if (!photoSrc) Render.drawThumb(pic, Frames.byId(p.id), p.color);
    });
  }
  function centerIn(rail, btn) {
    if (!btn || !rail.clientWidth) return;
    var rb = rail.getBoundingClientRect(), bb = btn.getBoundingClientRect();     // offsetLeft 는 기준 상자가 화면마다 달라서 쓰지 않는다
    var left = rail.scrollLeft + (bb.left + bb.width / 2 - rb.left) - rail.clientWidth / 2;
    if (rail.scrollTo) rail.scrollTo({ left: left, behavior: calmMotion() ? 'auto' : 'smooth' }); else rail.scrollLeft = left;
  }
  function railSync() {
    var frame = Frames.byId(state.frameId), onBtn = null;
    Array.prototype.forEach.call($('hudRail').children, function (b) {
      var on = b.getAttribute('data-id') === state.frameId;
      b.setAttribute('aria-pressed', String(on));
      if (on) onBtn = b;
    });
    var lens = lensNow();
    $('hudLabel').textContent = simpleName(frame) + (lens ? ' · ' + lens.name + ' 렌즈' : '');       // 줄 아래에는 간단한 이름 하나만(선글라스는 렌즈 색도). 추천 순위는 그림 위의 숫자로 보인다
    sunSync();
    var colors = $('hudColors');
    colors.textContent = '';
    if (!frame.product) frame.colors.forEach(function (key) {
      var c = Frames.COLORS[key];
      var b = h('button', { type: 'button', class: 'swatch', 'data-color': key, 'aria-label': c.name, title: c.name, 'aria-pressed': String(key === state.frameColor) });
      b.style.background = swatchCss(c);
      colors.appendChild(b);
    });
    centerIn($('hudRail'), onBtn);
    if (SIMPLE) return;
    var recoOn = null;
    Array.prototype.forEach.call($('recoRail').children, function (b) {
      var on = b.getAttribute('data-id') === state.frameId;
      b.setAttribute('aria-pressed', String(on));
      if (on) recoOn = b;
    });
    centerIn($('recoRail'), recoOn);
    renderRecoLabel();
  }

  /* ── 안경 정보(제품명·가격·사진)와 찍은 뒤 화면 ─────────────────────────── */
  /* 제품명·가격·사진은 shop.js 의 값이 기본이고, 더보기의 관리자 칸에서 고친 것은 이 기기(브라우저)에만 저장한다.
     사진은 고르는 줄과 찍은 뒤 화면에 보이는 것이고, 얼굴에 씌우는 그림(오려 낸 테)은 그대로다. */
  function loadInfo() {
    try { var o = JSON.parse(window.localStorage.getItem(INFO_KEY) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; }
    catch (e) { return {}; }
  }
  function keepInfo() { try { window.localStorage.setItem(INFO_KEY, JSON.stringify(shopInfo)); return true; } catch (e) { return false; } }
  function infoOf(p) {
    var o = shopInfo[p.id] || {};
    return {
      name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : (p.brand ? p.brand + ' ' : '') + p.model,
      price: o.price === '' ? null : (typeof o.price === 'number' && o.price > 0 && isFinite(o.price) ? o.price : p.price),   // '' 는 가격을 지운 것
      photo: typeof o.photo === 'string' && o.photo.indexOf('data:image/') === 0 ? o.photo : (p.thumb || '')
    };
  }
  function railPics() {
    Array.prototype.forEach.call($('hudRail').children, function (b) {
      var p = goodsById(b.getAttribute('data-id')), im = b.querySelector('img');
      if (!p || !im) return;
      var src = infoOf(p).photo;
      if (src && im.getAttribute('src') !== src) im.setAttribute('src', src);
    });
  }
  /* 찍은 뒤 화면: 가운데 둥근 단추를 누르면 그림이 멈추고, 아래 단추들이 있던 자리에 고른 안경의 사진·제품명·가격이 나온다 */
  function shotFill() {
    var frame = Frames.byId(state.frameId), p = goodsById(frame.id), info = p ? infoOf(p) : { name: frame.name, price: null, photo: '' };
    var pic = $('shotPic'), lens = lensNow();
    if (lens && p && SunGoods && SunGoods.byId(p.id)) info.photo = sunPic(p, lens);       // 선글라스는 지금 렌즈 색으로 그린 그림
    if (info.photo) pic.setAttribute('src', info.photo);
    setHidden(pic, !info.photo);
    $('shotName').textContent = info.name;
    var kind = p ? simpleName(frame) + ' · ' + sizeText(p) : (frame.note || '');
    var rank = p ? $('hudRail').querySelector('[data-id="' + p.id + '"] em') : null, res = tone && tone.res, pick = $('shotTone');
    pick.textContent = rank && rank.textContent ? (res && !(res.pc && res.unsure) ? res.name + ' 톤 ' : '') + '추천 ' + rank.textContent + '위' : '';
    setHidden(pick, !pick.textContent);
    if (lens) kind += ' · ' + lens.name + ' 렌즈 ' + Math.round(lens.dens * 100) + '%';       // 선글라스는 렌즈 색과 농도도
    var kindEl = $('shotKind');
    kindEl.textContent = '';
    kind.split(' · ').forEach(function (part, i) {             // 크기와 렌즈 색 토막은 한 줄에 붙여 둔다. 줄은 ' · ' 자리에서만 바뀐다("24" 와 "mm" 가 갈라지지 않게)
      if (i) kindEl.appendChild(document.createTextNode(' · '));
      kindEl.appendChild(i && p ? h('span', { class: 'nb', text: part }) : document.createTextNode(part));
    });
    $('shotPrice').textContent = info.price ? won(info.price) : '';
    var line = $('shotLine'), sub = $('heroPillMm').textContent, note = $('heroNote').textContent;
    line.textContent = '';
    line.appendChild(h('b', { text: tagText().replace(/ · 렌즈.*$/, '') + ' · ' + $('heroPillText').textContent }));
    line.appendChild(h('small', { text: sub + (sub && note ? ' · ' : '') + note }));
  }
  function takeShot() {
    if (shot || !sim || !photo || photo.detecting) return;
    if (viewMode() === 'blink' && $('viewer').getAttribute('data-show') === 'before') { stopBlink(); toggleBlink(); }   // 안경을 쓴 모습으로 멈춘다
    renderResults();
    shot = { t: Date.now() };
    document.documentElement.setAttribute('data-shot', '1');
    shotFill();
    $('shotNote').textContent = '';
    setHidden($('shotSave'), !saver);
    $('shotBack').textContent = live ? '다시 찍기' : '돌아가기';
    setHidden($('shotPanel'), false);
    if (photo.kind === 'camera') paint();             // 멈춘 장면에서 얼굴과 안경만 크게 다시 그린다(shotRect). 정보 칸의 높이를 재야 하므로 칸을 띄운 뒤에
    try { $('shotBack').focus({ preventScroll: true }); } catch (e) { /* 초점을 못 옮겨도 된다 */ }
  }
  function shotRepaint() {                           // 칸의 크기가 바뀌는 동안(더보기를 여닫을 때 등) 얼굴 그림을 칸에 맞춰 다시 그린다
    var t0 = Date.now();
    (function step() {
      if (!shot || !photo || photo.kind !== 'camera') return;
      paint();
      if (Date.now() - t0 < 450) window.requestAnimationFrame(step);
    })();
  }
  function endShot() {
    if (!shot) return;
    shot = null;
    document.documentElement.removeAttribute('data-shot');
    setHidden($('shotPanel'), true);
    if (photo && photo.kind === 'camera') paint();    // 다음 장면을 기다리지 않고 바로 장면 전체로 되돌린다
    else if (!live && photo) schedule();
    try { $('hudShot').focus({ preventScroll: true }); } catch (e) { /* 위와 같다 */ }
  }

  /* 관리자 칸(더보기 안): 비밀번호를 넣으면 안경테마다 사진·제품명·가격을 고칠 수 있다. 시연용 잠금이라 비밀번호는 코드에 그대로 있다 */
  var adminTimer = null, resetArmed = 0;
  function adminSay(text) {
    $('adminSay').textContent = text;
    clearTimeout(adminTimer);
    adminTimer = setTimeout(function () { $('adminSay').textContent = ''; }, 4000);
  }
  function adminKeep() {
    adminSay(keepInfo() ? '저장했어요.' : '이 기기에는 저장하지 못했어요. 창을 닫으면 사라져요.');
    railPics();
    if (shot) { shotFill(); shotRepaint(); }          // 제품명이 길어지면 정보 칸의 높이가 달라진다
  }
  function adminBuild() {
    var list = $('adminList');
    list.textContent = '';
    Goods.LIST.concat(SunGoods ? SunGoods.LIST : []).forEach(function (p) {
      var info = infoOf(p), pic = h('img', { class: 'admin-pic', alt: '' });
      if (info.photo) pic.setAttribute('src', info.photo);
      var name = h('input', { type: 'text', maxlength: '40', autocomplete: 'off', 'data-k': 'name', value: info.name });
      var price = h('input', { type: 'text', inputmode: 'numeric', maxlength: '11', autocomplete: 'off', placeholder: '예: 270000', 'data-k': 'price', value: info.price ? String(info.price) : '' });
      var file = h('input', { type: 'file', accept: 'image/*', 'data-k': 'photo', hidden: '' });
      var kids = [
        h('b', null, p.custom ? [p.short || p.kind, h('small', { class: 'admin-tag', text: '직접 등록' })] : [p.short || p.kind]),
        h('label', null, ['제품명', name]),
        h('label', null, ['가격(원)', price]),
        h('label', { class: 'btn admin-file' }, ['사진 바꾸기', file])
      ];
      if (p.custom) kids.push(h('button', { type: 'button', class: 'btn admin-del', 'data-k': 'del' }, ['삭제']));      // 직접 등록한 테만 지울 수 있다
      list.appendChild(h('div', { class: 'admin-item', 'data-id': p.id }, [pic, h('div', { class: 'admin-fields' }, kids)]));
    });
  }
  function adminPhoto(id, file, item) {            // 넣은 사진은 긴 변 720화소 JPEG 으로 줄여 저장한다
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var k = Math.min(1, 720 / Math.max(im.naturalWidth, im.naturalHeight, 1)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      var x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);      // 투명한 그림은 흰 바탕에
      x.drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      (shopInfo[id] || (shopInfo[id] = {})).photo = c.toDataURL('image/jpeg', 0.82);
      item.querySelector('.admin-pic').setAttribute('src', shopInfo[id].photo);
      adminKeep();
    };
    im.onerror = function () { URL.revokeObjectURL(url); adminSay('사진을 읽지 못했어요.'); };
    im.src = url;
  }
  function adminChange(e) {
    var t = e.target, item = t.closest ? t.closest('.admin-item') : null;
    if (!item) return;
    var id = item.getAttribute('data-id'), p = goodsById(id), k = t.getAttribute('data-k'), o = shopInfo[id] || (shopInfo[id] = {});
    if (k === 'name') {
      var v = t.value.trim().slice(0, 40);
      if (!v || v === (p.brand ? p.brand + ' ' : '') + p.model) delete o.name; else o.name = v;
      t.value = infoOf(p).name;
      adminKeep();
    } else if (k === 'price') {
      var d = t.value.replace(/[^\d]/g, '').slice(0, 9), n = d ? +d : 0;
      if (n > 0 && n !== p.price) o.price = n;          // 기본값과 같으면 따로 두지 않는다
      else if (n <= 0 && p.price) o.price = '';         // 적혀 있던 가격을 지운 것
      else delete o.price;
      t.value = n > 0 ? String(n) : '';
      adminKeep();
    } else if (k === 'photo' && t.files && t.files[0]) { adminPhoto(id, t.files[0], item); t.value = ''; }
  }
  function adminTry() {
    var ok = $('adminPw').value === ADMIN_PW;
    $('adminPw').value = '';
    $('adminMsg').textContent = ok ? '' : '비밀번호가 달라요.';
    if (!ok) return;
    adminBuild();
    setHidden($('adminLock'), true); setHidden($('adminBody'), false);
  }
  function adminLock() {
    setHidden($('adminBody'), true); setHidden($('adminLock'), false);
    $('adminList').textContent = ''; $('adminMsg').textContent = ''; $('adminPw').value = '';
    newClear();
  }
  function adminReset() {                          // 두 번 눌러야 지운다
    var b = $('adminReset');
    if (Date.now() - resetArmed > 4000) {
      resetArmed = Date.now(); b.textContent = '한 번 더 누르면 지워요';
      setTimeout(function () { b.textContent = '처음 값으로'; }, 4000);
      return;
    }
    resetArmed = 0; b.textContent = '처음 값으로';
    shopInfo = {};
    adminBuild(); adminKeep();
  }

  /* ── 새 안경 등록(관리자 칸, 12/28) ────────────────────────────────────
     정면 사진 한 장을 고르면 cutout.js 가 테 앞면만 오려 낸다(바탕이 밝은 한 가지 색인 사진만 된다). 얼굴색 바탕에 미리 보기와 잰 크기를 보여 주고,
     등록을 누르면 custom.js 가 이 기기에 저장해서 고르는 줄에 넣는다. 사진은 이 기기 밖으로 나가지 않는다.
     크기는 렌즈 가로(mm)를 넣으면 그 값에 맞추고, 비우면 테 전체 폭을 흔한 값(140 mm)으로 보고 어림한다. */
  var NEW_SKIN = '#D9AE94', newJob = null;           // newJob: { img, url, built, kind, auto }. auto 는 알아서 지어 둔 이름(직접 고쳤는지 보려고)
  var NEW_WHY = {
    bg: '바탕이 한 가지 밝은 색이 아니에요. 흰 종이나 밝은 벽 앞에 놓고 찍은 사진으로 해 주세요.',
    none: '사진에서 안경을 찾지 못했어요.',
    small: '안경이 너무 작게 찍혔어요. 안경이 사진에 크게 나오게 찍어 주세요.',
    lens: '렌즈 자리를 찾지 못했어요. 무늬 없는 밝은 바탕에서 정면으로 찍었는지 봐 주세요. 투명한 테와 무테는 아직 안 돼요.',
    messy: '테를 깨끗하게 오려 내지 못했어요. 무늬 없는 밝은 바탕에 놓고 정면에서 다시 찍어 주세요.'
  };
  function newSay(text) { $('newSay').textContent = text; }
  function newClear(keepSay) {
    if (newJob && newJob.url) URL.revokeObjectURL(newJob.url);
    newJob = null;
    setHidden($('newForm'), true);
    ['newShort', 'newName', 'newPrice', 'newLens'].forEach(function (id) { $(id).value = ''; });
    $('newSize').textContent = '';
    if (!keepSay) newSay('');
  }
  function newShortOf() {                              // 이름을 따로 적지 않으면 쓰는 이름: 색 + 종류
    var c = Frames.COLORS[$('newColor').value] || Frames.COLORS.black, e = newJob.built.entry;
    var tail = newJob.kind === 'sun' ? '선글라스' : (e.rim.type !== 'metal' ? '뿔테' : (c.name.indexOf('메탈') >= 0 ? '테' : '메탈'));      // '건메탈 메탈'이 되지 않게
    return (c.name + ' ' + tail).slice(0, 12);
  }
  function newRaw() {                                  // 오려 낸 결과에 양식의 값을 얹은 것
    var e = newJob.built.entry, o = {}, k;
    for (k in e) o[k] = e[k];
    o.wear = newJob.kind;
    o.color = $('newColor').value;
    o.short = $('newShort').value.trim() || newShortOf();
    o.model = $('newName').value.trim() || o.short;
    var d = $('newPrice').value.replace(/[^\d]/g, '').slice(0, 9);
    o.price = d ? +d : null;
    return o;
  }
  function newDraw() {                                 // 미리 보기: 얼굴색 바탕에, 얼굴 위에 그릴 때와 같은 방법으로
    var p = newJob ? Custom.draft(newRaw()) : null;
    if (!p) return;
    p.id = 'c0';
    var lens = p.wear === 'sun' ? Render.tintOf(p.lens.tint, p.lens.dens / 100, '') : null;
    try { Render.drawThumb($('newPreview'), Custom.frameOf(p), p.color, { bg: NEW_SKIN, pad: 30, span: 0.8, mid: p.mid, shadow: true, tint: lens }); }
    catch (e) { /* 미리 보기를 못 그려도 등록은 된다 */ }
  }
  function newShow() {
    var b = newJob.built, e = b.entry, warn = [];
    setHidden($('newForm'), false);
    var size = '잰 크기: 렌즈 가로 ' + e.A + ' · 세로 ' + e.B + ' · 브리지 ' + e.DBL + ' mm';
    size += e.est ? ' (테 전체 폭을 ' + Cutout.TOTAL + ' mm 로 보고 어림했어요. 렌즈 가로를 넣으면 그 값에 맞춰요.)' : ' (넣은 렌즈 가로에 맞췄어요.)';
    if (b.warn.indexOf('tilt') >= 0) warn.push('좌우 모양이 조금 달라요. 비스듬히 찍혔으면 정면에서 다시 찍어 주세요.');
    if (b.warn.indexOf('pale') >= 0) warn.push('테 색이 바탕과 비슷해서 가장자리가 덜 깨끗할 수 있어요.');
    $('newSize').textContent = size + (warn.length ? ' ' + warn.join(' ') : '');
    Array.prototype.forEach.call($('newKind').children, function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-kind') === newJob.kind)); });
    newDraw();
  }
  function newRun(first) {                             // 사진에서 테를 오려 낸다. 렌즈 가로를 고치면 그 값으로 다시
    if (!newJob) return;
    var typed = $('newLens').value.trim(), v = parseFloat(typed.replace(',', '.')), lensMm = v >= 30 && v <= 70 ? v : 0, built;
    if (typed && !lensMm) { newSay('렌즈 가로는 30에서 70 사이의 숫자로 넣어 주세요.'); return; }
    try { built = Cutout.build(newJob.img, { lensMm: lensMm }); } catch (e) { built = { ok: false, why: 'none' }; }
    if (!built.ok) { newClear(true); newSay(NEW_WHY[built.why] || NEW_WHY.none); return; }
    newJob.built = built;
    if (first) {
      newJob.kind = built.entry.tinted && SunGoods ? 'sun' : 'glasses';
      $('newColor').value = built.entry.color;
      newJob.auto = newShortOf(); $('newShort').value = newJob.auto;
      newSay(newJob.kind === 'sun' ? '색이 있는 렌즈라 선글라스로 골라 두었어요. 아래에서 확인하고 등록을 눌러 주세요.' : '테를 오려 냈어요. 아래에서 확인하고 등록을 눌러 주세요.');
    } else newSay('');
    newShow();
  }
  function newPick(file) {
    newClear();
    if (typeof Cutout === 'undefined' || typeof Custom === 'undefined') { newSay('이 화면에서는 등록을 쓸 수 없어요.'); return; }
    newSay('사진을 읽는 중…');
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () { newJob = { img: im, url: url, built: null, kind: 'glasses', auto: '' }; newRun(true); };
    im.onerror = function () { URL.revokeObjectURL(url); newSay('사진을 읽지 못했어요.'); };
    im.src = url;
  }
  function newAuto() {                                 // 알아서 지어 둔 이름을 그대로 두었으면 색·종류를 바꿀 때 이름도 따라 바꾼다
    if ($('newShort').value.trim() !== newJob.auto) return;
    newJob.auto = newShortOf(); $('newShort').value = newJob.auto;
  }
  function newKind(kind) {
    if (!newJob || !newJob.built || (kind !== 'sun' && kind !== 'glasses') || (kind === 'sun' && !SunGoods)) return;
    var keep = $('newShort').value.trim() === newJob.auto;
    newJob.kind = kind;
    if (keep) { newJob.auto = newShortOf(); $('newShort').value = newJob.auto; }
    newShow();
  }
  function newAdd() {
    if (!newJob || !newJob.built) return;
    var r = Custom.add(newRaw());
    if (!r.id) { newSay(r.why === 'full' ? '등록한 안경이 ' + Custom.MAX + '개라 더 넣을 수 없어요. 몇 개 지우고 다시 해 주세요.' : '등록하지 못했어요. 다른 사진으로 해 주세요.'); return; }
    var p = goodsById(r.id);
    newClear();
    wearPicked[p.wear] = true; autoPick = false;       // 방금 등록한 테를 씌워 둔다(추천 1위로 바꾸지 않는다)
    if (wear !== p.wear) { wearPick[p.wear] = p.id; setWear(p.wear); }
    else { buildRail(); pickFrame(p.id, p.color); recoRows = null; recoSig = ''; renderReco(); }
    adminBuild();
    newSay('등록했어요. 고르는 줄에 넣고 지금 씌워 두었어요.' + (r.saved ? '' : ' 이 기기에는 저장하지 못해서 창을 닫으면 사라져요.'));
    if (shot) { shotFill(); shotRepaint(); }
  }
  function customRemove(id) {
    var p = goodsById(id);
    if (!p || !p.custom) return;
    var w = p.wear, L = (w === 'sun' && SunGoods ? SunGoods : Goods).LIST, other = null, i;
    for (i = 0; i < L.length; i++) if (L[i].id !== id) { other = L[i]; break; }
    if (state.frameId === id && other) pickFrame(other.id, other.color);        // 쓰고 있던 테면 먼저 다른 테로 바꾼다
    if (wearPick[w] === id) delete wearPick[w];
    var r = Custom.remove(id);
    delete shopInfo[id]; keepInfo();
    if (wear === w) { buildRail(); recoRows = null; recoSig = ''; renderReco(); }
    adminBuild();
    adminSay('지웠어요.' + (r.saved ? '' : ' 이 기기에는 저장하지 못했어요.'));
    if (shot) { shotFill(); shotRepaint(); }
  }
  function adminClick(e) {                             // 삭제는 두 번 눌러야 지운다
    var b = e.target.closest ? e.target.closest('button[data-k="del"]') : null, item = b ? b.closest('.admin-item') : null;
    if (!item) return;
    if (b.getAttribute('data-armed') !== '1') {
      b.setAttribute('data-armed', '1'); b.textContent = '한 번 더 누르면 지워요';
      setTimeout(function () { b.removeAttribute('data-armed'); b.textContent = '삭제'; }, 4000);
      return;
    }
    customRemove(item.getAttribute('data-id'));
  }

  /* ── 새 화면의 단추 ─────────────────────────────────────────────────── */

  function sheetOpen() { return document.documentElement.getAttribute('data-sheet') === '1'; }
  function setSheet(on) {
    if (on) document.documentElement.setAttribute('data-sheet', '1'); else document.documentElement.removeAttribute('data-sheet');
    if (live) live.key = '';
    if (photo) { if ($('deep').open && on) renderDeep(); paint(); paintRanges(); }
    if (shot) shotRepaint();
    if (!on) railSync();                    // 닫혀 있던 동안 바뀐 테가 줄 가운데에 오게(휴대폰에서는 더보기가 줄을 가린다)
    if (!on && SIMPLE) adminLock();         // 더보기를 닫으면 관리자 칸은 다시 잠근다
  }
  /* 오른쪽 도수 칸은 더보기 단추 아래에서 아래 단추 묶음(결과 한 줄부터) 위까지를 쓴다. 묶음의 높이는 화면과 내용에 따라 달라지므로 재서 넣고,
     돌려 세운 막대의 길이도 그 칸에 남은 높이에 맞춘다 */
  function hudMeasure() {
    var hud = $('hud'), hb = $('hudBottom'), first = null, i;
    if (!hb.offsetHeight) return;
    for (i = 0; i < hb.children.length && !first; i++) if (hb.children[i].offsetHeight) first = hb.children[i];
    hud.style.setProperty('--hud-bottom-h', (hb.offsetHeight - (first ? first.offsetTop : 0)) + 'px');
    var slot = $('hudSlide').parentNode;
    if (slot.clientHeight) hud.style.setProperty('--rx-len', slot.clientHeight + 'px');
  }
  function hudSync() {
    if (!SIMPLE) return;
    var r = state.rx.R, mag = -r.S, before = $('viewer').getAttribute('data-show') === 'before', slide = $('hudSlide');
    $('hudRx').textContent = fmtNum(r.S); $('hudCyl').textContent = fmtNum(r.C); $('hudAx').textContent = String(r.axis);
    if (+slide.value !== mag) slide.value = String(mag);
    paintRange(slide);
    $('hudRxWord').textContent = mag < 0.125 ? '도수 없음' : (mag < 3 ? '가벼운 편' : (mag < 5 ? '중간' : (mag < 7 ? '높은 편' : '아주 높은 편')));     // 더보기의 도수 단추(−2·−4·−6·−8)와 같은 말
    $('hudPlus').disabled = mag <= 0; $('hudMinus').disabled = mag >= 12;
    $('hudAstig').textContent = r.C ? '난시\n' + fmtNum(r.C) : '난시';             // 세로 칸이 좁아서 두 줄로(white-space: pre-line)
    $('hudAxMinus').disabled = $('hudAxPlus').disabled = !r.C;
    /* 왼쪽 위 단추는 사진을 보고 있을 때만 나온다(카메라를 보는 중에는 화면을 비워 둔다) */
    var mine = !live && !!photo && photo.kind === 'user';
    setHidden($('hudCam'), !(mine && camUsable()));
    $('hudCam').textContent = camStarting ? '카메라 켜는 중…' : '카메라 켜기';
    setHidden($('hudPhoto'), !mine);
    $('hud').setAttribute('data-src', mine ? '1' : '0');       // 왼쪽 위에 단추가 있으면 결과 알약을 한 줄 아래로
    $('hudBefore').setAttribute('aria-pressed', String(before));
    $('hudBefore').querySelector('span').textContent = before ? '쓴 후 보기' : '쓰기 전';
  }
  /* 도수 단추: −는 더 마이너스 쪽(세게), +는 0 쪽(약하게). 양쪽 눈에 같이 적용한다 */
  function stepRx(field, d) {
    ['R', 'L'].forEach(function (k) {
      var r = state.rx[k];
      if (field === 'S') r.S = -clamp(quarter(-r.S - d), 0, 12) || 0;
      else if (field === 'C') r.C = -clamp(quarter(-r.C - d), 0, 4) || 0;
      else { var a = Math.round(r.axis / 5) * 5 + d; r.axis = a < 1 ? a + 180 : (a > 180 ? a - 180 : a); }
    });
    syncRx(); schedule();
  }
  function wireHud() {
    function tap(id, fn) { $(id).addEventListener('click', fn); }
    tap('hudCam', function () { if (live) stopCamera(); else startCamera(); });
    tap('gateCam', startCamera);
    document.addEventListener('visibilitychange', camBack);
    tap('hudBefore', function () { stopBlink(); toggleBlink(); });
    tap('hudShot', takeShot);
    tap('hudSun', sunNext);
    $('wearTabs').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) setWear(b.getAttribute('data-wear')); });
    $('sunPicks').addEventListener('click', function (e) { var c = e.target.closest('button'); if (c) sunSet(c.getAttribute('data-tint')); });
    $('sunDens').addEventListener('input', function (e) { sunSet(null, +e.target.value, true); });
    $('sunDens').addEventListener('change', function (e) { sunSet(null, +e.target.value); });
    tap('shotBack', endShot);
    tap('shotSave', saveImage);
    tap('adminGo', adminTry);
    $('adminPw').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); adminTry(); } });
    tap('adminOff', adminLock);
    tap('adminReset', adminReset);
    $('adminList').addEventListener('change', adminChange);
    $('adminList').addEventListener('click', adminClick);
    Object.keys(Frames.COLORS).forEach(function (k) { $('newColor').appendChild(h('option', { value: k, text: Frames.COLORS[k].name })); });
    $('newFile').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) newPick(f); });
    $('newKind').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) newKind(b.getAttribute('data-kind')); });
    $('newColor').addEventListener('change', function () { if (newJob && newJob.built) { newAuto(); newDraw(); } });
    $('newLens').addEventListener('change', function () { newRun(false); });
    tap('newAdd', newAdd);
    tap('newCancel', function () { newClear(); });
    if (window.ResizeObserver) { var ro = new ResizeObserver(hudMeasure); ro.observe($('hudBottom')); ro.observe($('hudSlide').parentNode); }
    window.addEventListener('resize', hudMeasure);
    hudMeasure();
    tap('hudMore', function () { setSheet(true); });
    $('hudTone').addEventListener('click', function (e) { if (e.target.closest('.tone-go')) openTone(); });
    tap('toneRetry', toneRetry);
    tap('sheetClose', function () { setSheet(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (shot) endShot(); else if (sheetOpen()) setSheet(false);
    });
    $('hudSlide').addEventListener('input', function (e) { stepRx('S', -(+e.target.value) - state.rx.R.S); });     // 막대: 위로 올릴수록 높은 도수(가로 막대를 돌려 세웠다)
    tap('hudMinus', function () { stepRx('S', -0.25); });
    tap('hudPlus', function () { stepRx('S', 0.25); });
    tap('hudCylMinus', function () { stepRx('C', -0.25); });
    tap('hudCylPlus', function () { stepRx('C', 0.25); });
    tap('hudAxMinus', function () { stepRx('axis', -5); });
    tap('hudAxPlus', function () { stepRx('axis', 5); });
    tap('hudAstig', function () {
      var row = $('hudAstigRow'), open = row.hasAttribute('hidden');
      setHidden(row, !open); $('hudAstig').setAttribute('aria-expanded', String(open));
    });
    $('hudRail').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var p = goodsById(b.getAttribute('data-id'));
      wearPicked[wear] = true;
      pickFrame(b.getAttribute('data-id'), p && p.color);
    });
    $('hudColors').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.frameColor = b.getAttribute('data-color');
      buildSwatches(); drawThumbs(); railSync(); schedule();
    });
    $('recoRail').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var p = Goods.byId(b.getAttribute('data-id'));
      if (p) pickFrame(p.id, p.color);
    });
    tap('btnTone', function () { toneAsked = true; setHidden($('recoPanel'), false); toneStart(); });
    railSync();
  }

  function on(id, type, fn) { $(id).addEventListener(type, fn); }
  function wire() {
    on('modeSeg', 'click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (adjust) adjust = null;
      if (live) live.mode = b.getAttribute('data-mode'); else state.view.mode = b.getAttribute('data-mode');
      applyView(); schedule();
      if (viewMode() === 'blink' && !live && !calmMotion()) startBlink();
    });
    on('zoomSeg', 'click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (adjust) adjust = null;
      if (live) live.zoom = b.getAttribute('data-zoom'); else state.view.zoom = b.getAttribute('data-zoom');
      applyView(); schedule();
    });
    on('optOutline', 'change', function (e) { state.view.outline = e.target.checked; applyView(); schedule(); });
    on('sliderPos', 'input', function (e) { state.view.pos = +e.target.value; $('viewer').style.setProperty('--pos', state.view.pos + '%'); queueSave(); });
    on('blinkBtn', 'click', function () { stopBlink(); toggleBlink(); });
    on('flipBtn', 'click', function () { stopBlink(); toggleBlink(); });
    on('blinkAuto', 'change', function (e) { if (e.target.checked) startBlink(); else stopBlink(); });
    on('deep', 'toggle', function () { if ($('deep').open) renderDeep(); });

    on('fileInput', 'change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; handleFile(f); });
    on('btnSample', 'click', useSample);
    on('btnCam', 'click', startCamera);
    on('btnShot', 'click', shootCamera);
    on('btnCamOff', 'click', stopCamera);
    on('btnAdjust', 'click', function () { if (adjust) exitAdjust(); else enterAdjust(); });
    on('adjustIris', 'input', function (e) {
      if (!adjust) return;
      adjust.r = +e.target.value;
      Array.prototype.forEach.call($('adjustLayer').querySelectorAll('.ring'), function (r) { r._place(); });
    });
    on('adjustDone', 'click', applyAdjust);
    on('adjustCancel', 'click', exitAdjust);
    on('optMirror', 'change', function (e) { state.mirrored = e.target.checked; schedule(); });

    var card = $('viewerCard');
    card.addEventListener('dragover', function (e) { e.preventDefault(); });
    card.addEventListener('drop', function (e) {
      e.preventDefault();
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /^image\//.test(f.type)) handleFile(f);
    });

    on('rxQuick', 'input', function (e) {
      state.rx.R.S = -quarter(+e.target.value);
      if (state.linked) state.rx.L = clone(state.rx.R);
      syncRx(); schedule();
    });
    on('rxPresets', 'click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.rx.R.S = -quarter(+b.getAttribute('data-s'));
      if (state.linked) state.rx.L = clone(state.rx.R);
      syncRx(); schedule();
    });
    function typed(id, k, field, read) {         // 직접 넣는 칸: 칸을 벗어나거나 Enter를 누르면 반영하고, 읽을 수 없는 글자면 앞의 값으로 되돌린다
      on(id, 'change', function (e) { var v = read(e.target.value); if (v !== null) state.rx[k][field] = v; afterRx(k); });
      on(id, 'keydown', function (e) { if (e.key === 'Enter') e.target.blur(); });
    }
    typed('cylQuick', 'R', 'C', function (t) { return readDiopter(t, 4); });
    typed('axisQuick', 'R', 'axis', readAxis);
    ['R', 'L'].forEach(function (k) {
      typed('rx' + k + 'S', k, 'S', function (t) { return readDiopter(t, 12); });
      typed('rx' + k + 'C', k, 'C', function (t) { return readDiopter(t, 4); });
      typed('rx' + k + 'A', k, 'axis', readAxis);
    });
    function afterRx(k) {
      if (state.linked && k === 'R') state.rx.L = clone(state.rx.R);
      syncRx(); schedule();
    }
    on('rxLinked', 'change', function (e) {
      state.linked = e.target.checked;
      state.rx.L = clone(state.rx.R);
      syncRx(); schedule();
    });

    on('lensSeg', 'click', function (e) { var b = e.target.closest('button'); if (b) pickLens(b.getAttribute('data-key')); });
    on('lensRows', 'click', function (e) { var tr = e.target.closest('tr'); if (tr) pickLens(tr.getAttribute('data-key')); });
    function pickLens(key) {
      state.lensKey = key;
      Array.prototype.forEach.call($('lensSeg').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-key') === key)); });
      schedule();
    }

    on('frameGrid', 'click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      wearPicked[wear] = true;
      pickFrame(b.getAttribute('data-id'));
    });
    on('colorRow', 'click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      state.frameColor = b.getAttribute('data-color');
      buildSwatches(); drawThumbs(); railSync(); schedule();
      var again = $('colorRow').querySelector('[data-color="' + state.frameColor + '"]'); if (again) again.focus();
    });
    on('frameSize', 'input', function (e) { state.frameScale = +e.target.value; schedule(); });
    on('vd', 'input', function (e) { state.vd = +e.target.value; state.vdAuto = false; $('vdAuto').checked = false; schedule(); });   // 막대를 움직이면 직접 넣은 값으로
    on('vdAuto', 'change', function (e) {
      if (!e.target.checked) state.vd = vdNow();                 // 자동을 끄면 지금 보이는 값에서 시작한다
      state.vdAuto = e.target.checked;
      schedule();
    });
    on('frameDy', 'input', function (e) { state.frameDy = +e.target.value; schedule(); });
    on('camDist', 'input', function (e) { state.camDist = +e.target.value * 10; schedule(); });
    on('pdModeIris', 'change', function () { state.pdMode = 'iris'; schedule(); });
    on('pdModePd', 'change', function () { state.pdMode = 'pd'; schedule(); });
    on('pdMm', 'input', function (e) {
      var v = parseFloat(e.target.value);
      if (!isFinite(v) || v < 48 || v > 78) return;
      state.pdMm = v;
      if (state.pdMode !== 'pd') { state.pdMode = 'pd'; $('pdModePd').checked = true; }
      schedule();
    });
    on('optDepth', 'change', function (e) { state.opts.depth = e.target.checked; schedule(); });
    on('optEdge', 'change', function (e) { state.opts.edgeBand = e.target.checked; schedule(); });
    on('optBeforeFrame', 'change', function (e) { state.opts.beforeFrame = e.target.checked; schedule(); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name="bevel"]'), function (r) {
      r.addEventListener('change', function () { if (r.checked) { state.opts.bevel = BEVELS[+r.value] || 0; schedule(); } });
    });
    on('btnReset', 'click', function () {
      var keep = state.view;
      state = clone(DEFAULTS);
      state.view = { mode: keep.mode, zoom: keep.zoom, outline: false, pos: 50 };
      $('calibNote').textContent = ''; $('calibMeasured').value = '';
      syncUI(); schedule();
    });

    on('calibApply', 'click', applyCalib);
    on('realInput', 'change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; handleRealFile(f); });
    on('verify', 'toggle', function () { if ($('verify').open) drawReal(); });
    on('realAdd', 'click', addRecord);
    on('realCalib', 'click', calibFromReal);
    on('recCsv', 'click', saveCsv);
    on('recClear', 'click', clearRecords);
    on('calibReset', 'click', function () {
      state.calib = {};
      $('calibNote').removeAttribute('data-tone');
      $('calibNote').textContent = '보정을 모두 지웠어요.';
      schedule();
    });
    on('btnSave', 'click', saveImage);
    if (SIMPLE) { $('btnSave').setAttribute('aria-label', '사진 저장'); $('btnSave').title = '사진 저장'; }   // 새 화면은 결과 카드가 아니라 안경 쓴 얼굴 사진을 저장한다

    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () {
        if (!photo) return;
        paint(); updateSticky();
        if (sim && !photo.detecting) renderChart(false);
        drawReal();
      });
      ro.observe($('viewer')); ro.observe($('chartBox')); ro.observe($('realCompare'));
      /* 사진 칸·보기 방식 줄·자세한 수치의 높이가 바뀌면(문구 줄 수, 저장 단추 등) 화면 위에 붙일지를 다시 정한다 */
      var roStage = new ResizeObserver(updateSticky);
      Array.prototype.forEach.call($('viewerCard').parentNode.children, function (el) { roStage.observe(el); });
    }
    window.addEventListener('resize', function () { if (photo) { if (SIMPLE) applyView(); else paint(); updateSticky(); } });
    wireHud();
    document.addEventListener('input', function (e) { var t = e.target; if (t && t.type === 'range' && !t.classList.contains('slider-input')) paintRange(t); });
    var stuckQueued = false;
    window.addEventListener('scroll', function () {
      if (stuckQueued) return;
      stuckQueued = true;
      window.requestAnimationFrame(function () { stuckQueued = false; updateStuck(); });
    }, { passive: true });
  }

  /* ── 새 화면: 카메라로 바로 시작 ───────────────────────────────────────
   * 로딩 화면이 걷히면 곧바로 카메라 화면이다. 예시 얼굴은 화면에 내보내지 않는다.
   * 로딩 화면은 카메라가 켜져 얼굴을 찾으면 걷는다(liveFrame. 톤은 걷힌 뒤 얼굴이 보이는 데서 잰다). 카메라를 못 켜는 것이 확인되면 바로,
   * 허용 창에서 오래 머무는 등 늦어지면 9초에 걷고 그다음은 gate 화면이 이어받는다(그 안에 카메라가 켜졌으면 6초 더 기다린다).
   * 걷는 시점은 들어온 지 1.8초 뒤부터. */
  var bootOver = false, bootCap = null;
  var BOOT_MIN = 5000;                            // 로딩 화면(ICU 첫 화면)은 준비가 일찍 끝나도 적어도 이만큼은 보여 준다(12/28: 1.8초에서 5초로. ICU 화면이 더 오래 보이게)
  function bootDone() {
    if (bootOver) return;
    bootOver = true;
    clearTimeout(bootCap);
    var el = $('boot'); if (!el) { bootOutAt = performance.now(); return; }
    var t0 = (window.performance && performance.timing && performance.timing.navigationStart) || Date.now();
    setTimeout(function () { el.classList.add('out'); el.setAttribute('aria-hidden', 'true'); bootOutAt = performance.now(); }, Math.max(0, BOOT_MIN - (Date.now() - t0)));
  }
  function bootNote(text) { var n = $('bootNote'); if (n && !bootOver) n.textContent = text; }
  /* 카메라도 사진도 없을 때(카메라를 켜는 중, 거절됨, 카메라가 없는 곳, 직접 끔) 화면을 덮는 안내. 까닭과 '카메라 켜기', '사진으로 해 보기'만 있다 */
  function gateSync() {
    if (!SIMPLE) return;
    var g = $('gate'), show = !photo || photo.kind === 'sample';
    if (show === g.hasAttribute('hidden')) {
      setHidden(g, !show);
      $('screen').inert = show;                     // 가려진 단추에 초점이 가지 않게
      if (show && sheetOpen()) setSheet(false);
    }
    if (!show) return;
    var starting = camAuto || camStarting || !!live, can = camUsable();
    $('gateTitle').textContent = starting ? '카메라를 켜는 중이에요' : (!can ? '여기서는 카메라를 쓸 수 없어요' : (camFailed ? '카메라를 켜지 못했어요' : '카메라가 꺼져 있어요'));
    $('gateMsg').textContent = statusNow || (starting ? '카메라를 써도 되는지 묻는 창이 보이면 허용을 눌러 주세요.' : (can ? '' : '사진을 올리면 똑같이 볼 수 있어요.'));
    setHidden($('gateCam'), starting || !can);
    g.setAttribute('data-state', starting ? 'starting' : 'idle');
    if (!starting) bootDone();
  }

  /* ── 시작 ──────────────────────────────────────────────────────────── */
  function start(saved) {
    state = sanitize(saved && saved.rx ? saved : loadLocal());
    if (!state.view.zoom) state.view.zoom = narrow() ? 'eyes' : 'face';
    if (SIMPLE) {                                   // 비교 사진 칸을 화면 전체로 옮긴다
      $('screen').appendChild($('viewerCard'));
      $('hud').insertBefore($('verdict'), $('hud').firstChild);       // 결과 한 줄은 맨 위 가운데의 작은 알약(12/28 아침: 아래 단추 묶음을 줄이느라 위로 올렸다)
      setHidden($('hudShot'), false);                                // 찍기 단추는 늘 보인다(찍으면 안경 정보 화면. 저장은 그 안에서)
      shopInfo = loadInfo();
      setHidden($('hud'), false);
      state.lensKey = DEFAULTS.lensKey;             // 굴절률 칸을 숨겼으므로 늘 1.60
      if (!Goods.byId(state.frameId)) { state.frameId = DEFAULTS.frameId; state.frameColor = Frames.byId(state.frameId).colors[0]; state.frameScale = 1; }   // 줄에는 매장 안경테만 있다
      camAuto = camSupported();
    } else {
      $('recoSlot').appendChild($('recoPanel'));
    }
    buildControls();
    sunThumbs();
    buildRail();
    wearSync();
    wire();
    syncUI();
    $('calibNote').textContent = calibText();
    useSample();
    if (camSupported()) {
      camButton(true);
      var asked = 0;
      try { asked = +window.localStorage.getItem(CAM_ASK_KEY) || 0; } catch (e) { /* 없어도 동작한다 */ }
      camFlag(false);
      if (asked && Date.now() - asked < 120000) {               // 방금 허용을 물은 뒤 화면이 새로 열렸다
        camAsked = true;
        if (!SIMPLE) setStatus('카메라를 허용했다면 \'카메라 켜기\'를 한 번 더 눌러 주세요.');
      }
      if (SIMPLE) {
        try { FaceDetect.loadVideo().catch(function () { /* 못 받았으면 카메라가 켜진 뒤에 알린다 */ }); } catch (e) { /* 위와 같다 */ }   // 허용을 기다리는 동안 얼굴 인식 엔진을 미리 받아 둔다
        var bootEl = $('boot');
        if (bootEl) bootEl.style.animationDelay = '25s';          // 스타일시트의 안전장치(12초 뒤 저절로 걷힘)는 스크립트가 못 돌 때를 위한 것. 여기서부터는 아래 한도로 걷는다
        bootCap = setTimeout(function () {
          if (!live) { bootDone(); return; }
          bootCap = setTimeout(bootDone, 6000);
        }, 9000);
        autoCamera();
      } else camCheck();
    }
    initSave();
    warmFonts();
    if (!SIMPLE || !camSupported()) bootDone();
    var hot = window.claude && window.claude.hot;
    if (hot && typeof hot.snapshot === 'function') hot.snapshot(exportState);
  }

  var hot0 = window.claude && window.claude.hot;
  if (hot0 && typeof hot0.ready === 'function') hot0.ready(start);
  else start((hot0 && hot0.data) || {});
})();
