/* 퍼스널컬러 모듈(personal-color.js)을 붙인 자리 점검. 실행: node tests/personal-color.test.js
 * 색을 재는 부분(analyze·regions)은 캔버스가 있어야 해서 브라우저 시험(tools/browser-tests/newui_cam.js)에서 본다.
 * 여기서는 판정식의 꼴, 여러 장 평균, 안경테 색 점수, 순서 매기기에 넣는 자리, 함께 올린 머리카락 모델 파일을 본다.
 * 묶음의 성적(실제 사진 910장)은 이 저장소에서 다시 재지 않는다. 그 자료는 연구용이라 여기에 두지 않았다. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const js = n => require(path.join('..', 'app', 'js', n));
const PC = js('personal-color.js'), Tone = js('tone.js'), Shop = js('shop.js');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }
const KEYS = ['spring', 'summer', 'autumn', 'winter'];
const sum = m => KEYS.reduce((a, k) => a + m[k], 0);
const oneHot = k => { const m = { spring: 0, summer: 0, autumn: 0, winter: 0 }; m[k] = 1; return m; };

/* 구역 하나의 값: [L 평균, 표준편차, a, a 표준편차, b, b 표준편차, ITA, ITA 표준편차, 채도, 채도 표준편차] */
const region = (L, a, b) => [L, 8, a, 3, b, 4, Math.atan2(L - 50, b) * 180 / Math.PI, 20, Math.hypot(a, b), 4];
const skin = region(66, 14, 18), eye = region(38, 6, 6), black = region(14, 1, 2), blonde = region(62, 8, 30);

/* 판정: 네 계절의 비중은 0~1이고 더하면 1, order는 큰 순서 */
[{ skin, eye, hair: black }, { skin, eye, hair: blonde }, { skin, eye, hair: null }, { skin: region(48, 16, 24), eye: null, hair: null }].forEach((r, i) => {
  const j = PC.judge(r);
  ok('비중 합 1 #' + i, Math.abs(sum(j.mix) - 1) < 1e-9, j.mix);
  ok('비중 범위 #' + i, KEYS.every(k => j.mix[k] > 0 && j.mix[k] < 1), j.mix);
  ok('큰 순서 #' + i, j.order.length === 4 && j.order.every((k, n) => !n || j.mix[j.order[n - 1]] >= j.mix[k]), j.order);
  ok('웜·밝음 비중 #' + i, Math.abs(j.warm - j.mix.spring - j.mix.autumn) < 1e-9 && Math.abs(j.light - j.mix.spring - j.mix.summer) < 1e-9);
});
/* 검은 머리는 머리색을 빼고 본다: 머리카락을 못 잰 것과 결과가 같다. 밝은 머리는 머리색이 들어가 결과가 달라진다 */
const jb = PC.judge({ skin, eye, hair: black }), jn = PC.judge({ skin, eye, hair: null }), jl = PC.judge({ skin, eye, hair: blonde });
ok('검은 머리: 머리색을 뺀다', jb.dyed === 0 && KEYS.every(k => Math.abs(jb.mix[k] - jn.mix[k]) < 1e-9), [jb.dyed, jb.mix, jn.mix]);
ok('밝은 머리: 머리색을 넣는다', jl.dyed === 1 && KEYS.some(k => Math.abs(jl.mix[k] - jn.mix[k]) > 0.01), [jl.dyed, jl.mix]);

/* 여러 장 평균: 비중은 산술 평균, spread는 웜 비중의 가장 큰 차이 */
const a = { mix: { spring: 0.4, summer: 0.3, autumn: 0.2, winter: 0.1 }, warm: 0.6 }, b = { mix: { spring: 0.2, summer: 0.1, autumn: 0.3, winter: 0.4 }, warm: 0.5 };
const all = PC.blend([a, b]);
ok('평균', KEYS.every(k => Math.abs(all.mix[k] - (a.mix[k] + b.mix[k]) / 2) < 1e-9) && all.n === 2, all);
ok('평균의 순서', all.order[0] === 'spring' && Math.abs(all.mix.spring - 0.3) < 1e-9, all.order);
ok('흔들림', Math.abs(all.spread - 0.1) < 1e-9, all.spread);
ok('한 장이면 그대로', KEYS.every(k => Math.abs(PC.blend([a]).mix[k] - a.mix[k]) < 1e-9) && PC.blend([a]).spread === 0);

/* 1순위가 35% 아래면 계절을 말하지 않는다 */
ok('뚜렷함', PC.unsure({ spring: 0.36, summer: 0.3, autumn: 0.2, winter: 0.14 }) === false);
ok('뚜렷하지 않음', PC.unsure({ spring: 0.34, summer: 0.3, autumn: 0.2, winter: 0.16 }) === true);

