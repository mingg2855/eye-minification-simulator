/* personal-color.js — 얼굴 사진에서 퍼스널컬러(봄 웜·여름 쿨·가을 웜·겨울 쿨)의 비중을 구한다. 다른 파일이 필요 없다.
 *
 *   await PersonalColor.loadHair({ vision, fileset, model })     머리카락 AI 준비(한 번만)
 *   var r = PersonalColor.analyze(canvas, geom)                  사진 한 장 → { ok, mix, order, unsure, ... }
 *   var all = PersonalColor.blend([r1, r2, r3])                  여러 장 평균
 *
 * canvas 는 보정(피부 보정, 필터)하지 않은 원래 사진이어야 한다. geom 은 FaceDetect.detect()가 주는 값을 그대로 넣으면 된다.
 * 쓰는 법, 성적, 한계는 README.md 에 있다. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PersonalColor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }


  /* ── 머리카락 자리(MediaPipe Hair Segmentation) ─────────────────────── */
  var seg = null, crop = null, SIZE = 512;
  /* vision: MediaPipe tasks-vision 모듈, fileset: FilesetResolver 결과, model: 모델 파일의 Uint8Array 또는 주소 */
  async function loadHair(o) {
    if (seg) return;
    var base = { delegate: 'CPU' }; base[typeof o.model === 'string' ? 'modelAssetPath' : 'modelAssetBuffer'] = o.model;
    seg = await o.vision.ImageSegmenter.createFromOptions(o.fileset, { baseOptions: base, runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true });
  }
  function hairMask(canvas, geom) {
    if (!seg) return null;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    geom.mesh.oval.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
    var side = Math.max(x1 - x0, y1 - y0) * 1.9, wx = (x0 + x1) / 2 - side / 2, wy = y0 + (y1 - y0) * 0.34 - side / 2, k = SIZE / side;       // 얼굴 둘레만 잘라 넣는다
    if (!crop) { crop = document.createElement('canvas'); crop.width = crop.height = SIZE; }
    var x = crop.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#808080'; x.fillRect(0, 0, SIZE, SIZE);
    x.drawImage(canvas, -wx * k, -wy * k, canvas.width * k, canvas.height * k);
    var r = seg.segment(crop), m = r.confidenceMasks, W = m[0].width, H = m[0].height, bg = Float32Array.from(m[0].getAsFloat32Array()), hr = Float32Array.from(m[1].getAsFloat32Array());
    if (r.close) r.close();
    return { at: function (X, Y) { var a = Math.floor((X - wx) / side * W), b = Math.floor((Y - wy) / side * H); return a < 0 || b < 0 || a >= W || b >= H ? 0 : 1 / (1 + Math.exp(bg[b * W + a] - hr[b * W + a])); } };
  }

  /* ── 색 재기: 피부·머리·눈 × (L*, a*, b*, ITA, 채도) × (평균, 표준편차) ── */
  var HAIR_P = 0.9, EDGE = 6, HAIR_TOP = 0.9;
  var LIN = new Float64Array(256); for (var q = 0; q < 256; q++) { var c0 = q / 255; LIN[q] = c0 <= 0.04045 ? c0 / 12.92 : Math.pow((c0 + 0.055) / 1.055, 2.4); }
  function f(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
  function Acc() { this.n = 0; this.s = new Float64Array(5); this.t = new Float64Array(5); }
  Acc.prototype.add = function (d, i, g) {
    var r = LIN[d[i]] * g[0], G = LIN[d[i + 1]] * g[1], b = LIN[d[i + 2]] * g[2];
    var x = f((0.4124564 * r + 0.3575761 * G + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * G + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * G + 0.9503041 * b) / 1.08883);
    var L = 116 * y - 16, A = 500 * (x - y), B = 200 * (y - z), v = [L, A, B, Math.atan2(L - 50, B) * 180 / Math.PI, Math.hypot(A, B)];
    for (var k = 0; k < 5; k++) { this.s[k] += v[k]; this.t[k] += v[k] * v[k]; } this.n++;
  };
  Acc.prototype.out = function () { var o = []; for (var k = 0; k < 5; k++) { var m = this.s[k] / this.n; o.push(m, Math.sqrt(Math.max(0, this.t[k] / this.n - m * m))); } return o; };
  /* gain: 흰 종이로 맞춘 배율(없으면 1). hairMask: Hair.mask의 결과 또는 null → { skin, hair, eye } 각각 [평균, 표준편차] × 5 또는 null */
  function regions(canvas, geom, hairMask, gain) {
    var W = 320, o = geom.mesh.oval, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, g = gain || [1, 1, 1];
    o.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    var fw = x1 - x0, fh = y1 - y0, sx = x0 - fw * 0.45, sy = y0 - fh * 0.5, side = Math.max(fw * 1.9, fh * 1.9), k = W / side;
    function cv() { var c = document.createElement('canvas'); c.width = c.height = W; return c; }
    var a = cv(), ax = a.getContext('2d', { willReadFrequently: true }); ax.imageSmoothingQuality = 'high'; ax.setTransform(k, 0, 0, k, -sx * k, -sy * k); ax.drawImage(canvas, 0, 0);
    var px = ax.getImageData(0, 0, W, W).data, m = cv(), mx = m.getContext('2d', { willReadFrequently: true });
    function poly(p, col, grow) { mx.fillStyle = mx.strokeStyle = col; mx.lineWidth = grow || 0.01; mx.beginPath(); p.forEach(function (q, i) { mx[i ? 'lineTo' : 'moveTo']((q[0] - sx) * k, (q[1] - sy) * k); }); mx.closePath(); mx.fill(); if (grow) mx.stroke(); }
    function hull(p) { p = p.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }); function half(q) { var h = []; q.forEach(function (c) { while (h.length > 1) { var a = h[h.length - 2], b = h[h.length - 1]; if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) break; h.pop(); } h.push(c); }); h.pop(); return h; } return half(p).concat(half(p.slice().reverse())); }
    mx.fillStyle = '#000'; mx.fillRect(0, 0, W, W);
    poly(o, '#f00'); poly(hull(geom.mesh.browA), '#000', 3); poly(hull(geom.mesh.browB), '#000', 3); poly(geom.mesh.lips, '#000', 3);
    ['L', 'R'].forEach(function (e) { poly(geom.eyes[e].contour, '#000', 4); }); ['L', 'R'].forEach(function (e) { poly(geom.eyes[e].contour, '#00f'); });
    var mk = mx.getImageData(0, 0, W, W).data, S = new Acc(), H = new Acc(), E = new Acc(), hp = [];
    /* 머리카락 가장자리는 배경이 비친다: 둘레 4칸이 모두 확실한 머리카락일 때만 센다 */
    function at(u, v) { return hairMask.at(sx + (u + 0.5) / k, sy + (v + 0.5) / k); }
    function inner(u, v) { return at(u - EDGE, v) >= HAIR_P && at(u + EDGE, v) >= HAIR_P && at(u, v - EDGE) >= HAIR_P && at(u, v + EDGE) >= HAIR_P; }
    for (var v = 0; v < W; v++) for (var u = 0; u < W; u++) {
      var i = (v * W + u) * 4; if (px[i + 3] < 250) continue;
      var h = hairMask ? hairMask.at(sx + (u + 0.5) / k, sy + (v + 0.5) / k) : 0;
      if (mk[i + 2] > 200) E.add(px, i, g); else if (mk[i] > 200 && h < 0.5) S.add(px, i, g); else if (h >= HAIR_P && mk[i + 2] < 50 && inner(u, v)) hp.push([0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2], i]);
    }
    hp.sort(function (a, b) { return a[0] - b[0]; }); hp.slice(0, Math.ceil(hp.length * HAIR_TOP)).forEach(function (h) { H.add(px, h[1], g); });
    return { skin: S.n > 400 ? S.out() : null, hair: H.n > 150 ? H.out() : null, eye: E.n > 20 ? E.out() : null };
  }

  /* ── 흰 종이(선택) ───────────────────────────────────────────────────── */
  function median(a) { if (!a.length) return NaN; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  /* 네모 범위에서 test(x, y)가 참인 화소를 [r, g, b, 밝기]로 모은다(많으면 건너뛰며 1,600개쯤) */
  function collect(ctx, W, H, x0, y0, x1, y1, test) {
    x0 = clamp(Math.floor(x0), 0, W - 1); y0 = clamp(Math.floor(y0), 0, H - 1);
    x1 = clamp(Math.ceil(x1), x0 + 1, W); y1 = clamp(Math.ceil(y1), y0 + 1, H);
    var w = x1 - x0, h = y1 - y0, d = ctx.getImageData(x0, y0, w, h).data;
    var step = Math.max(1, Math.round(Math.sqrt(w * h / 1600))), out = [];
    for (var y = 0; y < h; y += step) for (var x = 0; x < w; x += step) {
      if (!test(x0 + x + 0.5, y0 + y + 0.5)) continue;
      var i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
      out.push([r, g, b, 0.2126 * r + 0.7152 * g + 0.0722 * b]);
    }
    return out;
  }
  /* 사진에서 흰 종이를 가리킨 자리의 색. 너무 밝아 날아갔거나, 어둡거나, 무늬가 있으면 까닭을 준다 */
  function sampleWhite(canvas, x, y, r) {
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var px = collect(ctx, canvas.width, canvas.height, x - r, y - r, x + r, y + r, function (u, v) { return (u - x) * (u - x) + (v - y) * (v - y) <= r * r; });
    if (px.length < 20) return { ok: false, why: 'small' };
    var rgb = [0, 1, 2].map(function (c) { return median(px.map(function (p) { return p[c]; })); });
    var lum = px.map(function (p) { return p[3]; }).sort(function (a, b) { return a - b; }), m = lum[lum.length >> 1];
    if (Math.max.apply(null, rgb) >= 251) return { ok: false, why: 'bright', rgb: rgb };
    if (m < 70) return { ok: false, why: 'dark', rgb: rgb };
    if (lum[Math.floor(lum.length * 0.9)] - lum[Math.floor(lum.length * 0.1)] > 26) return { ok: false, why: 'texture', rgb: rgb };
    var lab = toLab(rgb);
    if (Math.hypot(lab[1], lab[2]) > 48) return { ok: false, why: 'color', rgb: rgb };
    return { ok: true, rgb: rgb };
  }

  function toLab(c) { var a = new Acc(); a.add(c.map(Math.round), 0, [1, 1, 1]); return a.s; }
  /* 종이의 색에서 채널 배율을 구한다. 밝기는 그대로 두고 색만 맞춘다(판정식이 배운 사진과 같게) */
  function gainOf(white) { var g = white.map(function (v) { return 1 / Math.max(LIN[Math.round(v)], 1e-3); }), y = 0.2126 * g[0] + 0.7152 * g[1] + 0.0722 * g[2]; return g.map(function (v) { return v / y; }); }

  function rankOf(mix) { return Object.keys(mix).sort(function (p, q) { return mix[q] - mix[p]; }); }

  /* ── 색 값 26개로 판정 ──────────────────────────────────────────────
   * regions()가 잰 피부·머리·눈의 평균과 흩어짐을 다항 로지스틱 회귀에 넣는다. 학습: armocromia-classical-ml 의 features_30_per_region.csv 가운데 학습용 4,008줄.
   * 검은 머리는 머리색을 뺀 식(noHair)을 쓴다. 넣으면 검은 머리의 80%가 겨울 쿨로 나왔다. 머리 값은 재는 방법이 표와 조금 달라 눈금을 맞춘다(hairMap).
   * 검은 머리의 기준(밝기 28, 선명함 8)은 밝게 찍힌 검은 머리도 알아보게 넉넉히 잡았다.
   * temp: 확률이 실제보다 높게 나오는 것을 눌러 준다. */
  var M30 = {"order":["spring","autumn","summer","winter"],"names":["L_mean_skin","L_std_skin","a_mean_skin","a_std_skin","b_mean_skin","b_std_skin","ITA_mean_skin","ITA_std_skin","Chroma_mean_skin","Chroma_std_skin","L_mean_hair","L_std_hair","a_mean_hair","a_std_hair","b_mean_hair","b_std_hair","Chroma_mean_hair","Chroma_std_hair","L_mean_eye","L_std_eye","a_mean_eye","a_std_eye","b_mean_eye","b_std_eye","Chroma_mean_eye","Chroma_std_eye"],"lo":[32.94,6.55,1.5,1.65,-1.98,1.91,-45.84,12.17,6.7,2.11,11.91,6.68,-4.85,1.35,-18.51,2.09,2.09,2.15,15.16,5.77,-4.64,1.6,-20.66,1.53,2.41,1.77],"hi":[84.16,22.91,32.94,12.65,46.27,13.22,72.27,74.01,53.98,14.7,77.83,27.06,29.98,12.5,38.77,15.69,47.42,16.18,63.48,30.5,24.88,11.71,25.9,13.94,34.21,15.46],"med":[64.04,12.43,15.53,3.87,19.45,4.38,29.52,28.17,25.37,5.2,28.39,14.8,7.23,4.45,11.5,6.16,14.75,6.82,37.17,19.12,7.03,5.23,6.82,5.33,11.32,6.05],"hairMap":[[0.8065,12.035],[0.6209,8.124],[0.9691,1.1675],[0.7369,1.7073],[0.924,2.1376],[0.685,2.4643],[0.8868,3.2982],[0.6566,2.8718]],"all":{"w":[[-0.0114,0.02516,-0.00879,0.13109,-0.02506,0.1127,0.00781,0.00273,0.04079,-0.22496,0.00799,-0.0347,0.02656,-0.05728,0.06267,0.04452,0.03054,-0.0034,0.03929,-0.10663,-0.06258,0.26451,-0.02652,-0.13687,-0.00669,-0.06277],[-0.00784,-0.02575,0.02248,-0.07558,0.03756,-0.01825,-0.00234,0.01241,-0.02091,0.13536,-0.02172,-0.01074,0.07121,-0.06286,0.02592,0.15003,-0.04718,-0.0668,-0.03478,0.08148,0.07372,-0.22678,0.05288,0.09725,-0.03206,0.03442],[-0.0101,-0.00027,0.02241,0.00061,-0.02705,-0.05995,0.00352,-0.00315,-0.00836,-0.07046,0.03801,0.0327,-0.08759,0.00595,0.02545,-0.05901,0.02749,0.04731,0.03682,-0.06596,-0.00768,0.13673,-0.05081,-0.00596,0.01997,-0.06865],[0.02935,0.00086,-0.0361,-0.05612,0.01454,-0.03449,-0.009,-0.01198,-0.01153,0.16006,-0.02429,0.01274,-0.01018,0.11419,-0.11404,-0.13554,-0.01084,0.02289,-0.04133,0.09111,-0.00346,-0.17446,0.02446,0.04559,0.01878,0.097]],"k":[-0.2921,0.0207,-0.3063,0.5777]},"noHair":{"w":[[0.00752,0.02631,-0.00803,0.09428,-0.01346,0.07372,0.00971,-0.01124,0.06024,-0.16398,0.03203,-0.11366,-0.05907,0.24011,-0.01167,-0.12382,-0.00789,-0.03308],[-0.01443,-0.00217,0.02894,-0.10308,0.0385,-0.02769,-0.00421,0.01465,-0.02111,0.12883,-0.02913,0.08167,0.09437,-0.22117,0.05487,0.13989,-0.0418,0.00099],[0.01028,-0.02875,0.00443,0.05676,-0.00969,-0.00563,0.00274,-0.00842,-0.02806,-0.08049,0.03214,-0.08174,-0.04263,0.11693,-0.03417,-0.04289,0.02808,-0.03358],[-0.00337,0.0046,-0.02535,-0.04796,-0.01535,-0.04041,-0.00824,0.00501,-0.01107,0.11564,-0.03503,0.11373,0.00732,-0.13588,-0.00903,0.02682,0.02161,0.06567]],"k":[-0.5789,-0.8394,1.2982,0.1201]},"temp":0.8};
  function vec(r) {                                  // 못 잰 구역은 가운데값
    var v = [], hm = 0;
    M30.names.forEach(function (n, i) {
      var q = n.split('_'), g = r[q[2]], x = g ? g[['L', 'a', 'b', 'ITA', 'Chroma'].indexOf(q[0]) * 2 + (q[1] === 'std' ? 1 : 0)] : NaN;
      if (q[2] === 'hair') { var t = M30.hairMap[hm++]; x = x * t[0] + t[1]; }
      v.push(x === x ? clamp(x, M30.lo[i], M30.hi[i]) : M30.med[i]);
    });
    return v;
  }
  function soft(m, v) {
    var z = m.w.map(function (w, c) { var t = m.k[c]; for (var i = 0; i < w.length; i++) t += w[i] * v[i]; return t; }), hi = Math.max.apply(null, z), e = z.map(function (t) { return Math.exp(t - hi); }), s = e.reduce(function (a, b) { return a + b; });
    return e.map(function (t) { return t / s; });
  }
  function judgeRegions(r) {
    var v = vec(r), at = function (n) { return v[M30.names.indexOf(n)]; };
    var dark = r.hair ? 1 - clamp(Math.max((at('L_mean_hair') - 28) / 8, (at('Chroma_mean_hair') - 8) / 6), 0, 1) : 1;
    var A = soft(M30.all, v), B = soft(M30.noHair, v.filter(function (_, i) { return !/_hair$/.test(M30.names[i]); })), s = 0, mix = {};
    M30.order.forEach(function (k, i) { mix[k] = Math.pow(dark * B[i] + (1 - dark) * A[i], M30.temp); s += mix[k]; });
    Object.keys(mix).forEach(function (k) { mix[k] /= s; });
    return { mix: mix, order: rankOf(mix), warm: mix.spring + mix.autumn, light: mix.spring + mix.summer, dyed: 1 - dark, sure: true };
  }

  /* 여러 장이면 장마다 구한 비중을 평균한다(같은 사람 사진을 평균하면 1순위 맞힘이 58%에서 66%로 올랐다. 색 수치 자료의 643명) */
  function blend(list) {
    var out = { spring: 0, summer: 0, autumn: 0, winter: 0 }, w = list.map(function (j) { return j.warm; });
    list.forEach(function (j) { Object.keys(out).forEach(function (k) { out[k] += j.mix[k] / list.length; }); });
    return { mix: out, order: rankOf(out), spread: Math.max.apply(null, w) - Math.min.apply(null, w), n: list.length };
  }
  /* 1순위가 이보다 낮으면 계절을 말하지 않는다. 실제 사진 910장에서 이 아래는 둘 안에 정답이 든 비율이 눈에 띄게 낮았다 */
  var UNSURE = 0.35;
  function unsure(mix) { return mix[rankOf(mix)[0]] < UNSURE; }

  /* ── 색 천 비교 ──────────────────────────────────────────────────────
   * 한 번에 한 가지만 바꾼다. temp: 색상만 웜 ↔ 쿨(밝기 L*와 선명함 C*는 같다). depth: 같은 계열에서 밝은 색 ↔ 깊은 색.
   * clarity: 색상과 밝기는 같고 맑은 색 ↔ 차분한 색. 세부 유형(라이트·브라이트·뮤트·딥)을 정하는 데만 쓰고 계절은 바꾸지 않는다.
   * 비슷한 색상끼리, 밝기와 선명함을 맞춰 다섯 번 견주는 방식은 일본퍼스널컬러협회 2026년 발표를 참고했다. 색상각 값은 직접 정했다. */
  var HUES = [[48, 8], [80, 104], [122, 172], [212, 272], [345, 305]];      // 붉은색, 노란색, 초록, 파랑, 자주: [웜, 쿨] 색상각
  var LEVEL = { light: { L: 76, C: 34 }, deep: { L: 42, C: 34 } }, VIVID = { spring: 40, summer: 24, autumn: 32, winter: 44 };
  var PLACE = { spring: ['warm', 'light'], summer: ['cool', 'light'], autumn: ['warm', 'deep'], winter: ['cool', 'deep'] };
  var MUTED = 12;
  function lch(L, C, h) {
    var lin, a = h * Math.PI / 180;
    function f(t) { var c = t * t * t; return c > 0.008856 ? c : (t - 16 / 116) / 7.787; }
    function calc() { var y = (L + 16) / 116, X = f(y + C * Math.cos(a) / 500) * 0.95047, Y = f(y), Z = f(y - C * Math.sin(a) / 200) * 1.08883;
      return [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z, 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z]; }
    for (lin = calc(); C > 0 && lin.some(function (v) { return v < 0 || v > 1; }); lin = calc()) C -= 1;
    return { C: C, rgb: lin.map(function (v) { v = clamp(v, 0, 1); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); }) };
  }
  function hex(c) { return '#' + c.rgb.map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join('').toUpperCase(); }
  /* axis 'temp': other = 'light' | 'deep' → [웜, 쿨]. axis 'depth': other = 'warm' | 'cool' → [밝은 색, 깊은 색] */
  function pairOf(axis, other, i) {
    var h = HUES[i];
    if (axis === 'temp') { var v = LEVEL[other], C = Math.min(lch(v.L, v.C, h[0]).C, lch(v.L, v.C, h[1]).C); return [hex(lch(v.L, C, h[0])), hex(lch(v.L, C, h[1]))]; }
    if (axis === 'clarity') { var P = PLACE[other], hh = h[P[0] === 'warm' ? 0 : 1], l = P[1] === 'light' ? 72 : 46; return [hex(lch(l, 56, hh)), hex(lch(l, MUTED, hh))]; }
    var w = other === 'warm', H = h[w ? 0 : 1];
    return [hex(lch(LEVEL.light.L, VIVID[w ? 'spring' : 'summer'], H)), hex(lch(LEVEL.deep.L, VIVID[w ? 'autumn' : 'winter'], H))];
  }
  function palette(season) { var p = PLACE[season]; return HUES.map(function (_, i) { return pairOf('depth', p[0], i)[p[1] === 'light' ? 0 : 1]; }); }
  /* 무엇을 견줄지: 후보 둘이 갈리는 축만. 알기 어려우면 두 축 모두 */
  function plan(mix) {
    var o = rankOf(mix), a = PLACE[o[0]], b = PLACE[o[1]];
    return ['temp', 'depth'].filter(function (_, i) { return unsure(mix) || a[i] !== b[i]; }).concat('clarity');
  }
  /* 우리나라에서 흔히 쓰는 여덟 유형. 표가 두 표 넘게 기울 때만 말한다 */
  var SUB = { spring: ['브라이트', '라이트'], summer: ['라이트', '뮤트'], autumn: ['딥', '뮤트'], winter: ['브라이트', '딥'] };
  function subOf(season, votes) { var v = votes && votes.clarity || 0; return Math.abs(v) < 2 ? null : SUB[season][v > 0 ? 0 : 1]; }
  var ROUNDS = 4, VOTE = 0.7;                       // 한 표의 무게(로그 승산). 네 번 모두 고르면 약 15배. 근거 자료 없이 정한 값
  /* votes: { temp: 웜 표 - 쿨 표, depth: 밝은 표 - 깊은 표 } */
  function conclude(mix, votes) {
    var out = {}, s = 0, v = votes || {};
    Object.keys(mix).forEach(function (k) { var p = PLACE[k]; out[k] = mix[k] * Math.exp(VOTE / 2 * ((v.temp || 0) * (p[0] === 'warm' ? 1 : -1) + (v.depth || 0) * (p[1] === 'light' ? 1 : -1))); s += out[k]; });
    Object.keys(out).forEach(function (k) { out[k] /= s; });
    return { mix: out, order: rankOf(out) };
  }

  /* ── 한 장 판정 ──────────────────────────────────────────────────────── */
  /* opt.white: 흰 종이 색 [r, g, b](sampleWhite 결과의 rgb). 못 재면 { ok: false, why: 'face' | 'small' | 'gray' } */
  function analyze(canvas, geom, opt) {
    if (!geom || !geom.mesh) return { ok: false, why: 'face' };
    var r = regions(canvas, geom, hairMask(canvas, geom), opt && opt.white ? gainOf(opt.white) : null);
    if (!r.skin) return { ok: false, why: 'small' };
    if (r.skin[8] < 4) return { ok: false, why: 'gray' };
    var j = judgeRegions(r); j.ok = true; j.regions = r; j.unsure = unsure(j.mix); return j;
  }

  /* ── 안경테 색 궁합 ───────────────────────────────────────────────────
   * 계절별 점수표(일반적인 안내를 옮긴 것, 근거 자료 없음)를 계절 비중으로 섞는다. 경계에 있는 얼굴의 순서가 갑자기 뒤집히지 않는다 */
  var AFFINITY = {
    spring: { ctaupe: 0.65, mbrown: 0.75, gold: 1, cbrown: 0.9, cpink: 0.9, rose: 0.85, brown: 0.75, tortoise: 0.7, clear: 0.7, navy: 0.4, black: 0.4, cgray: 0.4, mblack: 0.35, silver: 0.35, gray: 0.35, gunmetal: 0.3 },
    summer: { ctaupe: 0.75, mbrown: 0.35, silver: 1, cgray: 1, clear: 0.85, cpink: 0.85, rose: 0.8, gray: 0.8, navy: 0.75, gunmetal: 0.6, mblack: 0.5, black: 0.5, cbrown: 0.4, brown: 0.35, gold: 0.3, tortoise: 0.3 },
    autumn: { ctaupe: 0.75, mbrown: 0.95, tortoise: 1, brown: 1, cbrown: 0.9, gold: 0.9, rose: 0.55, cpink: 0.5, gunmetal: 0.5, black: 0.5, mblack: 0.5, clear: 0.45, navy: 0.45, gray: 0.35, cgray: 0.35, silver: 0.3 },
    winter: { ctaupe: 0.5, mbrown: 0.3, black: 1, mblack: 1, silver: 0.9, gunmetal: 0.85, navy: 0.85, clear: 0.8, cgray: 0.7, gray: 0.65, rose: 0.35, gold: 0.35, cpink: 0.3, tortoise: 0.3, brown: 0.3, cbrown: 0.3 }
  };
  function frameScore(mix, color) { return Object.keys(AFFINITY).reduce(function (t, k) { var v = AFFINITY[k][color]; return t + mix[k] * (v == null ? 0.4 : v); }, 0); }

  return { loadHair: loadHair, analyze: analyze, blend: blend, unsure: unsure, sampleWhite: sampleWhite, frameScore: frameScore,
           plan: plan, pairOf: pairOf, conclude: conclude, subOf: subOf, palette: palette, ROUNDS: ROUNDS,
           judge: judgeRegions, regions: regions, MODEL: M30 };
});
