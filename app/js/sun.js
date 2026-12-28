/* sun.js — 선글라스 5종 (12/28)
 *
 * 직접 고른 다섯 가지 모양이다. 쇼핑몰 제품 사진은 쓰지 않고, 모양만 참고해서 frames.js·render.js 의 선 그림으로 새로 그렸다.
 * 그래서 특정 제품이 아니다: 치수(A 렌즈 가로, B 렌즈 세로, DBL 브리지, total 테 전체 폭)는 그런 모양의 선글라스에서 흔한 값으로 어림했고(est),
 * 제품명과 가격은 비어 있다(더보기의 관리자 칸에서 넣을 수 있다).
 *   short : 고르는 줄 아래에 보이는 간단한 이름
 *   lens  : 처음 들어 있는 렌즈. tint 는 render.js 의 TINTS 키, dens 는 농도(%), mirror 는 겉면 반사(render.js 의 MIRRORS 키)
 *   rim.prof : 뿔테 앞면을 자리마다 더 두껍게(mm). ear 귀 쪽, nose 코 쪽, top 위, bot 아래
 *   bar   : 투브릿지의 윗 막대.  bridge 'solid' : 두 앞면의 윗선을 그대로 잇는 통 브리지(bridgeH 는 가운데 높이, mm).  bridgeW : 브리지 두께를 림과 다르게
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./frames.js'));
  else root.Sun = factory(root.Frames);
})(typeof self !== 'undefined' ? self : this, function (Frames) {
  'use strict';
  var LIST = [
    { id: 'g1', model: '오벌 블랙 뿔테', kind: '선글라스', short: '오벌 뿔테', price: null,
      A: 53, B: 33, DBL: 19, total: 141, est: true, color: 'black', templeH: 5.2, bridgeW: 4.3,
      rim: { type: 'acetate', w: 3.3, prof: { ear: 4.6, nose: 0.4, top: 0.5, bot: 0.2 } }, bridge: 'saddle',
      shape: { nTop: 2.25, nBot: 2.05, taper: 0.05, upsweep: 0.07 },
      lens: { tint: 'smoke', dens: 85 } },
    { id: 'g2', model: '볼드 캣아이 · 스퀘어 아세테이트', kind: '선글라스', short: '캣아이 뿔테', price: null,
      A: 56, B: 31, DBL: 16, total: 148, est: true, color: 'black', templeH: 7.0, bridgeH: 15,
      rim: { type: 'acetate', w: 4.2, prof: { ear: 6.0, nose: 0.2, top: 1.8, bot: 0.4 } }, bridge: 'solid',
      shape: { nTop: 3.3, nBot: 2.4, taper: 0.28, upsweep: 0.21 },
      lens: { tint: 'smoke', dens: 80 } },
    { id: 'g3', model: '림리스 · 미니멀 메탈', kind: '선글라스', short: '무테 메탈', price: null,
      A: 56, B: 37, DBL: 18, total: 138, est: true, color: 'silver',
      rim: { type: 'none', w: 0 }, bridge: 'metal',
      shape: { nTop: 6.0, nBot: 5.0, taper: 0.07 },
      lens: { tint: 'green', dens: 30 } },
    { id: 'g4', model: '고글형 · 랩어라운드 쉴드', kind: '선글라스', short: '고글형', price: null,
      A: 61, B: 37, DBL: 14, total: 148, est: true, color: 'gray', templeH: 6.0, bridgeH: 15,
      rim: { type: 'acetate', w: 0.9, prof: { ear: 3.6, nose: 1.4, top: 4.8, bot: 0 } }, bridge: 'solid',
      shape: { nTop: 3.0, nBot: 2.2, taper: 0.24, upsweep: 0.05 },
      lens: { tint: 'blue', dens: 78, mirror: 'blue' } },
    { id: 'g5', model: '클래식 투브릿지 · 보잉 메탈', kind: '선글라스', short: '투브릿지', price: null,
      A: 53, B: 48, DBL: 20, total: 138, est: true, color: 'silver',
      rim: { type: 'metal', w: 1.3 }, bridge: 'metal', bar: true,
      shape: { nTop: 2.5, nBot: 2.12, taper: 0.07 },
      lens: { tint: 'smoke', dens: 68, mirror: 'silver' } }
  ];

  function frameOf(p) {
    return {
      id: p.id, name: p.model, note: p.kind, product: true, sun: true,
      A: p.A, B: p.B, DBL: p.DBL, rim: p.rim, bridge: p.bridge, bar: !!p.bar, templeH: p.templeH || undefined,
      bridgeW: p.bridgeW || undefined, bridgeH: p.bridgeH || undefined,
      shape: p.shape, colors: [p.color], lens: p.lens
    };
  }
  LIST.forEach(function (p) { p.brand = ''; Frames.register(frameOf(p)); });
  function byId(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  return { LIST: LIST, byId: byId, SOURCE: '모양을 참고해 새로 그린 선글라스 5종 (2026-12-28)' };
});
