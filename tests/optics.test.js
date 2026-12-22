// 광학 모듈 단위 테스트 (node tests/optics.test.js)
const path = require('path');
const O = require(path.join(__dirname, '..', 'app', 'js', 'optics.js'));

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name + (extra ? '  ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
}
function close(a, b, tol) { return Math.abs(a - b) <= tol; }

console.log('1) 얇은 렌즈 극한');
{
  const r = O.meridianMag(-5, 0, 1.5, 1e-9, 15, Infinity);
  ok('t→0, F1=0 → 1/(1−dF)', close(r.M, 1 / 1.075, 1e-9), 'M=' + r.M.toFixed(9));
  ok('thinMag(-5,15)=0.930233', close(O.thinMag(-5, 15), 0.9302325581, 1e-9));
  const r2 = O.meridianMag(-5, 0, 1.5, 1e-9, 15, 600);
  ok('유한 거리: 유효거리 d·D/(D+d)', close(r2.M, O.thinMag(-5, 15, 600), 1e-9), 'M=' + r2.M.toFixed(9));
}

console.log('2) 근축 공식 vs 광선추적 (중심부)');
{
  let worst = 0, cnt = 0;
  for (const lens of O.LENSES) {
    for (const S of [-0.5, -1, -2, -3, -4, -5, -6, -8, -10, -12]) {
      for (const d of [11, 15, 19]) {
        for (const D of [Infinity, 300, 600, 1000]) {
          const f = O.lensForm(lens, { S, C: 0, axis: 0 });
          const v = O.validateMeridian(S, f.F1, f.n, f.t, d, D);
          if (v.relDiff > worst) worst = v.relDiff;
          cnt++;
        }
      }
    }
  }
  ok(cnt + '개 조합 최대 상대오차 < 1e-6', worst < 1e-6, 'worst=' + worst.toExponential(3));
}

console.log('3) 난시 행렬');
{
  const m180 = O.magMatrix(0.95, 0.90, 180, 0, false);
  ok('축 180°: 가로=Ma, 세로=Mp', close(m180.m[0], 0.95, 1e-12) && close(m180.m[3], 0.90, 1e-12) && close(m180.m[1], 0, 1e-12));
  const m90 = O.magMatrix(0.95, 0.90, 90, 0, false);
  ok('축 90°: 가로=Mp, 세로=Ma', close(m90.m[0], 0.90, 1e-12) && close(m90.m[3], 0.95, 1e-12));
  const m45 = O.magMatrix(0.95, 0.90, 45, 0.1, false);
  const I = [m45.m[0] * m45.inv[0] + m45.m[1] * m45.inv[2], m45.m[0] * m45.inv[1] + m45.m[1] * m45.inv[3],
             m45.m[2] * m45.inv[0] + m45.m[3] * m45.inv[2], m45.m[2] * m45.inv[1] + m45.m[3] * m45.inv[3]];
  ok('역행렬', close(I[0], 1, 1e-12) && close(I[3], 1, 1e-12) && close(I[1], 0, 1e-12) && close(I[2], 0, 1e-12));
  const a = O.magMatrix(0.95, 0.90, 30, 0, false), b = O.magMatrix(0.95, 0.90, 150, 0, true);
  ok('거울 반전: 축 30° ↔ 150°', close(a.m[1], b.m[1], 1e-12) && close(a.m[0], b.m[0], 1e-12));
}

console.log('4) 가장자리 두께: 공개 사양서의 모든 행과 비교 (ZEISS ClearView, 지름 65·70·75 mm 원형 렌즈)');
{
  // 사양서 행: [도수, 지름, 전면 곡률(1.530), 표기 후면 곡률, 중심 두께, 가장자리 두께]
  const spec = require(path.join(__dirname, 'zeiss_clearview_rows.json'));
  const keyOf = { '1.60': '160', '1.67': '167', '1.74': '174' };
  const all = [], sph = [];
  let rowsTotal = 0, worstMm = 0;
  for (const name of Object.keys(spec)) {
    const lens = O.lensByKey(keyOf[name]);
    const errs = [];
    for (const [F, dia, fc, bc, ct, et] of spec[name].rows) {
      const f = O.lensForm(lens, { S: F, C: 0, axis: 0 });
      const model = O.thicknessAt(f, dia / 2, 0);
      const spherical = model + f.k4 * Math.pow(dia / 2, 4);
      errs.push(model / et - 1); all.push(model / et - 1); sph.push(spherical / et - 1);
      worstMm = Math.max(worstMm, Math.abs(model - et));
      rowsTotal++;
    }
    const worst = Math.max(...errs.map(Math.abs));
    ok(name + ': ' + errs.length + '개 행 모두 ±7% 안', worst < 0.07, '최대 ' + (worst * 100).toFixed(1) + '%');
  }
  const abs = all.map(Math.abs).sort((a, b) => a - b);
  const within3 = abs.filter(v => v <= 0.03).length / abs.length;
  const median = abs[Math.floor(abs.length / 2)];
  ok('전체 ' + rowsTotal + '개 행의 90% 이상이 ±3% 안', within3 >= 0.9,
     (within3 * 100).toFixed(0) + '%가 ±3% 안, 중앙값 ' + (median * 100).toFixed(2) + '%, 최대 ' + (abs[abs.length - 1] * 100).toFixed(1) + '% (' + worstMm.toFixed(2) + ' mm)');
  const s2 = sph.slice().sort((a, b) => a - b);
  console.log('     참고: 비구면 보정 없이(구면 가정) 계산하면 사양서보다 ' + (s2[0] * 100).toFixed(1) + '% ~ ' + (s2[s2.length - 1] * 100).toFixed(1) +
    '% (중앙값 ' + (s2[Math.floor(s2.length / 2)] * 100).toFixed(1) + '%) 두껍다');
  // 전면 곡률 표가 사양서 값(구간 톱니)의 범위 안에 있는지
  let fcWorst = 0;
  for (const name of Object.keys(spec)) {
    const lens = O.lensByKey(keyOf[name]);
    for (const [F, dia, fc] of spec[name].rows) fcWorst = Math.max(fcWorst, Math.abs(O.frontCurve(lens, F) - fc));
  }
  ok('전면 곡률: 사양서 개별 행과의 차이 ≤ 0.36 D', fcWorst <= 0.36, '최대 ' + fcWorst.toFixed(2) + ' D');
  let ctWorst = 0;
  for (const name of Object.keys(spec)) {
    const lens = O.lensByKey(keyOf[name]);
    for (const [F, dia, fc, bc, ct] of spec[name].rows) ctWorst = Math.max(ctWorst, Math.abs(O.centerThickness(lens, F) - ct));
  }
  ok('중심 두께: 사양서 개별 행과의 차이 ≤ 0.1 mm', ctWorst <= 0.1 + 1e-9, '최대 ' + ctWorst.toFixed(2) + ' mm');
  ok('사양서 범위 판정', O.inSpecRange(O.lensByKey('160'), -8) && !O.inSpecRange(O.lensByKey('160'), -8.25) &&
     !O.inSpecRange(O.lensByKey('174'), -2) && O.inSpecRange(O.lensByKey('174'), -2.25) && !O.inSpecRange(O.lensByKey('156'), -4));
}