/* 안경테 색 점수: 한 계절뿐이면 tone.js의 표와 같고(새로 넣은 두 색 제외), 섞이면 그 사이 값 */
KEYS.forEach(k => Object.keys(Tone.AFFINITY[k]).forEach(c => ok('표 같음 ' + k + ' ' + c, Math.abs(PC.frameScore(oneHot(k), c) - Tone.affinity(k, c)) < 1e-9)));
const half = { spring: 0.5, summer: 0, autumn: 0, winter: 0.5 };
ok('섞은 점수', Math.abs(PC.frameScore(half, 'gold') - (Tone.affinity('spring', 'gold') + Tone.affinity('winter', 'gold')) / 2) < 1e-9, PC.frameScore(half, 'gold'));
ok('모르는 색은 0.4', Math.abs(PC.frameScore(half, 'no-such-colour') - 0.4) < 1e-9);
/* 매장 안경테 8종의 색은 모두 점수표에 있다(없으면 0.4로만 나와 색이 순서에 반영되지 않는다) */
Shop.LIST.forEach(p => ok('매장 테 색 ' + p.id + ' ' + p.color, KEYS.some(k => Math.abs(PC.frameScore(oneHot(k), p.color) - 0.4) > 1e-9), p.color));

/* 순서 매기기: colorScore를 주면 그 값을 색 점수로 쓴다 */
const items = Shop.LIST.map(p => ({ id: p.id, color: p.color, total: p.total, et: 4 }));
KEYS.forEach(k => {
  const bySeason = Tone.rank(items.filter(it => Tone.AFFINITY[k][it.color] != null), { season: k, faceW: 132, se: -4 });
  const byMix = Tone.rank(items.filter(it => Tone.AFFINITY[k][it.color] != null), { season: k, faceW: 132, se: -4, colorScore: c => PC.frameScore(oneHot(k), c) });
  ok('한 계절뿐이면 예전 순서와 같음 ' + k, bySeason.map(r => r.id).join() === byMix.map(r => r.id).join() && bySeason.every((r, i) => Math.abs(r.score - byMix[i].score) < 1e-9));
});
const rows = Tone.rank(items, { season: 'winter', faceW: 132, se: -4, colorScore: c => PC.frameScore(jb.mix, c) });
ok('섞은 점수로 순서', rows.length === items.length && rows.every((r, i) => (!i || rows[i - 1].score >= r.score) && r.score >= 0 && r.score <= 1.0001 && Math.abs(r.color - PC.frameScore(jb.mix, Shop.byId(r.id).color)) < 1e-9));
const warmFace = { spring: 0.1, summer: 0.05, autumn: 0.8, winter: 0.05 }, coolFace = { spring: 0.05, summer: 0.1, autumn: 0.05, winter: 0.8 };
const pair = [{ id: 'brown', color: 'mbrown', total: 131, et: 4 }, { id: 'black', color: 'black', total: 131, et: 4 }];
ok('가을 웜 쪽이면 갈색 테가 먼저', Tone.rank(pair, { faceW: 132, se: -4, colorScore: c => PC.frameScore(warmFace, c) })[0].id === 'brown');
ok('겨울 쿨 쪽이면 검정 테가 먼저', Tone.rank(pair, { faceW: 132, se: -4, colorScore: c => PC.frameScore(coolFace, c) })[0].id === 'black');

/* 잰 색을 점으로 보여 줄 때 쓰는 Lab → 색 글자: 되돌리면 같은 색 */
[[200, 150, 130], [30, 25, 22], [250, 250, 250], [0, 0, 0], [120, 60, 200]].forEach(c => {
  const l = Tone.rgbToLab(c[0], c[1], c[2]);
  ok('Lab → 색 ' + c, Tone.labHex(l[0], l[1], l[2]) === Tone.hex(c), Tone.labHex(l[0], l[1], l[2]));
});

/* 계절 이름: 화면에 보여 주는 네 이름이 모듈의 네 계절과 같은 열쇠를 쓴다 */
ok('계절 열쇠', PC.MODEL.order.slice().sort().join() === KEYS.slice().sort().join() && KEYS.every(k => Tone.SEASONS[k] && Tone.SEASONS[k].name));

/* 함께 올린 머리카락 모델: base64 글자를 풀면 TFLite 파일(받은 묶음의 것 그대로)이다 */
const mod = fs.readFileSync(path.join(__dirname, '..', 'app', 'vendor', 'mediapipe', 'hair_segmenter.model.js'), 'utf8').match(/export default "([A-Za-z0-9+/=]+)";/);
ok('머리카락 모델 파일의 꼴', !!mod);
if (mod) {
  const bytes = Buffer.from(mod[1], 'base64');
  ok('머리카락 모델 크기', bytes.length === 781148, bytes.length);
  ok('TFLite 표시', bytes.slice(4, 8).toString('latin1') === 'TFL3', bytes.slice(4, 8).toString('latin1'));
  ok('머리카락 모델이 받은 그대로', crypto.createHash('sha256').update(bytes).digest('hex') === 'a519730bd5d37aae0c60eacd2214e381efded63d692594709948ab9e7a599ab3');
}

console.log('personal-color: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
