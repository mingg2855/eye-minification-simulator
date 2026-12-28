#!/usr/bin/env python3
"""선글라스 4종 → app/js/sun.js
    python tools/build_sun.py <오려 낸 그림 폴더(tools/sun_cut 의 결과)> <제품 사진 폴더(u1, u2, u3, u5)> <sun.js>
오려 낸 테 앞면 그림(cut_gN.png), 그림자(sh_gN.png), 치수와 렌즈 구멍 모양(cut_gN.json)을 넣고,
고르는 줄에 보일 작은 사진(thumb)은 제품 사진에서 테 둘레만 잘라 만든다. 사진 폴더가 없으면 작은 사진 없이 만든다(화면이 그려서 쓴다)."""
import base64, io, json, os, sys
import numpy as np
from PIL import Image

# 테마다 손으로 정한 것: 이름, 테 색, 처음 들어 있는 렌즈(제품 사진의 렌즈가 바탕색을 얼마나 어둡게 하는지 재서 가장 가까운 색과 농도로 정했다),
# 그림이 풀리기 전에 대신 그릴 선 그림의 모양
ITEMS = [
    dict(key='g1', photo='u1', model='오벌 블랙 뿔테', short='오벌 뿔테', color='black', templeH=5.2, bridgeW=4.3,
         rim={'type': 'acetate', 'w': 3.3, 'prof': {'ear': 4.6, 'nose': 0.4, 'top': 0.5, 'bot': 0.2}}, bridge='saddle',
         shape={'nTop': 2.25, 'nBot': 2.05, 'taper': 0.05, 'upsweep': 0.07}, lens={'tint': 'smoke', 'dens': 80}, max_row=330),
    dict(key='g2', photo='u2', model='볼드 캣아이 · 스퀘어 아세테이트', short='캣아이 뿔테', color='black', templeH=7.0, bridgeH=15,
         rim={'type': 'acetate', 'w': 4.2, 'prof': {'ear': 6.0, 'nose': 0.2, 'top': 1.8, 'bot': 0.4}}, bridge='solid',
         shape={'nTop': 3.3, 'nBot': 2.4, 'taper': 0.28, 'upsweep': 0.21}, lens={'tint': 'smoke', 'dens': 60}),
    dict(key='g3', photo='u3', model='림리스 · 미니멀 메탈', short='무테 메탈', color='silver',
         rim={'type': 'none', 'w': 0}, bridge='metal',
         shape={'nTop': 6.0, 'nBot': 5.0, 'taper': 0.07}, lens={'tint': 'smoke', 'dens': 20}),
    dict(key='g5', photo='u5', model='클래식 투브릿지 · 보잉 메탈', short='투브릿지', color='silver',
         rim={'type': 'metal', 'w': 1.3}, bridge='metal', bar=True,
         shape={'nTop': 2.5, 'nBot': 2.12, 'taper': 0.07}, lens={'tint': 'smoke', 'dens': 40, 'mirror': 'silver'}),
]
THUMB = (380, 230)
SPAN = 0.8                                    # 작은 사진에서 테 앞면 그림의 폭이 차지하는 몫(화면이 렌즈 색을 바꿔 다시 그릴 때도 같은 몫으로 그린다)


def data_url(im, **kw):
    buf = io.BytesIO(); im.save(buf, 'WEBP', **kw)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode(), len(buf.getvalue())


def by_angle(pts, n=96):
    """닫힌 곡선(가운데가 원점)을 귀 쪽(+x)에서 시작해 아래로 도는 순서의 점 n개로"""
    c = np.array(pts, float)
    ang = np.arctan2(c[:, 1], c[:, 0]) % (2 * np.pi)
    o = np.argsort(ang); ang, c = ang[o], c[o]
    t = np.linspace(0, 2 * np.pi, n, endpoint=False)
    xs = np.interp(t, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[c[-1, 0], c[:, 0], c[0, 0]])
    ys = np.interp(t, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[c[-1, 1], c[:, 1], c[0, 1]])
    return np.stack([xs, ys], 1)


