/* charts.js — 그래프와 렌즈 단면 그림 (SVG, 라이브러리 없음)
 *
 * 도수별 축소율 선 그래프: 선 3개는 렌즈와 눈 사이 거리(8·12·16 mm)라는 순서 있는 값이라 한 색의 밝기 단계로 구분한다.
 * 마우스·터치·방향키로 십자선을 움직이면 그 도수의 값 세 개를 한 번에 보여 준다. 같은 값은 "표로 보기"에도 있다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Charts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  function el(name, attrs, text) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function fmtD(v) { return (v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' D'; }

  /* cfg = { rows: [{S, key...}], series: [{key, name, color}], now: {S, y}, label } */
  function lineChart(box, cfg) {
    var old = box.querySelector('svg'), keepIndex = box._hoverIndex;
    box.textContent = '';
    var W = Math.max(300, Math.round(box.clientWidth || 520));
    var H = Math.round(Math.min(330, Math.max(240, W * 0.56)));
    var m = { l: 40, r: 58, t: 26, b: 44 }, pw = W - m.l - m.r, ph = H - m.t - m.b;
    var rows = cfg.rows, series = cfg.series, xMax = cfg.xMax || 12, top = 0;
    rows.forEach(function (r) { series.forEach(function (s) { if (r[s.key] > top) top = r[s.key]; }); });
    var yMax = Math.max(5, Math.ceil(top / 5) * 5);
    function X(S) { return m.l + (-S / xMax) * pw; }
    function Y(v) { return m.t + ph - (v / yMax) * ph; }

    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', tabindex: '0', 'aria-label': cfg.label });
    for (var v = 0; v <= yMax; v += 5) {
      svg.appendChild(el('line', { class: v === 0 ? 'axisline' : 'gridline', x1: m.l, x2: m.l + pw, y1: Y(v), y2: Y(v) }));
      svg.appendChild(el('text', { class: 'tick', x: m.l - 8, y: Y(v) + 4, 'text-anchor': 'end' }, v + '%'));
    }
    for (var d = 0; d <= xMax; d += 2) {
      svg.appendChild(el('line', { class: 'axisline', x1: X(-d), x2: X(-d), y1: Y(0), y2: Y(0) + 4 }));
      svg.appendChild(el('text', { class: 'tick', x: X(-d), y: Y(0) + 18, 'text-anchor': 'middle' }, d === 0 ? '0' : '−' + d));
    }
    svg.appendChild(el('text', { x: m.l - 30, y: 12 }, '눈 축소율'));
    svg.appendChild(el('text', { x: m.l + pw / 2, y: H - 6, 'text-anchor': 'middle' }, '근시 도수 (D)'));
    svg.appendChild(el('text', { x: W - 2, y: 12, 'text-anchor': 'end' }, '렌즈~눈 거리'));

    var last = rows[rows.length - 1];
    series.forEach(function (s) {
      var dpath = '';
      rows.forEach(function (r, i) { dpath += (i ? 'L' : 'M') + X(r.S).toFixed(1) + ' ' + Y(r[s.key]).toFixed(1); });
      svg.appendChild(el('path', { class: 'series', d: dpath, style: 'stroke:' + s.color }));
      svg.appendChild(el('text', { class: 'endlabel', x: X(last.S) + 8, y: Y(last[s.key]) + 4 }, s.name));
    });

    var cross = el('line', { class: 'cross', y1: m.t, y2: Y(0), visibility: 'hidden' });
    svg.appendChild(cross);
    var dots = series.map(function (s) {
      var c = el('circle', { class: 'hoverdot', r: 4.5, style: 'fill:' + s.color, visibility: 'hidden' });
      svg.appendChild(c); return c;
    });

    if (cfg.now) {
      var nx = X(cfg.now.S), ny = Y(Math.min(cfg.now.y, yMax));
      svg.appendChild(el('circle', { class: 'now-ring', cx: nx, cy: ny, r: 5.5 }));
      var anchor = nx > m.l + pw - 70 ? 'end' : (nx < m.l + 60 ? 'start' : 'middle');
      var ly = ny - 12 < m.t + 10 ? ny + 20 : ny - 12;
      svg.appendChild(el('text', { class: 'now-label', x: nx + (anchor === 'end' ? -9 : anchor === 'start' ? 9 : 0), y: ly, 'text-anchor': anchor }, '지금 ' + cfg.now.y.toFixed(1) + '%'));
    }
    var hit = el('rect', { x: m.l, y: m.t, width: pw, height: ph + 20, fill: 'transparent' });
    svg.appendChild(hit);
    box.appendChild(svg);

    var tip = document.createElement('div');
    tip.className = 'tooltip'; tip.hidden = true;
    box.appendChild(tip);

    function show(index) {
      index = Math.max(0, Math.min(rows.length - 1, index));
      box._hoverIndex = index;
      var r = rows[index], x = X(r.S);
      cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('visibility', 'visible');
      tip.textContent = '';
      var title = document.createElement('div'); title.className = 'tt-title'; title.textContent = fmtD(r.S); tip.appendChild(title);
      for (var i = series.length - 1; i >= 0; i--) {
        var s = series[i];
        dots[i].setAttribute('cx', x); dots[i].setAttribute('cy', Y(r[s.key])); dots[i].setAttribute('visibility', 'visible');
        var row = document.createElement('div'); row.className = 'tt-row';
        var key = document.createElement('span'); key.className = 'tt-key'; key.style.borderTopColor = s.color;
        var val = document.createElement('span'); val.className = 'tt-val'; val.textContent = r[s.key].toFixed(1) + '%';
        var name = document.createElement('span'); name.className = 'tt-name'; name.textContent = '거리 ' + s.name;
        row.appendChild(key); row.appendChild(val); row.appendChild(name); tip.appendChild(row);
      }
      tip.hidden = false;
      var scale = box.clientWidth / W, px = x * scale, tw = tip.offsetWidth || 160;
      var left = px + 14; if (left + tw > box.clientWidth) left = px - tw - 14;
      tip.style.left = Math.max(0, left) + 'px'; tip.style.top = (m.t * scale + 4) + 'px';
    }
    function hide() {
      box._hoverIndex = null; tip.hidden = true; cross.setAttribute('visibility', 'hidden');
      dots.forEach(function (c) { c.setAttribute('visibility', 'hidden'); });
    }
    function indexAt(clientX) {
      var rect = svg.getBoundingClientRect(), x = (clientX - rect.left) * (W / rect.width);
      return Math.round(((x - m.l) / pw) * xMax / 0.25);
    }
    svg.addEventListener('pointermove', function (e) { show(indexAt(e.clientX)); });
    svg.addEventListener('pointerdown', function (e) { show(indexAt(e.clientX)); });
    svg.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('focus', function () { if (box._hoverIndex == null) show(cfg.now ? Math.round(-cfg.now.S / 0.25) : 16); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', function (e) {
      var i = box._hoverIndex == null ? 16 : box._hoverIndex;
      if (e.key === 'ArrowRight') { show(i + 1); e.preventDefault(); }
      else if (e.key === 'ArrowLeft') { show(i - 1); e.preventDefault(); }
      else if (e.key === 'Escape') hide();
    });
    if (old && keepIndex != null && document.activeElement === old) { svg.focus(); show(keepIndex); }
  }

  /* 렌즈 가로 단면(위에서 본 모습). 위쪽이 앞면(보는 사람 쪽), 아래쪽이 뒷면(눈 쪽).
   * pts: [{x: 코 쪽 − … 귀 쪽 + (mm), zf: 앞면, zb: 뒷면}], span: {min, max}(mm), zMax(mm), sc(px/mm) */
  function sectionSvg(pts, span, zMax, sc) {
    var pad = 2, W = Math.ceil((span.max - span.min) * sc + pad * 2), H = Math.ceil(zMax * sc + pad * 2);
    var svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, 'aria-hidden': 'true' });
    if (!pts.length) return svg;
    var d = '', i;
    for (i = 0; i < pts.length; i++) d += (i ? 'L' : 'M') + (pad + (pts[i].x - span.min) * sc).toFixed(1) + ' ' + (pad + pts[i].zf * sc).toFixed(1);
    for (i = pts.length - 1; i >= 0; i--) d += 'L' + (pad + (pts[i].x - span.min) * sc).toFixed(1) + ' ' + (pad + pts[i].zb * sc).toFixed(1);
    svg.appendChild(el('path', { class: 'sect-fill', d: d + 'Z', 'stroke-linejoin': 'round' }));
    return svg;
  }

  /* 난시 축 표시(마주 보는 사람 기준, 오른쪽이 0°, 반시계 방향) */
  function axisDial(svg, axes) {
    svg.textContent = '';
    var cx = 60, cy = 58, r = 46;
    svg.appendChild(el('path', { d: 'M' + (cx - r) + ' ' + cy + 'A' + r + ' ' + r + ' 0 0 1 ' + (cx + r) + ' ' + cy, fill: 'none', stroke: 'var(--axis)', 'stroke-width': 1.5 }));
    for (var a = 0; a <= 180; a += 30) {
      var t = a * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
      svg.appendChild(el('line', { x1: cx + c * r, y1: cy - s * r, x2: cx + c * (r - 5), y2: cy - s * (r - 5), stroke: 'var(--axis)', 'stroke-width': 1.2 }));
    }
    [[0, '0'], [90, '90'], [180, '180']].forEach(function (p) {
      var t = p[0] * Math.PI / 180;
      svg.appendChild(el('text', { x: cx + Math.cos(t) * (r + 9), y: cy - Math.sin(t) * (r + 9) + (p[0] === 90 ? 2 : 3), 'text-anchor': 'middle', 'font-size': 9, fill: 'var(--ink-3)', 'font-family': 'var(--font-body)', 'font-weight': 600 }, p[1]));
    });
    axes.forEach(function (ax) {
      var t = ax.deg * Math.PI / 180;
      svg.appendChild(el('line', { x1: cx, y1: cy, x2: cx + Math.cos(t) * (r - 7), y2: cy - Math.sin(t) * (r - 7), stroke: 'var(--pop-ink)', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-dasharray': ax.dash ? '4 3' : '' }));
    });
    svg.appendChild(el('circle', { cx: cx, cy: cy, r: 2.6, fill: 'var(--ink)' }));
  }

  return { lineChart: lineChart, sectionSvg: sectionSvg, axisDial: axisDial, fmtD: fmtD };
});
