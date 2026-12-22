/* optics.js — 안경 착용 후 안구 축소율 광학 모델
 *
 * 브라우저(<script>)와 Node(require) 양쪽에서 쓰는 순수 계산 모듈. 의존성 없음.
 * 단위: 길이 mm, 굴절력 D(디옵터 = 1/m). 함수 안에서만 m로 환산한다.
 *
 * 핵심 생각
 *   안경을 쓴 사람의 눈을 남이 볼 때, 눈은 렌즈 뒤 d 만큼 떨어진 "물체"다.
 *   오목렌즈(근시, F < 0)는 이 물체의 허상을 더 작게, 렌즈 쪽으로 당겨서 만든다.
 *   얇은 렌즈 + 먼 관찰자 기준:   M = 1 / (1 − d·F)
 *   이 파일은 여기에 (1) 렌즈 두께·전면 곡률·굴절률, (2) 관찰(촬영) 거리,
 *   (3) 난시 축별 배율, (4) 굴절률별 렌즈 형상 차이로 생기는 렌즈 위치 변화를 더한다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Optics = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* 렌즈 곡률 표기에 쓰는 공구 굴절률. 사양서의 곡률(D)은 1.530 기준이라
   * 실제 곡률 반경은 R = 530 / BC (mm) 로 굴절률과 무관하게 정해진다. */
  var TOOL_INDEX = 1.530;

  /* 굴절률별 렌즈 표.
   *  n       : 표기 굴절률
   *  abbe    : 아베수(색분산. 클수록 색번짐이 적다)
   *  density : 비중 g/cm³
   *  ct      : 마이너스 렌즈 중심 두께 mm
   *  curve   : [도수 D, 전면 곡률 D(1.530 기준)] — 사이 값은 선형 보간
   *  asph    : [도수 D, 비구면 계수 k(1e-7 mm⁻³)] — 두께에서 k·r⁴ 을 뺀다. 구면 렌즈는 없음
   *  range   : 사양서가 다루는 도수 범위 [가장 센 도수, 가장 약한 도수]. 밖은 추세를 이어 쓴 값
   *  est     : true 면 공개 사양서가 아니라 일반적인 값으로 둔 추정치
   *
   * 근거(1.60·1.67·1.74): ZEISS ClearView 완제품 단초점 렌즈 사양서의 0.25 D 단계별 표(전면 곡률,
   *   중심 두께, 가장자리 두께, 비중, 아베수). 사양서의 전면 곡률은 같은 후면 곡률을 쓰는 1 D 구간 안에서
   *   톱니 모양으로 바뀌므로, 여기서는 구간 평균을 이은 값을 쓴다(개별 도수와 최대 ±0.35 D 차이).
   *   asph 는 "구면으로 계산한 가장자리 두께 − 사양서의 가장자리 두께"를 r⁴ 으로 나눈 값의 구간 평균이다.
   *   지름 65·70·75 mm 세 가지 렌즈에서 같은 흐름으로 이어져서 r⁴ 꼴이 잘 맞는다.
   * 유리 1.80 의 굴절률·아베수·비중은 Corning 1.8/35 자료. 1.56 과 유리 1.80 의 곡률·중심 두께는
   *   추정치이므로 실물 샘플로 바꿔야 한다. 1.56 은 구면 설계라 1.60 보다 전면이 더 볼록하다고 보았고,
   *   유리 1.80 은 자료가 없어 전면 곡률을 1.67 과 같게 두었다(굴절률과 두께의 영향만 보게 됨).
   * 12/22 점검("측정이 안 되니 가장 보편적인 값으로"): 1.56 의 중심 두께를 1.5 → 1.3 mm 로 고쳤다. 국내 주문 렌즈
   *   (굴절률 1.56·1.60, 4개 회사)를 잰 값이 S−3.00 C−3.00 에서 1.26~1.55 mm, S−7.00 C−3.00 에서 1.04~1.30 mm 였다
   *   (한국안광학회지 14(1), 2009, "주문형 렌즈의 규격 비교 연구"). 유리 1.80 의 전면 곡률은 Hoya 고굴절 유리 반제품의
   *   기준 커브(0.50·2.00·4.25 D)와 같은 범위다. 유리 1.80 의 중심 두께 1.0 mm 는 근거 자료를 찾지 못한 추정 그대로다. */
  var LENSES = [
    { key: '156', label: '1.56', n: 1.56, grade: '중굴절', design: '구면', material: '플라스틱',
      abbe: 37, density: 1.28, ct: 1.3, est: true,
      curve: [[0, 4.4], [-2, 3.5], [-4, 2.4], [-6, 1.5], [-8, 1.1], [-12, 1.0]] },
    { key: '160', label: '1.60', n: 1.60, grade: '고굴절', design: '비구면', material: '플라스틱',
      abbe: 41, density: 1.31, ct: 1.2, est: false, range: [-8, 0],
      curve: [[0, 2.60], [-0.5, 2.44], [-1.625, 2.10], [-2.625, 1.88], [-3.625, 1.66], [-4.625, 1.44], [-5.625, 1.22], [-6.625, 1.00]],
      asph: [[0, 0.56], [-1, 0.56], [-1.25, 1.50], [-1.625, 1.62], [-2.625, 2.26], [-3.625, 2.51], [-4.625, 2.89], [-5.625, 3.42],
             [-6.625, 3.93], [-7.625, 3.72]] },
    { key: '167', label: '1.67', n: 1.67, grade: '초고굴절', design: '비구면', material: '플라스틱',
      abbe: 31, density: 1.36, ct: 1.2, est: false, range: [-10, 0],
      curve: [[0, 2.13], [-0.5, 2.00], [-1.625, 1.70], [-2.625, 1.50], [-3.625, 1.30], [-4.625, 1.10], [-5.625, 1.10], [-6.625, 0.90]],
      asph: [[0, 0.41], [-1, 0.41], [-1.25, 1.25], [-1.625, 1.37], [-2.625, 2.18], [-3.625, 2.67], [-4.625, 3.12], [-5.625, 3.21],
             [-6.625, 3.50], [-7.625, 3.11], [-8.625, 2.70], [-9.625, 2.37]] },
    { key: '174', label: '1.74', n: 1.74, grade: '특초고굴절', design: '비구면', material: '플라스틱',
      abbe: 32, density: 1.47, ct: 1.2, est: false, range: [-14, -2.25],
      curve: [[0, 1.60], [-0.5, 1.54], [-1.625, 1.24], [-2.625, 1.04], [-4.625, 1.04], [-5.625, 0.86], [-9.625, 0.86], [-10.625, 0.68]],
      asph: [[0, 0.41], [-1, 0.41], [-1.25, 1.25], [-1.625, 1.37], [-2.625, 2.33], [-3.625, 2.66], [-4.625, 2.97], [-5.625, 3.55],
             [-6.625, 3.48], [-7.625, 3.22], [-8.625, 3.22], [-9.625, 2.98], [-10.625, 2.97], [-11.625, 1.69], [-12.625, 1.52], [-13.625, 1.68]] },
    { key: '180', label: '유리 1.80', n: 1.80, grade: '고굴절 유리', design: '구면', material: '유리',
      abbe: 34.6, density: 3.65, ct: 1.0, est: true,
      curve: [[0, 2.13], [-0.5, 2.00], [-1.625, 1.70], [-2.625, 1.50], [-3.625, 1.30], [-4.625, 1.10], [-5.625, 1.10], [-6.625, 0.90]] }
  ];
  var REF_LENS_KEY = '160';      // 정점거리를 정의하는 기준 렌즈
  var PLANO_CT = 2.0;            // 도수 0 렌즈의 중심 두께 mm

  function lensByKey(key) {
    for (var i = 0; i < LENSES.length; i++) if (LENSES[i].key === key) return LENSES[i];
    return LENSES[1];
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* 표 보간: pts 는 x 가 내림차순([0,..],[-2,..],...)인 점 목록 */
  function interp(pts, x) {
    if (x >= pts[0][0]) return pts[0][1];
    var last = pts[pts.length - 1];
    if (x <= last[0]) return last[1];
    for (var i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      if (x <= a[0] && x >= b[0]) {
        var k = (a[0] - x) / (a[0] - b[0]);
        return a[1] + (b[1] - a[1]) * k;
      }
    }
    return last[1];
  }

  /* 전면 곡률 (D, 1.530 기준) */
  function frontCurve(lens, se) { return interp(lens.curve, se); }

  /* 중심 두께 (mm): 도수 0 에서 2.0, −1.25 D 부터는 소재별 값(사양서: 0 → 2.0, −0.5 → 1.7, −1.0 → 1.4, −1.25 부터 1.2) */
  function centerThickness(lens, se) {
    var k = clamp(1 - Math.abs(se) / 1.25, 0, 1);
    return lens.ct + (PLANO_CT - lens.ct) * k;
  }

  /* 비구면 계수 k (mm⁻³). 구면 렌즈는 0 */
  function asphCoef(lens, se) { return lens.asph ? interp(lens.asph, se) * 1e-7 : 0; }

  /* 이 도수가 사양서 범위 안인지. 추정 렌즈는 항상 false */
  function inSpecRange(lens, se) {
    if (lens.est || !lens.range) return false;
    return se >= lens.range[0] - 1e-9 && se <= lens.range[1] + 1e-9;
  }

  /* 처방(S, C, axis)과 소재로 렌즈 형상을 만든다.
   * 마이너스 원주(C ≤ 0) 표기를 쓴다. 축 방향 경선의 도수는 S, 그 직각 방향은 S + C. */
  function lensForm(lens, rx) {
    var S = +rx.S || 0, C = +rx.C || 0;
    var se = S + C / 2;
    var n = lens.n;
    var bc = frontCurve(lens, se);
    var t = centerThickness(lens, se);
    var F1 = bc * (n - 1) / (TOOL_INDEX - 1);     // 전면의 실제 굴절력 (D)
    var R1 = bc > 1e-9 ? 1000 * (TOOL_INDEX - 1) / bc : Infinity;  // mm
    var tau = (t / 1000) / n;                       // 환산 두께 (m)
    var shape = F1 / (1 - tau * F1);
    var F2a = S - shape;                            // 축 방향 경선의 후면 굴절력
    var F2p = (S + C) - shape;                      // 축 직각 방향 경선의 후면 굴절력
    return {
      lens: lens, n: n, t: t, se: se, S: S, C: C, axis: +rx.axis || 0,
      bc153: bc, F1: F1, R1: R1, k4: asphCoef(lens, se),
      F2a: F2a, F2p: F2p,
      R2a: Math.abs(F2a) > 1e-9 ? 1000 * (n - 1) / Math.abs(F2a) : Infinity,
      R2p: Math.abs(F2p) > 1e-9 ? 1000 * (n - 1) / Math.abs(F2p) : Infinity
    };
  }

  /* 구면 처짐량(sag) mm. r ≥ R 이면 R 로 막는다. */
  function sagSphere(R, r) {
    if (!isFinite(R)) return 0;
    var rr = Math.min(Math.abs(r), Math.abs(R) * 0.999);
    return (rr * rr) / (Math.abs(R) + Math.sqrt(R * R - rr * rr));
  }

  /* 토릭 후면 처짐량: u 는 원주축 방향, v 는 그 직각 방향 좌표(mm) */
  function sagToric(Ra, Rp, u, v) {
    var cu = isFinite(Ra) ? 1 / Ra : 0, cv = isFinite(Rp) ? 1 / Rp : 0;
    var q = cu * u * u + cv * v * v;
    var s = 1 - cu * cu * u * u - cv * cv * v * v;
    if (s < 0.0004) s = 0.0004;
    return q / (1 + Math.sqrt(s));
  }

  /* 광학 중심에서 (u, v) 떨어진 곳의 렌즈 두께 mm.
   * 구면(난시는 토릭) 두 면의 처짐량 차이에서 비구면 보정 k·r⁴ 을 뺀다. */
  function thicknessAt(form, u, v) {
    var r2 = u * u + v * v, r = Math.sqrt(r2);
    return form.t + sagToric(form.R2a, form.R2p, u, v) - sagSphere(form.R1, r) - (form.k4 || 0) * r2 * r2;
  }

  /* ── 배율 ───────────────────────────────────────────────────────────── */

  /* 얇은 렌즈 기준식. F: 도수(D), d: 렌즈~눈 기준면 거리(mm), D: 관찰 거리(mm, 생략하면 무한대) */
  function thinMag(F, d, D) {
    var dm = d / 1000;
    if (D !== undefined && isFinite(D)) {
      var Dm = D / 1000;
      dm = dm * Dm / (Dm + dm);              // 유효 거리: d 와 D 의 병렬 합
    }
    return 1 / (1 - dm * F);
  }

  /* 두꺼운 렌즈 근축 배율 (한 경선).
   *   Fv   : 후면 정점 굴절력 = 처방 도수 (D)
   *   F1   : 전면 실제 굴절력 (D),  n: 굴절률,  t: 중심 두께 (mm)
   *   d    : 렌즈 후면 정점 → 눈 기준면 거리 (mm)
   *   D    : 렌즈 전면 정점 → 관찰자(카메라) 거리 (mm). Infinity 면 먼 관찰자
   * 빛은 눈 → 후면 → 렌즈 속 → 전면 → 관찰자 순서로 진행한다(버전스 추적).
   * 반환 M 은 "렌즈 없이 본 눈"에 대한 "렌즈 너머로 본 눈"의 겉보기 크기 비. */
  function meridianMag(Fv, F1, n, t, d, D) {
    var tau = (t / 1000) / n;
    var dm = d / 1000;
    var F2 = Fv - F1 / (1 - tau * F1);
    var L1 = -1 / dm;                  // 후면에 들어오는 버전스
    var L1p = L1 + F2;                 // 후면 굴절 뒤
    var L2 = L1p / (1 - tau * L1p);    // 렌즈 두께만큼 진행
    var L2p = L2 + F1;                 // 전면 굴절 뒤
    var m = (L1 / L1p) * (L2 / L2p);   // 가로 배율
    var q = -1 / L2p;                  // 허상 위치: 전면 정점 뒤쪽 거리 (m)
    var M = m;
    if (D !== undefined && isFinite(D)) {
      var Dm = D / 1000;
      M = m * (Dm + t / 1000 + dm) / (Dm + q);
    }
    return { M: M, m: m, q: q * 1000, F2: F2, Fe: F1 + F2 - tau * F1 * F2 };
  }

  /* 테 홈(산각) 기준 후면 정점의 위치 mm (바깥쪽 +). 난시 렌즈는 두 경선의 가장자리 두께를 평균한다. */
  function vertexOffset(form, yRef, beta) {
    var off = sagSphere(form.R1, yRef) - form.t;
    if (beta) off += beta * 0.5 * (thicknessAt(form, yRef, 0) + thicknessAt(form, 0, yRef));
    return off;
  }

  /* 한쪽 눈의 배율 계산.
   * opts = {
   *   rx: {S, C, axis}, lens, vd(기준 정점거리 mm), eyeOffset(각막 정점→동공면 mm, 기본 3),
   *   camDist(각막→카메라 mm, Infinity 가능), positionModel(굴절률별 렌즈 위치 차이 반영),
   *   yRef(렌즈 반폭 mm, 가장자리 위치 기준), bevel(산각 위치: 가장자리 두께의 앞에서 몇 분의 몇, 0~1, 기본 0),
   *   extraShift(실측 보정 mm)
   * } */
  function eyeMagnification(opts) {
    var lens = opts.lens, rx = opts.rx;
    var form = lensForm(lens, rx);
    var vd0 = opts.vd, eyeOffset = opts.eyeOffset == null ? 3 : opts.eyeOffset;
    var yRef = opts.yRef == null ? 25 : opts.yRef;
    var shift = 0, beta = opts.bevel == null ? 0 : +opts.bevel;
    if (opts.positionModel !== false) {
      /* 렌즈는 가장자리의 산각이 테 홈에 물려서 고정된다. 산각이 가장자리 두께의 앞에서 beta 지점에 있으면
       * 테 홈에서 후면 정점까지의 위치(바깥쪽 +) = beta·가장자리 두께 + 전면 처짐량 − 중심 두께.
       * 같은 도수의 기준 렌즈(1.60)와의 차이만큼 정점거리가 달라진다. 가장자리가 두꺼운 렌즈일수록,
       * 산각이 뒤쪽에 있을수록 렌즈가 눈에서 멀어진다. */
      var ref = lensForm(lensByKey(REF_LENS_KEY), rx);
      shift = vertexOffset(form, yRef, beta) - vertexOffset(ref, yRef, beta);
    }
    var vdEff = vd0 + shift + (opts.extraShift || 0);
    var d = vdEff + eyeOffset;
    var D = (opts.camDist == null || !isFinite(opts.camDist)) ? Infinity : (opts.camDist - vdEff - form.t);
    var a = meridianMag(form.S, form.F1, form.n, form.t, d, D);            // 축 방향
    var p = meridianMag(form.S + form.C, form.F1, form.n, form.t, d, D);   // 축 직각 방향
    return {
      form: form, vd: vdEff, shift: shift, d: d, D: D,
      Ma: a.M, Mp: p.M, ma: a.m, mp: p.m,
      Mmean: Math.sqrt(a.M * p.M), area: a.M * p.M,
      thinA: thinMag(form.S, d), thinP: thinMag(form.S + form.C, d),
      Fea: a.Fe, Fep: p.Fe
    };
  }

  /* 2×2 배율 행렬(영상 좌표: x 오른쪽, y 아래쪽).
   *   Ma : 원주축 방향 배율,  Mp : 축 직각 방향 배율
   *   axisDeg : 처방 축(TABO, 마주 보는 사람 기준 오른쪽이 0°, 반시계 방향)
   *   roll    : 영상에서 머리가 기울어진 각(rad, 시계 방향 +)
   *   mirrored: 좌우가 뒤집힌(거울) 사진이면 true
   * 반환 m = [m00, m01, m10, m11] 은 영상 좌표계에서의 배율, inv 는 역행렬. */
  function magMatrix(Ma, Mp, axisDeg, roll, mirrored) {
    var th = (axisDeg || 0) * Math.PI / 180;
    if (mirrored) th = Math.PI - th;
    var ax = Math.cos(th), ay = -Math.sin(th);       // y 가 아래로 증가하므로 부호 반전
    var r = roll || 0, cr = Math.cos(r), sr = Math.sin(r);
    var ux = ax * cr - ay * sr, uy = ax * sr + ay * cr;   // 축 방향 단위벡터
    var vx = -uy, vy = ux;                                  // 직각 방향
    var m = [Ma * ux * ux + Mp * vx * vx, Ma * ux * uy + Mp * vx * vy,
             Ma * ux * uy + Mp * vx * vy, Ma * uy * uy + Mp * vy * vy];
    var ia = 1 / Ma, ip = 1 / Mp;
    var inv = [ia * ux * ux + ip * vx * vx, ia * ux * uy + ip * vx * vy,
               ia * ux * uy + ip * vx * vy, ia * uy * uy + ip * vy * vy];
    return { m: m, inv: inv, ux: ux, uy: uy, vx: vx, vy: vy };
  }

  /* ── 렌즈 형상: 가장자리 두께·부피·무게 ───────────────────────────────── */

  function pointInPolygon(x, y, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  /* outline : 렌즈 테두리 점 목록 [[x, y], ...] (mm, 박스 중심 기준, x 오른쪽 / y 아래)
   * oc      : 광학 중심 위치 {x, y} (같은 좌표계)
   * axisDeg : 처방 축, mirrored: 좌우 반전 여부(축 방향 계산용) */
  function lensGeometry(form, outline, oc, axisDeg, mirrored) {
    var th = (axisDeg || 0) * Math.PI / 180;
    if (mirrored) th = Math.PI - th;
    var ax = Math.cos(th), ay = -Math.sin(th);
    function thickAt(x, y) {
      var dx = x - oc.x, dy = y - oc.y;
      var u = dx * ax + dy * ay, v = -dx * ay + dy * ax;
      return thicknessAt(form, u, v);
    }
    var etMax = -Infinity, etMin = Infinity, maxPt = null, minPt = null, rMax = 0;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var i = 0; i < outline.length; i++) {
      var p = outline[i], e = thickAt(p[0], p[1]);
      if (e > etMax) { etMax = e; maxPt = p; }
      if (e < etMin) { etMin = e; minPt = p; }
      var r = Math.hypot(p[0] - oc.x, p[1] - oc.y);
      if (r > rMax) rMax = r;
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    }
    /* 부피: 0.5 mm 간격 가로줄로 훑어 적분(줄마다 테두리와 만나는 구간만 더한다) */
    var step = 0.5, vol = 0, area = 0, n = outline.length;
    for (var y = minY + step / 2; y < maxY; y += step) {
      var xs = [];
      for (var a = 0, b = n - 1; a < n; b = a++) {
        var ya = outline[a][1], yb = outline[b][1];
        if ((ya > y) !== (yb > y)) xs.push(outline[a][0] + (outline[b][0] - outline[a][0]) * (y - ya) / (yb - ya));
      }
      xs.sort(function (p, q) { return p - q; });
      for (var k = 0; k + 1 < xs.length; k += 2) {
        var xa = xs[k], xb = xs[k + 1], cells = Math.max(1, Math.round((xb - xa) / step)), dxs = (xb - xa) / cells;
        for (var c = 0; c < cells; c++) vol += thickAt(xa + (c + 0.5) * dxs, y) * dxs * step;
        area += (xb - xa) * step;
      }
    }
    return {
      etMax: etMax, etMin: etMin, etMaxPt: maxPt, etMinPt: minPt,
      ct: form.t, rMax: rMax, area: area,
      volume: vol,                                   // mm³
      mass: vol * form.lens.density / 1000,          // g
      thicknessAt: thickAt
    };
  }

  /* ── 정밀 광선추적 (검증·왜곡 계산용) ─────────────────────────────────── */

  function surfSag(c, y) {            // c: 부호 있는 곡률(1/mm). 중심이 +z 쪽이면 양수
    var s = 1 - c * c * y * y;
    if (s < 1e-9) s = 1e-9;
    return c * y * y / (1 + Math.sqrt(s));
  }
  function surfSlope(c, y) {
    var s = 1 - c * c * y * y;
    if (s < 1e-9) s = 1e-9;
    return c * y / Math.sqrt(s);
  }
  function hitSurface(ray, zv, c) {
    var s = (zv - ray.z) / ray.dz;
    for (var i = 0; i < 30; i++) {
      var y = ray.y + s * ray.dy, z = ray.z + s * ray.dz;
      var f = z - zv - surfSag(c, y);
      var fp = ray.dz - surfSlope(c, y) * ray.dy;
      var ds = f / fp;
      s -= ds;
      if (Math.abs(ds) < 1e-13) break;
    }
    return { z: ray.z + s * ray.dz, y: ray.y + s * ray.dy };
  }
  function refractAt(ray, pt, c, n1, n2) {
    var sl = surfSlope(c, pt.y);
    var nl = Math.sqrt(1 + sl * sl);
    var nz = 1 / nl, ny = -sl / nl;                 // +z 쪽을 향하는 단위 법선
    var cosi = ray.dz * nz + ray.dy * ny;
    if (cosi < 0) { nz = -nz; ny = -ny; cosi = -cosi; }
    var k = n1 / n2;
    var sin2t = k * k * (1 - cosi * cosi);
    if (sin2t > 1) return null;                      // 전반사
    var cost = Math.sqrt(1 - sin2t);
    return { z: pt.z, y: pt.y, dz: k * ray.dz + (cost - k * cosi) * nz, dy: k * ray.dy + (cost - k * cosi) * ny };
  }

  /* 관찰자에서 출발한 광선 하나를 눈 기준면까지 추적한다(빛의 가역성).
   *   R1, R2 : 전면·후면 곡률 반경(mm, 둘 다 곡률 중심이 눈 쪽),  n, t, d, D 는 meridianMag 와 같다
   *   h      : D 가 유한하면 전면 정점 평면에서 겨눈 높이(mm), 무한대면 평행 광선의 높이
   * 반환: yApparent(렌즈 없이 같은 방향으로 봤을 때 눈 기준면에서 닿는 높이),
   *       yObject(렌즈를 지나 실제로 닿는 높이),  M = yApparent / yObject */
  function traceObserverRay(R1, R2, n, t, d, D, h) {
    var c1 = isFinite(R1) ? 1 / R1 : 0, c2 = isFinite(R2) ? 1 / R2 : 0;
    var ray, tanU;
    if (isFinite(D)) {
      var len = Math.hypot(D, h);
      ray = { z: -D, y: 0, dz: D / len, dy: h / len };
      tanU = h / D;
    } else {
      ray = { z: -1000, y: h, dz: 1, dy: 0 };
      tanU = 0;
    }
    var p1 = hitSurface(ray, 0, c1);
    var r1 = refractAt(ray, p1, c1, 1, n);
    if (!r1) return null;
    var p2 = hitSurface(r1, t, c2);
    var r2 = refractAt(r1, p2, c2, n, 1);
    if (!r2) return null;
    var zObj = t + d;
    var yObj = r2.y + (zObj - r2.z) * r2.dy / r2.dz;
    var yApp = isFinite(D) ? tanU * (D + zObj) : h;
    return { yApparent: yApp, yObject: yObj, M: yApp / yObj, yFront: p1.y, yBack: p2.y };
  }

  /* 근축 공식과 광선추적의 중심부 배율 비교(검증). 반환: {paraxial, traced, relDiff} */
  function validateMeridian(Fv, F1, n, t, d, D) {
    var tau = (t / 1000) / n;
    var F2 = Fv - F1 / (1 - tau * F1);
    var R1 = Math.abs(F1) > 1e-12 ? 1000 * (n - 1) / F1 : Infinity;
    var R2 = Math.abs(F2) > 1e-12 ? -1000 * (n - 1) / F2 : Infinity;   // F2<0 → 양수(중심이 눈 쪽)
    var par = meridianMag(Fv, F1, n, t, d, D).M;
    var tr = traceObserverRay(R1, R2, n, t, d, D, 0.01);
    return { paraxial: par, traced: tr ? tr.M : NaN, relDiff: tr ? Math.abs(tr.M - par) / par : NaN, R1: R1, R2: R2 };
  }

  /* 왜곡 프로파일: 렌즈 중심에서 멀어질수록 국소 배율이 어떻게 달라지는지.
   * 반환 [{r(겉보기 반경 mm), src(실제 반경 mm), M}] */
  function distortionProfile(Fv, F1, n, t, d, D, rMax, steps) {
    var tau = (t / 1000) / n;
    var F2 = Fv - F1 / (1 - tau * F1);
    var R1 = Math.abs(F1) > 1e-12 ? 1000 * (n - 1) / F1 : Infinity;
    var R2 = Math.abs(F2) > 1e-12 ? -1000 * (n - 1) / F2 : Infinity;
    var out = [], N = steps || 24;
    for (var i = 1; i <= N; i++) {
      var h = rMax * i / N;
      var tr = traceObserverRay(R1, R2, n, t, d, D, h);
      if (!tr) break;
      out.push({ r: tr.yApparent, src: tr.yObject, M: tr.M, h: h });
    }
    return out;
  }

  return {
    TOOL_INDEX: TOOL_INDEX, LENSES: LENSES, REF_LENS_KEY: REF_LENS_KEY,
    lensByKey: lensByKey, frontCurve: frontCurve, centerThickness: centerThickness, asphCoef: asphCoef, inSpecRange: inSpecRange,
    lensForm: lensForm, sagSphere: sagSphere, sagToric: sagToric, thicknessAt: thicknessAt, vertexOffset: vertexOffset,
    thinMag: thinMag, meridianMag: meridianMag, eyeMagnification: eyeMagnification,
    magMatrix: magMatrix, pointInPolygon: pointInPolygon, lensGeometry: lensGeometry,
    traceObserverRay: traceObserverRay, validateMeridian: validateMeridian,
    distortionProfile: distortionProfile
  };
});
