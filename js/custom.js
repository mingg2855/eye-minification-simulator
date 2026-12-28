/* custom.js — 관리자 칸에서 사진으로 등록한 안경(12/28)
 *
 * 더보기 → 관리자 → "새 안경 등록"에서 정면 사진을 고르면 cutout.js 가 테 앞면을 오려 내고, 그 결과를 여기서 이 기기(브라우저)에 저장한다.
 * 저장한 테는 shop.js(안경)나 sun.js(선글라스) 목록의 뒤에 붙어서, 고르는 줄·어울리는 순서·찍은 뒤 화면에 처음부터 있던 테와 똑같이 나온다.
 * 저장소에서 읽은 것은 믿을 수 있는 값이 아니므로 칸마다 종류와 범위를 다시 보고(clean), 맞지 않는 것은 버린다.
 * 그림(tex.src)은 data: 주소의 그림만 받는다. 서버로 보내는 것은 없다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'), require('./shop.js'), require('./sun.js'));
  else root.Custom = factory(root.Frames, root.Shop, root.Sun);
})(typeof self !== 'undefined' ? self : this, function (Frames, Shop, Sun) {
  'use strict';
  var KEY = 'eyeMinifSim.customFrames', MAX = 24, N = 96, TINTS = ['smoke', 'brown', 'green'];
  var data = { n: 1, list: [] }, store = null;
  var api = { KEY: KEY, MAX: MAX, onTex: null };

  function num(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi; }
  function text(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''; }
  function pic(v, max) { return typeof v === 'string' && v.length <= max && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/]+=*$/.test(v); }
  function listOf(wear) { return wear === 'sun' ? (Sun ? Sun.LIST : null) : (Shop ? Shop.LIST : null); }

  /* 등록할 값 또는 저장소에서 읽은 값 → 목록에 넣을 수 있는 깨끗한 값(id 는 비워 둔다). 쓸 수 없으면 null */
  function clean(o) {
    if (!o || typeof o !== 'object') return null;
    var sun = o.wear === 'sun', i;
    if (!num(o.A, 25, 75) || !num(o.B, 15, 70) || !num(o.DBL, 4, 40) || !num(o.total, 90, 190)) return null;
    if (!Array.isArray(o.contour) || o.contour.length !== N) return null;
    var contour = [];
    for (i = 0; i < N; i++) {
      var q = o.contour[i];
      if (!Array.isArray(q) || !num(q[0], -45, 45) || !num(q[1], -45, 45)) return null;
      contour.push([q[0], q[1]]);
    }
    var t = o.tex;
    if (!t || typeof t !== 'object' || !pic(t.src, 3000000) || !num(t.w, 40, 2400) || !num(t.h, 10, 1600) || !num(t.s, 0.5, 12)) return null;
    if (!num(t.cx, 0, t.w) || !num(t.cy, 0, t.h) || !Array.isArray(t.end) || !num(t.end[0], 30, 110) || !num(t.end[1], -40, 40)) return null;
    var temple = Array.isArray(t.temple) && t.temple.length === 3 && t.temple.every(function (v) { return num(v, 0, 255); }) ? t.temple.map(Math.round) : [40, 40, 42];
    var s = t.sh, sh = s && typeof s === 'object' && pic(s.src, 1000000) && num(s.w, 10, 1200) && num(s.h, 10, 800) && num(s.s, 0.5, 6) && num(s.pad, 0, 20)
      ? { src: s.src, w: s.w, h: s.h, s: s.s, pad: s.pad } : undefined;
    var metal = !!o.rim && o.rim.type === 'metal', lens = null;
    if (sun) {
      var L = o.lens && typeof o.lens === 'object' ? o.lens : {};
      lens = { tint: TINTS.indexOf(L.tint) >= 0 ? L.tint : 'smoke', dens: num(L.dens, 20, 90) ? Math.round(L.dens / 5) * 5 : 70, mirror: '' };
    }
    var model = text(o.model, 40), short = text(o.short, 12) || model.slice(0, 12) || (sun ? '선글라스' : '안경');
    return {
      id: '', custom: true, wear: sun ? 'sun' : 'glasses', brand: '', model: model || short, kind: sun ? '선글라스' : '안경', short: short,
      price: num(o.price, 1, 999999999) ? Math.round(o.price) : null,
      A: o.A, B: o.B, DBL: o.DBL, total: o.total, est: true,                          // 사진에서 잰 값이므로 화면에는 늘 '약'을 붙인다
      color: Object.prototype.hasOwnProperty.call(Frames.COLORS, o.color) ? o.color : 'black',
      rim: { type: metal ? 'metal' : 'acetate', w: num(o.rim && o.rim.w, 0.5, 8) ? o.rim.w : (metal ? 1.2 : 3.5) }, bridge: 'saddle',
      contour: contour, thumb: pic(o.thumb, 1000000) ? o.thumb : '', bg: /^#[0-9A-Fa-f]{6}$/.test(o.bg) ? o.bg : '#ECEEE9',
      span: num(o.span, 0.3, 1) ? o.span : 0.8, mid: num(o.mid, -30, 30) ? o.mid : 0, lens: lens,
      tex: { src: t.src, w: t.w, h: t.h, cx: t.cx, cy: t.cy, s: t.s, end: [t.end[0], t.end[1]], templeH: num(t.templeH, 0.8, 9) ? t.templeH : 3, temple: temple, sh: sh }
    };
  }
  /* 등록 전에 미리 보기: 깨끗한 값에 방금 만든 그림(캔버스)을 물려 준다 */
  function draft(raw) {
    var p = clean(raw);
    if (!p) return null;
    if (raw.tex.img) p.tex.img = raw.tex.img;
    if (p.tex.sh && raw.tex.sh && raw.tex.sh.img) p.tex.sh.img = raw.tex.sh.img;
    return p;
  }
  /* render.js 가 그리는 테. 코받침은 사진에 있는 그대로 두므로 따로 그리지 않는다(bridge 'saddle') */
  function frameOf(p) {
    var f = {
      id: p.id, name: p.model, note: p.kind, product: true, custom: true,
      A: p.A, B: p.B, DBL: p.DBL, rim: p.rim, bridge: p.bridge,
      shape: { nTop: 2.4, nBot: 2.4, taper: 0 }, contour: p.contour, colors: [p.color], tex: p.tex
    };
    if (p.wear === 'sun') { f.sun = true; f.lens = p.lens; }
    return f;
  }
  /* 저장할 값: 풀어 둔 그림(img)은 빼고 글자와 숫자만 */
  function pack(p) {
    var t = p.tex;
    return {
      id: p.id, wear: p.wear, model: p.model, short: p.short, price: p.price, A: p.A, B: p.B, DBL: p.DBL, total: p.total, color: p.color,
      rim: { type: p.rim.type, w: p.rim.w }, contour: p.contour, thumb: p.thumb, bg: p.bg, span: p.span, mid: p.mid, lens: p.lens,
      tex: { src: t.src, w: t.w, h: t.h, cx: t.cx, cy: t.cy, s: t.s, end: t.end, templeH: t.templeH, temple: t.temple,
             sh: t.sh ? { src: t.sh.src, w: t.sh.w, h: t.sh.h, s: t.sh.s, pad: t.sh.pad } : undefined }
    };
  }
  function read(st) {
    var out = { n: 1, list: [] }, seen = {}, o;
    try { o = JSON.parse((st && st.getItem(KEY)) || 'null'); } catch (e) { o = null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.list)) return out;
    o.list.slice(0, MAX * 2).forEach(function (r) {
      var p = out.list.length < MAX ? clean(r) : null;
      if (!p || typeof r.id !== 'string' || !/^c[1-9]\d{0,5}$/.test(r.id) || seen[r.id] || !listOf(p.wear)) return;
      seen[r.id] = true; p.id = r.id; out.list.push(p);
      out.n = Math.max(out.n, +r.id.slice(1) + 1);
    });
    if (num(o.n, out.n, 999999)) out.n = Math.floor(o.n);            // 지운 번호를 다시 쓰지 않게(관리자 칸에서 고친 제품명·가격이 번호에 달려 있다)
    return out;
  }
  function keep() {
    if (!store) return false;
    try { store.setItem(KEY, JSON.stringify({ n: data.n, list: data.list.map(pack) })); return true; } catch (e) { return false; }
  }
  /* 저장한 그림을 풀어 둔다. 다 풀리기 전에는 render.js 가 선으로 그린 테를 대신 쓴다(shop.js 와 같다) */
  function decode(p) {
    if (typeof Image === 'undefined') return;
    [p.tex, p.tex.sh].forEach(function (t) {
      if (!t || t.img) return;
      var im = new Image();
      function ready() { if (t.img) return; t.img = im; if (api.onTex) api.onTex(p.id); }
      im.onload = ready;
      im.src = t.src;
      if (im.decode) im.decode().then(ready, function () {});
    });
  }
  function attach(p) { listOf(p.wear).push(p); Frames.register(frameOf(p)); decode(p); }
  function detach(p) {
    var L = listOf(p.wear), i = L ? L.indexOf(p) : -1;
    if (i >= 0) L.splice(i, 1);
    if (Frames.unregister) Frames.unregister(p.id);
  }
  /* 저장소를 정하고 거기 있는 것을 목록에 붙인다. 처음 한 번은 아래에서 부르고, 시험에서는 가짜 저장소로 다시 부른다 */
  function use(st) {
    data.list.forEach(detach);
    store = st || null;
    data = read(store);
    data.list.forEach(attach);
    return data.list.length;
  }
  /* 새로 등록. { id, saved } 를 돌려준다. 값이 맞지 않으면 { why: 'bad' }, 자리가 없으면 { why: 'full' } */
  function add(raw) {
    var p = draft(raw);
    if (!p || !listOf(p.wear)) return { why: 'bad' };
    if (data.list.length >= MAX) return { why: 'full' };
    p.id = 'c' + data.n++;
    data.list.push(p); attach(p);
    return { id: p.id, saved: keep() };
  }
  function remove(id) {
    for (var i = 0; i < data.list.length; i++) if (data.list[i].id === id) {
      detach(data.list[i]); data.list.splice(i, 1);
      return { ok: true, saved: keep() };
    }
    return { ok: false, saved: false };
  }
  function has(id) { return data.list.some(function (p) { return p.id === id; }); }

  api.clean = clean; api.draft = draft; api.frameOf = frameOf; api.pack = pack; api.read = read;
  api.use = use; api.add = add; api.remove = remove; api.has = has;
  api.list = function () { return data.list.slice(); };
  var first = null;
  try { first = typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { first = null; }      // 저장소를 못 쓰는 곳에서는 열려 있는 동안만 남는다
  use(first);
  return api;
});
