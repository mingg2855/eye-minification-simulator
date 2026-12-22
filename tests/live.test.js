/* live.js 점검: 카메라 실시간 모드의 떨림 필터와 기준점 묶음. 실행: node tests/live.test.js
 *
 * 얼굴 점은 실제 얼굴 한 장면(tests/fixtures/face478.json)을 쓰고, 그 점들을 3차원에서 돌리고 옮긴 것을
 * "고개를 돌린 다음 장면"으로 넣어, 안경 자리가 머리에 붙은 물체처럼 따라오는지를 본다.
 */
const fs = require('fs'), path = require('path');
const Frames = require('../app/js/frames.js'), FaceDetect = require('../app/js/face-detect.js');
const Render = require('../app/js/render.js'), Sim = require('../app/js/sim.js'), Live = require('../app/js/live.js');

let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; } else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }
function near(a, b, tol) { return Math.abs(a - b) <= tol; }

const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'face478.json'), 'utf8'));
const W = fx.W, H = fx.H;
const base = fx.lm.map(p => [p[0] * W, p[1] * H, p[2] * W]);            // px, 깊이도 px
const toLm = pts => pts.map(p => ({ x: p[0] / W, y: p[1] / H, z: p[2] / W }));
const center = base.reduce((s, p) => [s[0] + p[0] / base.length, s[1] + p[1] / base.length, s[2] + p[2] / base.length], [0, 0, 0]);

/* 화면 좌표계(x 오른쪽, y 아래, z 안쪽)에서의 회전: y축(좌우 돌림) → x축(숙임) → z축(기울임) 순서, 그다음 크기·이동 */
function rot(yawDeg, pitchDeg, rollDeg) {
  const a = yawDeg * Math.PI / 180, b = pitchDeg * Math.PI / 180, c = rollDeg * Math.PI / 180;
  const Ry = [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  const Rx = [[1, 0, 0], [0, Math.cos(b), -Math.sin(b)], [0, Math.sin(b), Math.cos(b)]];
  const Rz = [[Math.cos(c), -Math.sin(c), 0], [Math.sin(c), Math.cos(c), 0], [0, 0, 1]];
  const mul = (A, B) => A.map((r, i) => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(Rz, mul(Rx, Ry));
}
function mover(R, scale, dx, dy) {
  return p => {
    const v = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    return [center[0] + dx + scale * (R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2]),
      center[1] + dy + scale * (R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2]),
      center[2] + scale * (R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2])];
  };
}

/* ── 1. 떨림 필터 ─────────────────────────────────────────────────── */
{
  const n = 4, s = new Live.Smoother(n);
  const mk = f => { const a = new Float64Array(n * 3); for (let i = 0; i < n * 3; i++) a[i] = f(i); return a; };
  let out = s.push(mk(i => i * 10), 1.0, 100);
  ok('처음 값은 그대로', near(out[5], 50, 1e-12));
  out = s.push(mk(i => i * 10), 1.033, 100);
  ok('같은 값이 오면 그대로', near(out[5], 50, 1e-12));

  // 가만히 있는 얼굴 + 잡음 0.2 px(표준편차, 눈 사이 100 px 기준): 나오는 값의 떨림이 2/3 아래(엔진이 이미 한 번 거른 뒤라 가볍게만 거른다)
  let seed = 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => { let u = 0; for (let k = 0; k < 6; k++) u += rnd(); return (u - 3) / Math.sqrt(0.5); };
  const s2 = new Live.Smoother(1); let sum = 0, sum2 = 0, cnt = 0, raw2 = 0;
  for (let f = 0; f < 600; f++) {
    const noise = gauss() * 0.2, o = s2.push(new Float64Array([200 + noise, 100, 0]), 10 + f / 30, 100);
    if (f > 60) { sum += o[0]; sum2 += o[0] * o[0]; raw2 += noise * noise; cnt++; }
  }
  const sd = Math.sqrt(sum2 / cnt - (sum / cnt) * (sum / cnt)), sdRaw = Math.sqrt(raw2 / cnt);
  ok('정지 상태 떨림이 2/3 아래로', sd < sdRaw * 0.67, [sd, sdRaw]);
  ok('정지 상태 평균은 그대로', near(sum / cnt, 200, 0.05), sum / cnt);

  // 일정한 속도로 움직일 때 뒤처짐: 초당 눈 사이 거리의 1배(100 px/s)로 움직이면 0.7 px 안쪽
  const s3 = new Live.Smoother(1); let lag = 0;
  for (let f = 0; f < 90; f++) { const x = 100 + 100 * f / 30, o = s3.push(new Float64Array([x, 0, 0]), 20 + f / 30, 100); lag = x - o[0]; }
  ok('보통 속도에서 뒤처짐 0.7 px 이내', lag >= 0 && lag < 0.7, lag);
  const s4 = new Live.Smoother(1);
  for (let f = 0; f < 90; f++) { const x = 100 + 400 * f / 30, o = s4.push(new Float64Array([x, 0, 0]), 30 + f / 30, 100); lag = x - o[0]; }
  ok('빠른 움직임(눈 사이 거리 4배/초)에서 뒤처짐 1 px 이내', lag >= 0 && lag < 1, lag);

  // 한참 끊겼다 오면 새 값으로 바로 간다
  const s5 = new Live.Smoother(1);
  s5.push(new Float64Array([0, 0, 0]), 1, 100);
  ok('끊긴 뒤에는 바로 새 값', near(s5.push(new Float64Array([300, 0, 0]), 3, 100)[0], 300, 1e-12));
}

