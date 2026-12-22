/* skin.js — 얼굴 그림 다듬기(잡티·요철을 눌러 매끈하게)
 *
 * 얼굴 윤곽 안쪽에서 눈·눈썹·입술을 뺀 곳만 고친다. 흐리게 만든 그림과 원래 그림을 비교해
 * 차이가 작은 곳(잡티, 모공, 얼룩)은 흐린 쪽으로 바꾸고, 차이가 큰 곳(콧볼, 머리카락, 윤곽선)은 그대로 둔다.
 * 사진은 한 번, 카메라는 장면마다 부른다(얼굴 둘레만 작은 크기로 처리해서 가볍다).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Skin = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var cv = {};
  function canvas(name, w, h) {
    var c = cv[name] || (cv[name] = document.createElement('canvas'));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return c;
  }
  function grow(pts, k) {
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= pts.length; cy /= pts.length;
    return pts.map(function (p) { return [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]; });
  }
  function fillPoly(ctx, pts, ox, oy, s) {
    ctx.beginPath();
    pts.forEach(function (p, i) { var x = (p[0] - ox) * s, y = (p[1] - oy) * s; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath(); ctx.fill();
  }
  /* 절반씩 줄였다가 한 번에 키워서 흐리게 한다(어느 브라우저에서나 되는 방법). steps = 절반으로 줄이는 횟수 */
  function blurInto(dst, src, w, h, steps, tag) {
    var cur = src, cw = w, ch = h;
    for (var i = 0; i < steps; i++) {
      var nw = Math.max(2, Math.round(cw / 2)), nh = Math.max(2, Math.round(ch / 2));
      var c = canvas(tag + i, nw, nh), x = c.getContext('2d');
      x.clearRect(0, 0, nw, nh);
      x.imageSmoothingEnabled = true; x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
      cur = c; cw = nw; ch = nh;
    }
    var d = dst.getContext('2d', { willReadFrequently: true });
    d.clearRect(0, 0, w, h);
    d.imageSmoothingEnabled = true; d.imageSmoothingQuality = 'high';
    d.drawImage(cur, 0, 0, cw, ch, 0, 0, w, h);
    return d;
  }

  /* 덧그릴 조각을 만든다(그리지는 않는다). src: 원래 그림, geom: 얼굴 기준점(mesh 필요), strength: 0~1, maxFace: 처리할 때 얼굴 폭의 최대 화소 수
   * → { canvas, cw, ch, x, y, w, h }: canvas 의 (0,0,cw,ch)를 원래 그림의 (x,y,w,h)에 덧그리면 된다. 못 만들면 null */
  function patch(dst, geom, strength, maxFace) {
    var m = geom && geom.mesh;
    if (!m || !m.oval || !(strength > 0) || typeof document === 'undefined') return null;
    var W = dst.width, H = dst.height, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    m.oval.forEach(function (p) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
    var fw = x1 - x0;
    if (!(fw > 24) || !(y1 - y0 > 24)) return null;
    var pad = fw * 0.04;
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(W, Math.ceil(x1 + pad)); y1 = Math.min(H, Math.ceil(y1 + pad));
    var rw = x1 - x0, rh = y1 - y0;
    if (rw < 8 || rh < 8) return null;
    var s = Math.min(1, (maxFace || 640) / fw), w = Math.max(8, Math.round(rw * s)), h = Math.max(8, Math.round(rh * s));
    var sx = w / rw, sy = h / rh;

    var work = canvas('work', w, h), wx = work.getContext('2d', { willReadFrequently: true });
    wx.imageSmoothingEnabled = true; wx.imageSmoothingQuality = 'high';
    wx.drawImage(dst, x0, y0, rw, rh, 0, 0, w, h);
    var steps = Math.max(2, Math.min(6, Math.round(Math.log(fw * s * 0.028) / Math.LN2)));
    var bx = blurInto(canvas('blur', w, h), work, w, h, steps, 'b');

    /* 고칠 범위: 얼굴 윤곽 안, 눈·눈썹·입술 밖. 가장자리는 부드럽게 */
    var mk = canvas('mask', w, h), mx = mk.getContext('2d');
    mx.clearRect(0, 0, w, h);
    mx.globalCompositeOperation = 'source-over'; mx.fillStyle = '#fff';
    mx.save(); mx.scale(sx / s, sy / s);
    fillPoly(mx, grow(m.oval, 0.95), x0, y0, s);
    mx.globalCompositeOperation = 'destination-out';
    ['L', 'R'].forEach(function (key) { var e = geom.eyes[key]; if (e && e.contour && e.contour.length > 5) fillPoly(mx, grow(e.contour, 1.45), x0, y0, s); });
    if (m.browA) fillPoly(mx, grow(m.browA, 1.25), x0, y0, s);
    if (m.browB) fillPoly(mx, grow(m.browB, 1.25), x0, y0, s);
    if (m.lips) fillPoly(mx, grow(m.lips, 1.15), x0, y0, s);
    mx.restore();
    mx.globalCompositeOperation = 'source-over';
    var fx = blurInto(canvas('feather', w, h), mk, w, h, Math.max(1, steps - 1), 'f');

    var O = wx.getImageData(0, 0, w, h), B = bx.getImageData(0, 0, w, h), M = fx.getImageData(0, 0, w, h);
    var o = O.data, b = B.data, mm = M.data, k = 0.8 * Math.min(1, strength), lift = 0.04 * Math.min(1, strength);
    var T1 = 10, T2 = 30;
    for (var i = 0, n = w * h * 4; i < n; i += 4) {
      var a = mm[i + 3];
      if (!a) { o[i + 3] = 0; continue; }
      var d = Math.abs((0.299 * o[i] + 0.587 * o[i + 1] + 0.114 * o[i + 2]) - (0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2]));
      var keep = d <= T1 ? 1 : (d >= T2 ? 0 : 1 - (d - T1) / (T2 - T1));
      o[i] = b[i] + (255 - b[i]) * lift; o[i + 1] = b[i + 1] + (255 - b[i + 1]) * lift; o[i + 2] = b[i + 2] + (255 - b[i + 2]) * lift;
      o[i + 3] = a * keep * k;
    }
    wx.putImageData(O, 0, 0);
    return { canvas: work, cw: w, ch: h, x: x0, y: y0, w: rw, h: rh };
  }
  function draw(ctx, p, ox, oy) { ctx.drawImage(p.canvas, 0, 0, p.cw, p.ch, p.x - (ox || 0), p.y - (oy || 0), p.w, p.h); }
  /* dst 를 그 자리에서 고친다 */
  function apply(dst, geom, strength, maxFace) {
    var p = patch(dst, geom, strength, maxFace);
    if (!p) return false;
    var dx = dst.getContext('2d');
    dx.imageSmoothingEnabled = true; dx.imageSmoothingQuality = 'high';
    draw(dx, p);
    return true;
  }

  return { apply: apply, patch: patch, draw: draw };
});
