/* 사진에서 눈동자(홍채) 테두리를 찾아 반지름을 잰다.
 *
 * 얼굴 인식 엔진이 주는 홍채 점은 대략적인 위치·크기라서, 안경을 써서 몇 % 줄어든 것을 재기엔 거칠다
 * (합성 사진 시험에서 −8 D의 10.3% 축소를 6% 남짓으로 쟀다). 그래서 그 점을 출발점으로 삼아
 * 사진 화소에서 홍채(어두움)와 흰자(밝고 하양)의 경계를 직접 찾는다.
 *
 * 1. 중심에서 양옆으로 광선을 쏜다. 위 눈꺼풀이 홍채 윗부분을 덮는 일이 많아 위로는 25°, 아래로는 40°까지만 쏜다.
 * 2. 광선마다 밝기가 가장 가파르게 밝아지는 곳(홍채 → 흰자)을 찾고, 그 바깥이 흰자처럼 하얀지 본다
 *    (눈꺼풀 피부·속눈썹에 닿은 광선은 뺀다. 하양 정도는 R·G·B 중 가장 작은 값으로 잰다).
 * 3. 남은 점에 원을 맞춘다. 무작위로 고른 세 점의 원 중 가장 많은 점이 붙는 원을 고르고(반사광 같은 튀는 점에 강함),
 *    점에서 원까지 거리 제곱합이 가장 작게 다듬는다. 위아래 위치는 점만으로는 덜 정해져서 얼굴 인식이 준 중심을 약하게 참고한다.
 * 4. 새 중심에서 광선을 다시 쏘아 세 번 되풀이한다.
 *
 * 입력 img는 { width, height, data(RGBA) } (캔버스의 ImageData와 같은 모양)라 브라우저 없이도 시험할 수 있다. */
