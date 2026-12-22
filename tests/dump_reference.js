// JS 광학 모듈의 계산값을 JSON 으로 내보낸다 (독립 파이썬 계산과 대조용)
const O = require('../app/js/optics.js');
const out = { lenses: O.LENSES, cases: [], geom: [], matrix: [] };
const Ss = [-0.5, -1, -2, -3, -4, -5, -6, -8, -10, -12];
const Cs = [0, -0.75, -2];
const vds = [8, 12, 16];
const cams = [null, 300, 600, 1000];
const bevels = [0, 1 / 3, 0.5];      // 산각 위치(가장자리 두께의 앞에서 몇 분의 몇)
for (const lens of O.LENSES) for (const S of Ss) for (const C of Cs) for (const vd of vds) for (const cam of cams) for (const bevel of bevels) {
  const r = O.eyeMagnification({ rx: { S, C, axis: 180 }, lens, vd, camDist: cam == null ? Infinity : cam, bevel });
  out.cases.push({ key: lens.key, S, C, vd, cam, bevel, t: r.form.t, F1: r.form.F1, R1: r.form.R1, F2a: r.form.F2a, F2p: r.form.F2p, k4: r.form.k4,
    shift: r.shift, vdEff: r.vd, d: r.d, D: isFinite(r.D) ? r.D : null, Ma: r.Ma, Mp: r.Mp });
}
// 원형 렌즈 가장자리 두께·부피 (반지름 25 mm)
function circle(R, N) { const p = []; for (let i = 0; i < N; i++) { const a = 2 * Math.PI * i / N; p.push([R * Math.cos(a), R * Math.sin(a)]); } return p; }
for (const lens of O.LENSES) for (const S of [-2, -5, -8]) for (const C of [0, -2]) {
  const form = O.lensForm(lens, { S, C, axis: 180 });
  const g = O.lensGeometry(form, circle(25, 720), { x: 0, y: 0 }, 180, false);
  out.geom.push({ key: lens.key, S, C, t: form.t, R1: form.R1, R2a: form.R2a, R2p: form.R2p, k4: form.k4,
    etMax: g.etMax, etMin: g.etMin, volume: g.volume, mass: g.mass, area: g.area,
    et45: g.thicknessAt(25 * Math.SQRT1_2, 25 * Math.SQRT1_2) });
}
for (const [Ma, Mp, ax, roll, mir] of [[0.93, 0.90, 180, 0, false], [0.93, 0.90, 30, 0, false], [0.93, 0.90, 30, 0, true], [0.95, 0.88, 75, 0.2, false], [0.95, 0.88, 120, -0.1, true]]) {
  const mm = O.magMatrix(Ma, Mp, ax, roll, mir);
  out.matrix.push({ Ma, Mp, ax, roll, mir, m: mm.m, inv: mm.inv });
}

// 왜곡 프로파일(유한 높이 광선추적) 몇 가지
out.distortion = [];
for (const [key, S, vd, cam] of [['160', -5, 12, 600], ['174', -8, 12, 600], ['156', -3, 14, null], ['180', -10, 10, 400]]) {
  const lens = O.lensByKey(key);
  const r = O.eyeMagnification({ rx: { S, C: 0, axis: 180 }, lens, vd, camDist: cam == null ? Infinity : cam });
  const prof = O.distortionProfile(S, r.form.F1, r.form.n, r.form.t, r.d, r.D, 22, 11);
  out.distortion.push({ key, S, vd, cam, n: r.form.n, t: r.form.t, R1: r.form.R1, F1: r.form.F1, F2: r.form.F2a, d: r.d, D: isFinite(r.D) ? r.D : null, prof });
}
process.stdout.write(JSON.stringify(out));