/* ── 2. 같은 장면을 계속 넣었을 때의 기준점 ───────────────────────── */
function settle(tr, pts, frames, t0) {
  let g = null;
  for (let f = 0; f < (frames || 90); f++) g = tr.update(toLm(pts), W, H, (t0 || 100) + f / 30);
  return g;
}
const tr0 = new Live.Tracker();
const g0 = settle(tr0, base);
ok('기준점 묶음이 나온다', !!g0 && g0.source === 'live');
const photoG = FaceDetect.fromLandmarks(toLm(base), W, H);               // 사진 방식으로 같은 점을 읽은 것
ok('축척이 사진 방식과 같다(1% 이내)', near(g0.mmPerPx / photoG.mmPerPx, 1, 0.01), [g0.mmPerPx, photoG.mmPerPx]);
ok('눈 자리가 사진 방식의 눈동자와 같다(0.2 px 이내)',
  Math.hypot(g0.eyes.L.pupil.x - photoG.eyes.L.pupil.x, g0.eyes.L.pupil.y - photoG.eyes.L.pupil.y) < 0.2 &&
  Math.hypot(g0.eyes.R.pupil.x - photoG.eyes.R.pupil.x, g0.eyes.R.pupil.y - photoG.eyes.R.pupil.y) < 0.2,
  [g0.eyes.L.pupil, photoG.eyes.L.pupil, g0.eyes.R.pupil, photoG.eyes.R.pupil]);
ok('화면 왼쪽 눈이 L', g0.eyes.L.pupil.x < g0.eyes.R.pupil.x);
ok('PD가 사람 범위(54~72 mm)', g0.pdMm > 54 && g0.pdMm < 72, g0.pdMm);
ok('평소 자세의 숙임은 0', near(g0.pitch, 0, 0.01), g0.pitch);
ok('안경면 축이 서로 직각이고 길이 1 이하', Math.abs(g0.pose.ax * g0.pose.bx + g0.pose.ay * g0.pose.by) < 0.05 &&
  Math.hypot(g0.pose.ax, g0.pose.ay) <= 1 + 1e-9 && Math.hypot(g0.pose.bx, g0.pose.by) <= 1 + 1e-9, g0.pose);
ok('깊이 표본이 있다', g0.eyes.L.depth.length > 30 && g0.eyes.R.depth.length > 30, [g0.eyes.L.depth.length, g0.eyes.R.depth.length]);
ok('눈꼬리 쪽이 눈 앞머리 쪽보다 깊다', (() => {
  const e = g0.eyes.L, o = FaceDetect.depthAt(e.depth, e.outer.x, e.outer.y, 16), i = FaceDetect.depthAt(e.depth, e.inner.x, e.inner.y, 16);
  return o > i && o > 4 && o < 25;
})());

