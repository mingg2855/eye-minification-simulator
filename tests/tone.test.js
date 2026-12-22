/* 퍼스널컬러 판정과 안경 추천 점검. 실행: node tests/tone.test.js */
const path = require('path'), js = n => require(path.join('..', 'app', 'js', n));
const Tone = js('tone.js'), Catalog = js('catalog.js'), Frames = js('frames.js');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }

/* 색 → Lab: 흰색, 검정, 빨강의 알려진 값 */
[[[255, 255, 255], [100, 0, 0]], [[0, 0, 0], [0, 0, 0]], [[255, 0, 0], [53.24, 80.09, 67.2]]].forEach(([c, e]) => {
  const l = Tone.rgbToLab(c[0], c[1], c[2]);
  ok('Lab ' + c, l.every((v, i) => Math.abs(v - e[i]) < 0.2), l);
});

/* 판정: 밝기와 노란기로 네 갈래 */
const lab = (L, hue, C) => ({ lab: [L, C * Math.cos(hue * Math.PI / 180), C * Math.sin(hue * Math.PI / 180)], rgb: [0, 0, 0], hex: '#000000' });
const face = (L, hue, dark) => ({ skin: lab(L, hue, 22), brow: lab(dark, 60, 8), iris: lab(dark + 2, 60, 8) });
[['spring', 76, 68, 34], ['summer', 76, 44, 36], ['autumn', 54, 68, 18], ['winter', 56, 44, 12]].forEach(([key, L, hue, dark]) => {
  const r = Tone.classify(face(L, hue, dark));
  ok('판정 ' + key, r.key === key, r.key);
});
ok('얼굴 색이 없으면 판정하지 않음', Tone.classify(null) === null);
ok('경계 근처면 옆 계절을 알려 줌', !!Tone.classify(face(76, 57, 34)).near);

/* 목록: 치수가 모두 있고, 테로 등록돼 있음 */
ok('상품 37개', Catalog.LIST.length === 37, Catalog.LIST.length);
Catalog.LIST.forEach(p => {
  ok(p.id + ' 치수', p.A > 30 && p.A < 70 && p.B > 20 && p.B < 60 && p.DBL > 8 && p.DBL < 30 && p.total > 110 && p.total < 170, p);
  ok(p.id + ' 테 등록', Frames.has(p.id) && Frames.byId(p.id).product === true);
  ok(p.id + ' 주소', /^https:\/\/rounz\.com\//.test(p.url), p.url);
});

/* 순위: 점수 내림차순, 색 궁합과 크기가 반영됨 */
['spring', 'summer', 'autumn', 'winter'].forEach(season => {
  const items = Catalog.LIST.map(p => ({ id: p.id, color: p.color, total: p.total, et: 4 }));
  const rows = Tone.rank(items, { season, faceW: 142, se: -4 });
  ok(season + ' 순위 정렬', rows.every((r, i) => !i || rows[i - 1].score >= r.score));
  ok(season + ' 점수 범위', rows.every(r => r.score >= 0 && r.score <= 1.0001));
});
const two = Tone.rank([{ id: 'a', color: 'gold', total: 141, et: 4 }, { id: 'b', color: 'black', total: 141, et: 4 }], { season: 'spring', faceW: 142, se: -4 });
ok('봄 웜은 검정보다 금색', two[0].id === 'a');
const size = Tone.rank([{ id: 'wide', color: 'gold', total: 156, et: 4 }, { id: 'fit', color: 'gold', total: 141, et: 4 }], { season: 'spring', faceW: 142, se: -4 });
ok('얼굴 폭에 맞는 테가 먼저', size[0].id === 'fit' && size.find(r => r.id === 'wide').fit === 'wide');
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
