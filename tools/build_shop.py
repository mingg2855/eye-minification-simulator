#!/usr/bin/env python3
"""매장에서 찍은 안경테 8종 → app/js/shop.js
    python tools/build_shop.py <shop_trace.json> <정면 사진을 오려 둔 폴더(t1.jpg …)> <shop.js>
shop_trace.json: 사진(가로 1400으로 줄인 것) 위에서 렌즈 안쪽 테두리를 따라 찍은 점, 테에 적힌 치수(A□DBL), 색, 가격표.
치수가 적혀 있지 않은 테(est)는 바닥 격자 간격으로 어림한 값이다."""
import base64, io, json, sys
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

def main(trace, folder, out):
    P = json.load(open(trace, encoding='utf-8'))
    items = []
    for key in sorted(P):
        m = P[key]
        c, w, h = curve(m['pts'])
        k = m['A'] / w
        if m['side'] == 'L': c[:, 0] = -c[:, 0]                    # 귀 쪽이 +x 가 되게
        B = round(h * k, 1)
        im = Image.open(f'{folder}/t{key}.jpg').convert('RGB').crop(tuple(m['box']))
        im.thumbnail((300, 300)); buf = io.BytesIO(); im.save(buf, 'WEBP', quality=72)
        items.append({
            'id': 's' + key, 'brand': m['brand'], 'model': m['model'], 'kind': m['kind'], 'price': m['price'],
            'A': m['A'], 'B': B, 'DBL': m['DBL'], 'total': 2 * m['A'] + m['DBL'] + m['end'], 'est': bool(m.get('est')),
            'color': m['color'], 'metal': m.get('metal'), 'rim': m['rim'], 'bridge': m['bridge'],
            'contour': [[round(float(x) * k, 2), round(float(y) * k, 2)] for x, y in c],
            'thumb': 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
        })
        print(key, m['brand'], m['model'], m['A'], B, m['DBL'], len(buf.getvalue()))
    body = ',\n    '.join(json.dumps(i, ensure_ascii=False) for i in items)
    open(out, 'w', encoding='utf-8').write(HEAD + '  var LIST = [\n    ' + body + '\n  ];\n' + TAIL)

HEAD = """/* shop.js — 매장(ICU 비전케어)에서 직접 찍은 안경테 8종
 *
 * tools/build_shop.py 가 만든 파일이다. 손으로 고치지 말 것.
 * 렌즈 모양(contour)은 정면 사진에서 렌즈 안쪽 테두리를 따라 딴 것이고(mm, 렌즈 상자 가운데 기준, 귀 쪽이 +x),
 * 가로 치수 A 와 브리지 DBL 은 테에 적힌 값이다. est 가 true 인 테는 치수가 적혀 있지 않아 바닥 격자로 어림했다.
 * thumb 는 고르는 줄에 보이는 실제 사진. 얼굴 위에는 이 모양과 색으로 그린 테를 씌운다.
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
      shape: { nTop: 2.4, nBot: 2.4, taper: 0 }, contour: p.contour, colors: [p.color]
    };
  }
  LIST.forEach(function (p) { Frames.register(frameOf(p)); });
  function byId(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  return { LIST: LIST, byId: byId, SOURCE: '매장에서 찍은 안경테 8종 (2026-12-23)' };
});
"""
if __name__ == '__main__':
    main(*sys.argv[1:4])