/* 머리에 붙은 점(안경면 위의 점)이 3차원에서 어디 있는지: 기준 장면에서 */
const frame = Frames.byId('boston'), fit = { scale: 1, dy: 3, dz: 16 };
const lay0 = Render.frameLayout(g0, frame, fit);
const s0 = 1 / g0.mmPerPx, [ex0, ey0, ez0] = g0.pose.axes;
const mid3 = [(g0.eyes.L.pupil.x + g0.eyes.R.pupil.x) / 2, (g0.eyes.L.pupil.y + g0.eyes.R.pupil.y) / 2, (g0.eyes.L.pupil.z + g0.eyes.R.pupil.z) / 2];
const onGlasses = (x, y) => [0, 1, 2].map(i => mid3[i] + s0 * (x * ex0[i] + y * ey0[i] - fit.dz * ez0[i]));
{
  const q = onGlasses(20, -5), p = lay0.toPx(20, -5);
  ok('안경면 위의 점: 배치 계산 = 3차원 점의 투영', Math.hypot(q[0] - p.x, q[1] - p.y) < 1e-6, [q, p]);
  const back = lay0.toMm(p.x, p.y);
  ok('화면 → 안경면 좌표로 되돌리기', near(back.x, 20, 1e-9) && near(back.y, -5, 1e-9), back);
  ok('렌즈 광학 중심은 눈동자 앞(머리 기준)', near(lay0.lenses.L.oc.x - (-(g0.pdMm) / 2 + lay0.half), 0, 0.6), [lay0.lenses.L.oc, g0.pdMm, lay0.half]);
  {
    const held = Object.assign({}, g0, { pdFit: g0.pdMm + 0.3 }), layH = Render.frameLayout(held, frame, fit);
    ok('영상: 붙잡아 둔 눈 사이 거리가 있으면 그 값으로', layH.lenses.L.oc.x === -(g0.pdMm + 0.3) / 2 + layH.half && layH.lenses.L.ocPx.x === lay0.lenses.L.ocPx.x, layH.lenses.L.oc);
  }
  var ocSeen = lay0.toMm(lay0.lenses.L.ocPx.x, lay0.lenses.L.ocPx.y);
  ok('영상: 광학 중심 자리(mm)는 눈 사이 거리로 고정(잰 값과 0.6 mm 안)', lay0.lenses.L.oc.x === -g0.pdMm / 2 + lay0.half && lay0.lenses.L.oc.y === -lay0.cy && lay0.lenses.R.oc.x === g0.pdMm / 2 - lay0.half && near(ocSeen.x, -g0.pdMm / 2, 0.6) && near(ocSeen.y, 0, 0.6), [lay0.lenses.L.oc, ocSeen]);
}

