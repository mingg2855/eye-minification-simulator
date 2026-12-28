/* cutout.js — 안경 정면 사진 한 장에서 테 앞면을 오려 낸다 (더보기 → 관리자 → 새 안경 등록, 12/28)
 *
 * 밝은 단색 바탕에 정면으로 놓고 찍은 사진이 대상이다(제품 사진, 흰 종이 위에서 찍은 사진).
 *   1. 사진 가장자리의 색을 바탕색으로 보고, 바탕과 다른 화소를 안경으로 고른다
 *   2. 테에 둘러싸인 바탕(맑은 렌즈)이나 테 안의 고른 색 덩어리(색 렌즈)에서 두 렌즈 자리를 찾는다.
 *      렌즈 너머로 비친 안경다리와 렌즈에 찍힌 글자는 볼록 껍질로 덮어서 없앤다
 *   3. 두 렌즈를 잇는 선이 가로가 되게 사진을 돌리고, 좌우를 평균한 렌즈 구멍 모양과 치수(A, B, DBL)를 잰다
 *   4. 테 앞면만 남긴 투명 배경 그림(tex), 얼굴에 지는 그림자(tex.sh), 고르는 줄에 보일 작은 사진을 만든다
 * 결과는 shop.js, sun.js 의 항목과 같은 꼴이어서 화면은 들어 있던 테와 똑같이 다룬다.
 * analyze() 와 cut() 은 화소 배열만 쓰는 계산이고(node 에서 시험한다), build() 는 canvas 가 있는 브라우저에서만 돈다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Cutout = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NA = 720;                                  // 렌즈 구멍 모양을 재는 각도 수
  var S_OUT = 6, SH = 1.5, SH_PAD = 5;           // 그림의 축척(1 mm = 6 화소까지), 그림자 그림의 축척과 둘레 여백(mm). 들어 있던 테와 같다
  var TOTAL = 140;                               // 치수를 모를 때 잡는 테 전체 폭(mm)
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function med(a) { var s = Array.prototype.slice.call(a).sort(function (p, q) { return p - q; }); return s.length ? s[s.length >> 1] : 0; }

  /* ── 바탕색과 마스크 ─────────────────────────────────────────────── */
  function bgOf(px, w, h) {
    var rs = [], gs = [], bs = [], step = Math.max(1, Math.floor((w + h) / 700)), x, y, i;
    function take(x, y) { var k = (y * w + x) * 4; rs.push(px[k]); gs.push(px[k + 1]); bs.push(px[k + 2]); }
    for (x = 0; x < w; x += step) { take(x, 0); take(x, 1); take(x, h - 1); take(x, h - 2); }
    for (y = 0; y < h; y += step) { take(0, y); take(1, y); take(w - 1, y); take(w - 2, y); }
    var bg = [med(rs), med(gs), med(bs)], far = 0;
    for (i = 0; i < rs.length; i++) if (Math.max(Math.abs(rs[i] - bg[0]), Math.abs(gs[i] - bg[1]), Math.abs(bs[i] - bg[2])) > 28) far++;
    return { rgb: bg, spread: far / rs.length };
  }
  /* 화소마다 바탕색과 다른 정도(세 색 가운데 가장 큰 차이) */
  function distMap(px, w, h, bg) {
    var n = w * h, d = new Uint8Array(n), i, k, a, b, c;
    for (i = 0, k = 0; i < n; i++, k += 4) {
      a = px[k] - bg[0]; if (a < 0) a = -a;
      b = px[k + 1] - bg[1]; if (b < 0) b = -b;
      c = px[k + 2] - bg[2]; if (c < 0) c = -c;
      d[i] = a > b ? (a > c ? a : c) : (b > c ? b : c);
    }
    return d;
  }
  function over(d, t) { var n = d.length, m = new Uint8Array(n), c = 0; for (var i = 0; i < n; i++) if (d[i] >= t) { m[i] = 1; c++; } m.count = c; return m; }
  /* seed 를 allow 안에서 steps 걸음(여덟 방향) 넓힌다. allow 가 없으면 어디로나 */
  function grow(seed, allow, w, h, steps) {
    var n = w * h, out = new Uint8Array(seed), cur = [], nxt, i, j, s, x, y, q, dx, dy, xx, yy;
    for (i = 0; i < n; i++) if (seed[i]) cur.push(i);
    for (s = 0; s < steps && cur.length; s++) {
      nxt = [];
      for (j = 0; j < cur.length; j++) {
        i = cur[j]; x = i % w; y = (i - x) / w;
        for (dy = -1; dy <= 1; dy++) {
          yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (dx = -1; dx <= 1; dx++) {
            xx = x + dx; if (xx < 0 || xx >= w || (!dx && !dy)) continue;
            q = yy * w + xx;
            if (!out[q] && (!allow || allow[q])) { out[q] = 1; nxt.push(q); }
          }
        }
      }
      cur = nxt;
    }
    return out;
  }
  function shrink(m, w, h, steps) {              // 가장자리를 steps 걸음 깎는다
    var n = w * h, inv = new Uint8Array(n), i;
    for (i = 0; i < n; i++) inv[i] = m[i] ? 0 : 1;
    inv = grow(inv, null, w, h, steps);
    for (i = 0; i < n; i++) inv[i] = inv[i] ? 0 : 1;
    return inv;
  }
  /* 이어진 덩어리에 번호를 붙인다. st[i] = { area, x0, x1, y0, y1 } */
  function label(m, w, h, eight) {
    var n = w * h, lab = new Int32Array(n), stack = new Int32Array(n), cnt = 0, st = [null], i, top, p, x, y, s, q, dx, dy;
    for (i = 0; i < n; i++) {
      if (!m[i] || lab[i]) continue;
      cnt++; s = { area: 0, x0: w, x1: -1, y0: h, y1: -1 };
      top = 0; stack[top++] = i; lab[i] = cnt;
      while (top) {
        p = stack[--top]; x = p % w; y = (p - x) / w;
        s.area++;
        if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y < s.y0) s.y0 = y; if (y > s.y1) s.y1 = y;
        for (dy = -1; dy <= 1; dy++) {
          if (y + dy < 0 || y + dy >= h) continue;
          for (dx = -1; dx <= 1; dx++) {
            if ((!dx && !dy) || x + dx < 0 || x + dx >= w || (!eight && dx && dy)) continue;
            q = p + dy * w + dx;
            if (m[q] && !lab[q]) { lab[q] = cnt; stack[top++] = q; }
          }
        }
      }
      st.push(s);
    }
    return { lab: lab, n: cnt, st: st };
  }
  /* 사진 가장자리에서 block 을 넘지 않고 닿을 수 있는 곳(바깥) */
  function outsideOf(block, w, h) {
    var n = w * h, out = new Uint8Array(n), stack = new Int32Array(n), top = 0, x, y, p;
    function seed(q) { if (!block[q] && !out[q]) { out[q] = 1; stack[top++] = q; } }
    for (x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (top) {
      p = stack[--top]; x = p % w; y = (p - x) / w;
      if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (y > 0) seed(p - w); if (y < h - 1) seed(p + w);
    }
    return out;
  }

  /* ── 볼록 껍질과 각도마다의 반지름 ───────────────────────────────── */
  function hullOf(pts) {
    var p = pts.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }), lo = [], up = [], i;
    function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    for (i = 0; i < p.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop(); lo.push(p[i]); }
    for (i = p.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop(); up.push(p[i]); }
    lo.pop(); up.pop();
    return lo.concat(up);
  }
  function areaOf(poly) { var a = 0; for (var i = 0; i < poly.length; i++) { var p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }
  function boxOf(pts) {
    var b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    pts.forEach(function (p) { if (p[0] < b.x0) b.x0 = p[0]; if (p[0] > b.x1) b.x1 = p[0]; if (p[1] < b.y0) b.y0 = p[1]; if (p[1] > b.y1) b.y1 = p[1]; });
    return b;
  }
  /* (cx, cy)에서 각도마다 다각형 가장자리까지의 거리. flip 이면 좌우를 뒤집어(귀 쪽이 +x 가 되게) 잰다. 가운데가 다각형 안에 있어야 한다 */
  function polarOf(poly, cx, cy, flip, count) {
    var N = count || NA, r = new Float32Array(N), m = poly.length, a, i, ux, uy, best, px, py, ex, ey, den, t, s;
    for (a = 0; a < N; a++) {
      ux = Math.cos(2 * Math.PI * a / N) * (flip ? -1 : 1); uy = Math.sin(2 * Math.PI * a / N); best = 0;
      for (i = 0; i < m; i++) {
        px = poly[i][0] - cx; py = poly[i][1] - cy; ex = poly[(i + 1) % m][0] - cx - px; ey = poly[(i + 1) % m][1] - cy - py;
        den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        t = (px * ey - py * ex) / den; s = (px * uy - py * ux) / den;
        if (t > best && s >= -1e-6 && s <= 1 + 1e-6) best = t;
      }
      r[a] = best;
    }
    return r;
  }
  function inPoly(poly, x, y) {
    var c = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  /* ── 두 렌즈 자리 ──────────────────────────────────────────────── */
  /* 덩어리들(번호 목록)의 가장자리 화소로 볼록 껍질을 만든다 */
  function hullOfSet(L, ids, w, h) {
    var want = {}, pts = [], lab = L.lab, i, x, y, v, k;
    ids.forEach(function (id) { want[id] = 1; });
    for (k = 0; k < ids.length; k++) {
      var s = L.st[ids[k]];
      for (y = s.y0; y <= s.y1; y++) for (x = s.x0; x <= s.x1; x++) {
        i = y * w + x; v = lab[i];
        if (!want[v]) continue;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !want[lab[i - 1]] || !want[lab[i + 1]] || !want[lab[i - w]] || !want[lab[i + w]]) pts.push([x, y]);
      }
    }
    return pts.length >= 3 ? hullOf(pts) : null;
  }
  /* 후보 덩어리들에서 좌우 한 쌍을 고른다. region: 0/1 마스크, box: 안경의 상자, bad(x, y): 껍질이 지나가면 안 되는 곳 */
  function pairOf(region, w, h, box, o) {
    var L = label(region, w, h, false), bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1, boxArea = bw * bh, mid = (box.x0 + box.x1) / 2;
    var sides = { L: [], R: [] }, i, s;
    for (i = 1; i <= L.n; i++) {
      s = L.st[i];
      if (s.area < 12 || s.x1 < box.x0 || s.x0 > box.x1 || s.y1 < box.y0 || s.y0 > box.y1) continue;
      if (s.x1 < mid + 0.02 * bw) sides.L.push(i); else if (s.x0 > mid - 0.02 * bw) sides.R.push(i);
    }
    var res = {};
    ['L', 'R'].forEach(function (key) {
      var ids = sides[key].sort(function (a, b) { return L.st[b].area - L.st[a].area; });
      if (!ids.length) return;
      var main = L.st[ids[0]];
      if (main.area < o.minArea * boxArea) return;
      var mw = main.x1 - main.x0 + 1, mh = main.y1 - main.y0 + 1;
      /* 안경다리가 렌즈 너머로 지나가면 구멍이 둘로 갈린다: 가장 큰 덩어리의 둘레에 있는 덩어리를 함께 묶는다 */
      var group = ids.filter(function (id) {
        var t = L.st[id];
        return id === ids[0] || (t.x0 > main.x0 - 0.45 * mw && t.x1 < main.x1 + 0.45 * mw && t.y0 > main.y0 - 0.3 * mh && t.y1 < main.y1 + 0.3 * mh);
      });
      function tryIds(list) {
        var hull = hullOfSet(L, list, w, h);
        if (!hull) return null;
        var area = 0; list.forEach(function (id) { area += L.st[id].area; });
        var ha = areaOf(hull), fill = area / Math.max(ha, 1), bad = 0, tot = 0, k, j;
        if (o.bad) for (k = 0; k < hull.length; k++) {           // 껍질의 변이 안경 바깥(바탕)을 지나가면 엉뚱한 덩어리를 묶은 것이다
          var p = hull[k], q = hull[(k + 1) % hull.length], steps = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3));
          for (j = 0; j < steps; j++) { tot++; if (o.bad(Math.round(p[0] + (q[0] - p[0]) * j / steps), Math.round(p[1] + (q[1] - p[1]) * j / steps))) bad++; }
        }
        return { hull: hull, area: area, hullArea: ha, fill: fill, bad: tot ? bad / tot : 0, n: list.length };
      }
      var all = ids.filter(function (id) { return L.st[id].area >= 0.015 * main.area; }), g = null;
      [all, group, [ids[0]]].some(function (list) { var t = tryIds(list); if (t && t.fill >= o.minFill && t.bad <= 0.03) { g = t; return true; } return false; });
      if (g) res[key] = g;
    });
    if (!res.L || !res.R) return null;
    var ratio = Math.min(res.L.hullArea, res.R.hullArea) / Math.max(res.L.hullArea, res.R.hullArea);
    if (ratio < 0.6) return null;
    var bl = boxOf(res.L.hull), br = boxOf(res.R.hull);
    if (bl.x1 >= br.x0) return null;                             // 두 렌즈가 겹친다
    if (Math.min(res.L.hullArea, res.R.hullArea) < o.minHull * boxArea) return null;
    res.ratio = ratio;
    return res;
  }
  /* 맑은 렌즈: block(테) 에 둘러싸여 바깥과 끊긴 바탕. rc 걸음 넓혀서 가는 테의 틈을 메운 뒤에 찾는다 */
  function findClear(block, w, h, box, rc) {
    var fat = rc ? grow(block, null, w, h, rc) : block, out = outsideOf(fat, w, h), n = w * h, enc = new Uint8Array(n), i, c = 0;
    for (i = 0; i < n; i++) if (!fat[i] && !out[i]) { enc[i] = 1; c++; }
    if (c < 40) return null;
    var pair = pairOf(enc, w, h, box, { minArea: 0.025, minFill: 0.5, minHull: 0.05, bad: function (x, y) { return x < 0 || y < 0 || x >= w || y >= h || out[y * w + x] === 1; } });
    if (pair) pair.pad = rc + 0.5;
    return pair;
  }
  /* 색 렌즈(선글라스): 안경 윤곽 안에서 밝기로 둘로 나눈 것 가운데, 좌우에 꽉 찬 큰 덩어리 한 쌍을 이루는 쪽 */
  function findTinted(px, mask, w, h, box) {
    var n = w * h, out = outsideOf(mask, w, h), solid = new Uint8Array(n), i, k, hist = new Float64Array(256), lum = new Uint8Array(n), tot = 0;
    for (i = 0; i < n; i++) solid[i] = out[i] ? 0 : 1;
    var inner = shrink(solid, w, h, 2);
    for (i = 0, k = 0; i < n; i++, k += 4) {
      lum[i] = (px[k] * 77 + px[k + 1] * 150 + px[k + 2] * 29) >> 8;
      if (inner[i]) { hist[lum[i]]++; tot++; }
    }
    if (tot < 200) return null;
    /* 오쓰: 두 무리 사이의 분산이 가장 큰 밝기 */
    var sum = 0, sumB = 0, wB = 0, best = -1, thr = 128, t;
    for (t = 0; t < 256; t++) sum += t * hist[t];
    for (t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      var wF = tot - wB; if (!wF) break;
      sumB += t * hist[t];
      var mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; thr = t; }
    }
    var found = null;
    [0, 1].forEach(function (bright) {
      var reg = new Uint8Array(n), j;
      for (j = 0; j < n; j++) if (inner[j] && ((lum[j] > thr) === !!bright)) reg[j] = 1;
      reg = shrink(reg, w, h, 2);                                 // 가는 줄(테의 반짝임, 글자)을 떼어 낸다
      var pair = pairOf(reg, w, h, box, { minArea: 0.04, minFill: 0.82, minHull: 0.07, bad: function (x, y) { return x < 0 || y < 0 || x >= w || y >= h || !solid[y * w + x]; } });
      if (!pair) return;
      pair.pad = 4.5; pair.bright = bright; pair.thr = thr;
      var score = Math.min(pair.L.fill, pair.R.fill) * pair.ratio * (pair.L.hullArea + pair.R.hullArea);
      if (!found || score > found.score) { found = pair; found.score = score; }
    });
    return found;
  }

  /* ── 사진 한 장 재기 ────────────────────────────────────────────── */
  /* img: { data(RGBA), width, height } → { ok, why, … }.  why: 'bg' 바탕이 한 색이 아님, 'none' 안경이 안 보임, 'small' 너무 작음, 'lens' 렌즈 자리를 못 찾음 (build 는 여기에 'messy' 잘못 잡은 결과 를 더한다) */
  function analyze(img) {
    var w = img.width, h = img.height, px = img.data, n = w * h, i;
    var an = { ok: false, why: '', w: w, h: h };
    var bg = bgOf(px, w, h);
    an.bg = bg.rgb; an.spread = bg.spread;
    if (bg.spread > 0.4) { an.why = 'bg'; return an; }
    var d = distMap(px, w, h, bg.rgb), base = over(d, 56), x, y;
    if (base.count < n * 0.0015) { base = over(d, 30); an.pale = true; }                  // 옅은 테(은색 철사, 비치는 테)
    if (base.count < n * 0.0015) { an.why = 'none'; return an; }
    /* 테가 진할수록 문턱을 올린다: 검은 테 아래의 바닥 그림자(옅은 회색)가 테에 붙어 들어오지 않게 */
    var hist = new Uint32Array(256), c = 0, p90 = 255;
    for (i = 0; i < n; i++) if (base[i]) hist[d[i]]++;
    for (i = 255; i >= 0; i--) { c += hist[i]; if (c >= base.count * 0.1) { p90 = i; break; } }
    var sets = an.pale ? [[30, 14]] : [[clamp(Math.round(p90 * 0.4), 56, 110), 20], [56, 20], [30, 14]], pair = null, mode = 'clear', mask, strong, box, si;
    for (si = 0; si < sets.length && !pair; si++) {
      var hi = sets[si][0], lo = sets[si][1], weak = over(d, lo);
      strong = over(d, hi);
      mask = grow(strong, weak, w, h, 2);
      /* 테에 둘러싸인 옅은 화소(반짝임, 금속 장식, 옅은 색 렌즈)는 테에 넣는다. 바탕과 같은 색(맑은 렌즈)은 그대로 구멍이다 */
      var out0 = outsideOf(mask, w, h);
      for (i = 0; i < n; i++) if (!mask[i] && !out0[i] && weak[i]) mask[i] = 1;
      /* 가장 큰 덩어리(와 그만큼 큰 덩어리)의 상자 안에 있는 조각만 남긴다(바닥 그림자, 옆의 글자는 버린다) */
      var Lb = label(mask, w, h, true), big = 0;
      for (i = 1; i <= Lb.n; i++) if (!big || Lb.st[i].area > Lb.st[big].area) big = i;
      if (!big) continue;
      var bb = { x0: w, x1: -1, y0: h, y1: -1 }, keepId = new Uint8Array(Lb.n + 1), s;
      for (i = 1; i <= Lb.n; i++) { s = Lb.st[i]; if (s.area >= 0.2 * Lb.st[big].area) { bb.x0 = Math.min(bb.x0, s.x0); bb.x1 = Math.max(bb.x1, s.x1); bb.y0 = Math.min(bb.y0, s.y0); bb.y1 = Math.max(bb.y1, s.y1); } }
      for (i = 1; i <= Lb.n; i++) { s = Lb.st[i]; keepId[i] = s.x0 >= bb.x0 && s.x1 <= bb.x1 && s.y0 >= bb.y0 && s.y1 <= bb.y1 ? 1 : 0; }
      box = { x0: w, x1: -1, y0: h, y1: -1 };
      for (i = 0; i < n; i++) {
        if (mask[i] && !keepId[Lb.lab[i]]) mask[i] = 0;
        if (strong[i] && !mask[i]) strong[i] = 0;
        if (mask[i]) { x = i % w; y = (i - x) / w; if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x; if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y; }
      }
      an.box = box; an.mask = mask; an.strong = strong; an.d = d; an.hi = hi;
      if (box.x1 - box.x0 < 90 || box.y1 - box.y0 < 20) { if (si === sets.length - 1) { an.why = 'small'; return an; } continue; }
      /* 렌즈 자리: 진한 테만으로 둘러싸인 곳(옅은 색 렌즈도 잡힌다) → 마스크 전체 → 틈을 더 메워서 → 색 렌즈 */
      mode = 'clear';
      pair = findClear(strong, w, h, box, 2) || findClear(mask, w, h, box, 2) || findClear(mask, w, h, box, 4) || findClear(mask, w, h, box, 7);
      if (!pair) { pair = findTinted(px, mask, w, h, box); mode = 'tinted'; }
      if (pair && si === sets.length - 1 && sets.length > 1) an.pale = true;
    }
    if (!pair) { an.why = 'lens'; return an; }
    var bl = boxOf(pair.L.hull), br = boxOf(pair.R.hull);
    var cxL = (bl.x0 + bl.x1) / 2, cxR = (br.x0 + br.x1) / 2, cyL = (bl.y0 + bl.y1) / 2, cyR = (br.y0 + br.y1) / 2;
    an.cxm = (cxL + cxR) / 2; an.cyl = (cyL + cyR) / 2; an.half = (cxR - cxL) / 2;
    an.angle = Math.atan2(cyR - cyL, cxR - cxL);
    var rL = polarOf(pair.L.hull, cxL, cyL, true), rR = polarOf(pair.R.hull, cxR, cyR, false), rad = new Float32Array(NA), dm = 0, dx = 0, mean = 0, a;
    for (a = 0; a < NA; a++) { var df = Math.abs(rL[a] - rR[a]); dm += df / NA; if (df > dx) dx = df; rad[a] = (rL[a] + rR[a]) / 2 + pair.pad; mean += rad[a] / NA; }
    var sm = new Float32Array(NA), K = 4, j;
    for (a = 0; a < NA; a++) { var t = 0; for (j = -K; j <= K; j++) t += rad[(a + j + NA) % NA]; sm[a] = t / (2 * K + 1); }
    an.rad = sm; an.diff = { mean: dm, max: dx, rel: dm / Math.max(mean, 1) };
    an.mode = mode; an.fill = Math.min(pair.L.fill, pair.R.fill);
    /* 구멍 모양(화소, 귀 쪽 +x)을 상자 가운데 기준으로 옮기고 96점으로 */
    var poly = [];
    for (a = 0; a < NA; a++) poly.push([sm[a] * Math.cos(2 * Math.PI * a / NA), sm[a] * Math.sin(2 * Math.PI * a / NA)]);
    var pb = boxOf(poly), ox = (pb.x0 + pb.x1) / 2, oy = (pb.y0 + pb.y1) / 2, r96 = polarOf(poly, ox, oy, false, 96), c96 = [];
    for (a = 0; a < 96; a++) c96.push([r96[a] * Math.cos(2 * Math.PI * a / 96), r96[a] * Math.sin(2 * Math.PI * a / 96)]);
    var cb = boxOf(c96), ex = (cb.x0 + cb.x1) / 2, ey = (cb.y0 + cb.y1) / 2;
    an.contour = c96.map(function (p) { return [p[0] - ex, p[1] - ey]; });
    an.A = cb.x1 - cb.x0; an.B = cb.y1 - cb.y0;
    an.halfBox = an.half + ox + ex; an.cyBox = an.cyl + oy + ey;       // 렌즈 상자 가운데: 가로는 테 한가운데에서 ±halfBox, 세로는 cyBox
    an.DBL = 2 * an.halfBox - an.A;
    /* 렌즈 안의 색(가운데 60%): 바탕과 거의 같으면 맑은 렌즈 */
    var rs = [], gs = [], bs = [], ds = [];
    [-1, 1].forEach(function (side) {
      var cx = an.cxm + side * an.half, R = mean * 0.6, yy, xx, k;
      for (yy = Math.round(an.cyl - R); yy <= an.cyl + R; yy += 3) for (xx = Math.round(cx - R); xx <= cx + R; xx += 3) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        var q = Math.atan2(yy - an.cyl, side * (xx - cx)); if (q < 0) q += 2 * Math.PI;
        if (Math.hypot(xx - cx, yy - an.cyl) > 0.6 * sm[Math.floor(q / (2 * Math.PI) * NA) % NA]) continue;
        k = (yy * w + xx) * 4; rs.push(px[k]); gs.push(px[k + 1]); bs.push(px[k + 2]); ds.push(d[yy * w + xx]);
      }
    });
    an.lensRGB = [med(rs), med(gs), med(bs)]; an.lensD = med(ds);
    an.tinted = mode === 'tinted' || an.lensD >= 14;
    an.ok = true;
    return an;
  }

  /* ── 오려 내기: 테 앞면만 남긴 RGBA ──────────────────────────────── */
  function cut(img, an) {
    var w = an.w, h = an.h, n = w * h, px = img.data, mask = an.mask, d = an.d, rad = an.rad, i, x, y, k;
    /* 1. 두 렌즈 구멍이 화소를 덮는 정도(0~1) */
    var hole = new Float32Array(n), rmax = 0;
    for (i = 0; i < NA; i++) if (rad[i] > rmax) rmax = rad[i];
    [-1, 1].forEach(function (side) {
      var cx = an.cxm + side * an.half, cy = an.cyl, R = rmax + 2;
      for (y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) for (x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        var ddx = side * (x - cx), ddy = y - cy, r = Math.sqrt(ddx * ddx + ddy * ddy);
        if (r > R) continue;
        var q = Math.atan2(ddy, ddx); if (q < 0) q += 2 * Math.PI;
        var f = q / (2 * Math.PI) * NA, i0 = Math.floor(f) % NA, t = f - Math.floor(f), rr = rad[i0] * (1 - t) + rad[(i0 + 1) % NA] * t;
        var v = clamp(rr - r + 0.5, 0, 1);
        if (v > hole[y * w + x]) hole[y * w + x] = v;
      }
    });
    /* 2. 구멍을 뚫고 남은 것에서 부스러기를 버린다 */
    var keep = new Uint8Array(n);
    for (i = 0; i < n; i++) keep[i] = mask[i] && hole[i] < 0.5 ? 1 : 0;
    /* 렌즈 바로 아래(55~125도)에서 림보다 더 바깥으로 이어진 옅은 것은 바닥에 진 그림자나 비친 상이다: 림의 두께까지만 남긴다 */
    var strong = an.strong, A0 = Math.round(NA * 55 / 360), A1 = Math.round(NA * 125 / 360);
    [-1, 1].forEach(function (side) {
      var cx = an.cxm + side * an.half, cy = an.cyl, cap = new Float32Array(NA), runK = [], a, r, c, gap, last;
      for (a = A0; a <= A1; a++) {
        var ca = side * Math.cos(2 * Math.PI * a / NA), sa = Math.sin(2 * Math.PI * a / NA), rk = 0, rs = 0;
        for (r = rad[a] + 0.5, c = 0; c < 140; r++, c++) { x = Math.round(cx + ca * r); y = Math.round(cy + sa * r); if (x < 0 || y < 0 || x >= w || y >= h || !keep[y * w + x]) break; rk = c + 1; }
        for (r = rad[a] + 0.5, c = 0, gap = 0, last = 0; c < rk; r++, c++) { x = Math.round(cx + ca * r); y = Math.round(cy + sa * r); if (strong[y * w + x]) { last = c + 1; gap = 0; } else if (++gap > 2) break; }
        rs = last; runK.push(rk); cap[a] = rs;
      }
      var sorted = runK.slice().sort(function (p, q) { return p - q; }), q30 = sorted[Math.floor(sorted.length * 0.3)] || 0;
      for (a = A0; a <= A1; a++) cap[a] = Math.max(cap[a] + 2.5, q30 * 1.25 + 1.5);
      for (y = Math.max(0, Math.floor(cy)); y < h; y++) for (x = Math.max(0, Math.floor(cx - rmax - 150)); x <= Math.min(w - 1, Math.ceil(cx + rmax + 150)); x++) {
        i = y * w + x; if (!keep[i]) continue;
        var ddx = side * (x - cx), ddy = y - cy, q = Math.atan2(ddy, ddx); if (q < 0) q += 2 * Math.PI;
        var ai = Math.round(q / (2 * Math.PI) * NA);
        if (ai < A0 || ai > A1) continue;
        if (Math.sqrt(ddx * ddx + ddy * ddy) > rad[ai] + cap[ai]) { keep[i] = 0; mask[i] = 0; }
      }
    });
    var L = label(keep, w, h, true), big = 0;
    for (i = 1; i <= L.n; i++) if (L.st[i].area > big) big = L.st[i].area;
    for (i = 0; i < n; i++) if (keep[i] && L.st[L.lab[i]].area < Math.max(10, big * 0.004)) keep[i] = 0;
    /* 3. 가장자리 띠(두 화소)의 색은 안쪽의 가장 테다운 화소에서 가져온다: 가장자리에 섞인 바탕색이 밝은 테두리로 남지 않게 */
    var e = new Uint8Array(n), dx, dy, q2;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; if (!mask[i]) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w] || !mask[i - w - 1] || !mask[i - w + 1] || !mask[i + w - 1] || !mask[i + w + 1]) e[i] = 1;
    }
    for (y = 1; y < h - 1; y++) for (x = 1; x < w - 1; x++) {
      i = y * w + x; if (!mask[i] || e[i]) continue;
      if (e[i - 1] === 1 || e[i + 1] === 1 || e[i - w] === 1 || e[i + w] === 1 || e[i - w - 1] === 1 || e[i - w + 1] === 1 || e[i + w - 1] === 1 || e[i + w + 1] === 1) e[i] = 2;
    }
    var out = new Uint8ClampedArray(n * 4), core = [[], [], []];
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      i = y * w + x; if (!keep[i]) continue;
      var src = i;
      if (e[i]) {
        var bestD = -1, bestIn = -1, srcIn = -1;
        for (dy = -2; dy <= 2; dy++) for (dx = -2; dx <= 2; dx++) {
          if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
          q2 = i + dy * w + dx;
          if (!mask[q2]) continue;
          if (d[q2] > bestD) { bestD = d[q2]; src = q2; }
          if (!e[q2] && d[q2] > bestIn) { bestIn = d[q2]; srcIn = q2; }
        }
        if (srcIn >= 0 && bestIn >= bestD * 0.6) src = srcIn;
      }
      k = i * 4; out[k] = px[src * 4]; out[k + 1] = px[src * 4 + 1]; out[k + 2] = px[src * 4 + 2];
      if (!e[i] && (i % 3) === 0) { core[0].push(px[k]); core[1].push(px[k + 1]); core[2].push(px[k + 2]); }
    }
    /* 4. 알파: 마스크 가장자리 한 화소만 부드럽게, 구멍 가장자리는 덮인 정도대로 */
    var g = new Float32Array(n), g2 = new Float32Array(n);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; g[i] = ((x > 0 ? mask[i - 1] : 0) + 2 * mask[i] + (x < w - 1 ? mask[i + 1] : 0)) / 4; }
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = y * w + x; g2[i] = ((y > 0 ? g[i - w] : 0) + 2 * g[i] + (y < h - 1 ? g[i + w] : 0)) / 4; }
    var bx = { x0: w, x1: -1, y0: h, y1: -1 }, cnt = 0;
    for (i = 0; i < n; i++) {
      if (!keep[i]) continue;
      var al = clamp((g2[i] - 0.5) / 0.35, 0, 1) * (1 - hole[i]);
      out[i * 4 + 3] = Math.round(al * 255);
      if (al > 0.03) { x = i % w; y = (i - x) / w; cnt++; if (x < bx.x0) bx.x0 = x; if (x > bx.x1) bx.x1 = x; if (y < bx.y0) bx.y0 = y; if (y > bx.y1) bx.y1 = y; }
    }
    if (core[0].length < 40) { core = [[], [], []]; for (i = 0; i < n; i += 2) if (keep[i]) { core[0].push(px[i * 4]); core[1].push(px[i * 4 + 1]); core[2].push(px[i * 4 + 2]); } }
    /* 5. 림의 두께(렌즈 아래쪽에서 바깥으로 테가 이어지는 길이의 중앙값)와 엔드피스(다리가 나오는 자리) */
    var runs = [];
    [-1, 1].forEach(function (side) {
      var cx = an.cxm + side * an.half, cy = an.cyl, a, r, c;
      for (a = Math.round(NA * 50 / 360); a <= NA * 130 / 360; a += 4) {
        var ca = side * Math.cos(2 * Math.PI * a / NA), sa = Math.sin(2 * Math.PI * a / NA);
        for (r = rad[a] + 0.5, c = 0; c < 120; r++, c++) { x = Math.round(cx + ca * r); y = Math.round(cy + sa * r); if (x < 0 || y < 0 || x >= w || y >= h || !keep[y * w + x]) break; }
        runs.push(c);
      }
    });
    var ends = [-1, 1].map(function (side) {
      var xe = side < 0 ? bx.x0 : bx.x1, ys = [], xx;
      for (y = bx.y0; y <= bx.y1; y++) for (xx = 0; xx < 3; xx++) { var X = xe - side * xx; if (X >= 0 && X < w && out[(y * w + X) * 4 + 3] > 60) { ys.push(y); break; } }
      return ys.length ? { x: Math.abs(xe - an.cxm), y: (ys[0] + ys[ys.length - 1]) / 2 - an.cyBox, h: ys[ys.length - 1] - ys[0] + 1 } : { x: Math.abs(xe - an.cxm), y: -an.B * 0.25, h: 6 };
    });
    var lums = core[0].map(function (v, j) { return (v * 77 + core[1][j] * 150 + core[2][j] * 29) / 256; }).sort(function (p, q) { return p - q; });
    var spread = lums.length ? (lums[Math.floor(lums.length * 0.9)] - lums[Math.floor(lums.length * 0.1)]) / 255 : 0;       // 테 색의 얼룩진 정도
    return { rgba: out, box: bx, count: cnt, core: [med(core[0]), med(core[1]), med(core[2])], spread: spread, rim: med(runs),
             end: { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2, h: (ends[0].h + ends[1].h) / 2 } };
  }

  /* ── 색 이름: 추천 순서(톤과 테 색의 궁합)에 쓰는 frames.js 의 색 키 가운데 가장 가까운 것 ── */
  function colorKey(rgb, metal, spread) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, c = mx - mn, hue = 0;
    if (c > 1e-6) { hue = mx === r ? ((g - b) / c) % 6 : (mx === g ? (b - r) / c + 2 : (r - g) / c + 4); hue *= 60; if (hue < 0) hue += 360; }
    var sat = c / Math.max(1 - Math.abs(2 * l - 1), 1e-6);
    if (c < 0.07 || sat < 0.12) {                                 // 무채색
      if (l < 0.27) return metal ? 'mblack' : 'black';
      if (l < 0.55) return metal ? 'gunmetal' : 'gray';
      return metal ? 'silver' : (l > 0.8 ? 'clear' : 'cgray');
    }
    if (hue >= 190 && hue <= 280) return l < 0.45 ? 'navy' : (metal ? 'silver' : 'cgray');
    if (hue < 75 || hue > 330) {                                  // 붉은빛~노란빛
      if (metal) return l < 0.3 ? 'mbrown' : ((hue < 22 || hue > 330) ? 'rose' : 'gold');
      if (l < 0.14) return 'black';
      if (l < 0.5 && spread > 0.3) return 'tortoise';            // 밝고 어두운 얼룩이 섞인 갈색
      if (l < 0.42) return 'brown';
      return (hue < 18 || hue > 330) ? 'cpink' : (l > 0.72 ? 'ctaupe' : 'cbrown');
    }
    return l < 0.3 ? (metal ? 'gunmetal' : 'gray') : (metal ? 'silver' : 'cgray');
  }
  /* 사진 속 렌즈 색 → 화면의 렌즈 색(render.js 의 TINTS 키)과 농도(%) */
  function lensOf(rgb, bg) {
    var lb = (bg[0] * 77 + bg[1] * 150 + bg[2] * 29) / 256, ll = (rgb[0] * 77 + rgb[1] * 150 + rgb[2] * 29) / 256;
    var dens = clamp(Math.round((1 - ll / Math.max(lb, 1)) * 100 / 5) * 5, 20, 90);
    var r = rgb[0], g = rgb[1], b = rgb[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), tint = 'smoke';
    if (mx - mn > 0.12 * Math.max(mx, 40)) tint = (g >= r && g >= b) ? 'green' : (r > b ? 'brown' : 'smoke');
    return { tint: tint, dens: dens, mirror: '' };
  }

  /* ── 브라우저: 사진 → 등록할 항목 ───────────────────────────────── */
  function canvasOf(w, h) { var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function hex(rgb) { return '#' + rgb.map(function (v) { return ('0' + clamp(Math.round(v), 0, 255).toString(16)).slice(-2); }).join('').toUpperCase(); }
  function blurAlpha(a, w, h, rad, passes) {                      // 상자 흐림을 passes 번(가우시안에 가깝다)
    var t = new Float32Array(w * h), x, y, p, s, i;
    for (p = 0; p < passes; p++) {
      for (y = 0; y < h; y++) { s = 0; for (x = -rad; x <= rad; x++) s += a[y * w + clamp(x, 0, w - 1)];
        for (x = 0; x < w; x++) { t[y * w + x] = s / (2 * rad + 1); s += a[y * w + clamp(x + rad + 1, 0, w - 1)] - a[y * w + clamp(x - rad, 0, w - 1)]; } }
      for (x = 0; x < w; x++) { s = 0; for (y = -rad; y <= rad; y++) s += t[clamp(y, 0, h - 1) * w + x];
        for (y = 0; y < h; y++) { a[y * w + x] = s / (2 * rad + 1); s += t[clamp(y + rad + 1, 0, h - 1) * w + x] - t[clamp(y - rad, 0, h - 1) * w + x]; } }
    }
    for (i = 0; i < a.length; i++) a[i] = clamp(a[i], 0, 255);
    return a;
  }
  /* src: 풀린 그림(img, canvas). opt: { lensMm: 렌즈 가로 폭(테에 적힌 값, 모르면 비움), totalMm: 테 전체 폭 어림값, crop: 사진에서 볼 네모 [x, y, w, h] }
   * → { ok: false, why }  |  { ok: true, entry: 항목(치수·그림·작은 사진), canvas: 오려 낸 그림, warn: [] } */
  function build(src, opt) {
    opt = opt || {};
    var sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height, crop = opt.crop || [0, 0, sw, sh];
    if (!(sw > 0 && sh > 0)) return { ok: false, why: 'none' };
    /* 첫 번째: 줄인 사진에서 안경의 자리, 기울기, 크기를 잰다 */
    var k1 = Math.min(1, 900 / Math.max(crop[2], crop[3])), c1 = canvasOf(crop[2] * k1, crop[3] * k1), x1 = c1.getContext('2d', { willReadFrequently: true });
    x1.fillStyle = '#fff'; x1.fillRect(0, 0, c1.width, c1.height);
    x1.imageSmoothingQuality = 'high';
    x1.drawImage(src, crop[0], crop[1], crop[2], crop[3], 0, 0, c1.width, c1.height);
    var a1 = analyze(x1.getImageData(0, 0, c1.width, c1.height));
    if (!a1.ok) return { ok: false, why: a1.why, pass: 1 };
    var lensMm = opt.lensMm > 20 && opt.lensMm < 80 ? +opt.lensMm : 0, totalMm = opt.totalMm > 90 && opt.totalMm < 190 ? +opt.totalMm : TOTAL;
    var S1 = lensMm ? a1.A / lensMm : (a1.box.x1 - a1.box.x0 + 1) / totalMm;        // 줄인 사진에서 1 mm 의 화소 수
    var sOut = Math.min(S_OUT, S1 / k1), f = sOut / S1;                            // 줄인 사진 → 결과 그림의 배율
    /* 두 번째: 테가 가로로 놓이게 돌리고 결과 축척으로 다시 그린 뒤, 그 그림에서 한 번 더 잰다(마스크를 다시 늘이지 않게) */
    var ang = Math.abs(a1.angle) < 0.004 ? 0 : a1.angle, sc2 = f * k1;                 // 거의 가로면 돌리지 않는다. sc2: 원본 → 결과 그림의 배율
    var bw = (a1.box.x1 - a1.box.x0 + 1) * f, bh = (a1.box.y1 - a1.box.y0 + 1) * f, m = 6 * sOut;
    var W2 = Math.ceil(bw * 1.3), H2 = Math.ceil(Math.max(bh + 2 * m, bw * 0.82)), c2 = canvasOf(W2, H2), x2 = c2.getContext('2d', { willReadFrequently: true });
    var csx = crop[0] + (a1.box.x0 + a1.box.x1 + 1) / 2 / k1, csy = crop[1] + (a1.box.y0 + a1.box.y1 + 1) / 2 / k1;      // 안경 상자의 가운데(원본 화소)
    x2.fillStyle = 'rgb(' + a1.bg.join(',') + ')'; x2.fillRect(0, 0, W2, H2);
    x2.imageSmoothingQuality = 'high';
    if (!ang && Math.abs(sc2 - 1) < 0.002) x2.drawImage(src, Math.round(W2 / 2 - csx), Math.round(H2 / 2 - csy));      // 배율이 1이면 화소를 그대로 옮긴다(가는 테가 흐려지지 않게)
    else { x2.translate(W2 / 2, H2 / 2); x2.rotate(-ang); x2.scale(sc2, sc2); x2.translate(-csx, -csy); x2.drawImage(src, 0, 0); x2.setTransform(1, 0, 0, 1, 0, 0); }
    /* 재는 범위: 안경 둘레 6 mm 까지만(사진의 다른 것이 끼어들지 않게) */
    var rw = Math.min(W2, Math.ceil(bw * Math.abs(Math.cos(ang)) + bh * Math.abs(Math.sin(ang)) + 2 * m)), rh = Math.min(H2, Math.ceil(bh * Math.abs(Math.cos(ang)) + bw * Math.abs(Math.sin(ang)) + 2 * m));
    var rx = Math.floor((W2 - rw) / 2), ry = Math.floor((H2 - rh) / 2), img2 = x2.getImageData(rx, ry, rw, rh), a2 = analyze(img2);
    if (!a2.ok) return { ok: false, why: a2.why, pass: 2 };
    var cu = cut(img2, a2);
    if (cu.count < 60) return { ok: false, why: 'none', pass: 2 };
    /* 잘못 잡은 결과 걸러 내기: 렌즈 자리가 울퉁불퉁하거나, 좌우가 많이 다르거나, 테 높이에 견주어 너무 납작하면 바탕 무늬나 그림자를 렌즈로 본 것이다 */
    if (a2.fill < 0.72 || a2.diff.rel > 0.08 || a2.B / (cu.box.y1 - cu.box.y0 + 1) < 0.5) return { ok: false, why: 'messy', pass: 2 };
    var S = lensMm ? a2.A / lensMm : (cu.box.x1 - cu.box.x0 + 1) / totalMm;         // 결과 그림에서 1 mm 의 화소 수(거의 sOut)
    /* 그림: 테 한가운데가 그림의 가로 가운데에 오게 좌우를 같은 폭으로 자른다 */
    var reach = Math.ceil(Math.max(a2.cxm - cu.box.x0, cu.box.x1 - a2.cxm)) + 3, xa = Math.round(a2.cxm) - reach, ya = Math.max(0, cu.box.y0 - 3), yb = Math.min(rh - 1, cu.box.y1 + 3);
    var tw = 2 * reach + 1, th = yb - ya + 1, tc = canvasOf(tw, th), tx = tc.getContext('2d'), td = tx.createImageData(tw, th), X, Y, k, q;
    for (Y = 0; Y < th; Y++) for (X = 0; X < tw; X++) {
      var sx = xa + X, sy = ya + Y;
      if (sx < 0 || sx >= rw) continue;
      k = (Y * tw + X) * 4; q = (sy * rw + sx) * 4;
      if (!cu.rgba[q + 3]) continue;
      td.data[k] = cu.rgba[q]; td.data[k + 1] = cu.rgba[q + 1]; td.data[k + 2] = cu.rgba[q + 2]; td.data[k + 3] = cu.rgba[q + 3];
    }
    tx.putImageData(td, 0, 0);
    /* 그림자: 알파를 작게 줄이고 문댄 것 */
    var shw = Math.round((tw / S + 2 * SH_PAD) * SH), shh = Math.round((th / S + 2 * SH_PAD) * SH), sc = canvasOf(shw, shh), sx2 = sc.getContext('2d', { willReadFrequently: true });
    sx2.imageSmoothingQuality = 'high';
    sx2.drawImage(tc, SH_PAD * SH, SH_PAD * SH, tw / S * SH, th / S * SH);
    var sd = sx2.getImageData(0, 0, shw, shh), al = new Float32Array(shw * shh), i;
    for (i = 0; i < al.length; i++) al[i] = sd.data[i * 4 + 3];
    blurAlpha(al, shw, shh, 2, 2);
    for (i = 0; i < al.length; i++) { sd.data[i * 4] = 38; sd.data[i * 4 + 1] = 20; sd.data[i * 4 + 2] = 10; sd.data[i * 4 + 3] = Math.round(al[i]); }
    sx2.putImageData(sd, 0, 0);
    /* 고르는 줄에 보일 작은 사진: 돌려 놓은 사진에서 테가 가로의 80% 를 차지하게 자른다 */
    var TW = 380, TH = 230, SPAN = 0.8, pc = canvasOf(TW, TH), px2 = pc.getContext('2d'), cw = tw / SPAN, ch = cw * TH / TW;
    var pcx = rx + a2.cxm, pcy = ry + (cu.box.y0 + cu.box.y1) / 2;
    px2.fillStyle = 'rgb(' + a2.bg.join(',') + ')'; px2.fillRect(0, 0, TW, TH);
    px2.imageSmoothingQuality = 'high';
    px2.drawImage(c2, pcx - cw / 2, pcy - ch / 2, cw, ch, 0, 0, TW, TH);
    var metal = cu.rim / S < 2.0, color = colorKey(cu.core, metal, cu.spread), warn = [];
    if (a2.diff.rel > 0.035) warn.push('tilt');
    if (a2.mode !== 'clear' || a2.pale) warn.push(a2.pale ? 'pale' : 'tinted');
    var r2 = function (v) { return Math.round(v * 100) / 100; }, r1 = function (v) { return Math.round(v * 10) / 10; };
    function url(c, type, qual) { try { return c.toDataURL(type, qual); } catch (e) { return ''; } }
    var entry = {
      A: r1(a2.A / S), B: r1(a2.B / S), DBL: r1(a2.DBL / S), total: Math.round((cu.box.x1 - cu.box.x0 + 1) / S), est: !lensMm,
      color: color, rim: { type: metal ? 'metal' : 'acetate', w: r1(clamp(cu.rim / S, 0.8, 6)) }, bridge: 'saddle', pads: metal,
      contour: a2.contour.map(function (p) { return [r2(p[0] / S), r2(p[1] / S)]; }),
      thumb: url(pc, 'image/jpeg', 0.86), bg: hex(a2.bg), span: SPAN, mid: r2(((cu.box.y0 + cu.box.y1) / 2 - a2.cyBox) / S),
      tinted: !!a2.tinted, lens: lensOf(a2.tinted ? a2.lensRGB : [70, 70, 70], a2.bg),
      tex: { src: url(tc, 'image/webp', 0.9) || url(tc, 'image/png'), w: tw, h: th, cx: r2(a2.cxm - xa), cy: r2(a2.cyBox - ya), s: Math.round(S * 1000) / 1000,
             end: [r2(cu.end.x / S), r2(cu.end.y / S)], templeH: r1(clamp(cu.end.h / S * 0.8, 1.4, 7)), temple: cu.core.slice(),
             sh: { src: url(sc, 'image/webp', 0.7) || url(sc, 'image/png'), w: shw, h: shh, s: SH, pad: SH_PAD } }
    };
    entry.tex.img = tc; entry.tex.sh.img = sc;                    // 지금 바로 그릴 수 있게(다음에 열 때는 src 를 푼다)
    return { ok: true, entry: entry, canvas: tc, photo: pc, warn: warn, stat: { mode: a2.mode, diff: a2.diff, fill: a2.fill, angle: a1.angle, lensD: a2.lensD, S: S, pale: !!a2.pale, rimPx: cu.rim } };
  }

  return { analyze: analyze, cut: cut, build: build, colorKey: colorKey, lensOf: lensOf, hullOf: hullOf, polarOf: polarOf, NA: NA, TOTAL: TOTAL };
});
