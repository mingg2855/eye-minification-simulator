// 눈동자 테두리 재기(IrisMeasure) 시험: 반지름을 아는 합성 눈 사진으로 잰 값과 축소 비율을 확인한다.
// node tests/iris.test.js
'use strict';
const IrisMeasure = require('../app/js/iris-measure.js');

/* 재현 가능한 난수 */
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function gaussRand(r) { let u = 0, v = 0; while (u === 0) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/* 합성 눈: 흰자 위에 무늬 있는 홍채(반지름 R)와 동공, 위·아래 눈꺼풀. 카메라 흐림(blur px)과 잡음(noise)을 더한다.
 * 같은 눈을 M배로 줄인 사진은 R·M으로 그리면 된다(눈꺼풀·동공도 R에 비례). */
function renderEye(W, H, cx, cy, R, o) {
  const ss = 3, img = new Float32Array(W * H * 3);
  const lidUp = o.lidUp == null ? 0.8 : o.lidUp, lidDn = o.lidDn == null ? 0.95 : o.lidDn;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const px = x + (sx + 0.5) / ss - 0.5, py = y + (sy + 0.5) / ss - 0.5, ux = (px - cx) / R, uy = (py - cy) / R;
      const d = Math.hypot(ux, uy), th = Math.atan2(uy, ux);
      let c;
      const upLine = -lidUp + 0.18 * ux * ux, dnLine = lidDn - 0.12 * ux * ux;
      if (uy < upLine - 0.12) c = [196, 150, 128];                                                // 위 눈꺼풀 피부
      else if (uy < upLine) c = [70, 52, 46];                                                     // 속눈썹 그늘
      else if (uy > dnLine) c = [196, 150, 128];                                                  // 아래 눈꺼풀
      else if (o.glint && Math.hypot(ux - o.glint[0], uy - o.glint[1]) < 0.13) c = [252, 252, 250]; // 반사광
      else if (d < 0.36) c = [14, 12, 12];                                                        // 동공
      else if (d < 1) {                                                                           // 홍채
        const t = 18 * Math.sin(14 * th + 4 * Math.sin(6 * d)) + 10 * Math.sin(37 * th - 9 * d);
        const ring = d > 0.88 ? -28 * (d - 0.88) / 0.12 : 0;
        c = [92 + t + ring, 62 + 0.7 * t + ring, 44 + 0.5 * t + ring];
      } else c = [228 - 14 * Math.min(1, (d - 1) / 1.5), 222 - 18 * Math.min(1, (d - 1) / 1.5), 216 - 18 * Math.min(1, (d - 1) / 1.5)];  // 흰자
      r += c[0]; g += c[1]; b += c[2];
    }
    const i = (y * W + x) * 3, n = ss * ss;
    img[i] = r / n; img[i + 1] = g / n; img[i + 2] = b / n;
  }
  const blurred = blur(img, W, H, o.blur || 1);
  const rnd = rng(o.seed || 1), out = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < W * H; p++) {
    for (let k = 0; k < 3; k++) out[p * 4 + k] = Math.round(blurred[p * 3 + k] + (o.noise || 0) * gaussRand(rnd));
    out[p * 4 + 3] = 255;
  }
  return { width: W, height: H, data: out };
}
function blur(img, W, H, s) {
  const r = Math.ceil(s * 3), k = []; let sum = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp(-i * i / (2 * s * s)); k.push(w); sum += w; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(img.length), out = new Float32Array(img.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let a = 0; for (let q = -r; q <= r; q++) { const xx = Math.min(W - 1, Math.max(0, x + q)); a += k[q + r] * img[(y * W + xx) * 3 + c]; } tmp[(y * W + x) * 3 + c] = a;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let a = 0; for (let q = -r; q <= r; q++) { const yy = Math.min(H - 1, Math.max(0, y + q)); a += k[q + r] * tmp[(yy * W + x) * 3 + c]; } out[(y * W + x) * 3 + c] = a;
  }
  return out;
}

let fails = 0, count = 0;
function check(cond, msg) { count++; if (!cond) { fails++; console.log('  FAIL ' + msg); } }

// 1) 반지름 자체: 여러 크기·흐림·잡음·출발값 오차
console.log('반지름 재기 (참값 R, 잰 값, 오차 %)');
const cases = [];
for (const R of [8, 14, 25, 50, 90]) for (const blurPx of [0.8, 1.6]) for (const noise of [2, 5]) cases.push({ R, blurPx, noise });
let worstAbs = 0;
for (const c of cases) {
  const W = Math.round(R2W(c.R)), H = Math.round(W * 0.8), cx = W / 2 + 0.37, cy = H / 2 - 0.21;
  const img = renderEye(W, H, cx, cy, c.R, { blur: c.blurPx, noise: c.noise, seed: c.R * 7 + c.noise });
  for (const [dx, dy, kr] of [[0, 0, 1], [0.12, -0.08, 0.85], [-0.1, 0.1, 1.15]]) {
    const m = IrisMeasure.limbus(img, cx + dx * c.R, cy + dy * c.R, c.R * kr);
    const err = (m.r / c.R - 1) * 100;
    worstAbs = Math.max(worstAbs, Math.abs(err));
    check(m.ok, `R=${c.R} blur=${c.blurPx} noise=${c.noise} start(${dx},${dy},${kr}) ok=false n=${m.n}/${m.total} rms=${m.rms}`);
    check(Math.abs(err) < (c.R < 12 ? 4 : 2), `R=${c.R} blur=${c.blurPx} noise=${c.noise} start(${dx},${dy},${kr}) err ${err.toFixed(2)}%`);
    check(Math.hypot(m.x - cx, m.y - cy) < Math.max(0.35, c.R * 0.02), `R=${c.R} center off ${Math.hypot(m.x - cx, m.y - cy).toFixed(2)} px`);
  }
}
function R2W(R) { return Math.max(48, R * 4.4); }
console.log('  가장 큰 반지름 오차 ' + worstAbs.toFixed(2) + '%');