console.log('5) 부피·무게');
{
  const pts = [];
  for (let i = 0; i < 180; i++) { const a = i * 2 * Math.PI / 180; pts.push([25 * Math.cos(a), 25 * Math.sin(a)]); }
  const f0 = O.lensForm(O.lensByKey('160'), { S: 0, C: 0, axis: 0 });
  const g0 = O.lensGeometry(f0, pts, { x: 0, y: 0 }, 0, false);
  ok('도수 0: 부피 ≈ 면적 × 2.0', close(g0.volume, Math.PI * 625 * 2.0, Math.PI * 625 * 2.0 * 0.02), 'V=' + g0.volume.toFixed(0));
  const f5 = O.lensForm(O.lensByKey('160'), { S: -5, C: 0, axis: 0 });
  const g5 = O.lensGeometry(f5, pts, { x: 0, y: 0 }, 0, false);
  ok('−5D: 가장자리 균일(원형, 중심 일치)', close(g5.etMax, g5.etMin, 0.02), 'ET=' + g5.etMax.toFixed(2));
  const fc = O.lensForm(O.lensByKey('160'), { S: -3, C: -2, axis: 180 });
  const gc = O.lensGeometry(fc, pts, { x: 0, y: 0 }, 180, false);
  ok('난시 축 180°: 위아래 가장자리가 더 두껍다', gc.etMaxPt && Math.abs(gc.etMaxPt[1]) > Math.abs(gc.etMaxPt[0]),
     'max@' + gc.etMaxPt.map(v => v.toFixed(1)).join(','));
}

console.log('6) 렌즈 위치 모델');
{
  const base = { rx: { S: -5, C: 0, axis: 0 }, vd: 12, eyeOffset: 3, camDist: Infinity, yRef: 25 };
  const ref = O.eyeMagnification(Object.assign({}, base, { lens: O.lensByKey('160') }));
  ok('기준 렌즈(1.60) 위치 이동 0', close(ref.shift, 0, 1e-12));
  const off = O.eyeMagnification(Object.assign({}, base, { lens: O.lensByKey('174'), positionModel: false }));
  ok('위치 모델 끄면 정점거리 고정', close(off.vd, 12, 1e-12));
}

console.log('\n── 참고 표: 정점거리 12 mm, 동공면 +3 mm, 관찰 거리 ∞, 렌즈 반폭 25 mm, 산각 위치는 앞면 맞춤 ──');
for (const S of [-2, -5, -8]) {
  console.log('S = ' + S.toFixed(2) + ' D   (얇은 렌즈 기준식: ' + ((1 - O.thinMag(S, 15)) * 100).toFixed(2) + '%)');
  for (const lens of O.LENSES) {
    const r = O.eyeMagnification({ rx: { S, C: 0, axis: 0 }, lens, vd: 12, eyeOffset: 3, camDist: Infinity, yRef: 25 });
    const r0 = O.eyeMagnification({ rx: { S, C: 0, axis: 0 }, lens, vd: 12, eyeOffset: 3, camDist: Infinity, yRef: 25, positionModel: false });
    const r6 = O.eyeMagnification({ rx: { S, C: 0, axis: 0 }, lens, vd: 12, eyeOffset: 3, camDist: 600, yRef: 25 });
    console.log('  ' + lens.label.padEnd(8) + ' BC ' + r.form.bc153.toFixed(2) + '  CT ' + r.form.t.toFixed(1) +
      '  VD ' + r.vd.toFixed(2) + '  축소 ' + ((1 - r.Ma) * 100).toFixed(2) + '%' +
      '  (위치고정 ' + ((1 - r0.Ma) * 100).toFixed(2) + '%, 60cm ' + ((1 - r6.Ma) * 100).toFixed(2) + '%)' +
      '  ET@25 ' + O.thicknessAt(r.form, 25, 0).toFixed(2) + ' mm');
  }
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
