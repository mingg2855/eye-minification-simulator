/* sim.js — 화면 상태(도수·렌즈·테)와 얼굴 기준점으로 한 번의 시뮬레이션을 계산한다.
 *
 * 화면 왼쪽 눈(L)은 보통 착용자의 오른쪽 눈(R 처방)이다. 좌우가 뒤집힌 셀카면 반대다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./optics.js'), require('./frames.js'), require('./render.js'), require('./face-detect.js'));
  else root.Sim = factory(root.Optics, root.Frames, root.Render, root.FaceDetect);
})(typeof self !== 'undefined' ? self : this, function (Optics, Frames, Render, FaceDetect) {
  'use strict';

  var EYE_OFFSET = FaceDetect.EYE_OFFSET;
  var CURVE_VDS = [8, 12, 16];

  function rxKeyFor(imgSide, mirrored) { return ((imgSide === 'L') !== !!mirrored) ? 'R' : 'L'; }

  function rxOf(state, key) {
    var r = state.linked ? state.rx.R : state.rx[key];
    return { S: +r.S || 0, C: +r.C || 0, axis: (+r.C) ? (+r.axis || 180) : 180 };
  }

  function camOf(state) { return state.camDist > 0 ? state.camDist : Infinity; }
  /* 산각 위치(가장자리 두께의 앞에서 몇 분의 몇). 따로 정하지 않으면 1/3 */
  var DEFAULT_BEVEL = 1 / 3;
  function bevelOf(state) { var b = state.opts && state.opts.bevel; return b == null || !isFinite(+b) ? DEFAULT_BEVEL : +b; }

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /* 한 점이 렌즈 너머로 어디에 보이는지(정방향). 렌즈 밖의 점은 그대로 */
  function apparentPoint(p, eye, samples, useDepth) {
    if (!Optics.pointInPolygon(p.x, p.y, eye.outlinePx)) return { x: p.x, y: p.y };
    var c = eye.center, dx = p.x - c.x, dy = p.y - c.y, m = eye.mat.m, k = 1;
    if (useDepth) k = 1 / Render.depthFactor(eye.depthCfg, FaceDetect.depthAt(samples, p.x, p.y, 16));
    return { x: c.x + k * (m[0] * dx + m[1] * dy), y: c.y + k * (m[2] * dx + m[3] * dy) };
  }

  /* opt = { lensKey, layout, patch(상태 일부 덮어쓰기), light(형상·눈매 계산 생략) } */
  function compute(state, geom, opt) {
    opt = opt || {};
    var st = state;
    if (opt.patch) { st = {}; for (var k in state) st[k] = state[k]; for (k in opt.patch) st[k] = opt.patch[k]; }
    var frame = Frames.byId(st.frameId);
    var lens = Optics.lensByKey(opt.lensKey || st.lensKey);
    var lay = opt.layout || Render.frameLayout(geom, frame, { scale: st.frameScale, dy: 3 + (+st.frameDy || 0), dz: (+st.vd || 12) + EYE_OFFSET + 1 });
    var cam = camOf(st), useDepth = !!(st.opts && st.opts.depth);
    var extra = (st.calib && +st.calib[lens.key]) || 0;
    var res = { layout: lay, lens: lens, frame: frame, eyes: {}, byRx: {} };
    var acc = { h: 0, v: 0, mean: 0, area: 0, vd: 0, shift: 0, mass: 0, vol: 0, w0: 0, w1: 0, h0: 0, h1: 0 };
    var etMax = -Infinity, etMin = Infinity, ct = 0;

    ['L', 'R'].forEach(function (key) {
      var lz = lay.lenses[key], rxKey = rxKeyFor(key, st.mirrored), rx = rxOf(st, rxKey), g = geom.eyes[key];
      var mag = Optics.eyeMagnification({ rx: rx, lens: lens, vd: st.vd, camDist: cam, yRef: lay.A / 2, bevel: bevelOf(st), extraShift: extra });
      var mat = Optics.magMatrix(mag.Ma, mag.Mp, rx.axis, geom.roll, st.mirrored);
      var head = Optics.magMatrix(mag.Ma, mag.Mp, rx.axis, 0, st.mirrored);
      var eye = {
        key: key, rxKey: rxKey, rx: rx, mag: mag, mat: mat,
        mH: head.m[0], mV: head.m[3],
        pupil: g.pupil, center: lz.ocPx || g.pupil, outlinePx: lz.outlinePx,       // center: 렌즈 광학 중심이 화면에 놓이는 자리(축소의 중심)
        depthCfg: Render.depthConfig(mag.vd, EYE_OFFSET, rx.S + rx.C / 2)
      };
      if (!opt.light) {
        var lg = Optics.lensGeometry(mag.form, lz.outlineMm, lz.oc, rx.axis, st.mirrored);
        eye.lensGeom = lg;
        eye.et = lz.outlineMm.map(function (p) { return lg.thicknessAt(p[0], p[1]); });
        if (lg.etMax > etMax) etMax = lg.etMax;
        if (lg.etMin < etMin) etMin = lg.etMin;
        ct = lg.ct; acc.mass += lg.mass; acc.vol += lg.volume;
        if (g.inner && g.outer && g.top && g.bottom) {
          var s = g.depth, ai = apparentPoint(g.inner, eye, s, useDepth), ao = apparentPoint(g.outer, eye, s, useDepth);
          var at = apparentPoint(g.top, eye, s, useDepth), ab = apparentPoint(g.bottom, eye, s, useDepth);
          eye.fissure = {
            w0: dist(g.inner, g.outer) * geom.mmPerPx, w1: dist(ai, ao) * geom.mmPerPx,
            h0: dist(g.top, g.bottom) * geom.mmPerPx, h1: dist(at, ab) * geom.mmPerPx
          };
          acc.w0 += eye.fissure.w0 / 2; acc.w1 += eye.fissure.w1 / 2; acc.h0 += eye.fissure.h0 / 2; acc.h1 += eye.fissure.h1 / 2;
          eye.contourAfter = (g.contour || []).map(function (p) { var q = apparentPoint({ x: p[0], y: p[1] }, eye, s, useDepth); return [q.x, q.y]; });
        }
      }
      acc.h += eye.mH / 2; acc.v += eye.mV / 2; acc.mean += mag.Mmean / 2; acc.area += mag.area / 2;
      acc.vd += mag.vd / 2; acc.shift += mag.shift / 2;
      res.eyes[key] = eye; res.byRx[rxKey] = eye;
    });

    res.summary = {
      minifH: 1 - acc.h, minifV: 1 - acc.v, minif: 1 - acc.mean, minifArea: 1 - acc.area,
      vdEff: acc.vd, shift: acc.shift, extraShift: extra,
      etMax: etMax, etMin: etMin, ct: ct, mass: acc.mass, volume: acc.vol,
      fissure: acc.w0 > 0 ? { w0: acc.w0, w1: acc.w1, h0: acc.h0, h1: acc.h1 } : null,
      same: Math.abs(res.byRx.R.mag.Mmean - res.byRx.L.mag.Mmean) < 5e-4,
      astig: Math.abs(res.byRx.R.rx.C) > 0 || Math.abs(res.byRx.L.rx.C) > 0
    };
    return res;
  }

  /* 굴절률 다섯 가지를 같은 테·같은 도수로 비교한다 */
  function lensTable(state, geom, layout) {
    return Optics.LENSES.map(function (lens) {
      var r = compute(state, geom, { lensKey: lens.key, layout: layout });
      return { key: lens.key, lens: lens, minif: r.summary.minif, etMax: r.summary.etMax, etMin: r.summary.etMin, ct: r.summary.ct,
        mass: r.summary.mass, vdEff: r.summary.vdEff, eye: r.eyes.L };
    });
  }

  /* 도수별 축소율 곡선(구면 도수만, 현재 렌즈·관찰 거리) */
  function curve(state, halfWidth, maxD) {
    var lens = Optics.lensByKey(state.lensKey), cam = camOf(state), extra = (state.calib && +state.calib[lens.key]) || 0, rows = [];
    var n = Math.round((maxD || 12) * 4);
    for (var i = 0; i <= n; i++) {
      var S = -i * 0.25, row = { S: S };
      for (var j = 0; j < CURVE_VDS.length; j++) {
        var m = Optics.eyeMagnification({ rx: { S: S, C: 0, axis: 180 }, lens: lens, vd: CURVE_VDS[j], camDist: cam, yRef: halfWidth || 25, bevel: bevelOf(state), extraShift: extra });
        row['v' + CURVE_VDS[j]] = (1 - m.Ma) * 100;
      }
      rows.push(row);
    }
    return rows;
  }

  /* 콘택트렌즈를 꼈을 때의 축소율(얇은 렌즈, 각막 위). 안경 도수를 정점거리 12 mm 기준으로 환산한다. */
  function contactMinif(se) {
    var Fcl = se / (1 - 0.012 * se);
    return 1 - Optics.thinMag(Fcl, EYE_OFFSET);
  }

  /* 실측 축소율(눈동자 기준, 0~1)에 모델이 맞도록 렌즈 위치 보정값(mm)을 찾는다. 못 찾으면 null */
  function solveShift(state, geom, target) {
    function f(x) {
      var calib = {}; for (var k in (state.calib || {})) calib[k] = state.calib[k];
      calib[state.lensKey] = x;
      return compute(state, geom, { patch: { calib: calib }, light: true }).summary.minif - target;
    }
    var lo = -Math.min(9, state.vd - 2), hi = 20, flo = f(lo), fhi = f(hi);
    if (!(flo <= 0 && fhi >= 0)) return null;
    for (var i = 0; i < 40; i++) {
      var mid = (lo + hi) / 2, fm = f(mid);
      if (fm > 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }

  /* 체감 구간(참고용으로 저희가 나눈 값) */
  function verdict(minif) {
    var p = minif * 100;
    if (p < 0.2) return { level: 0, text: '변화 없음' };
    if (p < 2.5) return { level: 1, text: '거의 티가 안 나요' };
    if (p < 5.5) return { level: 2, text: '살짝 작아 보여요' };
    if (p < 8.5) return { level: 3, text: '눈에 띄게 작아 보여요' };
    return { level: 4, text: '많이 작아 보여요' };
  }

  return { compute: compute, lensTable: lensTable, curve: curve, contactMinif: contactMinif, solveShift: solveShift,
    verdict: verdict, rxKeyFor: rxKeyFor, rxOf: rxOf, CURVE_VDS: CURVE_VDS, DEFAULT_BEVEL: DEFAULT_BEVEL, bevelOf: bevelOf };
});
