/* catalog.js — 추천에 쓰는 실제 안경테 목록 (tools/build_catalog.py 가 만든다. 직접 고치지 말 것)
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
    {"id": "p01", "rank": 1, "no": "3006732", "brand": "LOCOMOTIVE", "model": "5374 BK(47)", "price": 29900, "total": 146.0, "A": 47.0, "DBL": 17.0, "B": 40.0, "frameH": 46.0, "temple": 154.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3006732"},
    {"id": "p02", "rank": 2, "no": "139390", "brand": "Ray-Ban", "model": "RB5154 2000(51)", "price": 207200, "total": 145.0, "A": 51.0, "DBL": 21.0, "B": 37.0, "frameH": 43.0, "temple": 145.0, "base": "browline", "color": "black", "url": "https://rounz.com/product.php?productIndex=139390"},
    {"id": "p04", "rank": 4, "no": "180260", "brand": "OAKLEY", "model": "OX8080-0458", "price": 177600, "total": 145.0, "A": 58.0, "DBL": 16.0, "B": 33.0, "frameH": 40.0, "temple": 138.0, "base": "square", "color": "gray", "url": "https://rounz.com/product.php?productIndex=180260", "shape": {"nTop": 4.6, "nBot": 3.6, "taper": 0.12}, "rim": {"type": "acetate", "w": 2.6}},
    {"id": "p06", "rank": 6, "no": "3006741", "brand": "LOCOMOTIVE", "model": "5386 BK(49)", "price": 34900, "total": 144.0, "A": 49.0, "DBL": 22.0, "B": 42.0, "frameH": 45.0, "temple": 148.0, "base": "browline", "color": "black", "url": "https://rounz.com/product.php?productIndex=3006741"},
    {"id": "p08", "rank": 8, "no": "3004639", "brand": "ROUNZ ABSOLUTE", "model": "ABSOLUTE A1(50)", "price": 164000, "total": 142.0, "A": 50.0, "DBL": 20.0, "B": 41.0, "frameH": 46.0, "temple": 150.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3004639"},
    {"id": "p09", "rank": 9, "no": "3009968", "brand": "LOCOMOTIVE", "model": "5397 BK(50)", "price": 34900, "total": 147.0, "A": 50.0, "DBL": 15.0, "B": 42.0, "frameH": 49.0, "temple": 153.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3009968"},
    {"id": "p11", "rank": 11, "no": "3006736", "brand": "LOCOMOTIVE", "model": "5397 CL(50)", "price": 34900, "total": 146.0, "A": 50.0, "DBL": 15.0, "B": 42.0, "frameH": 49.0, "temple": 153.0, "base": "wellington", "color": "clear", "url": "https://rounz.com/product.php?productIndex=3006736"},
    {"id": "p12", "rank": 12, "no": "3008154", "brand": "PARANOID", "model": "CONRAD02 C1(48)", "price": 98000, "total": 143.0, "A": 48.0, "DBL": 23.0, "B": 40.0, "frameH": 45.0, "temple": 147.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3008154"},
    {"id": "p13", "rank": 13, "no": "180405", "brand": "OAKLEY", "model": "OX8051-0154", "price": 177600, "total": 140.0, "A": 51.0, "DBL": 18.0, "B": 36.0, "frameH": 43.0, "temple": 140.0, "base": "square", "color": "black", "url": "https://rounz.com/product.php?productIndex=180405", "shape": {"nTop": 4.6, "nBot": 3.8, "taper": 0.1}, "rim": {"type": "acetate", "w": 3.4}},
    {"id": "p15", "rank": 15, "no": "3004640", "brand": "ROUNZ ABSOLUTE", "model": "ABSOLUTE A2(50)", "price": 164000, "total": 142.0, "A": 50.0, "DBL": 20.0, "B": 41.0, "frameH": 46.0, "temple": 150.0, "base": "boston", "color": "cgray", "url": "https://rounz.com/product.php?productIndex=3004640"},
    {"id": "p17", "rank": 17, "no": "3004641", "brand": "ROUNZ ABSOLUTE", "model": "ABSOLUTE A3(50)", "price": 164000, "total": 142.0, "A": 50.0, "DBL": 20.0, "B": 41.0, "frameH": 46.0, "temple": 150.0, "base": "boston", "color": "clear", "url": "https://rounz.com/product.php?productIndex=3004641"},
    {"id": "p18", "rank": 18, "no": "3000962", "brand": "TART OPTICAL", "model": "HAWK C1", "price": 360000, "total": 141.0, "A": 49.0, "DBL": 22.0, "B": 40.0, "frameH": 45.0, "temple": 150.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3000962"},
    {"id": "p19", "rank": 19, "no": "3008226", "brand": "BVH", "model": "BETHEL BLACK(49)", "price": 69000, "total": 145.0, "A": 49.0, "DBL": 23.0, "B": 40.0, "frameH": 46.0, "temple": 150.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3008226"},
    {"id": "p20", "rank": 20, "no": "3004375", "brand": "VERRIS", "model": "RESURRECTION 1_SP", "price": 130000, "total": 145.0, "A": 49.0, "DBL": 22.0, "B": 42.0, "frameH": 49.0, "temple": 148.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3004375"},
    {"id": "p21", "rank": 21, "no": "3002274", "brand": "VEDI VERO", "model": "VO111 LGD", "price": 49000, "total": 140.0, "A": 54.0, "DBL": 18.0, "B": 48.0, "frameH": 51.0, "temple": 145.0, "base": "square", "color": "gold", "url": "https://rounz.com/product.php?productIndex=3002274", "shape": {"nTop": 3.4, "nBot": 2.8, "taper": 0.1}},
    {"id": "p22", "rank": 22, "no": "3004642", "brand": "ROUNZ ABSOLUTE", "model": "ABSOLUTE A4(50)", "price": 164000, "total": 142.0, "A": 50.0, "DBL": 20.0, "B": 41.0, "frameH": 46.0, "temple": 150.0, "base": "boston", "color": "cbrown", "url": "https://rounz.com/product.php?productIndex=3004642"},
    {"id": "p23", "rank": 23, "no": "3001304", "brand": "BUCKET LIST", "model": "LUNA(S) 7", "price": 69000, "total": 130.0, "A": 47.0, "DBL": 19.0, "B": 40.0, "frameH": 42.0, "temple": 145.0, "base": "round", "color": "rose", "url": "https://rounz.com/product.php?productIndex=3001304"},
    {"id": "p25", "rank": 25, "no": "3008155", "brand": "PARANOID", "model": "CONRAD02 C2(48)", "price": 98000, "total": 143.0, "A": 48.0, "DBL": 23.0, "B": 40.0, "frameH": 45.0, "temple": 147.0, "base": "boston", "color": "brown", "url": "https://rounz.com/product.php?productIndex=3008155"},
    {"id": "p26", "rank": 26, "no": "3002286", "brand": "VEDI VERO", "model": "VO121 YGD", "price": 49000, "total": 142.0, "A": 58.0, "DBL": 13.0, "B": 45.0, "frameH": 46.0, "temple": 145.0, "base": "square", "color": "gold", "url": "https://rounz.com/product.php?productIndex=3002286", "shape": {"nTop": 3.6, "nBot": 2.4, "taper": 0.16}},
    {"id": "p27", "rank": 27, "no": "3008039", "brand": "PARANOID", "model": "CONRAD01 C1(47)", "price": 98000, "total": 133.0, "A": 47.0, "DBL": 22.0, "B": 42.0, "frameH": 45.0, "temple": 148.0, "base": "round", "color": "mblack", "url": "https://rounz.com/product.php?productIndex=3008039"},
    {"id": "p28", "rank": 28, "no": "3006929", "brand": "FAKEME", "model": "NAPOLEON80 MBK(55)", "price": 185000, "total": 148.0, "A": 55.0, "DBL": 18.0, "B": 44.0, "frameH": 47.0, "temple": 150.0, "base": "square", "color": "mblack", "url": "https://rounz.com/product.php?productIndex=3006929", "shape": {"nTop": 3.6, "nBot": 2.4, "taper": 0.16}},
    {"id": "p30", "rank": 30, "no": "3004996", "brand": "OLIVER PEOPLES", "model": "OV5186 1005(50)", "price": 408000, "total": 140.0, "A": 50.0, "DBL": 23.0, "B": 44.0, "frameH": 49.0, "temple": 150.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3004996"},
    {"id": "p31", "rank": 31, "no": "3008224", "brand": "BVH", "model": "BETHEL BLACK(44)", "price": 69000, "total": 134.0, "A": 44.0, "DBL": 22.0, "B": 37.0, "frameH": 43.0, "temple": 145.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3008224"},
    {"id": "p32", "rank": 32, "no": "3002300", "brand": "TART OPTICAL", "model": "HAWK C7", "price": 360000, "total": 141.0, "A": 49.0, "DBL": 22.0, "B": 41.0, "frameH": 45.0, "temple": 150.0, "base": "wellington", "color": "cpink", "url": "https://rounz.com/product.php?productIndex=3002300"},
    {"id": "p33", "rank": 33, "no": "3011681", "brand": "TART OPTICAL", "model": "HAWK A1", "price": 399000, "total": 141.0, "A": 49.0, "DBL": 22.0, "B": 40.0, "frameH": 45.0, "temple": 150.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3011681"},
    {"id": "p34", "rank": 34, "no": "3010051", "brand": "PARANOID", "model": "USGI 1ST GENERATION BK(46)", "price": 439000, "total": 138.0, "A": 46.0, "DBL": 24.0, "B": 38.0, "frameH": 45.0, "temple": 150.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3010051"},
    {"id": "p36", "rank": 36, "no": "3006906", "brand": "FAKEME", "model": "HARRY S BSV(46)", "price": 185000, "total": 140.0, "A": 46.0, "DBL": 23.0, "B": 39.0, "frameH": 45.0, "temple": 146.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3006906"},
    {"id": "p37", "rank": 37, "no": "3008973", "brand": "ROUNZ BASIC", "model": "ROUNZ BASIC PA1", "price": 43000, "total": 140.0, "A": 47.0, "DBL": 20.0, "B": 42.0, "frameH": 48.0, "temple": 155.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3008973"},
    {"id": "p38", "rank": 38, "no": "3008601", "brand": "ROUNZ STANDARD", "model": "ROUNZ STANDARD BASIC 03 BROWN(50)", "price": 76000, "total": 137.0, "A": 50.0, "DBL": 20.0, "B": 43.0, "frameH": 46.0, "temple": 149.0, "base": "boston", "color": "cbrown", "url": "https://rounz.com/product.php?productIndex=3008601"},
    {"id": "p39", "rank": 39, "no": "3008926", "brand": "LASH", "model": "CLIFT AB(44)", "price": 215000, "total": 136.0, "A": 44.0, "DBL": 24.0, "B": 35.0, "frameH": 42.0, "temple": 145.0, "base": "wellington", "color": "tortoise", "url": "https://rounz.com/product.php?productIndex=3008926"},
    {"id": "p40", "rank": 40, "no": "3019553", "brand": "TART OPTICAL", "model": "USGI 2ND GENERATION BK(48)_CLEAR", "price": 399000, "total": 141.0, "A": 48.0, "DBL": 24.0, "B": 37.0, "frameH": 44.0, "temple": 155.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3019553"},
    {"id": "p41", "rank": 41, "no": "3005906", "brand": "STEPHANE CHRISTIAN", "model": "MARIETTA 01(49)", "price": 215000, "total": 141.0, "A": 48.0, "DBL": 23.0, "B": 43.0, "frameH": 47.0, "temple": 145.0, "base": "round", "color": "mblack", "url": "https://rounz.com/product.php?productIndex=3005906"},
    {"id": "p42", "rank": 42, "no": "3008614", "brand": "ROUNZ STANDARD", "model": "ROUNZ STANDARD BASIC 02 BLACK(52)", "price": 76000, "total": 139.0, "A": 52.0, "DBL": 18.0, "B": 40.0, "frameH": 44.0, "temple": 149.0, "base": "round", "color": "mblack", "url": "https://rounz.com/product.php?productIndex=3008614"},
    {"id": "p43", "rank": 43, "no": "3010052", "brand": "PARANOID", "model": "USGI 1ST GENERATION BK(48)", "price": 439000, "total": 143.0, "A": 48.0, "DBL": 24.0, "B": 40.0, "frameH": 47.0, "temple": 150.0, "base": "wellington", "color": "black", "url": "https://rounz.com/product.php?productIndex=3010052"},
    {"id": "p46", "rank": 46, "no": "3008992", "brand": "ROUNZ BASIC", "model": "ROUNZ BASIC PD2", "price": 43000, "total": 147.0, "A": 50.0, "DBL": 24.0, "B": 40.0, "frameH": 47.0, "temple": 150.0, "base": "wellington", "color": "clear", "url": "https://rounz.com/product.php?productIndex=3008992"},
    {"id": "p47", "rank": 47, "no": "3009198", "brand": "PARANOID", "model": "CONRAD02 C1(46)", "price": 98000, "total": 140.0, "A": 46.0, "DBL": 23.0, "B": 39.0, "frameH": 44.0, "temple": 147.0, "base": "boston", "color": "black", "url": "https://rounz.com/product.php?productIndex=3009198"},
    {"id": "p48", "rank": 48, "no": "3009710", "brand": "NINE ACCORD", "model": "PLACO FL2 R C5(51)", "price": 172900, "total": 142.0, "A": 51.0, "DBL": 23.0, "B": 48.0, "frameH": 50.0, "temple": 154.0, "base": "round", "color": "mblack", "url": "https://rounz.com/product.php?productIndex=3009710"}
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