def thumb(photos, it, meta):
    """제품 사진에서 테 둘레만: 오려 낸 그림의 폭이 사진 폭의 SPAN 만큼 차고 그 한가운데가 사진의 한가운데에 오게. 모자라는 곳은 사진의 바탕색으로"""
    f = os.path.join(photos, it['photo']) if photos else ''
    if not f or not os.path.exists(f): return None, 0
    im = Image.open(f).convert('RGB')
    x0, y0, x1, y1 = meta['src_box']
    cw = meta['w'] * meta['src_S'] / meta['S'] / SPAN; ch = cw * THUMB[1] / THUMB[0]
    cx, cy = meta['src_centre'][0], (y0 + y1) / 2.0
    box = [int(round(cx - cw / 2)), int(round(cy - ch / 2)), int(round(cx + cw / 2)), int(round(cy + ch / 2))]
    bg = tuple(meta.get('bg_rgb', [255, 255, 255]))
    out = Image.new('RGB', (box[2] - box[0], box[3] - box[1]), bg)
    lim = it.get('max_row', im.height)                              # 이 줄 아래(착용 사진 등)는 쓰지 않는다
    sx0, sy0, sx1, sy1 = max(0, box[0]), max(0, box[1]), min(im.width, box[2]), min(lim, box[3])
    out.paste(im.crop((sx0, sy0, sx1, sy1)), (sx0 - box[0], sy0 - box[1]))
    out = out.resize(THUMB, Image.LANCZOS)
    return data_url(out, quality=82, method=6)


def main(cut, photos, out):
    items = []
    for it in ITEMS:
        key = it['key']
        meta = json.load(open(f'{cut}/cut_{key}.json'))
        src, nbytes = data_url(Image.open(f'{cut}/cut_{key}.png').convert('RGBA'), quality=88, method=6)
        a = Image.open(f'{cut}/sh_{key}.png').convert('L')
        sh = Image.merge('RGBA', [Image.new('L', a.size, v) for v in (38, 20, 10)] + [a])
        shsrc, shbytes = data_url(sh, quality=70, method=6)
        tex = {'src': src, 'w': meta['w'], 'h': meta['h'], 'cx': meta['cx'], 'cy': meta['cy'], 's': meta['S'],
               'end': meta['end'], 'templeH': meta.get('templeH', 1.6), 'temple': meta['temple'],
               'sh': {'src': shsrc, 'w': meta['sh']['w'], 'h': meta['sh']['h'], 's': meta['sh']['s'], 'pad': meta['sh']['pad']}}
        contour = [[round(float(x), 2), round(float(y), 2)] for x, y in by_angle(meta['contour'])]
        xs, ys = [p[0] for p in contour], [p[1] for p in contour]
        A, B = round(max(xs) - min(xs), 1), round(max(ys) - min(ys), 1)
        DBL = round(meta['DBL'] + meta['A_vis'] - A, 1)             # 두 렌즈 가운데 사이 거리(A + DBL)는 그림 그대로
        p = {'id': key, 'model': it['model'], 'kind': '선글라스', 'short': it['short'], 'price': None,
             'A': A, 'B': B, 'DBL': DBL, 'total': meta['total'], 'est': True, 'color': it['color']}
        for k in ('templeH', 'bridgeW', 'bridgeH', 'bar'):
            if k in it: p[k] = it[k]
        p.update({'rim': it['rim'], 'bridge': it['bridge'], 'shape': it['shape'], 'lens': it['lens'], 'contour': contour})
        th, thbytes = thumb(photos, it, meta)
        if th:
            p['thumb'] = th; p['span'] = SPAN
            p['mid'] = round(((meta['src_box'][1] + meta['src_box'][3]) / 2.0 - meta['src_centre'][1]) / meta['src_S'], 2)
            p['bg'] = '#%02X%02X%02X' % tuple(meta.get('bg_rgb', [255, 255, 255]))
        p['tex'] = tex
        items.append(p)
        print(key, it['short'], 'A %s B %s DBL %s 전체 %s' % (A, B, DBL, meta['total']), '· 그림 %dx%d %d 바이트, 그림자 %d 바이트, 작은 사진 %d 바이트' % (meta['w'], meta['h'], nbytes, shbytes, thbytes))
    body = ',\n    '.join(json.dumps(i, ensure_ascii=False) for i in items)
    open(out, 'w', encoding='utf-8').write(HEAD + '  var LIST = [\n    ' + body + '\n  ];\n' + TAIL)


