/* frames.js — 안경테 목록과 렌즈 테두리(림) 모양
 *
 * 모든 치수는 mm. 렌즈 한 알의 테두리를 "박스 중심" 좌표(x 오른쪽, y 아래)로 만든다.
 * A = 렌즈 가로, B = 렌즈 세로, DBL = 두 렌즈 사이 거리(브리지). 안경테 안쪽에 적힌 52□18 의 52 가 A, 18 이 DBL.
 * 모양은 초타원(superellipse)에 아래로 좁아짐(taper), 귀 쪽 치켜올림(upsweep)을 더해 만든다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Frames = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 테 색상. kind: solid(뿔테 단색) / tortoise(호피) / clear(투명) / metal(금속) */
  var COLORS = {
    black:    { name: '블랙',     kind: 'solid',    base: '#17191b', hi: '#5b6168', lo: '#000000' },
    tortoise: { name: '호피',     kind: 'tortoise', base: '#5b3417', hi: '#c98a3c', lo: '#241208' },
    brown:    { name: '브라운',   kind: 'solid',    base: '#6a4530', hi: '#b08462', lo: '#352014' },
    navy:     { name: '네이비',   kind: 'solid',    base: '#1f2c44', hi: '#5c7096', lo: '#0b111d' },
    clear:    { name: '투명',     kind: 'clear',    base: 'rgba(222,229,233,0.46)', hi: 'rgba(255,255,255,0.85)', lo: 'rgba(96,110,120,0.55)' },
    gold:     { name: '골드',     kind: 'metal',    base: '#c7a04c', hi: '#f6e2ae', lo: '#775a1f' },
    silver:   { name: '실버',     kind: 'metal',    base: '#aab3b9', hi: '#f4f6f8', lo: '#586169' },
    rose:     { name: '로즈골드', kind: 'metal',    base: '#cf9884', hi: '#f8dacd', lo: '#875243' },
    gunmetal: { name: '건메탈',   kind: 'metal',    base: '#4b5258', hi: '#a3acb3', lo: '#1c2125' },
    /* 아래는 실제 상품(catalog.js)에서 쓰는 색 */
    mblack:   { name: '블랙 메탈', kind: 'metal',   base: '#26292d', hi: '#7b838a', lo: '#08090a' },
    gray:     { name: '그레이',   kind: 'solid',    base: '#4a4f55', hi: '#8f979e', lo: '#1d2024' },
    cgray:    { name: '투명 그레이', kind: 'clear', base: 'rgba(120,128,136,0.50)', hi: 'rgba(240,244,247,0.80)', lo: 'rgba(58,66,74,0.62)' },
    cbrown:   { name: '투명 브라운', kind: 'clear', base: 'rgba(160,112,78,0.52)', hi: 'rgba(250,232,214,0.80)', lo: 'rgba(92,58,36,0.62)' },
    /* 아래는 매장 안경테(shop.js)에서 쓰는 색 */
    ctaupe:   { name: '투명 토프', kind: 'clear',   base: 'rgba(126,110,98,0.55)', hi: 'rgba(238,230,222,0.80)', lo: 'rgba(66,54,46,0.66)' },
    mbrown:   { name: '브라운 메탈', kind: 'metal', base: '#4a332b', hi: '#a07f70', lo: '#1c110d' },
    cpink:    { name: '투명 핑크', kind: 'clear',   base: 'rgba(232,176,160,0.50)', hi: 'rgba(255,240,234,0.85)', lo: 'rgba(160,104,90,0.55)' }
  };

  var LIST = [
    { id: 'boston', name: '보스턴 뿔테', note: '위는 넓고 아래는 둥글게 좁아지는 모양',
      A: 49, B: 44, DBL: 21, rim: { type: 'acetate', w: 3.0 }, bridge: 'keyhole',
      shape: { nTop: 2.9, nBot: 2.25, taper: 0.15 }, colors: ['black', 'tortoise', 'clear', 'brown'] },
    { id: 'round', name: '라운드 메탈', note: '동그란 얇은 금속테',
      A: 47, B: 44, DBL: 21, rim: { type: 'metal', w: 1.2 }, bridge: 'metal',
      shape: { nTop: 2.1, nBot: 2.1, taper: 0 }, colors: ['gold', 'silver', 'gunmetal', 'rose'] },
    { id: 'wellington', name: '웰링턴 뿔테', note: '각이 살아 있는 도톰한 뿔테',
      A: 52, B: 42, DBL: 19, rim: { type: 'acetate', w: 3.8 }, bridge: 'saddle',
      shape: { nTop: 3.8, nBot: 3.0, taper: 0.17 }, colors: ['black', 'tortoise', 'navy', 'clear'] },
    { id: 'square', name: '스퀘어 메탈', note: '낮고 긴 사각 금속테',
      A: 53, B: 36, DBL: 18, rim: { type: 'metal', w: 1.3 }, bridge: 'metal',
      shape: { nTop: 5.2, nBot: 5.2, taper: 0.05 }, colors: ['gunmetal', 'silver', 'gold', 'rose'] },
    { id: 'oversize', name: '오버사이즈', note: '렌즈가 큰 투명 뿔테',
      A: 56, B: 50, DBL: 18, rim: { type: 'acetate', w: 2.6 }, bridge: 'saddle',
      shape: { nTop: 3.0, nBot: 2.4, taper: 0.10 }, colors: ['clear', 'black', 'tortoise', 'brown'] },
    { id: 'cateye', name: '캣아이', note: '귀 쪽이 위로 올라간 모양',
      A: 52, B: 40, DBL: 18, rim: { type: 'acetate', w: 3.2 }, bridge: 'saddle',
      shape: { nTop: 3.0, nBot: 2.5, taper: 0.20, upsweep: 0.22 }, colors: ['black', 'tortoise', 'brown', 'navy'] },
    { id: 'browline', name: '하금테', note: '윗부분만 뿔테, 아래는 금속',
      A: 50, B: 42, DBL: 20, rim: { type: 'brow', w: 1.1, browW: 4.0 }, bridge: 'metal', metal: 'gold',
      shape: { nTop: 3.3, nBot: 2.3, taper: 0.10 }, colors: ['black', 'tortoise', 'brown', 'navy'] },
    { id: 'rimless', name: '무테', note: '테 없이 렌즈만 보이는 안경',
      A: 52, B: 36, DBL: 18, rim: { type: 'none', w: 0 }, bridge: 'metal',
      shape: { nTop: 4.2, nBot: 3.2, taper: 0.06 }, colors: ['silver', 'gold', 'gunmetal', 'rose'] }
  ];

  /* 목록 밖의 테(실제 상품 등). 고르는 칸에는 나오지 않고 byId 로만 찾는다 */
  var EXTRA = {};
  function register(frame) { EXTRA[frame.id] = frame; return frame; }
  function unregister(id) { delete EXTRA[id]; }             // 관리자 칸에서 등록한 테를 지울 때(custom.js)
  function has(id) {
    if (Object.prototype.hasOwnProperty.call(EXTRA, id)) return true;
    for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return true;
    return false;
  }
  function byId(id) {
    for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
    if (Object.prototype.hasOwnProperty.call(EXTRA, id)) return EXTRA[id];
    return LIST[0];
  }

  function sgn(v) { return v < 0 ? -1 : 1; }
  function smooth(w) { return w * w * (3 - 2 * w); }

  /* 렌즈 테두리 점 목록을 만든다.
   *   frame : LIST 의 항목,  scale : 크기 배율(1 = 기본),
   *   side  : -1 이면 귀 쪽이 −x (화면 왼쪽 렌즈), +1 이면 귀 쪽이 +x (화면 오른쪽 렌즈)
   * 반환 [[x, y], ...] (mm, 박스 중심 기준, x 오른쪽, y 아래) — 박스 크기는 정확히 A×B */
  function outline(frame, scale, side, N) {
    var k = scale || 1;
    var A = frame.A * k, B = frame.B * k;
    /* 사진에서 딴 렌즈 윤곽(귀 쪽이 +x)이 있으면 그것을 쓴다 */
    if (frame.contour) {
      var cn = frame.contour.length, m = N || cn, pts = [];
      for (var ci = 0; ci < m; ci++) { var cp = frame.contour[Math.round(ci * cn / m) % cn]; pts.push([side * cp[0] * k, cp[1] * k]); }
      return pts;
    }
    var a = A / 2, b = B / 2, sh = frame.shape;
    var n = N || 96, raw = [];
    for (var i = 0; i < n; i++) {
      var t = 2 * Math.PI * i / n;
      var ct = Math.cos(t), st = Math.sin(t);
      var w = smooth((st + 1) / 2);                       // 0 = 맨 위, 1 = 맨 아래
      var expo = sh.nTop + (sh.nBot - sh.nTop) * w;
      var e = 2 / expo;
      var xT = a * sgn(ct) * Math.pow(Math.abs(ct), e);   // 귀 쪽이 +
      var y = b * sgn(st) * Math.pow(Math.abs(st), e);
      if (sh.taper) xT *= 1 - sh.taper * (y / b + 1) / 2; // 아래로 갈수록 좁게
      if (sh.upsweep) {                                    // 귀 쪽을 위로 치켜올림
        var u = Math.max(0, xT / a);
        y -= sh.upsweep * b * u * u;
        if (y < 0) xT += sh.upsweep * a * 0.22 * u * u * (-y / b);
      }
      raw.push([xT, y]);
    }
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (i = 0; i < n; i++) {
      if (raw[i][0] < minX) minX = raw[i][0]; if (raw[i][0] > maxX) maxX = raw[i][0];
      if (raw[i][1] < minY) minY = raw[i][1]; if (raw[i][1] > maxY) maxY = raw[i][1];
    }
    var sx = A / (maxX - minX), sy = B / (maxY - minY);
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    var out = [];
    for (i = 0; i < n; i++) out.push([side * (raw[i][0] - cx) * sx, (raw[i][1] - cy) * sy]);
    return out;
  }

  /* 다각형을 바깥(+)·안쪽(−)으로 d 만큼 민다(꼭짓점 법선 방향). 볼록에 가까운 테두리 전용. */
  function offsetPoly(pts, d) {
    var n = pts.length, out = [], area = 0, i;
    for (i = 0; i < n; i++) {
      var p = pts[i], q = pts[(i + 1) % n];
      area += p[0] * q[1] - q[0] * p[1];
    }
    var dir = area > 0 ? 1 : -1;                          // 점 순서(시계/반시계)에 따라 법선 방향 보정
    for (i = 0; i < n; i++) {
      var a = pts[(i - 1 + n) % n], c = pts[(i + 1) % n];
      var tx = c[0] - a[0], ty = c[1] - a[1];
      var len = Math.hypot(tx, ty) || 1;
      out.push([pts[i][0] + dir * (ty / len) * d, pts[i][1] - dir * (tx / len) * d]);
    }
    return out;
  }

  /* 귀 쪽 위 모서리(엔드피스가 붙는 자리)를 찾는다. side 는 outline 과 같다. */
  function endPoint(pts, side, B) {
    var best = null, bestV = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      if (p[1] > -0.12 * B || p[1] < -0.42 * B) continue;
      var v = side * p[0];
      if (v > bestV) { bestV = v; best = p; }
    }
    return best || [side * 20, -8];
  }

  return { LIST: LIST, COLORS: COLORS, byId: byId, has: has, register: register, unregister: unregister, outline: outline, offsetPoly: offsetPoly, endPoint: endPoint };
});