var IrisMeasure = (function () {
  'use strict';

  var UP = 25 * Math.PI / 180, DOWN = 40 * Math.PI / 180, ANGLE_STEP = 2 * Math.PI / 180;
  var RAYS = (function () {
    var list = [];
    [-1, 1].forEach(function (side) {
      for (var a = -UP; a <= DOWN + 1e-9; a += ANGLE_STEP) list.push({ dx: side * Math.cos(a), dy: Math.sin(a), side: side });
    });
    return list;
  })();

  /* 밝기(luma)와 하양 정도(R·G·B 중 가장 작은 값) */
  function planes(img) {
    var n = img.width * img.height, d = img.data, v = new Float32Array(n), m = new Float32Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      v[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
      m[i] = Math.min(d[j], d[j + 1], d[j + 2]);
    }
    return { w: img.width, h: img.height, v: v, m: m };
  }
  /* 화소 사이 값은 이웃 네 화소로 보간한다. 사진 밖이면 NaN */
  function at(P, arr, x, y) {
    if (!(x >= 0 && y >= 0 && x <= P.w - 1 && y <= P.h - 1) || P.w < 2 || P.h < 2) return NaN;
    var x0 = Math.min(P.w - 2, Math.floor(x)), y0 = Math.min(P.h - 2, Math.floor(y)), fx = x - x0, fy = y - y0, i = y0 * P.w + x0;
    return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + P.w] * (1 - fx) + arr[i + P.w + 1] * fx) * fy;
  }
  function gaussKernel(sigma) {
    var r = Math.max(1, Math.ceil(sigma * 2.5)), k = [], s = 0;
    for (var i = -r; i <= r; i++) { var w = Math.exp(-i * i / (2 * sigma * sigma)); k.push(w); s += w; }
    return k.map(function (w) { return w / s; });
  }
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; }
  function quantile(a, q) { var b = a.slice().sort(function (x, y) { return x - y; }); return b.length ? b[Math.min(b.length - 1, Math.max(0, Math.round(q * (b.length - 1))))] : NaN; }

  /* 중심 (cx, cy), 어림 반지름 r 로 광선을 쏘아 경계 점을 모은다 */
  function edgePoints(P, cx, cy, r, inner) {
    var step = Math.max(0.2, r / 120), r0 = inner * r, r1 = 1.6 * r;
    var nS = Math.floor((r1 - r0) / step) + 1;
    var sigma = Math.max(0.7, r * 0.02) / step, kern = gaussKernel(sigma), kr = (kern.length - 1) / 2;
    var prof = new Float64Array(nS), sm = new Float64Array(nS), pts = [];
    var tan = Math.max(0.5, r * 0.02);                  // 광선 옆으로 조금씩 더 읽어 잡음을 줄인다
    var kEnd = Math.floor((1.35 * r - r0) / step);      // 경계는 1.35r 안쪽에서 찾는다(바깥 띠를 읽을 자리를 남김)
    RAYS.forEach(function (ray) {
      var dx = ray.dx, dy = ray.dy, tx = -dy * tan, ty = dx * tan;
      for (var k = 0; k < nS; k++) {
        var rr = r0 + k * step, x = cx + rr * dx, y = cy + rr * dy;
        var v = (at(P, P.v, x, y) * 2 + at(P, P.v, x + tx, y + ty) + at(P, P.v, x - tx, y - ty)) / 4;
        if (v !== v) return;
        prof[k] = v;
      }
      for (k = 0; k < nS; k++) {
        var acc = 0;
        for (var q = -kr; q <= kr; q++) acc += kern[q + kr] * prof[Math.min(nS - 1, Math.max(0, k + q))];
        sm[k] = acc;
      }
      var best = -1, bestG = 0;
      for (k = 1 + kr; k < Math.min(nS - 1 - kr, kEnd); k++) {
        var g = sm[k + 1] - sm[k - 1];
        if (g > bestG) { bestG = g; best = k; }
      }
      if (best < 2) return;
      var gm = sm[best] - sm[best - 2], gp = sm[best + 2] - sm[best], den = gm - 2 * bestG + gp;
      var off = (best + 2 < nS && den < 0) ? Math.max(-0.5, Math.min(0.5, 0.5 * (gm - gp) / den)) : 0;
      var re = r0 + (best + off) * step;
      /* 경계 안쪽(홍채)과 바깥쪽(흰자여야 함)의 하양 정도 */
      var inW = 0, outW = 0, nIn = 0, nOut = 0;
      for (var t = 0.08; t <= 0.25 + 1e-9; t += 0.0425) {
        var a = at(P, P.m, cx + (re - t * r) * dx, cy + (re - t * r) * dy), b = at(P, P.m, cx + (re + t * r) * dx, cy + (re + t * r) * dy);
        if (a === a) { inW += a; nIn++; }
        if (b === b) { outW += b; nOut++; }
      }
      if (!nIn || !nOut) return;
      pts.push({ x: cx + re * dx, y: cy + re * dy, s: bestG / (2 * step), inW: inW / nIn, outW: outW / nOut, side: ray.side });
    });
    return pts;
  }
  /* 바깥이 흰자처럼 하얗고 경계가 뚜렷한 점만 남긴다 */
  function screen(pts) {
    if (pts.length < 8) return [];
    var white = quantile(pts.map(function (p) { return p.outW; }), 0.9), iris = median(pts.map(function (p) { return p.inW; }));
    var sMed = median(pts.map(function (p) { return p.s; }));
    var need = iris + 0.6 * (white - iris);
    if (!(white - iris > 12)) return [];                 // 흰자가 안 보이는 사진
    return pts.filter(function (p) { return p.outW >= need && p.outW - p.inW >= 0.4 * (white - iris) && p.s >= 0.35 * sMed; });
  }

  function circleFrom3(a, b, c) {
    var ax = a.x, ay = a.y, bx = b.x, by = b.y, cx = c.x, cy = c.y;
    var d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return null;
    var a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
    var x = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d, y = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
    return { x: x, y: y, r: Math.hypot(ax - x, ay - y) };
  }
  /* 무작위 세 점으로 만든 원 중 점들이 가장 잘 붙는 원(왼쪽·오른쪽에서 한 점씩 꼭 고른다).
   * 점수는 점마다 min(거리², 허용²)의 합: 붙는 점이 많을수록, 붙은 점이 원에 가까울수록 좋다.
   * (붙는 점 개수만 세면, 허용 폭이 넓은 작은 눈에서 엉뚱한 원이 점을 더 많이 모으는 일이 있었다.)
   * 같은 입력엔 같은 답이 나오게 난수 씨앗을 고정한다. */
  function consensus(pts, r0, center) {
    var left = pts.filter(function (p) { return p.side < 0; }), right = pts.filter(function (p) { return p.side > 0; });
    if (left.length < 3 || right.length < 3) return null;
    var seed = 12345;
    function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var tol = Math.max(0.4, 0.03 * r0), tol2 = tol * tol, best = null, bestScore = Infinity;
    for (var it = 0; it < 500; it++) {
      var a = left[(rnd() * left.length) | 0], b = right[(rnd() * right.length) | 0], c = pts[(rnd() * pts.length) | 0];
      if (c === a || c === b) continue;
      var circ = circleFrom3(a, b, c);
      if (!circ || !(circ.r > 0.6 * r0 && circ.r < 1.5 * r0) || Math.hypot(circ.x - center.x, circ.y - center.y) > 0.4 * r0) continue;
      var score = 0;
      for (var i = 0; i < pts.length; i++) {
        var res = Math.hypot(pts[i].x - circ.x, pts[i].y - circ.y) - circ.r;
        score += Math.min(res * res, tol2);
      }
      if (score < bestScore) { best = circ; bestScore = score; }
    }
    return best;
  }
  /* 점에서 원까지 거리 제곱합을 최소로(가우스-뉴턴). prior: 중심 높이를 약하게 붙잡는 값 { y, w } */
  function fitGeometric(pts, c0, prior) {
    var c = { x: c0.x, y: c0.y, r: c0.r };
    for (var it = 0; it < 15; it++) {
      var A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
      for (var i = 0; i < pts.length; i++) {
        var dx = pts[i].x - c.x, dy = pts[i].y - c.y, di = Math.hypot(dx, dy) || 1e-9;
        var J = [-dx / di, -dy / di, -1], res = di - c.r;
        for (var p = 0; p < 3; p++) { B[p] -= J[p] * res; for (var q = 0; q < 3; q++) A[p][q] += J[p] * J[q]; }
      }
      if (prior) { A[1][1] += prior.w; B[1] -= prior.w * (c.y - prior.y); }
      var s = solve3(A, B);
      if (!s) break;
      c.x += s[0]; c.y += s[1]; c.r += s[2];
      if (Math.abs(s[0]) + Math.abs(s[1]) + Math.abs(s[2]) < 1e-7) break;
    }
    return c;
  }
  function solve3(A, B) {
    var m = A.map(function (row, i) { return row.concat([B[i]]); });
    for (var col = 0; col < 3; col++) {
      var piv = col;
      for (var r = col + 1; r < 3; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
      if (Math.abs(m[piv][col]) < 1e-12) return null;
      var t = m[col]; m[col] = m[piv]; m[piv] = t;
      for (r = 0; r < 3; r++) {
        if (r === col) continue;
        var f = m[r][col] / m[col][col];
        for (var k = col; k < 4; k++) m[r][k] -= f * m[col][k];
      }
    }
    return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
  }

  /* 원에 붙는 점만으로 다듬기를 되풀이한다 */
  function refine(pts, c0, r0, prior) {
    var c = c0, cur = null;
    for (var round = 0; round < 5; round++) {
      var res = pts.map(function (p) { return Math.hypot(p.x - c.x, p.y - c.y) - c.r; });
      var base = cur ? median(cur.map(function (p) { return Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - c.r); })) * 1.4826 : 0.035 * r0;
      var lim = Math.max(2.5 * base, 0.15, c.r * 0.005);
      var next = pts.filter(function (p, i) { return Math.abs(res[i]) <= lim; });
      if (next.length < 8) return null;
      var same = cur && next.length === cur.length && next.every(function (p, i) { return p === cur[i]; });
      cur = next;
      c = fitGeometric(cur, c, prior);
      if (!(c.r > 0)) return null;
      if (same) break;
    }
    var rms = Math.sqrt(cur.reduce(function (s, p) { var e = Math.hypot(p.x - c.x, p.y - c.y) - c.r; return s + e * e; }, 0) / cur.length);
    var left = cur.filter(function (p) { return p.side < 0; }).length;
    return { x: c.x, y: c.y, r: c.r, n: cur.length, left: left, right: cur.length - left, rms: rms };
  }

  /* 눈 하나를 잰다. img: 눈 둘레 사진, (cx, cy, r0): 얼굴 인식이 준 홍채 중심과 반지름(같은 사진 좌표) */
  function limbus(img, cx, cy, r0) {
    var P = planes(img), total = RAYS.length, perSide = total / 2;
    var c = { x: cx, y: cy, r: r0 }, fit = null;
    var sigmaY = 0.15 * r0, prior = { y: cy, w: Math.pow(0.25 / sigmaY, 2) };
    for (var pass = 0; pass < 3; pass++) {
      var pts = screen(edgePoints(P, c.x, c.y, c.r, pass === 0 ? 0.6 : 0.7));
      var start = pts.length >= 8 ? consensus(pts, r0, { x: cx, y: cy }) : null;
      var f = start && refine(pts, start, r0, prior);
      if (!f || !(f.r > r0 * 0.6 && f.r < r0 * 1.5) || Math.hypot(f.x - cx, f.y - cy) > r0 * 0.4) { fit = null; break; }
      fit = f; c = { x: f.x, y: f.y, r: f.r };
    }
    if (!fit) return { ok: false, x: cx, y: cy, r: r0, n: 0, left: 0, right: 0, total: total, rms: NaN };
    /* 양쪽 흰자 경계가 다 잡히고, 점들이 원에 잘 붙어야 믿는다 */
    var ok = fit.left >= 0.25 * perSide && fit.right >= 0.25 * perSide && fit.n >= 0.35 * total && fit.rms <= Math.max(0.5, fit.r * 0.025);
    return { ok: ok, x: fit.x, y: fit.y, r: fit.r, n: fit.n, left: fit.left, right: fit.right, total: total, rms: fit.rms };
  }

  return { limbus: limbus };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = IrisMeasure;