HEAD = """/* sun.js — 선글라스 4종 (12/28)
 *
 * tools/build_sun.py 가 만든 파일이다. 손으로 고치지 말 것.
 * 골라 둔 선글라스 네 가지의 제품 정면 사진에서 테 앞면만 오려 낸 그림(tex)을 얼굴 위에 그대로 올린다(처음에는 고글형까지 다섯이었는데 뺐다. 번호 g4 는 비어 있다).
 * 렌즈는 사진의 것을 쓰지 않고 화면에서 색을 입힌다: 사진 속 렌즈는 뒤가 비치지 않아서, 눈이 보이도록 구멍을 뚫고 그 자리에 render.js 의 tintOf 로 색을 곱한다.
 *   contour : 그 그림의 렌즈 구멍 모양(mm, 렌즈 상자 가운데 기준, 귀 쪽이 +x). 좌우가 같은 모양이다
 *   A, B, DBL, total : 치수가 적힌 사진이 아니라서 어림값이다(est). 테 전체 폭(total)을 그런 모양에 흔한 값으로 잡고, 나머지는 사진의 비율로 쟀다
 *   thumb : 고르는 줄에 보이는 제품 사진. 렌즈 색을 바꾸면 화면이 그 색으로 다시 그리는데, 그때 바탕색(bg), 테가 차지하는 폭(span),
 *           사진 한가운데가 렌즈 가운데 높이에서 내려온 거리(mid, mm)를 사진과 같게 맞춘다
 *   tex   : 테 앞면 그림(투명 배경, 1 mm = tex.s 화소). tex.sh 는 얼굴에 지는 그림자. 안경다리와 코받침은 화면에서 그린다
 *           무테(g3)는 테두리가 없어서 그림에는 브리지 막대와 엔드피스만 있고, 렌즈 가장자리는 화면에서 그린다
 *   short : 고르는 줄 아래에 보이는 간단한 이름.  제품명과 가격은 비어 있다(더보기의 관리자 칸에서 넣을 수 있다)
 *   lens  : 처음 들어 있는 렌즈. tint 는 render.js 의 TINTS 키, dens 는 농도(%), mirror 는 겉면 반사(render.js 의 MIRRORS 키)
 *   rim, bridge, shape, bar 등 : 그림이 아직 풀리지 않았을 때 대신 그리는 선 그림의 모양
 * 오려 내는 도구는 tools/sun_cut/ 에 있다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'));
  else root.Sun = factory(root.Frames);
})(typeof self !== 'undefined' ? self : this, function (Frames) {
  'use strict';
"""
TAIL = """
  function frameOf(p) {
    return {
      id: p.id, name: p.model, note: p.kind, product: true, sun: true,
      A: p.A, B: p.B, DBL: p.DBL, rim: p.rim, bridge: p.bridge, bar: !!p.bar, templeH: p.templeH || undefined,
      bridgeW: p.bridgeW || undefined, bridgeH: p.bridgeH || undefined,
      shape: p.shape, contour: p.contour || undefined, colors: [p.color], lens: p.lens, tex: p.tex || undefined
    };
  }
  LIST.forEach(function (p) { p.brand = ''; Frames.register(frameOf(p)); });
  function byId(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  var api = { LIST: LIST, byId: byId, SOURCE: '제품 정면 사진에서 테를 오려 낸 선글라스 4종 (2026-12-28)', onTex: null };
  /* 오려 낸 그림을 미리 풀어 둔다. 다 풀리기 전이거나 풀지 못하면 render.js 가 선으로 그린 테를 대신 쓴다. */
  if (typeof Image !== 'undefined') LIST.forEach(function (p) {
    if (!p.tex) return;
    [p.tex, p.tex.sh].forEach(function (t) {
      if (!t) return;
      var im = new Image();
      function ready() { if (t.img) return; t.img = im; if (api.onTex) api.onTex(p.id); }
      im.onload = ready;
      im.src = t.src;
      if (im.decode) im.decode().then(ready, function () {});
    });
  });
  return api;
});
"""
if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 3 else '', sys.argv[-1])
