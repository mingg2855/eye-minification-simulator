/* tone.js — 얼굴 색을 재서 퍼스널컬러(봄 웜·여름 쿨·가을 웜·겨울 쿨)를 어림하고, 어울리는 안경테를 고른다
 *
 * 재는 것: 양쪽 볼과 이마의 피부색, 눈썹 색, 눈동자(홍채) 색, 흰자 색. 자리는 얼굴 인식이 준 점(geom.mesh, geom.eyes)으로 잡는다.
 * 조명 보정: 흰자가 흰색에 가깝다고 보고 색 치우침을 절반만 되돌린다(흰자도 완전한 흰색은 아니라서 전부 되돌리지 않는다).
 * 판정: 피부색의 색상각(노란 기 ↔ 붉은 기)으로 웜·쿨을, 피부 밝기와 눈썹·눈동자와의 대비로 밝은 쪽·깊은 쪽을 나눈다.
 *       기준값은 일반적인 피부색 범위에서 잡은 규칙이고, 전문가 진단 자료로 학습한 값이 아니다. 조명에 따라 결과가 달라질 수 있다.
 * 추천: 계절별 테 색 궁합 표 + 얼굴 폭과 테 전체 폭의 차이 + (도수가 있으면) 렌즈 가장자리 두께.
 *       성별·희망 가격 같은 입력은 받지 않는다.
 *
 * 12/28부터 계절 판정은 personal-color.js(피부·머리·눈의 색으로 배운 판정식)가 맡는다. 이 파일의 measure·classify는
 * 그 모듈이 없거나 돌지 않을 때만 쓰는 예전 규칙이고, rank(순서 매기기)와 색 바꾸기 함수는 그대로 같이 쓴다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tone = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ── 색 공간 ───────────────────────────────────────────────────────── */
  function toLin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function fromLin(v) { v = clamp(v, 0, 1); return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); }
  function fLab(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
  function linToLab(r, g, b) {
    var x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    var y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
    var z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
    var fx = fLab(x), fy = fLab(y), fz = fLab(z);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function rgbToLab(r, g, b) { return linToLab(toLin(r), toLin(g), toLin(b)); }
  /* Lab(D65) → 화면 색 글자. 잰 색을 점으로 보여 줄 때 쓴다 */
  function labHex(L, a, b) {
    function inv(t) { var c = t * t * t; return c > 0.008856 ? c : (t - 16 / 116) / 7.787; }
    var fy = (L + 16) / 116, X = inv(fy + a / 500) * 0.95047, Y = inv(fy), Z = inv(fy - b / 200) * 1.08883;
    return hex([fromLin(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z), fromLin(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z), fromLin(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z)]);
  }
  function hex(rgb) { return '#' + rgb.map(function (v) { var t = Math.round(clamp(v, 0, 255)).toString(16); return t.length < 2 ? '0' + t : t; }).join(''); }

  function median(a) { if (!a.length) return NaN; var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  /* ── 화소 모으기 ───────────────────────────────────────────────────── */
  function inPoly(x, y, pts) {
    var c = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var a = pts[i], b = pts[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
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
  /* 밝기 순으로 줄 세워 lo~hi 구간(0~1)만 남기고 채널별 가운데값 */
  function midColor(px, lo, hi) {
    if (px.length < 12) return null;
    var s = px.slice().sort(function (a, b) { return a[3] - b[3]; });
    var a = Math.floor(s.length * lo), b = Math.max(a + 1, Math.ceil(s.length * hi)), part = s.slice(a, b);
    return [0, 1, 2].map(function (c) { return median(part.map(function (p) { return p[c]; })); });
  }
  function dE(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }

  /* 사진(또는 영상의 한 장면)에서 색을 잰다. 못 재면 null */
  function measure(canvas, geom) {
    var m = geom && geom.mesh;
    if (!m || !canvas || !canvas.width) return null;
    var W = canvas.width, H = canvas.height, ctx = canvas.getContext('2d', { willReadFrequently: true });
    var fw = Math.hypot(geom.faceR.x - geom.faceL.x, geom.faceR.y - geom.faceL.y);
    if (!(fw > 20)) return null;
    function disc(c, r) { return collect(ctx, W, H, c.x - r, c.y - r, c.x + r, c.y + r, function (x, y) { return (x - c.x) * (x - c.x) + (y - c.y) * (y - c.y) <= r * r; }); }
    function poly(pts) {
      var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      pts.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
      return collect(ctx, W, H, x0, y0, x1, y1, function (x, y) { return inPoly(x, y, pts); });
    }
    var cheekA = disc(m.cheekA, fw * 0.085), cheekB = disc(m.cheekB, fw * 0.085), fore = disc(m.forehead, fw * 0.07);
    var cA = midColor(cheekA, 0.25, 0.88), cB = midColor(cheekB, 0.25, 0.88), cF = midColor(fore, 0.25, 0.88);
    if (!cA && !cB) return null;
    var skinPx = (cA ? cheekA : []).concat(cB ? cheekB : []);
    var cheek = midColor(skinPx, 0.25, 0.88);
    /* 이마는 앞머리에 가려질 수 있다. 볼과 색이 비슷할 때만 넣는다 */
    if (cF && dE(rgbToLab(cF[0], cF[1], cF[2]), rgbToLab(cheek[0], cheek[1], cheek[2])) < 12) skinPx = skinPx.concat(fore);
    var skin = midColor(skinPx, 0.25, 0.88);

    var browPx = poly(m.browA).concat(poly(m.browB)), brow = midColor(browPx, 0, 0.4);
    var irisPx = [], whitePx = [];
    ['L', 'R'].forEach(function (key) {
      var e = geom.eyes[key], c = e.iris || e.pupil, r = e.irisR;
      irisPx = irisPx.concat(collect(ctx, W, H, c.x - r, c.y - r * 0.35, c.x + r, c.y + r, function (x, y) {
        var d = Math.hypot(x - c.x, y - c.y); return d > r * 0.45 && d < r * 0.88;
      }));
      if (e.contour && e.contour.length > 5) whitePx = whitePx.concat(poly(e.contour).length ? collect(ctx, W, H, c.x - r * 3.2, c.y - r * 1.6, c.x + r * 3.2, c.y + r * 1.6, function (x, y) {
        return Math.hypot(x - c.x, y - c.y) > r * 1.2 && inPoly(x, y, e.contour);
      }) : []);
    });
    var iris = midColor(irisPx, 0.05, 0.6), white = midColor(whitePx, 0.65, 1);
    return features(skin, brow, iris, white);
  }

  /* 잰 색(각각 [r, g, b] 또는 null)을 조명 보정하고 Lab으로 바꾼다 */
  function features(skin, brow, iris, white) {
    if (!skin) return null;
    var gain = [1, 1, 1], wb = false;
    if (white) {
      var wl = white.map(toLin), y = 0.2126 * wl[0] + 0.7152 * wl[1] + 0.0722 * wl[2];
      var wLab = linToLab(wl[0], wl[1], wl[2]), wC = Math.hypot(wLab[1], wLab[2]);
      if (wLab[0] > 50 && wC < 26 && wl[0] > 0 && wl[1] > 0 && wl[2] > 0) {
        gain = wl.map(function (v) { return 1 + (clamp(y / v, 0.86, 1.16) - 1) * 0.5; });
        wb = true;
      }
    }
    function part(rgb) {
      if (!rgb) return null;
      var lin = rgb.map(function (v, i) { return toLin(v) * gain[i]; });
      var out = lin.map(fromLin), lab = linToLab(clamp(lin[0], 0, 1), clamp(lin[1], 0, 1), clamp(lin[2], 0, 1));
      return { rgb: out, hex: hex(out), lab: lab };
    }
    return { skin: part(skin), brow: part(brow), iris: part(iris), wb: wb };
  }
  /* 여러 장면에서 잰 값을 합친다(카메라: 가운데값) */
  function merge(list) {
    list = list.filter(Boolean);
    if (!list.length) return null;
    function mid(key) {
      var xs = list.map(function (f) { return f[key]; }).filter(Boolean);
      if (!xs.length) return null;
      var rgb = [0, 1, 2].map(function (c) { return median(xs.map(function (p) { return p.rgb[c]; })); });
      return { rgb: rgb, hex: hex(rgb), lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
    }
    return { skin: mid('skin'), brow: mid('brow'), iris: mid('iris'), wb: list.some(function (f) { return f.wb; }) };
  }

  /* ── 판정 ──────────────────────────────────────────────────────────── */
  var SEASONS = {
    spring: { key: 'spring', name: '봄 웜', line: '밝고 따뜻한 톤', palette: ['gold', 'cbrown', 'cpink', 'rose'] },
    summer: { key: 'summer', name: '여름 쿨', line: '밝고 차분한 톤', palette: ['silver', 'cgray', 'clear', 'rose'] },
    autumn: { key: 'autumn', name: '가을 웜', line: '깊고 따뜻한 톤', palette: ['tortoise', 'brown', 'gold', 'cbrown'] },
    winter: { key: 'winter', name: '겨울 쿨', line: '선명하고 차가운 톤', palette: ['black', 'silver', 'gunmetal', 'navy'] }
  };
  var HUE_MID = 56, HUE_SPAN = 12;        // 피부 색상각(도): 이보다 크면 노란 기(웜), 작으면 붉은 기(쿨)
  var L_MID = 65;                         // 피부 밝기 기준
  function classify(f) {
    if (!f || !f.skin) return null;
    var L = f.skin.lab[0], a = f.skin.lab[1], b = f.skin.lab[2];
    var hue = Math.atan2(b, a) * 180 / Math.PI, chroma = Math.hypot(a, b);
    var warm = clamp((hue - HUE_MID) / HUE_SPAN, -1, 1);
    var darkest = Math.min(f.brow ? f.brow.lab[0] : 30, f.iris ? f.iris.lab[0] : 30);
    var contrast = L - darkest;
    /* 밝은 쪽(+) ↔ 깊은 쪽(−): 피부가 밝을수록 +, 웜에서는 눈썹·눈동자가 옅을수록 +, 쿨에서는 대비가 셀수록 − */
    var light = warm >= 0
      ? clamp((L - L_MID) / 9 + (darkest - 24) / 30, -1, 1)
      : clamp((L - L_MID) / 9 - (contrast - 44) / 16, -1, 1);
    var key = warm >= 0 ? (light >= 0 ? 'spring' : 'autumn') : (light >= 0 ? 'summer' : 'winter');
    var s = SEASONS[key];
    /* 경계에 가까우면 옆 계절도 함께 알려 준다 */
    var near = null;
    if (Math.abs(warm) < 0.25 || Math.abs(light) < 0.25) {
      var w2 = Math.abs(warm) <= Math.abs(light) ? -warm || -0.01 : warm, l2 = Math.abs(warm) <= Math.abs(light) ? light : -light || -0.01;
      near = SEASONS[w2 >= 0 ? (l2 >= 0 ? 'spring' : 'autumn') : (l2 >= 0 ? 'summer' : 'winter')];
    }
    return { key: key, name: s.name, line: s.line, palette: s.palette, near: near && near.key !== key ? near : null,
             warm: warm, light: light, hue: hue, chroma: chroma, L: L, contrast: contrast,
             conf: clamp(Math.min(Math.abs(warm), Math.abs(light)) * 1.6 + 0.2, 0, 1), features: f };
  }

  /* ── 추천 ──────────────────────────────────────────────────────────── */
  /* 계절별 테 색 궁합(0~1). 웜은 골드·브라운·호피, 쿨은 실버·블랙·그레이가 잘 맞는다는 일반적인 안내를 표로 옮긴 것 */
  var AFFINITY = {
    spring: { gold: 1, cbrown: 0.9, cpink: 0.9, rose: 0.85, brown: 0.75, tortoise: 0.7, clear: 0.7, navy: 0.4, black: 0.4, cgray: 0.4, mblack: 0.35, silver: 0.35, gray: 0.35, gunmetal: 0.3 },
    summer: { silver: 1, cgray: 1, clear: 0.85, cpink: 0.85, rose: 0.8, gray: 0.8, navy: 0.75, gunmetal: 0.6, mblack: 0.5, black: 0.5, cbrown: 0.4, brown: 0.35, gold: 0.3, tortoise: 0.3 },
    autumn: { tortoise: 1, brown: 1, cbrown: 0.9, gold: 0.9, rose: 0.55, cpink: 0.5, gunmetal: 0.5, black: 0.5, mblack: 0.5, clear: 0.45, navy: 0.45, gray: 0.35, cgray: 0.35, silver: 0.3 },
    winter: { black: 1, mblack: 1, silver: 0.9, gunmetal: 0.85, navy: 0.85, clear: 0.8, cgray: 0.7, gray: 0.65, rose: 0.35, gold: 0.35, cpink: 0.3, tortoise: 0.3, brown: 0.3, cbrown: 0.3 }
  };
  function affinity(season, color) { var t = AFFINITY[season]; return t && t[color] != null ? t[color] : 0.4; }
  /* 얼굴 폭(관자놀이 사이)과 테 전체 폭. 같거나 테가 1 mm쯤 좁을 때 가장 좋고, 7 mm 벗어나면 0.37 */
  function sizeScore(total, faceW) { var d = (total - (faceW - 1)) / 7; return Math.exp(-d * d); }

  /* items: [{ id, color, total, et(가장자리 최대 두께 mm, 없으면 null) }], ctx: { season, faceW, se(등가구면 도수), colorScore }
   * colorScore(color) → 0~1 을 주면 계절 하나의 표 대신 그 값을 색 점수로 쓴다(계절의 비중으로 섞은 점수: PersonalColor.frameScore).
   * → 점수 순 목록 [{ id, score, color, size, thin, fit: 'good'|'wide'|'narrow' }] */
  function rank(items, ctx) {
    var useEt = Math.abs(ctx.se || 0) >= 0.75 && items.some(function (it) { return it.et > 0; });
    var ets = items.map(function (it) { return it.et; }).filter(function (v) { return v > 0; });
    var etLo = Math.min.apply(null, ets), etHi = Math.max.apply(null, ets);
    var out = items.map(function (it) {
      var c = ctx.colorScore ? ctx.colorScore(it.color) : affinity(ctx.season, it.color), s = ctx.faceW > 0 ? sizeScore(it.total, ctx.faceW) : 0.6;
      var t = useEt && it.et > 0 ? (etHi > etLo ? 1 - (it.et - etLo) / (etHi - etLo) : 1) : 0.5;
      var score = useEt ? 0.45 * c + 0.33 * s + 0.22 * t : 0.56 * c + 0.44 * s;
      var d = ctx.faceW > 0 ? it.total - ctx.faceW : 0;
      return { id: it.id, score: score, color: c, size: s, thin: useEt ? t : null, et: it.et, fit: d > 4 ? 'wide' : (d < -6 ? 'narrow' : 'good') };
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out;
  }

  return { rgbToLab: rgbToLab, hex: hex, labHex: labHex, measure: measure, features: features, merge: merge, classify: classify,
           SEASONS: SEASONS, AFFINITY: AFFINITY, affinity: affinity, sizeScore: sizeScore, rank: rank, HUE_MID: HUE_MID, L_MID: L_MID };
});
