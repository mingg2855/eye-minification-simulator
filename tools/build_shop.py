#!/usr/bin/env python3
"""매장에서 찍은 안경테 8종 → app/js/shop.js
    python tools/build_shop.py <shop_trace.json> <정면 사진을 오려 둔 폴더(t1.jpg …)> <shop.js> [사진에서 오려 낸 테 폴더]
shop_trace.json: 사진(가로 1400으로 줄인 것) 위에서 렌즈 안쪽 테두리를 따라 찍은 점, 테에 적힌 치수(A□DBL), 색, 가격표.
치수가 적혀 있지 않은 테(est)는 바닥 격자 간격으로 어림한 값이다.
네 번째 인자(tools/shop_cut/ 의 cut.py 가 만든 폴더)를 주면, 사진에서 오려 낸 테 앞면 그림(cut_N.png)과
그 그림의 렌즈 구멍 모양(cut_N.json)을 함께 넣는다. 얼굴 위에는 이 그림이 그대로 올라간다."""
import base64, io, json, os, sys
import numpy as np
from PIL import Image
from scipy.interpolate import splprep, splev

def curve(pts, n=96):
    a = np.array(pts + [pts[0]], float)
    tck, _ = splprep([a[:, 0], a[:, 1]], s=len(a) * 4.0, per=True)
    x, y = splev(np.linspace(0, 1, 720, endpoint=False), tck)
    c = np.stack([x, y], 1)
    cx, cy = (c[:, 0].min() + c[:, 0].max()) / 2, (c[:, 1].min() + c[:, 1].max()) / 2
    ang = np.unwrap(np.arctan2(c[:, 1] - cy, c[:, 0] - cx))
    if ang[-1] < ang[0]: c, ang = c[::-1], ang[::-1]
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)             # 귀 쪽(+x)에서 시작해 아래로 도는 순서
    base = ang[0] + ((t - ang[0]) % (2 * np.pi))
    xs = np.interp(base, np.r_[ang, ang[0] + 2 * np.pi], np.r_[c[:, 0], c[0, 0]])
    ys = np.interp(base, np.r_[ang, ang[0] + 2 * np.pi], np.r_[c[:, 1], c[0, 1]])
    return np.stack([xs - cx, ys - cy], 1), (c[:, 0].max() - c[:, 0].min()), (c[:, 1].max() - c[:, 1].min())

def by_angle(pts, n=96):
    """닫힌 곡선(가운데가 원점)을 귀 쪽(+x)에서 시작해 아래로 도는 순서의 점 n개로"""
    c = np.array(pts, float)
    ang = np.arctan2(c[:, 1], c[:, 0]) % (2 * np.pi)
    o = np.argsort(ang); ang, c = ang[o], c[o]
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    xs = np.interp(t, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[c[-1, 0], c[:, 0], c[0, 0]])
    ys = np.interp(t, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[c[-1, 1], c[:, 1], c[0, 1]])
    return np.stack([xs, ys], 1)

def data_url(im, **kw):
    buf = io.BytesIO(); im.save(buf, 'WEBP', **kw)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode(), len(buf.getvalue())

def texture(cut, key, m):
    """사진에서 오려 낸 테 앞면 그림과 그림자 그림"""
    f = f'{cut}/cut_{key}.png'
    if not cut or not os.path.exists(f): return None, None
    meta = json.load(open(f'{cut}/cut_{key}.json'))
    src, nbytes = data_url(Image.open(f).convert('RGBA'), quality=88, method=6)
    a = Image.open(f'{cut}/sh_{key}.png').convert('L')
    sh = Image.merge('RGBA', [Image.new('L', a.size, v) for v in (38, 20, 10)] + [a])
    shsrc, shbytes = data_url(sh, quality=70, method=6)
    acet = m['rim']['type'] in ('acetate', 'brow')
    th = m.get('templeH') or (round(min(meta['end_h'] * 0.85, 6.0), 1) if acet else 1.6)
    tex = {'src': src, 'w': meta['w'], 'h': meta['h'], 'cx': meta['cx'], 'cy': meta['cy'], 's': meta['S'],
           'end': meta['end'], 'templeH': th, 'temple': m.get('temple') or meta['temple'],
           'sh': {'src': shsrc, 'w': meta['sh']['w'], 'h': meta['sh']['h'], 's': meta['sh']['s'], 'pad': meta['sh']['pad']}}
    if meta['sh'].get('a', 1.0) != 1.0: tex['sh']['a'] = meta['sh']['a']
    hibytes = 0
    if meta.get('mode') == 'multiply':                             # 비치는 테: 그림의 색은 '빛이 통과하는 비율'이라 얼굴에 곱해서 그린다
        tex['mode'] = 'multiply'
        hf = f'{cut}/hi_{key}.png'
        if os.path.exists(hf):
            hsrc, hibytes = data_url(Image.open(hf).convert('RGBA'), quality=80, method=6)
            tex['hi'] = {'src': hsrc}
    print('   그림', meta['w'], 'x', meta['h'], nbytes, '바이트 + 그림자', shbytes, '바이트', ('+ 반짝임 %d 바이트' % hibytes) if hibytes else '',
          '· 보이는 렌즈 %.1f x %.1f mm' % (meta['A_vis'], meta['B_vis']))
    return tex, meta