/* ── 3. 고개를 돌리고 숙이고 다가온 다음 장면 ─────────────────────── */
function moved(yaw, pitch, roll, scale, dx, dy) {
  const mv = mover(rot(yaw, pitch, roll), scale, dx, dy);
  const tr = new Live.Tracker();
  settle(tr, base);                                   // 평소 자세를 익힌 뒤
  tr.smooth.reset();                                  // 필터 뒤처짐은 빼고 본다
  const g = tr.update(toLm(base.map(mv)), W, H, 200);
  return { g, mv, scale };
}
[[15, 0, 0, 1, 0, 0], [-20, 0, 0, 1, 0, 0], [0, 12, 0, 1, 0, 0], [0, -10, 0, 1, 0, 0], [0, 0, 8, 1, 0, 0], [10, 8, -6, 1.2, 40, -25], [-25, -8, 5, 0.85, -60, 30]].forEach(c => {
  const name = 'yaw ' + c[0] + ' pitch ' + c[1] + ' roll ' + c[2] + ' x' + c[3];
  const { g, mv, scale } = moved.apply(null, c);
  ok(name + ': 기준점이 나온다', !!g);
  if (!g) return;
  ok(name + ': 축척이 다가온 만큼만 바뀐다(1.5% 이내)', near(g0.mmPerPx / g.mmPerPx / scale, 1, 0.015), g0.mmPerPx / g.mmPerPx / scale);
  ok(name + ': PD(mm)가 그대로(1.5% 이내)', near(g.pdMm / g0.pdMm, 1, 0.015), [g.pdMm, g0.pdMm]);
  // 눈 자리: 기준 장면의 3차원 눈 자리를 같이 돌린 곳
  ['L', 'R'].forEach(k => {
    const e0 = g0.eyes[k].pupil, want = mv([e0.x, e0.y, e0.z]);
    const got = [g.eyes.L.pupil, g.eyes.R.pupil].reduce((b, p) => (!b || Math.hypot(p.x - want[0], p.y - want[1]) < Math.hypot(b.x - want[0], b.y - want[1])) ? p : b, null);
    ok(name + ': 눈 자리 ' + k + ' 가 머리와 같이 움직인다(0.7 px 이내)', Math.hypot(got.x - want[0], got.y - want[1]) < 0.7, [got, want]);
  });
  // 안경면 위의 네 점: 머리에 붙은 물체처럼 움직여야 한다
  const lay = Render.frameLayout(g, frame, fit);
  let worst = 0;
  [[0, 0], [30, 0], [-30, 0], [0, 20], [45, -15], [-45, 18]].forEach(xy => {
    const want = mv(onGlasses(xy[0], xy[1])), p = lay.toPx(xy[0], xy[1]);
    worst = Math.max(worst, Math.hypot(p.x - want[0], p.y - want[1]));
  });
  ok(name + ': 안경이 머리에 붙어 따라온다(1 mm 이내)', worst * g.mmPerPx < 1, worst * g.mmPerPx);
  if (c[1] === 0 && c[2] === 0) ok(name + ': 돌린 각도를 그만큼 읽는다(2° 이내)', near(Math.abs(g.yaw - g0.yaw), Math.abs(c[0]), 2), [g.yaw, g0.yaw]);
  if (c[0] === 0 && c[2] === 0 && c[1]) ok(name + ': 숙인 각도를 그만큼 읽는다(2° 이내)', near(Math.abs(g.pitch), Math.abs(c[1]), 2), g.pitch);
  // 안경은 눈보다 앞에 있으니, 고개를 돌리면 코끝이 가는 쪽으로 눈보다 더 많이 움직인다
  if (c[0] && !c[1] && !c[2]) {
    const nose0 = base[1], nose1 = mv(nose0), eyeMid0 = [mid3[0], mid3[1], mid3[2]], eyeMid1 = mv(eyeMid0);
    const noseDir = Math.sign((nose1[0] - nose0[0]) - (eyeMid1[0] - eyeMid0[0]));
    const glassesDir = Math.sign((lay.org.x - g.mid.x) - (lay0.org.x - g0.mid.x));
    ok(name + ': 안경이 코끝과 같은 쪽으로 나간다', noseDir === glassesDir && noseDir !== 0, [noseDir, glassesDir]);
  }
  // 시뮬레이션이 이어지고, 축소율은 고개 방향과 상관없이 같다
  const st = { rx: { R: { S: -4, C: 0, axis: 180 }, L: { S: -4, C: 0, axis: 180 } }, linked: true, lensKey: '160', frameId: 'boston', frameColor: 'black',
    frameScale: 1, frameDy: 0, vd: 12, camDist: 600, pdMode: 'iris', pdMm: 63, mirrored: true, opts: { depth: true }, calib: {} };
  const r0 = Sim.compute(st, g0), r = Sim.compute(st, g);
  ok(name + ': 축소율은 같다', near(r.summary.minif, r0.summary.minif, 1e-9), [r.summary.minif, r0.summary.minif]);
  ok(name + ': 렌즈 테두리가 있다', r.eyes.L.outlinePx.length > 20 && isFinite(r.eyes.L.center.x) && isFinite(r.eyes.R.center.y));
});

/* ── 4. 시선만 옮겼을 때(홍채 점만 움직임): 안경은 그 자리 ─────────── */
{
  const tr = new Live.Tracker();
  const gA = settle(tr, base);
  const shifted = base.map((p, i) => (i >= 468 ? [p[0] + 4, p[1] + 1, p[2]] : p));     // 눈동자만 4 px 옆으로
  tr.smooth.reset();
  const gB = tr.update(toLm(shifted), W, H, 300);
  const move = Math.hypot(gB.mid.x - gA.mid.x, gB.mid.y - gA.mid.y);
  ok('시선을 옮겨도 안경 자리는 거의 그대로(0.3 px 이내)', move < 0.3, move);
  ok('그래도 실제 눈동자 위치는 따로 알고 있다', near(gB.eyes.L.iris.x - gA.eyes.L.iris.x, 4, 1e-6));
  // 계속 그쪽을 보고 있으면 천천히 따라간다
  const gC = settle(tr, shifted, 300, 300.033);
  ok('오래 그쪽을 보면 광학 중심이 따라간다', Math.hypot(gC.mid.x - gA.mid.x, gC.mid.y - gA.mid.y) > 2.5, [gC.mid, gA.mid]);
}

