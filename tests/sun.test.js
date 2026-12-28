/* 선글라스 점검: 렌즈 색 계산(농도 = 1 − 밝기), 선글라스 4종의 등록·치수·처음 렌즈, 화면 계산. 실행: node tests/sun.test.js */
const path = require('path'), js = n => require(path.join('..', 'app', 'js', n));
const Frames = js('frames.js'), Shop = js('shop.js'), Sun = js('sun.js'), Render = js('render.js'), Sim = js('sim.js'), SampleFace = js('sample-face.js'), FaceDetect = js('face-detect.js');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }
const lum = m => 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2];

/* 렌즈 색: 농도 d 를 주면 흰 빛이 지난 뒤의 밝기가 1 − d (농도 85% = 빛을 15%만 보냄) */
['smoke', 'brown', 'green', 'blue'].forEach(key => {
  [0.2, 0.5, 0.68, 0.85].forEach(d => {
    const t = Render.tintOf(key, d);
    ok(key + ' ' + d + ' 밝기', !!t && Math.abs(lum(t.mul) - (1 - d)) < 0.003, t && lum(t.mul));
    ok(key + ' ' + d + ' 범위', t.mul.every(v => v > 0 && v <= 1) && /^rgb\(\d+,\d+,\d+\)$/.test(t.css), t.mul);
  });
});
const at = (key, d) => Render.tintOf(key, d === undefined ? 0.8 : d).mul;
ok('스모크는 거의 무채색', Math.max.apply(null, at('smoke')) / Math.min.apply(null, at('smoke')) < 1.2, at('smoke'));
ok('브라운은 빨강 > 초록 > 파랑', at('brown')[0] > at('brown')[1] && at('brown')[1] > at('brown')[2], at('brown'));
ok('그린은 초록이 가장 많이 남는다', at('green')[1] > at('green')[0] && at('green')[1] > at('green')[2], at('green'));
ok('블루는 파랑 > 초록 > 빨강', at('blue')[2] > at('blue')[1] && at('blue')[1] > at('blue')[0], at('blue'));
ok('진할수록 모든 색이 덜 지난다', [0, 1, 2].every(c => at('brown', 0.85)[c] < at('brown', 0.5)[c] && at('brown', 0.5)[c] < at('brown', 0.2)[c]));
ok('농도 0 은 맑은 렌즈', at('smoke', 0).every(v => Math.abs(v - 1) < 0.002), at('smoke', 0));
ok('농도는 95%에서 막는다', Render.tintOf('smoke', 2).dens === 0.95 && lum(Render.tintOf('smoke', 2).mul) > 0.045);
ok('모르는 색은 없음으로', Render.tintOf('pink', 0.5) === null && Render.tintOf('', 0.5) === null);
ok('이름', Render.tintOf('smoke', 0.5).name === '스모크' && Render.tintOf('brown', 0.5).name === '브라운' && Render.tintOf('green', 0.5).name === '그린' && Render.tintOf('blue', 0.5).name === '블루');
const mir = Render.tintOf('blue', 0.78, 'blue');
ok('미러 렌즈는 이름에 미러가 붙고 겉면 색 띠가 있다', mir.name === '블루 미러' && mir.mirror === 'blue' && Array.isArray(mir.stops) && mir.stops.length >= 2 && mir.stops.every(s => s[0] >= 0 && s[0] <= 1 && /^rgba\(/.test(s[1])), mir);
ok('미러가 있어도 렌즈 색 계산은 같다', mir.mul.join() === Render.tintOf('blue', 0.78).mul.join());
ok('모르는 미러는 미러 없이', Render.tintOf('smoke', 0.5, 'gold').mirror === '' && Render.tintOf('smoke', 0.5, 'gold').stops === null && Render.tintOf('smoke', 0.5, 'gold').name === '스모크');

/* 선글라스 4종(고글형 g4 는 뺐다): 등록, 치수, 처음 렌즈 */
ok('선글라스 4종', Sun.LIST.length === 4 && Sun.LIST.map(p => p.id).join() === 'g1,g2,g3,g5', Sun.LIST.map(p => p.id));
ok('뺀 고글형은 테 목록에도 없다', !Frames.has('g4') && !Sun.byId('g4'));
ok('매장 안경테 8종과 번호가 겹치지 않는다', Sun.LIST.every(p => !Shop.byId(p.id)) && Shop.LIST.every(p => !Sun.byId(p.id)));
ok('간단한 이름이 서로 다르다', new Set(Sun.LIST.map(p => p.short)).size === 4 && new Set(Sun.LIST.map(p => p.model)).size === 4);
Sun.LIST.forEach(p => {
  const f = Frames.byId(p.id);
  ok(p.id + ' 테 등록', Frames.has(p.id) && f.product === true && f.sun === true && f.name === p.model, f && f.name);
  ok(p.id + ' 찾기', Sun.byId(p.id) === p);
  ok(p.id + ' 치수', p.A >= 48 && p.A <= 64 && p.B >= 28 && p.B <= 52 && p.DBL >= 12 && p.DBL <= 22 && p.total >= 130 && p.total <= 152 && p.total >= 2 * p.A + p.DBL, p);
  ok(p.id + ' 어림한 치수라고 적혀 있고 가격·브랜드는 비어 있다', p.est === true && p.price === null && !p.brand && p.kind === '선글라스', p);
  ok(p.id + ' 테 색', !!Frames.COLORS[p.color] && f.colors.join() === p.color, p.color);
  ok(p.id + ' 처음 렌즈', !!p.lens && !!Render.TINTS[p.lens.tint] && p.lens.dens >= 20 && p.lens.dens <= 90 && (!p.lens.mirror || !!Render.MIRRORS[p.lens.mirror]) && f.lens === p.lens, p.lens);
  [[1, '오른쪽'], [-1, '왼쪽']].forEach(([sign, side]) => {
    const pts = Frames.outline(f, 1, sign, 96), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const w = Math.max.apply(null, xs) - Math.min.apply(null, xs), hh = Math.max.apply(null, ys) - Math.min.apply(null, ys);
    ok(p.id + ' ' + side + ' 렌즈 테두리가 가로 A × 세로 B 안에 꼭 맞는다', Math.abs(w - p.A) < 0.6 && Math.abs(hh - p.B) < 0.6, { w: +w.toFixed(2), h: +hh.toFixed(2), A: p.A, B: p.B });
    ok(p.id + ' ' + side + ' 테두리 점이 모두 수', pts.length >= 48 && pts.every(q => isFinite(q[0]) && isFinite(q[1])));
  });
});
ok('미러 렌즈는 투브릿지', Sun.LIST.filter(p => p.lens.mirror).map(p => p.id).join() === 'g5');
ok('무테는 테두리 없음, 투브릿지는 윗막대', Frames.byId('g3').rim.type === 'none' && Frames.byId('g5').bar === true);

/* 화면 계산: 선글라스를 써도 도수가 그대로 적용된다(눈이 작아 보이는 정도 summary.minif 는 같은 도수의 안경과 같다. −4.00 이면 5%대) */
function baseState(patch) {
  const s = { rx: { R: { S: -4, C: 0, axis: 180 }, L: { S: -4, C: 0, axis: 180 } }, linked: true, lensKey: '160', frameId: 'boston', frameColor: 'black',
    frameScale: 1, frameDy: 0, vd: 12, camDist: 0, pdMode: 'iris', pdMm: 63, mirrored: false, opts: { depth: true }, calib: {} };
  return Object.assign(s, patch || {});
}
const g = FaceDetect.finalize(SampleFace.geometry());
{
  const ref = Sim.compute(baseState(), g).summary.minif, zero = { R: { S: 0, C: 0, axis: 180 }, L: { S: 0, C: 0, axis: 180 } }, ref0 = Sim.compute(baseState({ rx: zero }), g).summary.minif;
  ok('기준: −4.00 안경은 눈이 5%대로 작아 보인다', ref > 0.045 && ref < 0.065, ref);
  Sun.LIST.forEach(p => {
    const r = Sim.compute(baseState({ frameId: p.id, frameColor: p.color }), g);
    ok(p.id + ' 화면 계산(같은 도수의 안경과 같은 값)', !!r && Math.abs(r.summary.minif - ref) < 1e-9, r && r.summary.minif);
    const plano = Sim.compute(baseState({ frameId: p.id, frameColor: p.color, rx: zero }), g);
    ok(p.id + ' 도수 0 이면 눈 크기는 거의 그대로(도수 없는 안경과 같은 값)', Math.abs(plano.summary.minif - ref0) < 1e-9 && Math.abs(plano.summary.minif) < 0.01, plano.summary.minif);
  });
}
console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