def main(trace, folder, out, cut=None):
    P = json.load(open(trace, encoding='utf-8'))
    items = []
    for key in sorted(P):
        m = P[key]
        c, w, h = curve(m['pts'])
        k = m['A'] / w
        if m['side'] == 'L': c[:, 0] = -c[:, 0]                    # 귀 쪽이 +x 가 되게
        B = round(h * k, 1)
        contour = [[round(float(x) * k, 2), round(float(y) * k, 2)] for x, y in c]
        tex, meta = texture(cut, key, m)
        if tex:                                                    # 오려 낸 그림의 렌즈 구멍과 똑같은 모양을 쓴다
            contour = [[round(float(x), 2), round(float(y), 2)] for x, y in by_angle(meta['contour'])]
            B = round(meta['B_vis'], 1)
        im = Image.open(f'{folder}/t{key}.jpg').convert('RGB').crop(tuple(m['box']))
        im.thumbnail((300, 300)); buf = io.BytesIO(); im.save(buf, 'WEBP', quality=72)
        items.append({
            'id': 's' + key, 'brand': m['brand'], 'model': m['model'], 'kind': m['kind'], 'short': m['short'], 'price': m['price'],
            'A': m['A'], 'B': B, 'DBL': m['DBL'], 'total': 2 * m['A'] + m['DBL'] + m['end'], 'est': bool(m.get('est')),
            'color': m['color'], 'metal': m.get('metal'), 'rim': m['rim'], 'bridge': m['bridge'],
            'contour': contour,
            'thumb': 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
        })
        if tex: items[-1]['tex'] = tex
        print(key, m['brand'], m['model'], m['A'], B, m['DBL'], len(buf.getvalue()))
    body = ',\n    '.join(json.dumps(i, ensure_ascii=False) for i in items)
    open(out, 'w', encoding='utf-8').write(HEAD + '  var LIST = [\n    ' + body + '\n  ];\n' + TAIL)

HEAD = """/* shop.js — 매장(ICU 비전케어)에서 직접 찍은 안경테 8종
 *
 * tools/build_shop.py 가 만든 파일이다. 손으로 고치지 말 것.
 * 렌즈 모양(contour)은 정면 사진에서 렌즈 안쪽 테두리를 따라 딴 것이고(mm, 렌즈 상자 가운데 기준, 귀 쪽이 +x),
 * 가로 치수 A 와 브리지 DBL 은 테에 적힌 값이다. est 가 true 인 테는 치수가 적혀 있지 않아 바닥 격자로 어림했다.
 * thumb 는 고르는 줄에 보이는 실제 사진. short 는 새 화면의 고르는 줄에 제품명 대신 보여 주는 간단한 이름(8종이 서로 다르게).
 * tex 는 같은 정면 사진에서 테 앞면(림·코걸이·엔드피스)만 오려 낸 그림이다(투명 배경, 1 mm = tex.s 화소, 덜 가려진 쪽 절반을 좌우로 뒤집어 붙임).
 *   얼굴 위에는 이 그림이 그대로 올라가고, tex.sh 는 얼굴에 지는 그림자다. tex 가 있는 테의 contour 는 그 그림의 렌즈 구멍 모양이고
 *   크기는 두 렌즈 중심 사이 거리(A + DBL)에 맞췄다(림이 렌즈 가장자리를 덮어서 보이는 구멍은 대개 A 보다 조금 좁다. 8종에서 -2.7 ~ +0.8 mm).
 *   tex.mode 가 'multiply' 인 테(비치는 뿔테)는 그림의 색이 '빛이 통과하는 비율'이어서 얼굴 위에 곱해서 그리고, tex.hi(반짝임)를 그 위에 얹는다.
 *   오려 내는 도구와 테마다 준 값은 tools/shop_cut/ 에 있다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'));
  else root.Shop = factory(root.Frames);
})(typeof self !== 'undefined' ? self : this, function (Frames) {
  'use strict';
"""
TAIL = """
  function frameOf(p) {
    return {
      id: p.id, name: p.brand + ' ' + p.model, note: p.kind, product: true, shop: true,
      A: p.A, B: p.B, DBL: p.DBL, rim: p.rim, bridge: p.bridge, metal: p.metal || undefined,
      shape: { nTop: 2.4, nBot: 2.4, taper: 0 }, contour: p.contour, colors: [p.color], tex: p.tex || undefined
    };
  }
  LIST.forEach(function (p) { Frames.register(frameOf(p)); });
  /* 오려 낸 그림을 미리 풀어 둔다. 다 풀리기 전이거나 풀지 못하면 render.js 가 선으로 그린 테를 대신 쓴다. */
  function byId(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  var api = { LIST: LIST, byId: byId, SOURCE: '매장에서 찍은 안경테 8종 (2026-12-23)', onTex: null };
  if (typeof Image !== 'undefined') LIST.forEach(function (p) {
    if (!p.tex) return;
    [p.tex, p.tex.sh, p.tex.hi].forEach(function (t) {
      if (!t) return;
      var im = new Image();
      function ready() { if (t.img) return; t.img = im; if (api.onTex) api.onTex(); }   // 멈춘 사진 화면도 그림이 풀리면 한 번 다시 그린다
      im.onload = ready;
      im.src = t.src;
      if (im.decode) im.decode().then(ready, function () {});
    });
  });
  return api;
});
"""
if __name__ == '__main__':
    main(*sys.argv[1:5])