/* ── 5. 눈을 감은 장면이 끼어도 축척이 흔들리지 않는다 ─────────────── */
{
  const tr = new Live.Tracker();
  const gA = settle(tr, base);
  // 눈꺼풀을 닫고 홍채 점을 찌그러뜨린 장면
  const closed = base.map((p, i) => {
    if (i === 159 || i === 386) return [p[0], base[i === 159 ? 145 : 374][1] - 0.5, p[2]];
    if (i >= 468) { const c = base[i < 473 ? 468 : 473]; return [c[0] + (p[0] - c[0]) * 0.5, c[1] + (p[1] - c[1]) * 0.5, p[2]]; }
    return p;
  });
  tr.smooth.reset();
  const gB = tr.update(toLm(closed), W, H, 400);
  ok('눈을 감아도 안경 크기는 그대로(0.5% 이내)', near(gB.mmPerPx / gA.mmPerPx, 1, 0.005), gB.mmPerPx / gA.mmPerPx);
}

/* ── 6. 좌우를 뒤집지 않은 영상이어도(왼쪽·오른쪽 점 번호가 반대) 같은 결과 ── */
{
  const flipped = base.map(p => [W - p[0], p[1], p[2]]);
  const g = settle(new Live.Tracker(), flipped);
  ok('뒤집힌 영상: PD가 같다', near(g.pdMm, g0.pdMm, 0.05), [g.pdMm, g0.pdMm]);
  ok('뒤집힌 영상: 눈 자리가 좌우 대칭 위치', near(g.eyes.L.pupil.x, W - g0.eyes.R.pupil.x, 0.05) && near(g.eyes.R.pupil.y, g0.eyes.L.pupil.y, 0.05));
  ok('뒤집힌 영상: 돌림 각도 부호가 반대', near(g.yaw, -g0.yaw, 0.05), [g.yaw, g0.yaw]);
}

/* ── 7. 사진 모드의 배치는 그대로(고개 방향 정보가 없으면 기울기만 쓴다) ── */
{
  const lay = Render.frameLayout(photoG, frame, { scale: 1, dy: 3, dz: 16 });
  const cr = Math.cos(photoG.roll), sr = Math.sin(photoG.roll), s = 1 / photoG.mmPerPx;
  const p = lay.toPx(12, 7), want = { x: photoG.mid.x + (12 * cr - 7 * sr) * s, y: photoG.mid.y + (12 * sr + 7 * cr) * s };
  ok('사진: 안경면 → 화면 계산이 전과 같다', near(p.x, want.x, 1e-9) && near(p.y, want.y, 1e-9));
  ok('사진: 원점은 두 눈 가운데', lay.org.x === photoG.mid.x && lay.org.y === photoG.mid.y);
  ok('사진: 광학 중심은 눈동자', lay.lenses.L.ocPx.x === photoG.eyes.L.pupil.x && lay.lenses.R.ocPx.y === photoG.eyes.R.pupil.y);
}

