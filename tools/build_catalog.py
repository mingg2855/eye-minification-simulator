"""상품 표(상품목록.csv)에서 데모가 쓰는 추천용 목록(app/js/catalog.js)을 만든다.

  python3 -I tools/build_catalog.py <상품목록.csv> app/js/catalog.js

치수(전체 폭, 렌즈 폭, 브리지, 렌즈 높이)가 표에 다 있는 안경테만 넣는다. 사진은 넣지 않는다.
모양(base)과 색(color)은 정면 사진을 사람이 보고 데모의 기본 테 모양·색 가운데 가까운 것으로 적었다.
"""
import csv, json, sys

# 순위: (기본 모양, 색)
LOOK = {
    1: ('wellington', 'black'), 2: ('browline', 'black'), 4: ('square', 'gray'), 6: ('browline', 'black'),
    8: ('boston', 'black'), 9: ('wellington', 'black'), 11: ('wellington', 'clear'), 12: ('boston', 'black'),
    13: ('square', 'black'), 15: ('boston', 'cgray'), 17: ('boston', 'clear'), 18: ('wellington', 'black'),
    19: ('boston', 'black'), 20: ('boston', 'black'), 21: ('square', 'gold'), 22: ('boston', 'cbrown'),
    23: ('round', 'rose'), 25: ('boston', 'brown'), 26: ('square', 'gold'), 27: ('round', 'mblack'),
    28: ('square', 'mblack'), 30: ('boston', 'black'), 31: ('boston', 'black'), 32: ('wellington', 'cpink'),
    33: ('wellington', 'black'), 34: ('wellington', 'black'), 36: ('boston', 'black'), 37: ('boston', 'black'),
    38: ('boston', 'cbrown'), 39: ('wellington', 'tortoise'), 40: ('wellington', 'black'), 41: ('round', 'mblack'),
    42: ('round', 'mblack'), 43: ('wellington', 'black'), 46: ('wellington', 'clear'), 47: ('boston', 'black'),
    48: ('round', 'mblack'),
}
# 금속테인데 렌즈 모양이 각진 것(보잉 등)은 아래가 좁아지는 모양으로
SHAPE = {21: {'nTop': 3.4, 'nBot': 2.8, 'taper': 0.10}, 26: {'nTop': 3.6, 'nBot': 2.4, 'taper': 0.16},
         28: {'nTop': 3.6, 'nBot': 2.4, 'taper': 0.16}, 4: {'nTop': 4.6, 'nBot': 3.6, 'taper': 0.12},
         13: {'nTop': 4.6, 'nBot': 3.8, 'taper': 0.10}}
RIM = {4: {'type': 'acetate', 'w': 2.6}, 13: {'type': 'acetate', 'w': 3.4}}

def num(v):
    try: return float(v)
    except ValueError: return None

def main(src, dst):
    rows = list(csv.DictReader(open(src, encoding='utf-8-sig')))
    out = []
    for r in rows:
        rank = int(r['순위'])
        total, A, dbl, B = (num(r[k]) for k in ('전체 폭(mm)', '렌즈 폭(mm)', '브리지(mm)', '렌즈 높이(mm)'))
        if rank not in LOOK or None in (total, A, dbl, B): continue
        base, color = LOOK[rank]
        item = {'id': 'p%02d' % rank, 'rank': rank, 'no': r['상품번호'], 'brand': r['브랜드'], 'model': r['모델'],
                'price': int(float(r['판매가(원)'])), 'total': total, 'A': A, 'DBL': dbl, 'B': B,
                'frameH': num(r['테 높이(mm)']), 'temple': num(r['다리 길이(mm)']),
                'base': base, 'color': color, 'url': r['상품 주소']}
        if rank in SHAPE: item['shape'] = SHAPE[rank]
        if rank in RIM: item['rim'] = RIM[rank]
        out.append(item)
    body = ',\n'.join('    ' + json.dumps(o, ensure_ascii=False) for o in out)
    open(dst, 'w', encoding='utf-8').write(TEMPLATE.replace('/*ROWS*/', body))
    print(len(out), '개')

TEMPLATE = r'''/* catalog.js — 추천에 쓰는 실제 안경테 목록 (tools/build_catalog.py 가 만든다. 직접 고치지 말 것)
 *
 * 출처: 라운즈 안경테 인기순 1~50위(2026-12-22) 가운데 치수가 공개된 것. 이름·가격·치수·상품 주소만 담고 사진은 담지 않는다.
 * 치수는 mm. total = 전체 폭, A = 렌즈 가로, DBL = 브리지, B = 렌즈 세로.
 * base·color 는 정면 모습을 보고 데모의 기본 테 모양·색 가운데 가까운 것으로 적은 값이다(그림은 실물과 똑같지 않다).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'));
  else root.Catalog = factory(root.Frames);
})(typeof self !== 'undefined' ? self : this, function (Frames) {
  'use strict';

  var LIST = [
/*ROWS*/
  ];

  function copy(o) { var c = {}; for (var k in o) c[k] = o[k]; return c; }
  /* 기본 테 모양을 빌려 와 이 상품의 치수로 바꾼 테 */
  function frameOf(p) {
    var b = Frames.byId(p.base);
    return {
      id: p.id, name: p.brand + ' ' + p.model, note: b.name + ' 모양', product: true,
      A: p.A, B: p.B, DBL: p.DBL, rim: copy(p.rim || b.rim), bridge: b.bridge, metal: b.metal,
      shape: copy(p.shape || b.shape), colors: [p.color]
    };
  }
  LIST.forEach(function (p) { Frames.register(frameOf(p)); });

  function byId(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  return { LIST: LIST, byId: byId, SOURCE: '라운즈 인기순 1~50위 (2026-12-22)' };
});
'''

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
