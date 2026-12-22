/* sim.js 점검: 예시 얼굴 기준점으로 화면 계산이 광학 모델과 맞게 이어지는지 확인한다. 실행: node tests/sim.test.js */
const Optics = require('../app/js/optics.js'), Frames = require('../app/js/frames.js'), FaceDetect = require('../app/js/face-detect.js');
const SampleFace = require('../app/js/sample-face.js'), Sim = require('../app/js/sim.js');

let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; } else { fail++; console.log('FAIL', name, detail || ''); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

function baseState(patch) {
  const s = { rx: { R: { S: -4, C: 0, axis: 180 }, L: { S: -4, C: 0, axis: 180 } }, linked: true, lensKey: '160', frameId: 'boston', frameColor: 'black',
    frameScale: 1, frameDy: 0, vd: 12, camDist: 0, pdMode: 'iris', pdMm: 63, mirrored: false, opts: { depth: true }, calib: {} };
  return Object.assign(s, patch || {});
}
const geom = () => FaceDetect.finalize(SampleFace.geometry());

// 1. 예시 얼굴 기준점
const g = geom();
ok('PD 63 mm', near(g.pdMm, 63, 0.01), g.pdMm);
ok('기울기 0', near(g.roll, 0, 1e-9));
ok('홍채 지름 11.7 mm', near(g.eyes.L.irisR * 2 * g.mmPerPx, 11.7, 0.01));

// 2. 먼 거리 관찰, 1.60: 얇은 렌즈 공식과 0.3 %p 이내
let r = Sim.compute(baseState(), g);
const thin = 1 - 1 / (1 + 0.015 * 4);
ok('−4 D 축소율이 얇은 렌즈 공식 근처', near(r.summary.minif, thin, 0.003), [r.summary.minif, thin]);
ok('양쪽 눈 같음', r.summary.same && !r.summary.astig);
ok('가로·세로 같음(난시 없음)', near(r.summary.minifH, r.summary.minifV, 1e-12));
ok('넓이 축소 = 1 − M²', near(r.summary.minifArea, 1 - Math.pow(1 - r.summary.minif, 2), 1e-9));

// 3. 도수 0: 앞으로 볼록한 렌즈 모양 때문에 아주 조금(0.5% 미만) 커 보일 뿐이다
r = Sim.compute(baseState({ rx: { R: { S: 0, C: 0, axis: 180 }, L: { S: 0, C: 0, axis: 180 } } }), g);
ok('도수 0 이면 변화가 0.5% 미만이고 확대 쪽', r.summary.minif <= 0 && r.summary.minif > -0.005, r.summary.minif);
{ const f = r.eyes.L.mag.form, shape = 1 / (1 - (f.t / 1000 / f.n) * f.F1);
  ok('도수 0 의 배율 = 형상 계수', near(1 - r.summary.minif, shape, 1e-9), [1 - r.summary.minif, shape]); }

// 4. 도수가 클수록, 렌즈가 멀수록 더 작아진다
let prev = -1;
for (let S = 0; S >= -12; S -= 1) {
  const m = Sim.compute(baseState({ rx: { R: { S, C: 0, axis: 180 }, L: { S, C: 0, axis: 180 } } }), g, { light: true }).summary.minif;
  ok('도수 단조 ' + S, m > prev - 1e-12, [S, m, prev]); prev = m;
}
prev = -1;
for (let vd = 6; vd <= 18; vd += 2) {
  const m = Sim.compute(baseState({ vd }), g, { light: true }).summary.minif;
  ok('정점거리 단조 ' + vd, m > prev, [vd, m]); prev = m;
}
// 가까이서 볼수록(카메라가 가까울수록) 덜 작아 보인다
const far = Sim.compute(baseState({ camDist: 0 }), g, { light: true }).summary.minif;
const near60 = Sim.compute(baseState({ camDist: 600 }), g, { light: true }).summary.minif;
const near30 = Sim.compute(baseState({ camDist: 300 }), g, { light: true }).summary.minif;
ok('보는 거리 영향 방향', far > near60 && near60 > near30, [far, near60, near30]);

// 5. 난시: −2.00 −2.00 ×90 → 가로(180° 경선)가 더 줄어든다. ×180 이면 세로가 더 줄어든다.
r = Sim.compute(baseState({ rx: { R: { S: -2, C: -2, axis: 90 }, L: { S: -2, C: -2, axis: 90 } } }), g);
ok('축 90: 가로가 더 줄어듦', r.summary.minifH > r.summary.minifV + 0.01, [r.summary.minifH, r.summary.minifV]);
ok('축 90: 세로는 −2 D 값', near(r.summary.minifV, Sim.compute(baseState({ rx: { R: { S: -2, C: 0, axis: 180 }, L: { S: -2, C: 0, axis: 180 } } }), g, { light: true }).summary.minif, 0.002));
r = Sim.compute(baseState({ rx: { R: { S: -2, C: -2, axis: 180 }, L: { S: -2, C: -2, axis: 180 } } }), g);
ok('축 180: 세로가 더 줄어듦', r.summary.minifV > r.summary.minifH + 0.01, [r.summary.minifH, r.summary.minifV]);
// 비스듬한 축 45°: 배율 행렬의 고유값이 두 경선 배율과 같아야 한다
r = Sim.compute(baseState({ rx: { R: { S: -3, C: -1.5, axis: 45 }, L: { S: -3, C: -1.5, axis: 45 } } }), g);
{ const m = r.eyes.L.mat.m, tr = m[0] + m[3], det = m[0] * m[3] - m[1] * m[2], d = Math.sqrt(tr * tr / 4 - det);
  const e1 = tr / 2 + d, e2 = tr / 2 - d, Ma = r.eyes.L.mag.Ma, Mp = r.eyes.L.mag.Mp;
  ok('축 45: 고유값 = 경선 배율', near(e1, Math.max(Ma, Mp), 1e-9) && near(e2, Math.min(Ma, Mp), 1e-9), [e1, e2, Ma, Mp]);
  ok('축 45: 비대각 성분 있음', Math.abs(m[1]) > 1e-4); }

// 6. 좌우 다른 도수와 좌우 반전
const aniso = { rx: { R: { S: -2, C: 0, axis: 180 }, L: { S: -6, C: 0, axis: 180 } }, linked: false };
r = Sim.compute(baseState(aniso), g);
ok('화면 왼쪽 눈 = 착용자 오른쪽 눈(R 처방)', r.eyes.L.rxKey === 'R' && near(r.eyes.L.rx.S, -2, 0) && near(r.eyes.R.rx.S, -6, 0));
ok('도수 큰 쪽이 더 줄어듦', r.eyes.R.mag.Mmean < r.eyes.L.mag.Mmean && !r.summary.same);
r = Sim.compute(baseState(Object.assign({ mirrored: true }, aniso)), g);
ok('좌우 반전 사진이면 화면 왼쪽 눈 = L 처방', r.eyes.L.rxKey === 'L' && near(r.eyes.L.rx.S, -6, 0));
// 비스듬한 난시축은 반전 사진에서 좌우가 뒤집힌 방향이 된다
{ const a = Sim.compute(baseState({ rx: { R: { S: -3, C: -2, axis: 30 }, L: { S: -3, C: -2, axis: 30 } } }), g).eyes.L.mat.m;
  const b = Sim.compute(baseState({ mirrored: true, rx: { R: { S: -3, C: -2, axis: 30 }, L: { S: -3, C: -2, axis: 30 } } }), g).eyes.L.mat.m;
  ok('반전 시 비대각 성분 부호 반대', near(a[1], -b[1], 1e-9) && near(a[0], b[0], 1e-9), [a, b]); }

// 7. 굴절률 비교표: 가장자리 두께는 굴절률이 높을수록 얇다. 축소율 차이는 0.5 %p 미만
[-2, -4, -6, -8, -10].forEach(S => {
  const st = baseState({ rx: { R: { S, C: 0, axis: 180 }, L: { S, C: 0, axis: 180 } } });
  const full = Sim.compute(st, g), rows = Sim.lensTable(st, g, full.layout);
  const et = rows.map(x => x.etMax), mn = rows.map(x => x.minif);
  ok('두께 순서 ' + S, et[0] > et[1] && et[1] > et[2] && et[2] > et[3] && et[3] > et[4], et.map(v => v.toFixed(2)));
  ok('축소율 차이 작음 ' + S, Math.max(...mn) - Math.min(...mn) < 0.005, mn.map(v => (v * 100).toFixed(2)));
  ok('유리가 가장 무거움 ' + S, rows[4].mass > Math.max(rows[0].mass, rows[1].mass, rows[2].mass, rows[3].mass));
  ok('가장자리 > 중심 ' + S, rows.every(x => x.etMax > x.ct && x.etMin >= x.ct - 1e-9));
});

// 8. 눈매 길이: 깊이 반영을 켜면 눈동자보다 더 줄고, 끄면 같은 비율
r = Sim.compute(baseState({ rx: { R: { S: -6, C: 0, axis: 180 }, L: { S: -6, C: 0, axis: 180 } } }), g);
{ const f = r.summary.fissure, shrink = 1 - f.w1 / f.w0;
  ok('눈매 길이 27~31 mm', f.w0 > 27 && f.w0 < 31, f.w0);
  ok('깊이 반영: 눈매가 눈동자보다 더 줄어듦', shrink > r.summary.minif + 0.005, [shrink, r.summary.minif]);
  const flat = Sim.compute(baseState({ opts: { depth: false }, rx: { R: { S: -6, C: 0, axis: 180 }, L: { S: -6, C: 0, axis: 180 } } }), g);
  const s2 = 1 - flat.summary.fissure.w1 / flat.summary.fissure.w0;
  ok('깊이 반영 끔: 눈동자와 같은 비율', near(s2, flat.summary.minif, 2e-3), [s2, flat.summary.minif]);
  ok('착용 후 윤곽 점 수 유지', r.eyes.L.contourAfter.length === g.eyes.L.contour.length); }

// 9. 실측 보정: 목표 축소율에 맞는 위치 보정을 찾고, 적용하면 그 값이 나온다
{ const st = baseState({ camDist: 600 }), base = Sim.compute(st, g, { light: true }).summary.minif;
  [base + 0.01, base - 0.008, base + 0.02].forEach(target => {
    const x = Sim.solveShift(st, g, target);
    ok('보정값 찾음', x != null, target);
    const st2 = baseState({ camDist: 600, calib: { '160': x } });
    ok('보정 후 목표와 일치', near(Sim.compute(st2, g, { light: true }).summary.minif, target, 1e-6), [target, x]);
  });
  ok('불가능한 목표는 null', Sim.solveShift(st, g, 0.5) === null); }

// 10. 그래프 곡선과 콘택트렌즈 비교값
{ const rows = Sim.curve(baseState(), 24.5);
  ok('곡선 49점', rows.length === 49 && rows[0].S === 0 && rows[48].S === -12);
  ok('곡선 순서 8 < 12 < 16 mm', rows.slice(1).every(x => x.v8 < x.v12 && x.v12 < x.v16));
  ok('곡선의 12 mm 값 = 화면 계산값', near(rows[16].v12 / 100, Sim.compute(baseState(), g, { light: true }).summary.minif, 2e-4), [rows[16].v12]);
  const cl = Sim.contactMinif(-4);
  ok('콘택트렌즈 축소율 1~1.3%', cl > 0.010 && cl < 0.013, cl); }

// 11. 테 크기·위치: 렌즈 박스 치수와 광학 중심
r = Sim.compute(baseState({ frameScale: 1.1 }), g);
ok('테 크기 배율 반영', near(r.layout.A, 49 * 1.1, 1e-9) && near(r.layout.DBL, 21, 1e-9));
{ const lz = r.layout.lenses.L, xs = lz.outlineMm.map(p => p[0]), ys = lz.outlineMm.map(p => p[1]);
  ok('테두리 박스 = A×B', near(Math.max(...xs) - Math.min(...xs), r.layout.A, 1e-6) && near(Math.max(...ys) - Math.min(...ys), r.layout.B, 1e-6));
  ok('광학 중심이 눈동자 위치', near(lz.oc.x, -(63 / 2) + r.layout.half, 1e-6), [lz.oc.x, r.layout.half]); }

// 12. 산각 위치(렌즈를 테에 끼우는 위치): 기준 렌즈는 그대로, 두꺼운 렌즈일수록 뒤쪽 산각에서 더 멀어진다
{ const rx6 = { R: { S: -6, C: 0, axis: 180 }, L: { S: -6, C: 0, axis: 180 } };
  const m = (key, bevel) => Sim.compute(baseState({ rx: rx6, lensKey: key, opts: { depth: true, bevel } }), g, { light: true }).summary;
  ok('기준 렌즈(1.60)는 산각 위치와 무관', near(m('160', 0).minif, m('160', 0.5).minif, 1e-12));
  ok('산각 가운데: 1.56 이 1.74 보다 더 작아 보임', m('156', 0.5).minif > m('174', 0.5).minif + 0.002, [m('156', 0.5).minif, m('174', 0.5).minif]);
  ok('산각 앞면 맞춤: 굴절률 차이 0.15 %p 미만', Math.abs(m('156', 0).minif - m('174', 0).minif) < 0.0015, [m('156', 0).minif, m('174', 0).minif]);
  ok('1.56: 산각이 뒤로 갈수록 렌즈가 멀어짐', m('156', 0.5).vdEff > m('156', 1 / 3).vdEff && m('156', 1 / 3).vdEff > m('156', 0).vdEff);
  ok('1.74: 산각이 뒤로 갈수록 렌즈가 가까워짐', m('174', 0.5).vdEff < m('174', 1 / 3).vdEff && m('174', 1 / 3).vdEff < m('174', 0).vdEff);
  ok('기본 산각은 1/3', near(Sim.bevelOf(baseState()), 1 / 3, 1e-12) && near(Sim.bevelOf({ opts: { bevel: 0 } }), 0, 1e-12));
  const none = Sim.compute(baseState({ rx: rx6, lensKey: '174' }), g, { light: true }).summary.minif;
  ok('산각을 정하지 않으면 1/3 로 계산', near(none, m('174', 1 / 3).minif, 1e-12)); }

// 13. 그래프 범위 늘리기, 사양서 범위 표시
{ const rows = Sim.curve(baseState(), 24.5, 14);
  ok('곡선 57점(−14 D 까지)', rows.length === 57 && rows[56].S === -14);
  ok('1.60 은 −8 D 까지가 사양서 범위', Optics.inSpecRange(Optics.lensByKey('160'), -8) && !Optics.inSpecRange(Optics.lensByKey('160'), -9));
  ok('1.74 는 −2.25 D 부터', !Optics.inSpecRange(Optics.lensByKey('174'), -1) && Optics.inSpecRange(Optics.lensByKey('174'), -12)); }

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