/* ── 8. 렌즈와 눈 사이 거리(정점거리) 어림 ─────────────────────────── */
{
  const F = FaceDetect;
  ok('어림식: 표준 얼굴(코허리 17.1 mm) → 12 mm', near(F.vdFromBridge(17.1), 12, 1e-12));
  ok('어림식: 코허리가 2 mm 더 나오면 1 mm 더 멀다', near(F.vdFromBridge(19.1), 13, 1e-12) && near(F.vdFromBridge(15.1), 11, 1e-12));
  ok('어림식: 9~15 mm로 자른다', F.vdFromBridge(40) === 15 && F.vdFromBridge(0) === 9);
  ok('어림식: 값이 없으면 0(앱이 기본값 12 mm를 쓴다)', F.vdFromBridge(NaN) === 0 && F.vdFromBridge(undefined) === 0);

  /* 표준 얼굴 모형(MediaPipe canonical face model)에서 이 계산에 쓰는 점 20개. 단위 mm, 화면 좌표(x 오른쪽, y 아래, z 안쪽) */
  const CANON = { 2: [0, 20.89, -60.583], 6: [0, -24.733, -57.886], 9: [0, -48.86, -53.853], 10: [0, -82.618, -44.815], 33: [-44.459, -26.64, -31.734],
    122: [-5.632, -23.077, -55.668], 127: [-77.431, -23.65, 20.052], 133: [-18.564, -25.852, -37.579], 145: [-31.772, -22.943, -37.757],
    151: [0, -65.454, -50.273], 159: [-31.772, -29.641, -38.77], 168: [0, -32.71, -52.36], 234: [-76.642, -6.731, 24.359], 263: [44.459, -26.64, -31.734],
    351: [5.632, -23.077, -55.668], 356: [77.431, -23.65, 20.052], 362: [18.564, -25.852, -37.579], 374: [31.772, -22.943, -37.757],
    386: [31.772, -29.641, -38.77], 454: [76.642, -6.731, 24.359] };
  const canon = F.bridgeAheadOf(i => CANON[i]);
  ok('표준 얼굴 모형: 코허리가 눈꺼풀보다 17.1 mm 앞', near(canon, 17.13, 0.02), canon);
  ok('표준 얼굴 모형: 어림값 12 mm', near(F.vdFromBridge(canon), 12, 0.02), F.vdFromBridge(canon));
  const back0 = F.headBackAxis(i => CANON[i]);
  ok('표준 얼굴 모형: 정면이면 뒤쪽 축이 화면 안쪽', near(back0[0], 0, 1e-9) && near(back0[1], 0, 2e-4) && near(back0[2], 1, 1e-6), back0);
  // 표준 얼굴을 통째로 돌려도(축척이 안 바뀌는 순수 회전) 값이 그대로여야 한다
  let worstC = 0;
  [[20, 0, 0], [-25, 0, 0], [0, 15, 0], [0, -20, 0], [0, 0, 12], [18, -12, 7]].forEach(c => {
    const R = rot(c[0], c[1], c[2]);
    const v = F.bridgeAheadOf(i => { const p = CANON[i]; return [0, 1, 2].map(r => R[r][0] * p[0] + R[r][1] * p[1] + R[r][2] * p[2]); });
    worstC = Math.max(worstC, Math.abs(v - canon));
  });
  ok('표준 얼굴 모형: 고개를 돌리고 숙여도 같은 값', worstC < 1e-9, worstC);
  // 좌우가 뒤집힌 영상(점 번호의 좌우가 바뀜)도 같은 값
  const SWAP = { 33: 263, 263: 33, 133: 362, 362: 133, 234: 454, 454: 234, 127: 356, 356: 127, 159: 386, 386: 159, 145: 374, 374: 145, 122: 351, 351: 122 };
  const flippedC = F.bridgeAheadOf(i => { const p = CANON[SWAP[i] === undefined ? i : SWAP[i]]; return [p[0], p[1], p[2]]; });
  ok('표준 얼굴 모형: 좌우가 뒤집혀도 같은 값', near(flippedC, canon, 1e-9), flippedC);
  ok('머리 방향을 못 구하면 NaN', isNaN(F.bridgeAheadOf(() => [0, 0, 0])));

  // 실제 얼굴 한 장면
  ok('사진: 코허리 값이 사람 범위(10~25 mm)이고 어림값이 9~15 mm', photoG.bridgeAhead > 10 && photoG.bridgeAhead < 25 && photoG.vdEst >= 9 && photoG.vdEst <= 15, [photoG.bridgeAhead, photoG.vdEst]);
  ok('사진: 어림값 = 어림식(코허리 값)', photoG.vdEst === F.vdFromBridge(photoG.bridgeAhead));
  const turned = (yaw, pitch, roll, scale) => F.fromLandmarks(toLm(base.map(mover(rot(yaw, pitch, roll), scale, 0, 0))), W, H);
  ok('사진: 가까이·멀리 찍어도 같은 값', near(turned(0, 0, 0, 1.3).bridgeAhead, photoG.bridgeAhead, 1e-6) && near(turned(0, 0, 0, 0.7).bridgeAhead, photoG.bridgeAhead, 1e-6));
  ok('사진: 고개를 갸웃해도 같은 값', near(turned(0, 0, 8, 1).bridgeAhead, photoG.bridgeAhead, 1e-6));
  let worstP = 0;
  [[0, 8, 0], [0, -8, 0], [0, 12, 0], [0, -12, 0], [10, 0, 0], [-10, 0, 0]].forEach(c => { worstP = Math.max(worstP, Math.abs(turned(c[0], c[1], c[2], 1).bridgeAhead - photoG.bridgeAhead)); });
  ok('사진: 숙임 12°·좌우 10° 안에서 코허리 값 차이 0.25 mm 이내', worstP < 0.25, worstP);
  ok('사진: 좌우 15°에서 0.4 mm 이내', Math.abs(turned(15, 0, 0, 1).bridgeAhead - photoG.bridgeAhead) < 0.4, turned(15, 0, 0, 1).bridgeAhead - photoG.bridgeAhead);
  const gr = F.fromLandmarks(toLm(base), W, H), before = gr.bridgeAhead;
  F.rescale(gr, gr.mmPerPx * 1.1);
  ok('사진: 축척을 바꾸면(PD 직접 입력) 코허리 값도 같은 비율로', near(gr.bridgeAhead / before, 1.1, 1e-9) && gr.vdEst === F.vdFromBridge(gr.bridgeAhead), gr.bridgeAhead / before);

  // 카메라: 사진 방식과 같은 값, 고개를 움직여도 붙잡아 둔 값이 그대로
  ok('영상: 사진 방식과 같은 코허리 값(0.1 mm 이내)', near(g0.bridgeAhead, photoG.bridgeAhead, 0.1), [g0.bridgeAhead, photoG.bridgeAhead]);
  [[15, 0, 0, 1, 0, 0], [0, 12, 0, 1, 0, 0], [-25, -8, 5, 0.85, -60, 30]].forEach(c => {
    const { g } = moved.apply(null, c);
    ok('영상 yaw ' + c[0] + ' pitch ' + c[1] + ': 익힌 어림값이 그대로(0.05 mm 이내)', near(g.vdEst, g0.vdEst, 0.05), [g.vdEst, g0.vdEst]);
  });
  const early = new Live.Tracker();
  ok('영상: 처음 몇 장면은 어림값을 내지 않는다', settle(early, base, 5).vdEst === 0 && settle(early, base, 30, 100.2).vdEst > 0);
  // 처음부터 조금 비스듬히(좌우 5°, 숙임 8° 더) 앉아 있어도 거의 같은 값. 많이 돌아앉아 있으면(좌우 12° 넘게) 익히지 않고 기본값에 맡긴다
  const fromStart = settle(new Live.Tracker(), base.map(mover(rot(5, 8, 0), 1, 0, 0)), 300);
  ok('영상: 처음부터 조금 비스듬히 앉아 있어도 어림값 차이 0.2 mm 이내', near(fromStart.vdEst, g0.vdEst, 0.2), [fromStart.vdEst, g0.vdEst, fromStart.yaw]);
  const turnedAway = settle(new Live.Tracker(), base.map(mover(rot(20, 0, 0), 1, 0, 0)), 300);
  ok('영상: 많이 돌아앉아 있는 동안은 어림값을 내지 않는다', turnedAway.vdEst === 0 && Math.abs(turnedAway.yaw) > 12, [turnedAway.vdEst, turnedAway.yaw]);
}

