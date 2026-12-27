/* render.js — 착용 후 모습 그리기
 *
 * 1) 렌즈 안쪽 화면을 눈동자(광학 중심) 기준으로 배율 행렬만큼 줄인다(픽셀 단위 재표본).
 *    깊이 반영을 켜면 눈꼬리·관자놀이처럼 각막보다 깊은 곳을 그만큼 더 줄인다.
 * 2) 그 위에 안경테를 mm 치수 그대로 그린다(렌즈 가장자리 두께 띠 포함. 렌즈 반사·코팅·색은 그리지 않는다).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'), require('./face-detect.js'));
  else root.Render = factory(root.Frames, root.FaceDetect);
})(typeof self !== 'undefined' ? self : this, function (Frames, FaceDetect) {
  'use strict';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ── 안경 놓을 자리 ──────────────────────────────────────────────────
   * fit = { scale: 테 크기 배율, dy: 렌즈 박스 중심이 눈동자 선보다 아래로 내려간 거리(mm), dz: 홍채면에서 안경면까지 거리(mm) }
   *
   * 사진: 정면이라고 보고 고개 기울기(roll)만 반영한다.
   * 카메라 실시간(geom.pose가 있을 때): 고개를 돌리거나 숙인 만큼 안경면도 같이 돌린다. 멀리서 본다고 치면(약한 원근)
   *   안경면 위의 점 (x, y) mm 는 화면에서  원점 + s·(x·가로축 + y·세로축)  에 온다. 축의 길이가 1보다 짧아지는 만큼 납작해 보인다.
   *   안경은 눈보다 dz 만큼 앞에 있으므로 원점은 두 눈 가운데에서 얼굴 앞쪽 방향으로 dz 만큼 옮겨진다.
   *   렌즈 광학 중심은 (머리 기준으로) 눈동자 바로 앞에 둔다. */
  function frameLayout(geom, frame, fit) {
    var s = 1 / geom.mmPerPx, roll = geom.roll, cr = Math.cos(roll), sr = Math.sin(roll);
    /* 사진에서 오려 낸 그림(tex)이 있는 테는 그림 한 장이 통째로 커지고 작아지므로 코걸이 폭도 같은 비율로 바뀐다. */
    var k = (fit && fit.scale) || 1, A = frame.A * k, B = frame.B * k, DBL = frame.tex ? frame.DBL * k : frame.DBL;
    var half = (A + DBL) / 2, cy = fit && fit.dy != null ? fit.dy : 3;
    var mid = geom.mid, pose = geom.pose;
    var ax = cr, ay = sr, bx = -sr, by = cr, ox = 0, oy = 0;
    if (pose) {
      var dz = fit && fit.dz != null ? fit.dz : 16;
      ax = pose.ax; ay = pose.ay; bx = pose.bx; by = pose.by;
      ox = -pose.zx * dz * s; oy = -pose.zy * dz * s;
    }
    var det = ax * by - bx * ay, org = { x: mid.x + ox, y: mid.y + oy };
    function toPx(x, y) { return { x: org.x + (x * ax + y * bx) * s, y: org.y + (x * ay + y * by) * s }; }
    function toMm(px, py) { var dx = (px - org.x) / s, dy = (py - org.y) / s; return { x: (dx * by - dy * bx) / det, y: (dy * ax - dx * ay) / det }; }
    var lay = { s: s, roll: roll, mid: mid, org: org, m: [ax, ay, bx, by], A: A, B: B, DBL: DBL, half: half, cy: cy, frame: frame, scale: k, toPx: toPx, toMm: toMm, lenses: {} };
    ['L', 'R'].forEach(function (key) {
      var side = key === 'L' ? -1 : 1, cx = side * half;
      var out = Frames.outline(frame, k, side);
      var pupil = geom.eyes[key].pupil, ocPx = { x: pupil.x + ox, y: pupil.y + oy };
      /* 렌즈에서 광학 중심이 놓이는 자리(mm). 사진에서는 두 눈동자를 잇는 선이 가로축이라 (±눈 사이 거리/2, 0)이 그대로 나온다.
         영상에서는 머리 방향을 따로 재므로 장면마다 0.0몇 mm씩 달라지는데, 그러면 두께·무게 숫자가 흔들린다. 같은 값으로 고정한다
         (pdFit: 화면 쪽에서 붙잡아 둔 눈 사이 거리. 없으면 이 장면에서 잰 값). */
      var pup = pose ? { x: side * (geom.pdFit || geom.pdMm) / 2, y: 0 } : toMm(ocPx.x, ocPx.y);
      lay.lenses[key] = {
        side: side, cx: cx, cy: cy, outlineMm: out,
        outlinePx: out.map(function (p) { var q = toPx(cx + p[0], cy + p[1]); return [q.x, q.y]; }),
        oc: { x: pup.x - cx, y: pup.y - cy },
        pupilPx: pupil, ocPx: ocPx,
        end: Frames.endPoint(out, side, B)
      };
    });
    return lay;
  }

  /* ── 깊이 격자 ───────────────────────────────────────────────────── */
  var depthCache = {};
  function depthGrid(samples, x0, y0, x1, y1, cell, cacheKey) {
    if (cacheKey && depthCache[cacheKey]) return depthCache[cacheKey];
    var nx = Math.max(2, Math.ceil((x1 - x0) / cell) + 1), ny = Math.max(2, Math.ceil((y1 - y0) / cell) + 1);
    var data = new Float32Array(nx * ny);
    var soft = cell * cell * 0.6;
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) data[j * nx + i] = FaceDetect.depthAt(samples, x0 + i * cell, y0 + j * cell, soft);
    var g = { x0: x0, y0: y0, cell: cell, nx: nx, ny: ny, data: data };
    if (cacheKey) {
      var keys = Object.keys(depthCache);
      if (keys.length > 12) depthCache = {};
      depthCache[cacheKey] = g;
    }
    return g;
  }
  function gridAt(g, x, y) {
    var fx = (x - g.x0) / g.cell, fy = (y - g.y0) / g.cell;
    if (fx < 0) fx = 0; else if (fx > g.nx - 1.001) fx = g.nx - 1.001;
    if (fy < 0) fy = 0; else if (fy > g.ny - 1.001) fy = g.ny - 1.001;
    var i = fx | 0, j = fy | 0, tx = fx - i, ty = fy - j, o = j * g.nx + i, d = g.data;
    return (d[o] * (1 - tx) + d[o + 1] * tx) * (1 - ty) + (d[o + g.nx] * (1 - tx) + d[o + g.nx + 1] * tx) * ty;
  }

  /* 깊이에 따른 추가 축소 계수. D: 각막 꼭짓점 뒤 깊이(mm). 홍채면(D = eyeOffset)에서 1 */
  function depthFactor(cfg, D) {
    return clamp((cfg.c0 - D * cfg.fk) / cfg.c1, 0.75, 1.7);
  }
  function depthConfig(vdEff, eyeOffset, se) {
    var fk = se / 1000;
    return { fk: fk, c0: 1 - vdEff * fk, c1: 1 - (vdEff + eyeOffset) * fk };
  }

  var srcCache = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function sourceData(canvas) {
    if (srcCache && srcCache.has(canvas)) return srcCache.get(canvas);
    var d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
    if (srcCache) srcCache.set(canvas, d);
    return d;
  }
  function forgetSource(canvas) { if (srcCache) srcCache.delete(canvas); }

  var maskCanvas = null;
  /* 렌즈 한 알 안쪽을 다시 그린다.
   *   job = { poly: 렌즈 테두리(px), c: 광학 중심(px), inv: 역배율 행렬[4], depth: {grid, cfg} | null, ox, oy }
   *   src 가 그림 전체가 아니라 일부(W×H 크기의 창)일 때는 그 창의 왼쪽 위 자리를 ox, oy 로 준다. 좌표는 모두 그림 전체 기준이다. */
  function warpLens(ctx, src, W, H, job) {
    var ox = job.ox || 0, oy = job.oy || 0;
    var poly = job.poly, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, i;
    if (ox || oy) poly = poly.map(function (p) { return [p[0] - ox, p[1] - oy]; });
    for (i = 0; i < poly.length; i++) {
      if (poly[i][0] < minX) minX = poly[i][0]; if (poly[i][0] > maxX) maxX = poly[i][0];
      if (poly[i][1] < minY) minY = poly[i][1]; if (poly[i][1] > maxY) maxY = poly[i][1];
    }
    var x0 = clamp(Math.floor(minX) - 1, 0, W - 1), y0 = clamp(Math.floor(minY) - 1, 0, H - 1);
    var x1 = clamp(Math.ceil(maxX) + 1, 0, W), y1 = clamp(Math.ceil(maxY) + 1, 0, H);
    var w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) return;
    if (!maskCanvas) maskCanvas = document.createElement('canvas');
    maskCanvas.width = w; maskCanvas.height = h;
    var mctx = maskCanvas.getContext('2d', { willReadFrequently: true });
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = '#fff'; mctx.beginPath();
    for (i = 0; i < poly.length; i++) { if (i) mctx.lineTo(poly[i][0] - x0, poly[i][1] - y0); else mctx.moveTo(poly[i][0] - x0, poly[i][1] - y0); }
    mctx.closePath(); mctx.fill();
    var mask = mctx.getImageData(0, 0, w, h).data;
    var out = ctx.createImageData(w, h), od = out.data, sd = src.data;
    var cx = job.c.x - ox, cy = job.c.y - oy, a0 = job.inv[0], a1 = job.inv[1], a2 = job.inv[2], a3 = job.inv[3];
    var gx = cx + ox, gy = cy + oy;                       // 깊이 격자는 그림 전체 좌표로 읽는다
    var dep = job.depth, grid = dep && dep.grid, cfg = dep && dep.cfg;
    var Wm = W - 1.001, Hm = H - 1.001;
    for (var j = 0; j < h; j++) {
      var py = y0 + j;
      for (i = 0; i < w; i++) {
        var o = (j * w + i) * 4, a = mask[o + 3], px = x0 + i, si = (py * W + px) * 4;
        if (a === 0) { od[o] = sd[si]; od[o + 1] = sd[si + 1]; od[o + 2] = sd[si + 2]; od[o + 3] = 255; continue; }
        var dx = px + 0.5 - cx, dy = py + 0.5 - cy;
        var ux = a0 * dx + a1 * dy, uy = a2 * dx + a3 * dy, k = 1;
        if (grid) {
          k = depthFactor(cfg, gridAt(grid, gx + ux, gy + uy));
          k = depthFactor(cfg, gridAt(grid, gx + ux * k, gy + uy * k));
        }
        var sx = cx + ux * k - 0.5, sy = cy + uy * k - 0.5;
        if (sx < 0) sx = 0; else if (sx > Wm) sx = Wm;
        if (sy < 0) sy = 0; else if (sy > Hm) sy = Hm;
        var ix = sx | 0, iy = sy | 0, tx = sx - ix, ty = sy - iy;
        var p = (iy * W + ix) * 4, q = p + W * 4;
        var w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        var r = sd[p] * w00 + sd[p + 4] * w10 + sd[q] * w01 + sd[q + 4] * w11;
        var g = sd[p + 1] * w00 + sd[p + 5] * w10 + sd[q + 1] * w01 + sd[q + 5] * w11;
        var b = sd[p + 2] * w00 + sd[p + 6] * w10 + sd[q + 2] * w01 + sd[q + 6] * w11;
        if (a === 255) { od[o] = r; od[o + 1] = g; od[o + 2] = b; }
        else { var f = a / 255; od[o] = sd[si] + (r - sd[si]) * f; od[o + 1] = sd[si + 1] + (g - sd[si + 1]) * f; od[o + 2] = sd[si + 2] + (b - sd[si + 2]) * f; }
        od[o + 3] = 255;
      }
    }
    ctx.putImageData(out, x0 + ox, y0 + oy);
  }

  /* ── 안경테 그리기 (좌표 단위 mm) ────────────────────────────────── */
  function rgba(hex, a) {
    if (hex.charAt(0) !== '#') return hex;
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function trace(ctx, pts, ox, oy) {
    ctx.beginPath();
    for (var i = 0; i < pts.length; i++) { if (i) ctx.lineTo(ox + pts[i][0], oy + pts[i][1]); else ctx.moveTo(ox + pts[i][0], oy + pts[i][1]); }
    ctx.closePath();
  }

  var tortoiseTile = null;
  function tortoisePattern(ctx, col) {
    if (typeof document === 'undefined') return col.base;
    if (!tortoiseTile) {
      var c = document.createElement('canvas'); c.width = c.height = 96;
      var t = c.getContext('2d'), seed = 20261221;
      function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
      t.fillStyle = col.base; t.fillRect(0, 0, 96, 96);
      for (var i = 0; i < 46; i++) {
        var x = rnd() * 96, y = rnd() * 96, r = 5 + rnd() * 13, dark = rnd() > 0.52;
        for (var ox = -96; ox <= 96; ox += 96) for (var oy = -96; oy <= 96; oy += 96) {
          var g = t.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
          g.addColorStop(0, dark ? 'rgba(28,14,6,0.85)' : 'rgba(214,146,62,0.80)');
          g.addColorStop(1, dark ? 'rgba(28,14,6,0)' : 'rgba(214,146,62,0)');
          t.fillStyle = g; t.beginPath(); t.ellipse(x + ox, y + oy, r, r * (0.55 + rnd() * 0.4), rnd() * 3, 0, Math.PI * 2); t.fill();
        }
      }
      tortoiseTile = c;
    }
    var pat = ctx.createPattern(tortoiseTile, 'repeat');
    if (pat && pat.setTransform && typeof DOMMatrix !== 'undefined') pat.setTransform(new DOMMatrix().scale(0.11));
    return pat || col.base;
  }

  function metalGradient(ctx, col, yTop, yBot) {
    var g = ctx.createLinearGradient(0, yTop, 0, yBot);
    g.addColorStop(0, col.hi); g.addColorStop(0.34, col.base); g.addColorStop(0.72, col.lo); g.addColorStop(1, col.base);
    return g;
  }

  /* 테두리의 코 쪽 가장자리 x (박스 중심 좌표, 주어진 높이 yRel 에서) */
  function nasalX(out, side, yRel) {
    var best = null;
    for (var i = 0; i < out.length; i++) {
      var p = out[i], q = out[(i + 1) % out.length];
      if ((p[1] - yRel) * (q[1] - yRel) > 0 || p[1] === q[1]) continue;
      var x = p[0] + (q[0] - p[0]) * (yRel - p[1]) / (q[1] - p[1]);
      if (best === null || side * x < side * best) best = x;
    }
    return best === null ? -side * 20 : best;
  }

  /* 안경 전체를 그린다.
   *   o = { temples: {L:{x,y}, R:{x,y}} (px) | null, shadow, edgeBand, fx: {L: {et: [mm...]}, R: {...}} } */
  function drawGlasses(ctx, lay, colorKey, o) {
    o = o || {};
    var frame = lay.frame, rim = frame.rim, col = Frames.COLORS[colorKey] || Frames.COLORS[frame.colors[0]];
    var metalCol = Frames.COLORS[frame.metal || (col.kind === 'metal' ? colorKey : 'silver')] || Frames.COLORS.silver;
    var A = lay.A, B = lay.B, cy = lay.cy, s = lay.s, Lz = lay.lenses.L, Rz = lay.lenses.R;
    var acetate = rim.type === 'acetate', brow = rim.type === 'brow', none = rim.type === 'none';
    var frontCol = (acetate || brow) ? col : (col.kind === 'metal' ? col : metalCol);
    var yTop = cy - B / 2 - 4, yBot = cy + B / 2 + 4;
    /* 매장 안경테는 사진에서 오려 낸 앞면 그림(shop.js 의 tex)을 그대로 올린다. 그림이 아직 풀리지 않았으면 아래의 선 그림이 나온다. */
    var tex = frame.tex && frame.tex.img ? frame.tex : null, tk = lay.scale || 1;

    ctx.save();
    ctx.transform(lay.m[0] * s, lay.m[1] * s, lay.m[2] * s, lay.m[3] * s, lay.org.x, lay.org.y);     // 안경면(mm) → 화면(px)
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';

    function base() {
      if (frontCol.kind === 'tortoise') return tortoisePattern(ctx, frontCol);
      if (frontCol.kind === 'metal') return metalGradient(ctx, frontCol, yTop + 3, yBot - 3);
      return frontCol.base;
    }
    var metalStyle = metalGradient(ctx, col.kind === 'metal' ? col : metalCol, yTop + 3, yBot - 3);

    /* 1. 안경다리 */
    if (o.temples) {
      ['L', 'R'].forEach(function (key) {
        var lz = lay.lenses[key], side = lz.side, t = o.temples[key];
        if (!t) return;
        var st = { x: lz.cx + lz.end[0] + side * 2.6, y: cy + lz.end[1] };
        if (tex) st = { x: side * (tex.end[0] - 1.6) * tk, y: cy + tex.end[1] * tk };      // 그림 속 엔드피스 끝의 조금 안쪽에서 나온다
        var en = lay.toMm(t.x, t.y);
        if (side * en.x < side * st.x + 1.2) return;
        var ey = st.y + (en.y - st.y) * 0.55, h1 = tex ? tex.templeH * tk : ((acetate || brow) ? 3.2 : 1.5), h2 = h1 * 0.55, ex = en.x + side * 1.5;
        ctx.beginPath();
        ctx.moveTo(st.x, st.y - h1 / 2); ctx.lineTo(ex, ey - h2 / 2); ctx.lineTo(ex, ey + h2 / 2); ctx.lineTo(st.x, st.y + h1 / 2); ctx.closePath();
        ctx.fillStyle = tex ? 'rgb(' + tex.temple.join(',') + ')' : base(); ctx.fill();
        var tg = ctx.createLinearGradient(st.x, 0, ex, 0);
        tg.addColorStop(0, 'rgba(0,0,0,0.05)'); tg.addColorStop(1, 'rgba(0,0,0,0.38)');
        ctx.fillStyle = tg; ctx.fill();
      });
    }

    /* 2. 렌즈 효과: 가장자리 두께 띠(반사·코팅·색은 12/22 결정으로 그리지 않는다) */
    ['L', 'R'].forEach(function (key) {
      var lz = lay.lenses[key], out = lz.outlineMm, n = out.length, i;
      ctx.save();
      trace(ctx, out, lz.cx, cy); ctx.clip();
      var fx = o.fx && o.fx[key];
      if (o.edgeBand && fx && fx.et) {
        ctx.lineCap = 'butt';
        var bucket = function (e) { return Math.max(0, Math.min(7, Math.round((e - 1.6) / 0.9))); };
        for (var pass = 0; pass < 2; pass++) {
          i = 0;
          while (i < n) {
            var b = bucket(fx.et[i]), j = i;
            while (j < n && bucket(fx.et[j]) === b) j++;
            if (b > 0) {
              var e = 1.6 + b * 0.9;
              var width = pass === 0 ? clamp((e - 1.2) * 0.46, 0, 3.6) : clamp((e - 1.2) * 0.16, 0, 1.3);
              var alpha = pass === 0 ? clamp((e - 1.6) / 9, 0, 0.30) : clamp((e - 1.6) / 7, 0, 0.42);
              ctx.strokeStyle = 'rgba(244,250,252,' + alpha.toFixed(3) + ')';
              ctx.lineWidth = width * 2;
              ctx.beginPath();
              for (var m = i; m <= j; m++) { var p = out[m % n]; if (m === i) ctx.moveTo(lz.cx + p[0], cy + p[1]); else ctx.lineTo(lz.cx + p[0], cy + p[1]); }
              ctx.stroke();
            }
            i = j;
          }
        }
        ctx.lineCap = 'round';
      }
      ctx.restore();
      ctx.strokeStyle = none ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = none ? 0.34 : 0.2;
      trace(ctx, out, lz.cx, cy); ctx.stroke();
      if (none) {
        ctx.strokeStyle = 'rgba(30,40,48,0.22)'; ctx.lineWidth = 0.16;
        trace(ctx, Frames.offsetPoly(out, 0.25), lz.cx, cy); ctx.stroke();
      }
    });

    var yU = -0.30 * B, yL = 0.03 * B, yM = -0.13 * B;
    var xu = Rz.cx + nasalX(Rz.outlineMm, 1, yU), xl = Rz.cx + nasalX(Rz.outlineMm, 1, yL), xm = Rz.cx + nasalX(Rz.outlineMm, 1, yM);

    /* 3. 코받침 (금속 브리지) */
    if (frame.bridge === 'metal') {
      [-1, 1].forEach(function (side) {
        var px = side * (lay.DBL / 2 - 3.3), py = cy + B * 0.17;
        ctx.strokeStyle = metalStyle; ctx.lineWidth = 0.5;
        ctx.beginPath(); ctx.moveTo(side * (xl + 0.2), cy + yL); ctx.quadraticCurveTo(side * (xl - 1.4), cy + B * 0.12, px, py - 2.2); ctx.stroke();
        ctx.save(); ctx.translate(px, py); ctx.rotate(side * 0.32);
        ctx.fillStyle = 'rgba(255,255,255,0.24)'; ctx.strokeStyle = 'rgba(255,255,255,0.60)'; ctx.lineWidth = 0.22;
        ctx.beginPath(); ctx.ellipse(0, 0, 2.0, 3.8, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
      });
    }

    /* 4-가. 사진에서 오려 낸 앞면: 얼굴에 지는 그림자(미리 문대 둔 작은 그림)를 먼저 그리고 그 위에 올린다 */
    if (tex) {
      var tw = tex.w / tex.s * tk, thh = tex.h / tex.s * tk, tx = -tex.cx / tex.s * tk, ty = cy - tex.cy / tex.s * tk;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      var shd = tex.sh;
      if (o.shadow && shd && shd.img) {
        ctx.globalAlpha = 0.36 * (shd.a || 1);
        ctx.drawImage(shd.img, tx - shd.pad * tk, ty - shd.pad * tk + 1.1, shd.w / shd.s * tk, shd.h / shd.s * tk);
        ctx.globalAlpha = 1;
      }
      /* 비치는 테는 그림의 색이 '빛이 통과하는 비율'이다: 아래 얼굴에 곱하고, 반짝임만 그 위에 얹는다 */
      if (tex.mode === 'multiply') ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(tex.img, tx, ty, tw, thh);
      ctx.globalCompositeOperation = 'source-over';
      if (tex.hi && tex.hi.img) ctx.drawImage(tex.hi.img, tx, ty, tw, thh);
      ctx.restore();
      return;
    }

    /* 4. 그림자를 켜고 앞면을 그린다 */
    function shadowOn() {
      if (!o.shadow) return;
      ctx.shadowColor = 'rgba(38,20,10,0.34)'; ctx.shadowBlur = 2.4 * s; ctx.shadowOffsetX = -Math.sin(lay.roll) * 1.1 * s; ctx.shadowOffsetY = Math.cos(lay.roll) * 1.1 * s;
    }
    function shadowOff() { ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0; }

    /* 브리지 */
    if (frame.bridge === 'metal') {
      shadowOn();
      ctx.strokeStyle = metalStyle; ctx.lineWidth = none ? 1.1 : 1.3;
      ctx.beginPath(); ctx.moveTo(-xm - 0.4, cy + yM); ctx.quadraticCurveTo(0, cy + yM - 2.4, xm + 0.4, cy + yM); ctx.stroke();
      shadowOff();
    } else {
      var ov = -rim.w * 0.3, th = rim.w * 1.25;        // 브리지 양 끝은 림 띠 안에서 끝나야 렌즈 안으로 삐져나오지 않는다
      shadowOn();
      ctx.beginPath();
      ctx.moveTo(-xu - ov, cy + yU);
      ctx.quadraticCurveTo(0, cy + yU - 1.3, xu + ov, cy + yU);
      ctx.lineTo(xl + ov, cy + yL);
      if (frame.bridge === 'keyhole') {
        ctx.bezierCurveTo(xl * 0.62, cy + yL - 1.0, xl * 0.5, cy + yU + th + 2.6, 0, cy + yU + th);
        ctx.bezierCurveTo(-xl * 0.5, cy + yU + th + 2.6, -xl * 0.62, cy + yL - 1.0, -xl - ov, cy + yL);
      } else {
        ctx.bezierCurveTo(xl * 0.55, cy + yU + th + 0.6, -xl * 0.55, cy + yU + th + 0.6, -xl - ov, cy + yL);
      }
      ctx.closePath();
      ctx.fillStyle = base(); ctx.fill();
      shadowOff();
      ctx.strokeStyle = rgba(frontCol.hi, 0.45); ctx.lineWidth = rim.w * 0.22;
      if (frontCol.kind === 'clear') ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.moveTo(-xu, cy + yU + rim.w * 0.3); ctx.quadraticCurveTo(0, cy + yU - 1.0 + rim.w * 0.3, xu, cy + yU + rim.w * 0.3); ctx.stroke();
    }

    /* 림(렌즈 테두리)과 엔드피스 */
    ['L', 'R'].forEach(function (key) {
      var lz = lay.lenses[key], out = lz.outlineMm, side = lz.side;
      var ex = lz.cx + lz.end[0], ey = cy + lz.end[1];

      if (acetate || brow) {                                   // 엔드피스(뿔테)
        shadowOn();
        ctx.fillStyle = base();
        ctx.beginPath();
        ctx.moveTo(ex - side * 1.2, ey - 2.3); ctx.lineTo(ex + side * 2.9, ey - 1.8);
        ctx.quadraticCurveTo(ex + side * 3.5, ey, ex + side * 2.9, ey + 1.6); ctx.lineTo(ex - side * 1.2, ey + 2.4); ctx.closePath(); ctx.fill();
        shadowOff();
      } else {
        shadowOn();
        ctx.strokeStyle = metalStyle; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(ex - side * 0.3, ey); ctx.lineTo(ex + side * 2.8, ey - 0.2); ctx.stroke();
        shadowOff();
      }

      if (none) {                                              // 무테: 나사 자리만
        ctx.fillStyle = metalStyle;
        [[ex - side * 1.2, ey], [side * (xm + 1.3), cy + yM]].forEach(function (p) { ctx.beginPath(); ctx.arc(p[0], p[1], 0.62, 0, Math.PI * 2); ctx.fill(); });
        return;
      }

      if (brow) {                                              // 하금테: 아래 금속 + 위 뿔테
        shadowOn();
        ctx.strokeStyle = metalStyle; ctx.lineWidth = rim.w;
        trace(ctx, Frames.offsetPoly(out, rim.w / 2 - 0.4), lz.cx, cy); ctx.stroke();
        shadowOff();
        ctx.save();
        ctx.beginPath(); ctx.rect(lz.cx - A, cy - B, A * 2, B * 0.90); ctx.clip();
        shadowOn();
        ctx.strokeStyle = base(); ctx.lineWidth = rim.browW;
        trace(ctx, Frames.offsetPoly(out, rim.browW / 2 - 0.6), lz.cx, cy); ctx.stroke();
        shadowOff();
        var bg = ctx.createLinearGradient(0, cy - B / 2 - rim.browW, 0, cy - B * 0.2);
        bg.addColorStop(0, rgba(frontCol.hi, 0.55)); bg.addColorStop(1, rgba(frontCol.hi, 0));
        ctx.strokeStyle = bg; ctx.lineWidth = rim.browW * 0.26;
        trace(ctx, Frames.offsetPoly(out, rim.browW * 0.72 - 0.6), lz.cx, cy); ctx.stroke();
        ctx.restore();
      } else if (acetate) {
        var w = rim.w;
        shadowOn();
        ctx.strokeStyle = base(); ctx.lineWidth = w;
        trace(ctx, Frames.offsetPoly(out, w / 2 - 0.5), lz.cx, cy); ctx.stroke();
        shadowOff();
        var hg = ctx.createLinearGradient(0, cy - B / 2 - w, 0, cy + B * 0.12);
        if (frontCol.kind === 'clear') { hg.addColorStop(0, 'rgba(255,255,255,0.80)'); hg.addColorStop(1, 'rgba(255,255,255,0)'); }
        else { hg.addColorStop(0, rgba(frontCol.hi, 0.60)); hg.addColorStop(1, rgba(frontCol.hi, 0)); }
        ctx.strokeStyle = hg; ctx.lineWidth = w * 0.26;
        trace(ctx, Frames.offsetPoly(out, w * 0.72 - 0.5), lz.cx, cy); ctx.stroke();
        ctx.strokeStyle = frontCol.kind === 'clear' ? 'rgba(70,84,94,0.42)' : rgba(frontCol.lo, 0.55); ctx.lineWidth = 0.2;
        trace(ctx, Frames.offsetPoly(out, -0.42), lz.cx, cy); ctx.stroke();
        trace(ctx, Frames.offsetPoly(out, w - 0.58), lz.cx, cy); ctx.stroke();
      } else {                                                 // 금속테
        shadowOn();
        ctx.strokeStyle = metalStyle; ctx.lineWidth = rim.w;
        trace(ctx, Frames.offsetPoly(out, rim.w / 2 - 0.4), lz.cx, cy); ctx.stroke();
        shadowOff();
        ctx.strokeStyle = rgba((col.kind === 'metal' ? col : metalCol).lo, 0.5); ctx.lineWidth = 0.12;
        trace(ctx, Frames.offsetPoly(out, rim.w - 0.4), lz.cx, cy); ctx.stroke();
      }

      if (acetate || brow) {                                   // 장식 리벳
        ctx.fillStyle = metalGradient(ctx, Frames.COLORS.silver, ey - 1.5, ey + 1.5);
        ctx.beginPath(); ctx.arc(ex + side * 0.9, ey - 0.75, 0.36, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(ex + side * 0.9, ey + 0.65, 0.36, 0, Math.PI * 2); ctx.fill();
      }
    });

    ctx.restore();
  }

  /* 눈 윤곽선(겹쳐 보기용) */
  function drawContour(ctx, pts, color, width, dash) {
    if (!pts || pts.length < 3) return;
    ctx.save();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.setLineDash(dash || []);
    function path() {
      var n = pts.length;
      ctx.beginPath();
      ctx.moveTo((pts[0][0] + pts[n - 1][0]) / 2, (pts[0][1] + pts[n - 1][1]) / 2);
      for (var i = 0; i < n; i++) {
        var p = pts[i], q = pts[(i + 1) % n];
        ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = width + 2; path(); ctx.stroke();
    ctx.strokeStyle = color; ctx.lineWidth = width; path(); ctx.stroke();
    ctx.restore();
  }

  /* 안경테 미리보기(선택 버튼용) */
  function drawThumb(canvas, frame, colorKey) {
    var cw = canvas.width, ch = canvas.height, ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, cw, ch);
    var total = 2 * frame.A + frame.DBL + 9;
    var s = Math.min((cw - 6) / total, (ch - 6) / (frame.B + 8));
    var geom = {
      mmPerPx: 1 / s, roll: 0, mid: { x: cw / 2, y: ch / 2 - 2.2 * s },
      eyes: { L: { pupil: { x: cw / 2 - 31.5 * s, y: ch / 2 - 2.2 * s } }, R: { pupil: { x: cw / 2 + 31.5 * s, y: ch / 2 - 2.2 * s } } }
    };
    var lay = frameLayout(geom, frame, { scale: 1, dy: 2.2 });
    drawGlasses(ctx, lay, colorKey, { shadow: false, edgeBand: false });
  }

  return {
    frameLayout: frameLayout, depthGrid: depthGrid, gridAt: gridAt, depthFactor: depthFactor, depthConfig: depthConfig,
    sourceData: sourceData, forgetSource: forgetSource, warpLens: warpLens,
    drawGlasses: drawGlasses, drawContour: drawContour, drawThumb: drawThumb
  };
});
