/* 새 안경 등록 점검: 사진에서 테를 오려 내는 계산(cutout.js)과 등록한 테의 저장·목록(custom.js). 실행: node tests/cutout.test.js
   사진은 이 파일이 그 자리에서 만든 그림이다(밝은 바탕, 타원 테 두 개, 코걸이, 엔드피스). 브라우저가 필요한 build 는 tools/browser-tests/newui_reg.js 가 본다. */
const path = require('path'), js = n => require(path.join('..', 'app', 'js', n));
const Frames = js('frames.js'), Shop = js('shop.js'), Sun = js('sun.js'), Custom = js('custom.js'), Cutout = js('cutout.js'), Render = js('render.js'), Sim = js('sim.js');
let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) pass++; else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }

/* ── 그림 만들기 ─────────────────────────────────────────────── */
const W = 640, H = 360, BG = [244, 243, 240], RIM = [22, 22, 25];
/* o: { lens: [r,g,b] 색 렌즈(없으면 투명), rot: 기울기(rad), scale, rim: 테 색, busy: 무늬 바탕, blank: 안경 없음 } */
function picture(o) {
  o = o || {};
  const d = new Uint8ClampedArray(W * H * 4), rim = o.rim || RIM, k = o.scale || 1, c = Math.cos(-(o.rot || 0)), s = Math.sin(-(o.rot || 0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let col = o.busy && ((Math.floor(x / 40) + Math.floor(y / 40)) % 2) ? [90, 99, 107] : BG;
    if (!o.blank) {
      const dx = (x - 320) / k, dy = (y - 180) / k, u = dx * c - dy * s, v = dx * s + dy * c;       // 안경 좌표(가운데 0,0)
      const e = (cx, rx, ry) => ((u - cx) / rx) ** 2 + (v / ry) ** 2;
      const hole = e(-105, 80, 62) <= 1 || e(105, 80, 62) <= 1, ring = e(-105, 90, 72) <= 1 || e(105, 90, 72) <= 1;
      const bridge = Math.abs(u) <= 20 && v >= -20 && v <= -8, end = Math.abs(u) >= 193 && Math.abs(u) <= 207 && v >= -30 && v <= -16;
      if (hole) col = o.lens || col; else if (ring || bridge || end) col = rim;
    }
    const i = (y * W + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
  }
  return { data: d, width: W, height: H };
}
const near = (v, want, tol) => Math.abs(v - want) <= tol;

/* ── 재기(analyze) ─────────────────────────────────────────────── */
const img = picture(), an = Cutout.analyze(img);
ok('투명 렌즈 사진: 렌즈 자리를 찾는다', an.ok && an.mode === 'clear' && !an.tinted, [an.ok, an.why, an.mode]);
ok('렌즈 구멍의 가로·세로·사이 거리(화소): 160, 124, 50 근처', an.ok && near(an.A, 160, 4) && near(an.B, 124, 4) && near(an.DBL, 50, 4), an.ok && [an.A, an.B, an.DBL]);
ok('기울기는 0, 좌우 차이는 거의 없다', an.ok && Math.abs(an.angle) < 0.004 && an.diff.rel < 0.01, an.ok && [an.angle, an.diff]);
ok('렌즈 모양은 96점, 렌즈 상자 가운데 기준', an.ok && an.contour.length === 96 && an.contour.every(p => Math.abs(p[0]) <= an.A / 2 + 1.5 && Math.abs(p[1]) <= an.B / 2 + 1.5));
ok('렌즈 모양은 오른쪽(+x)에서 시작해 아래(+y)로 돈다', an.ok && an.contour[0][0] > an.A / 2 - 3 && Math.abs(an.contour[0][1]) < 6 && an.contour[24][1] > an.B / 2 - 3 && an.contour[48][0] < -an.A / 2 + 3, an.ok && [an.contour[0], an.contour[24], an.contour[48]]);
ok('바탕색을 그대로 읽는다', an.ok && an.bg.every((v, i) => near(v, BG[i], 2)) && an.spread < 0.05, [an.bg, an.spread]);
ok('두 렌즈의 한가운데는 그림의 가로 가운데', an.ok && near(an.cxm, 320, 1.5) && near(an.cyBox, 180, 2), an.ok && [an.cxm, an.cyBox]);

/* ── 오려 내기(cut) ─────────────────────────────────────────────── */
const cu = an.ok ? Cutout.cut(img, an) : null, alpha = (x, y) => cu.rgba[(y * W + x) * 4 + 3], rgb = (x, y) => Array.from(cu.rgba.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
if (cu) {
  ok('테 위는 불투명', alpha(215, 113) > 240 && alpha(425, 247) > 240 && alpha(320, 166) > 240, [alpha(215, 113), alpha(425, 247), alpha(320, 166)]);
  ok('렌즈 구멍 안과 바탕은 투명', alpha(215, 180) === 0 && alpha(425, 180) === 0 && alpha(20, 20) === 0 && alpha(320, 300) === 0, [alpha(215, 180), alpha(425, 180), alpha(20, 20)]);
  ok('테 색을 그대로 옮긴다', rgb(215, 113).every((v, i) => near(v, RIM[i], 6)) && cu.core.every((v, i) => near(v, RIM[i], 6)), [rgb(215, 113), cu.core]);
  ok('림 두께 10화소 근처, 테 상자는 엔드피스까지', near(cu.rim, 10, 2.5) && near(cu.box.x0, 113, 3) && near(cu.box.x1, 527, 3) && near(cu.box.y0, 108, 3) && near(cu.box.y1, 252, 3), [cu.rim, cu.box]);
  ok('엔드피스 끝의 자리(가운데에서 207화소 바깥, 렌즈 가운데보다 위)', near(cu.end.x, 207, 5) && cu.end.y < -8 && cu.end.y > -40, cu.end);
  let soft = 0, hard = 0;
  for (let i = 3; i < cu.rgba.length; i += 4) { if (cu.rgba[i] === 255) hard++; else if (cu.rgba[i] > 0) soft++; }
  ok('가장자리만 반투명(전체의 일부)', hard > 8000 && soft > 0 && soft < hard * 0.5, [hard, soft]);
}

/* ── 색 렌즈(선글라스) ─────────────────────────────────────────────── */
const sunImg = picture({ lens: [58, 63, 69] }), sa = Cutout.analyze(sunImg);
ok('색 렌즈 사진: 렌즈를 색으로 찾는다', sa.ok && sa.tinted && sa.mode === 'tinted', [sa.ok, sa.why, sa.mode]);
ok('색 렌즈에서도 크기가 같다(화소 160, 124, 50 근처)', sa.ok && near(sa.A, 160, 6) && near(sa.B, 124, 6) && near(sa.DBL, 50, 6), sa.ok && [sa.A, sa.B, sa.DBL]);
ok('렌즈 색을 읽는다', sa.ok && sa.lensRGB.every((v, i) => near(v, [58, 63, 69][i], 8)), sa.lensRGB);
if (sa.ok) {
  const sc = Cutout.cut(sunImg, sa), a2 = (x, y) => sc.rgba[(y * W + x) * 4 + 3];
  ok('색 렌즈는 구멍으로 뚫고 테만 남긴다', a2(215, 180) === 0 && a2(425, 180) === 0 && a2(215, 113) > 240 && a2(320, 166) > 240, [a2(215, 180), a2(215, 113), a2(320, 166)]);
}
const faint = Cutout.analyze(picture({ lens: [238, 238, 236] })), light = Cutout.analyze(picture({ lens: [205, 210, 214] }));
ok('바탕과 거의 같은 렌즈는 투명 렌즈로 본다', faint.ok && !faint.tinted && faint.mode === 'clear', [faint.ok, faint.why, faint.tinted, faint.lensD]);
ok('옅어도 눈에 띄게 색이 있으면 색 렌즈로 본다(종류는 양식에서 바꿀 수 있다)', light.ok && light.tinted && near(light.A, 160, 6), [light.ok, light.why, light.tinted, light.lensD]);

/* ── 기울어진 사진, 작은 사진, 안 되는 사진 ─────────────────────────── */
const tilt = Cutout.analyze(picture({ rot: 0.07 }));
ok('기울어진 사진: 기울기를 잰다(0.07 rad 근처)', tilt.ok && near(Math.abs(tilt.angle), 0.07, 0.012), tilt.ok && tilt.angle);
const half = Cutout.analyze(picture({ scale: 0.5 }));
ok('절반 크기로 찍힌 안경: 크기도 절반', half.ok && near(half.A, 80, 4) && near(half.DBL, 25, 4), half.ok && [half.A, half.DBL]);
ok('안경이 없는 사진은 none', Cutout.analyze(picture({ blank: true })).why === 'none');
ok('무늬 바탕은 bg', Cutout.analyze(picture({ busy: true })).why === 'bg');
const tiny = Cutout.analyze(picture({ scale: 0.15 }));
ok('너무 작게 찍힌 안경은 받지 않는다', !tiny.ok && ['small', 'none', 'lens'].indexOf(tiny.why) >= 0, tiny.why);
const solid = Cutout.analyze(picture({ lens: RIM }));
ok('렌즈와 테를 가를 수 없으면(한 덩어리) lens', !solid.ok && solid.why === 'lens', [solid.ok, solid.why]);

/* ── 작은 도구 ─────────────────────────────────────────────── */
ok('색 이름: 검정 뿔테·메탈', Cutout.colorKey([22, 22, 25], false, 0) === 'black' && Cutout.colorKey([22, 22, 25], true, 0) === 'mblack');
ok('색 이름: 금속 금색·은색', Cutout.colorKey([200, 170, 90], true, 0) === 'gold' && Cutout.colorKey([180, 186, 190], true, 0) === 'silver');
ok('색 이름: 얼룩진 갈색은 호피, 고른 갈색은 브라운', Cutout.colorKey([120, 70, 40], false, 0.5) === 'tortoise' && Cutout.colorKey([100, 62, 40], false, 0.1) === 'brown');
ok('색 이름은 모두 frames.js 에 있는 것', [[22, 22, 25], [250, 250, 250], [120, 120, 120], [30, 40, 90], [200, 120, 110], [150, 160, 90], [230, 200, 180]]
  .every(c => [true, false].every(m => [0, 0.5].every(sp => !!Frames.COLORS[Cutout.colorKey(c, m, sp)]))));
const L1 = Cutout.lensOf([58, 63, 69], BG), L2 = Cutout.lensOf([120, 80, 50], BG), L3 = Cutout.lensOf([70, 100, 70], BG);
ok('렌즈 색: 회색은 스모크, 농도는 5 단위(20~90)', L1.tint === 'smoke' && L1.dens % 5 === 0 && L1.dens >= 60 && L1.dens <= 90 && L1.mirror === '', L1);
ok('렌즈 색: 갈색은 브라운, 초록은 그린', L2.tint === 'brown' && L3.tint === 'green', [L2, L3]);
ok('렌즈 색: 아주 옅어도 20, 아주 진해도 90', Cutout.lensOf([240, 240, 238], BG).dens === 20 && Cutout.lensOf([2, 2, 2], BG).dens === 90);
const hull = Cutout.hullOf([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5], [3, 7], [5, 0]]);
ok('볼록 껍질: 안쪽 점과 변 위의 점은 빠진다', hull.length === 4 && hull.every(p => (p[0] === 0 || p[0] === 10) && (p[1] === 0 || p[1] === 10)), hull);
const pol = Cutout.polarOf([[-20, -10], [20, -10], [20, 10], [-20, 10]], 0, 0, false, 8);
ok('가운데에서 잰 반지름: 네모의 옆은 20, 위아래는 10', near(pol[0], 20, 1e-6) && near(pol[2], 10, 1e-6) && near(pol[4], 20, 1e-6) && near(pol[6], 10, 1e-6), Array.from(pol));

/* ── 등록한 테(custom.js) ─────────────────────────────────────────────── */
function fakeStore(init) { const m = Object.assign({}, init); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { if (m.__full) throw new Error('quota'); m[k] = String(v); }, raw: m }; }
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/* 위에서 잰 값으로 등록할 값 한 벌(브라우저의 Cutout.build 가 만드는 것과 같은 꼴). 1 mm = 3화소로 본다 */
function entry(over) {
  const S = 3, e = {
    wear: 'glasses', model: '시험 등록테 T-1', short: '시험 뿔테', price: 99000, A: +(an.A / S).toFixed(1), B: +(an.B / S).toFixed(1), DBL: +(an.DBL / S).toFixed(1), total: 138,
    color: 'black', rim: { type: 'acetate', w: 3.3 }, contour: an.contour.map(p => [+(p[0] / S).toFixed(2), +(p[1] / S).toFixed(2)]), thumb: PNG, bg: '#F4F3F0', span: 0.8, mid: 0.1,
    lens: { tint: 'brown', dens: 62, mirror: 'blue' },
    tex: { src: PNG, w: 420, h: 150, cx: 210, cy: 75, s: S, end: [69, -7.7], templeH: 3.7, temple: [22, 22, 25], sh: { src: PNG, w: 225, h: 90, s: 1.5, pad: 5 } }
  };
  return Object.assign(e, over || {});
}
const c1 = Custom.clean(entry());
ok('맞는 값은 받는다', !!c1 && c1.custom && c1.wear === 'glasses' && c1.brand === '' && c1.kind === '안경' && c1.est === true && c1.lens === null && c1.bridge === 'saddle', c1 && [c1.wear, c1.kind, c1.est, c1.lens]);
ok('선글라스는 렌즈 색을 정해진 값으로 맞춘다(농도 5 단위, 미러 없음)', (c => !!c && c.kind === '선글라스' && c.lens.tint === 'brown' && c.lens.dens === 60 && c.lens.mirror === '')(Custom.clean(entry({ wear: 'sun' }))));
ok('모르는 렌즈 색·색 이름은 기본값으로', (c => c.lens.tint === 'smoke' && c.lens.dens === 70 && c.color === 'black')(Custom.clean(entry({ wear: 'sun', lens: { tint: 'zebra', dens: 500 }, color: 'constructor' }))));
ok('이름은 한 줄 글자만, 길이를 자른다', (c => c.model === 'a b' && c.short.length === 12)(Custom.clean(entry({ model: ' a\n\tb ', short: '가'.repeat(40) }))));
ok('이름이 비면 서로 채운다', (c => c.model === '시험 뿔테')(Custom.clean(entry({ model: '' }))) && (c => c.short === '안경' && c.model === '안경')(Custom.clean(entry({ model: '', short: '' }))));
ok('가격은 양수만(아니면 없음)', Custom.clean(entry({ price: -5 })).price === null && Custom.clean(entry({ price: '9' })).price === null && Custom.clean(entry({ price: 1234.4 })).price === 1234);
const bad = [
  ['숫자가 아닌 크기', { A: '50' }], ['범위 밖의 크기', { A: 500 }], ['NaN', { B: NaN }], ['점이 모자란 렌즈 모양', { contour: [[0, 0]] }], ['글자가 든 렌즈 모양', { contour: entry().contour.map((p, i) => i === 5 ? ['x', 0] : p) }],
  ['그림이 없는 것', { tex: null }], ['밖의 주소를 가리키는 그림', { tex: Object.assign({}, entry().tex, { src: 'https://example.com/a.png' }) }],
  ['스크립트 주소', { tex: Object.assign({}, entry().tex, { src: 'javascript:alert(1)' }) }], ['SVG 그림', { tex: Object.assign({}, entry().tex, { src: 'data:image/svg+xml;base64,AAAA' }) }],
  ['그림 밖의 기준점', { tex: Object.assign({}, entry().tex, { cx: 9999 }) }], ['엔드피스 자리가 없는 것', { tex: Object.assign({}, entry().tex, { end: null }) }]
];
bad.forEach(b => ok('받지 않는다: ' + b[0], Custom.clean(entry(b[1])) === null));
ok('받지 않는다: 값이 아닌 것', [null, 7, 'x', [], undefined].every(v => Custom.clean(v) === null));
ok('고르는 줄 사진·그림자·바탕색이 맞지 않으면 그것만 뺀다', (c => !!c && c.thumb === '' && c.tex.sh === undefined && c.bg === '#ECEEE9')(Custom.clean(entry({ thumb: 'http://x/y.jpg', bg: 'red', tex: Object.assign({}, entry().tex, { sh: { src: 'x' } }) }))));

const n0 = Shop.LIST.length, g0 = Sun.LIST.length, st = fakeStore();
ok('빈 저장소로 시작', Custom.use(st) === 0 && Custom.list().length === 0);
const r1 = Custom.add(entry()), r2 = Custom.add(entry({ wear: 'sun', short: '시험 선글라스' }));
ok('등록하면 번호를 받고 저장된다', r1.id === 'c1' && r1.saved && r2.id === 'c2' && r2.saved && JSON.parse(st.raw[Custom.KEY]).list.length === 2, [r1, r2]);
ok('안경은 안경 목록, 선글라스는 선글라스 목록 뒤에 붙는다', Shop.LIST.length === n0 + 1 && Sun.LIST.length === g0 + 1 && Shop.LIST[n0].id === 'c1' && Sun.LIST[g0].id === 'c2' && Shop.byId('c1').custom && Sun.byId('c2').lens.tint === 'brown');
const f1 = Frames.byId('c1'), f2 = Frames.byId('c2');
ok('그리는 테로도 등록된다(실제 상품, 렌즈 모양 96점, 오려 낸 그림)', Frames.has('c1') && f1.product && f1.contour.length === 96 && f1.colors.join() === 'black' && !!f1.tex && !f1.sun && f2.sun && f2.lens.dens === 60);
const o1 = Frames.outline(f1, 1, 1), o2 = Frames.outline(f1, 1, -1), xs = o1.map(p => p[0]);
ok('렌즈 모양을 그대로 쓴다(귀 쪽이 +x, 왼쪽은 좌우를 뒤집은 것, 가로 폭은 A 근처)', o1.length === 96 && o2.every((p, i) => p[0] === -o1[i][0] && p[1] === o1[i][1]) && near(Math.max.apply(null, xs) - Math.min.apply(null, xs), f1.A, 0.6), [Math.max.apply(null, xs) - Math.min.apply(null, xs), f1.A]);
ok('저장한 값에는 풀어 둔 그림이 들어가지 않는다', !/"img"/.test(st.raw[Custom.KEY]) && st.raw[Custom.KEY].length < 20000, st.raw[Custom.KEY].length);
/* 화면 계산: 등록한 테를 써도 도수는 그대로 적용된다(같은 도수의 다른 안경과 같은 값), 렌즈 가장자리 두께도 나온다 */
{
  const SampleFace = js('sample-face.js'), FaceDetect = js('face-detect.js'), g = FaceDetect.finalize(SampleFace.geometry());
  const base = patch => Object.assign({ rx: { R: { S: -4, C: 0, axis: 180 }, L: { S: -4, C: 0, axis: 180 } }, linked: true, lensKey: '160', frameId: 'boston', frameColor: 'black',
    frameScale: 1, frameDy: 0, vd: 12, camDist: 0, pdMode: 'iris', pdMm: 63, mirrored: false, opts: { depth: true }, calib: {} }, patch || {});
  const ref = Sim.compute(base(), g).summary, got = Sim.compute(base({ frameId: 'c1' }), g).summary, sun = Sim.compute(base({ frameId: 'c2' }), g).summary;
  ok('등록한 안경으로 화면 계산(같은 도수의 안경과 같은 값)', Math.abs(got.minif - ref.minif) < 1e-9 && got.minif > 0.045 && got.minif < 0.065, got.minif);
  ok('등록한 선글라스도 같다', Math.abs(sun.minif - ref.minif) < 1e-9, sun.minif);
  ok('렌즈 가장자리 두께가 나온다(추천 순서에 쓴다)', isFinite(got.etMax) && got.etMax > 1 && got.etMax < 12, got.etMax);
}
const again = fakeStore({ [Custom.KEY]: st.raw[Custom.KEY] });
ok('다시 열면 그대로 돌아온다', Custom.use(again) === 2 && Shop.LIST.length === n0 + 1 && Sun.LIST.length === g0 + 1 && Shop.byId('c1').model === '시험 등록테 T-1' && Shop.byId('c1').price === 99000 && Sun.byId('c2').short === '시험 선글라스');
const r3 = Custom.remove('c1');
ok('지우면 목록·그리는 테·저장소에서 빠진다', r3.ok && r3.saved && Shop.LIST.length === n0 && !Shop.byId('c1') && !Frames.has('c1') && JSON.parse(again.raw[Custom.KEY]).list.map(p => p.id).join() === 'c2');
ok('없는 번호를 지우려 하면 아무 일도 없다', !Custom.remove('c1').ok && !Custom.remove('s1').ok && Shop.LIST.length === n0 && !!Shop.byId('s1'));
ok('지운 번호는 다시 쓰지 않는다', Custom.add(entry()).id === 'c3');
again.raw.__full = true;
const r4 = Custom.add(entry());
ok('저장소가 차면 열려 있는 동안만 남고, 그렇다고 알려 준다', r4.id === 'c4' && r4.saved === false && !!Shop.byId('c4'));
again.raw.__full = false;
const many = fakeStore(); Custom.use(many);
let last = null; for (let i = 0; i < Custom.MAX + 2; i++) last = Custom.add(entry());
ok('최대 ' + Custom.MAX + '개까지만 등록된다', Custom.list().length === Custom.MAX && last.why === 'full' && Shop.LIST.length === n0 + Custom.MAX, [Custom.list().length, last]);
ok('맞지 않는 값은 등록되지 않는다', Custom.use(fakeStore()) === 0 && Custom.add(entry({ A: 'x' })).why === 'bad' && Shop.LIST.length === n0);
const junk = fakeStore({ [Custom.KEY]: JSON.stringify({ n: 'x', list: [7, null, entry(), Object.assign(entry(), { id: 'c5' }), Object.assign(entry(), { id: 'c5' }), Object.assign(entry({ A: 999 }), { id: 'c6' }), Object.assign(entry(), { id: 's1' }), Object.assign(entry(), { id: '__proto__' })] }) });
ok('저장소에 엉뚱한 값이 섞여 있으면 맞는 것만 살린다(번호 없는 것, 겹친 번호, 처음부터 있던 번호는 버림)', Custom.use(junk) === 1 && Custom.list()[0].id === 'c5' && Shop.LIST.length === n0 + 1 && Shop.byId('s1').brand !== '');
ok('깨진 저장소도 빈 것으로 본다', Custom.use(fakeStore({ [Custom.KEY]: '{oops' })) === 0 && Custom.use(fakeStore({ [Custom.KEY]: '[1,2]' })) === 0 && Custom.use(null) === 0 && Shop.LIST.length === n0 && Sun.LIST.length === g0);
ok('저장소가 없어도 열려 있는 동안은 등록된다', (r => r.id === 'c1' && r.saved === false)(Custom.add(entry())) && Custom.remove('c1').ok && Shop.LIST.length === n0);

console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