// 2) 줄어든 비율: 같은 눈을 M배로 그린 사진끼리 잰 반지름 비. 이게 앱이 보여 주는 값이다.
console.log('축소 비율 재기 (참 축소율 → 잰 축소율, 차이 %p)');
const rows = [];
for (const R of [8, 14, 25, 50, 90]) for (const M of [0.974, 0.947, 0.897]) {
  const W = Math.round(R2W(R)), H = Math.round(W * 0.8), cx = W / 2 + 0.3, cy = H / 2 + 0.2;
  const o = { blur: 1.1, noise: 3 };
  const a = renderEye(W, H, cx, cy, R, Object.assign({ seed: 11 }, o));
  const b = renderEye(W, H, cx, cy, R * M, Object.assign({ seed: 29 }, o));
  const ma = IrisMeasure.limbus(a, cx + 0.06 * R, cy - 0.05 * R, R * 1.08), mb = IrisMeasure.limbus(b, cx - 0.05 * R, cy + 0.04 * R, R * M * 0.93);
  const got = (1 - mb.r / ma.r) * 100, want = (1 - M) * 100, d = got - want;
  rows.push({ R, true: want.toFixed(1) + '%', measured: got.toFixed(2) + '%', diff: d.toFixed(2) + '%p' });
  check(ma.ok && mb.ok, `R=${R} M=${M} not ok`);
  check(Math.abs(d) < (R < 12 ? 1.5 : R < 20 ? 0.6 : 0.3), `R=${R} M=${M} diff ${d.toFixed(2)}%p`);
}
console.table(rows);

// 2b) 실제 눈에 가까운 경우: 위 눈꺼풀이 홍채를 덮고(lidUp 0.6), 경계 근처에 반사광, 아래 눈꺼풀도 조금 덮음
console.log('눈꺼풀·반사광이 있는 눈 (참 축소율 → 잰 축소율)');
const rows2 = [];
for (const R of [12, 20, 40, 80]) for (const M of [0.947, 0.897]) for (const variant of [{ lidUp: 0.6, lidDn: 0.85, glint: [0.82, -0.25] }, { lidUp: 0.5, lidDn: 0.75, glint: [-0.3, -0.2] }]) {
  const W = Math.round(R2W(R)), H = Math.round(W * 0.8), cx = W / 2 - 0.4, cy = H / 2 + 0.3;
  const o = Object.assign({ blur: 1.2, noise: 4 }, variant);
  const a = renderEye(W, H, cx, cy, R, Object.assign({ seed: 3 }, o));
  // 안경 쓴 사진: 눈꺼풀·반사광 위치는 조금 다르게(반사광은 렌즈에서 생기니 눈과 같이 줄지 않는다)
  const b = renderEye(W, H, cx, cy, R * M, Object.assign({ seed: 8 }, o, { lidUp: o.lidUp + 0.04, glint: [o.glint[0] / M, o.glint[1] / M] }));
  const ma = IrisMeasure.limbus(a, cx + 0.08 * R, cy + 0.1 * R, R * 0.9), mb = IrisMeasure.limbus(b, cx - 0.07 * R, cy - 0.06 * R, R * M * 1.1);
  const got = (1 - mb.r / ma.r) * 100, want = (1 - M) * 100, d = got - want;
  rows2.push({ R, lidUp: o.lidUp, true: want.toFixed(1) + '%', measured: (ma.ok && mb.ok) ? got.toFixed(2) + '%' : 'not ok', diff: d.toFixed(2) + '%p', okA: ma.ok, okB: mb.ok, n: ma.n + '/' + mb.n });
  check(ma.ok && mb.ok, `lids R=${R} M=${M} lidUp=${o.lidUp} not ok (${ma.ok}/${mb.ok})`);
  // 반사광이 홍채 테두리에 걸치는 나쁜 경우라 작은 눈에선 오차가 커진다(반지름 40 px 이상에선 0.1%p 미만)
  check(Math.abs(d) < (R < 16 ? 1.0 : R < 30 ? 0.5 : 0.1), `lids R=${R} M=${M} lidUp=${o.lidUp} diff ${d.toFixed(2)}%p`);
}
console.table(rows2);

// 3) 눈을 가늘게 뜬 경우(위 눈꺼풀이 홍채 절반 가까이 덮음)와 흰자가 안 보이는 경우
const W = 180, H = 140, cx = 90.2, cy = 70.4, R = 30;
const narrow = IrisMeasure.limbus(renderEye(W, H, cx, cy, R, { blur: 1, noise: 3, lidUp: 0.45, lidDn: 0.6, seed: 5 }), cx + 2, cy - 1, R * 1.1);
console.log('가늘게 뜬 눈: ok', narrow.ok, 'r', narrow.r.toFixed(2), '(참값 30)');
check(!narrow.ok || Math.abs(narrow.r / R - 1) < 0.02, 'narrow eye: ok but wrong radius ' + narrow.r);
const flat = { width: 120, height: 100, data: new Uint8ClampedArray(120 * 100 * 4).fill(128) };
const none = IrisMeasure.limbus(flat, 60, 50, 20);
console.log('무늬 없는 사진: ok', none.ok);
check(!none.ok, 'flat image should not be ok');

console.log(fails ? `${fails}/${count} FAILED` : `all ${count} checks passed`);
process.exit(fails ? 1 : 0);