/* ── 느린 기기: 얼굴을 찾지 않은 장면을 앞의 움직임으로 이어 그리기(Tracker.predict) ─── */
{
  const tr = new Live.Tracker();
  ok('이어 그리기: 본 적이 없으면 없음', tr.predict(W, H, 100) === null);
  settle(tr, base, 90);                                                    // 가만히 3초(익히는 값이 자리 잡음), 마지막 장면 t = 100 + 89/30
  const tEnd = 100 + 89 / 30;
  const still = tr.predict(W, H, tEnd + 1 / 30), gLast = tr.update(toLm(base), W, H, tEnd + 2 / 30);
  ok('이어 그리기: 가만히 있으면 같은 자리', near(still.eyes.L.pupil.x, gLast.eyes.L.pupil.x, 0.01) && near(still.eyes.R.pupil.y, gLast.eyes.R.pupil.y, 0.01),
    [still.eyes.L.pupil.x, gLast.eyes.L.pupil.x]);
  ok('이어 그리기: 축척·눈 사이 거리도 같음', near(still.mmPerPx, gLast.mmPerPx, 1e-6) && near(still.pdMm, gLast.pdMm, 0.01), [still.mmPerPx, gLast.mmPerPx]);

  // 일정한 속도로 옆으로 움직이는 얼굴(초당 눈 사이 거리의 1.5배쯤)을 두 장면에 한 번만 본다. 사이 장면을 이어 그린 자리와 실제 자리의 차이
  const speed = 150, dtF = 1 / 30;                                         // px/s
  const at = f => base.map(mover(rot(0, 0, 0), 1, speed * f * dtF, 0));
  const tr2 = new Live.Tracker(); settle(tr2, base, 90);
  const full = new Live.Tracker(); settle(full, base, 90);
  let worst = 0, worstHold = 0, t0 = 100 + 90 / 30, lastSeen = null;
  for (let f = 0; f < 60; f++) {
    const t = t0 + f * dtF, truth = full.update(toLm(at(f)), W, H, t);      // 장면마다 본 경우
    if (f % 2 === 0) { lastSeen = tr2.update(toLm(at(f)), W, H, t); continue; }
    const g = tr2.predict(W, H, t);
    if (f > 20) {
      worst = Math.max(worst, Math.abs(g.eyes.L.pupil.x - truth.eyes.L.pupil.x));
      worstHold = Math.max(worstHold, Math.abs(lastSeen.eyes.L.pupil.x - truth.eyes.L.pupil.x));
    }
  }
  ok('이어 그리기: 움직일 때 실제 자리와 0.5 px 안쪽', worst < 0.5, worst);
  ok('이어 그리기: 앞 장면 자리에 그냥 두는 것보다 훨씬 가깝다', worst < worstHold / 5 && worstHold > 3, [worst, worstHold]);

  // 익히는 값은 건드리지 않는다
  const snap = JSON.stringify([tr2.K, tr2.nK, tr2.offA, tr2.offB, tr2.pitch0, tr2.nP, tr2.bridge, tr2.nB]);
  for (let k = 1; k <= 5; k++) tr2.predict(W, H, tr2.tLast + k * 0.01);
  ok('이어 그리기: 익힌 값이 그대로', JSON.stringify([tr2.K, tr2.nK, tr2.offA, tr2.offB, tr2.pitch0, tr2.nP, tr2.bridge, tr2.nB]) === snap);

  // 너무 멀리 이어 가지 않는다: 두 번 사이 간격의 1.5배에서 멈추고, 0.4초가 넘으면 내지 않는다
  const gA = tr2.predict(W, H, tr2.tLast + 0.1), gB = tr2.predict(W, H, tr2.tLast + 0.3);
  ok('이어 그리기: 간격의 1.5배에서 멈춤', near(gA.eyes.L.pupil.x, gB.eyes.L.pupil.x, 1e-9) && near(gA.eyes.L.pupil.x - lastSeen.eyes.L.pupil.x, speed * 2 * dtF * 1.5, 0.6),
    [gA.eyes.L.pupil.x - lastSeen.eyes.L.pupil.x, speed * 2 * dtF * 1.5]);
  ok('이어 그리기: 오래되면 없음', tr2.predict(W, H, tr2.tLast + 0.5) === null && tr2.predict(W, H, tr2.tLast - 0.1) === null);

  // 띄엄띄엄 본 경우(간격 0.25초 초과)와 한 번만 본 경우는 마지막 자리 그대로
  const tr3 = new Live.Tracker(); settle(tr3, base, 60);
  const g1 = tr3.update(toLm(at(30)), W, H, 100 + 60 / 30 + 0.3);
  const hold = tr3.predict(W, H, tr3.tLast + 0.05);
  ok('이어 그리기: 띄엄띄엄 봤으면 마지막 자리 그대로', near(hold.eyes.L.pupil.x, g1.eyes.L.pupil.x, 1e-9), [hold.eyes.L.pupil.x, g1.eyes.L.pupil.x]);
  const tr4 = new Live.Tracker(); const only = tr4.update(toLm(base), W, H, 50);
  const one = tr4.predict(W, H, 50.05);
  ok('이어 그리기: 한 번만 봤으면 그 자리', !!one && near(one.eyes.L.pupil.x, only.eyes.L.pupil.x, 1e-9));
  tr4.update(toLm(base), W, H, 50.033); tr4.resized();
  ok('이어 그리기: 작업 해상도가 바뀌면 다시 볼 때까지 없음', tr4.predict(W, H, 50.05) === null);
  tr4.update(toLm(base), W, H, 50.066);
  ok('이어 그리기: 다시 보면 나옴', !!tr4.predict(W, H, 50.08));
  // 필터가 새로 시작한 뒤(0.4초 넘게 끊김)에는 그 전 장면과 이어 붙이지 않는다
  const tr5 = new Live.Tracker(); settle(tr5, base, 30);
  const far = tr5.update(toLm(at(60)), W, H, 100 + 30 / 30 + 1.0), after = tr5.predict(W, H, tr5.tLast + 0.03);
  ok('이어 그리기: 끊겼다 다시 본 첫 장면은 그 자리', near(after.eyes.L.pupil.x, far.eyes.L.pupil.x, 1e-9), [after.eyes.L.pupil.x, far.eyes.L.pupil.x]);
}

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
