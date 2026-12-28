/* live.js — 카메라 실시간 모드
 *
 * 1) 카메라 영상을 거울처럼 좌우로 뒤집어 작업 캔버스에 그린다. 영상은 기기 밖으로 나가지 않는다.
 * 2) 장면마다 얼굴 점 478개를 찾아(FaceDetect.track) 떨림을 줄인다(Smoother).
 * 3) 머리에 고정된 점(눈꼬리·눈 앞머리·얼굴 옆선)으로 고개 방향과 축척, 안경이 놓일 자리를 정해
 *    사진 모드와 같은 모양의 기준점 묶음(geometry)을 만든다(Tracker).
 *
 * 사진과 다른 점
 *   · 안경 자리를 눈동자가 아니라 머리에 고정된 점에 묶는다. 눈동자에 묶으면 시선을 옮길 때마다 안경이 따라 움직인다.
 *     정면을 볼 때의 눈동자 자리(= 렌즈 광학 중심)는 눈꼬리·앞머리 가운데에서 얼마나 떨어져 있는지를 보면서 천천히 익힌다.
 *   · 축척(mm/px)도 장면마다 홍채 지름을 재지 않고 "홍채 반지름 ÷ 두 눈 사이 거리"(사람마다 일정)를 익혀서 쓴다.
 *     눈을 깜빡이거나 홍채 점이 흔들려도 안경 크기가 출렁이지 않는다.
 *   · 고개를 돌리면 안경면도 같이 돌린다(geometry.pose). 안경은 눈보다 앞에 있어서 고개를 돌린 쪽으로 조금 더 나간다.
 *
 * 느린 기기: 한 장면에서 가장 오래 걸리는 일이 얼굴 찾기다(작업 해상도를 낮춰도 줄지 않는다). 그래서 장면이 밀리기 시작하면
 * 얼굴 찾기를 두세 장면에 한 번만 하고, 사이 장면은 앞의 두 번에서 본 움직임을 이어 그린다(Tracker.predict).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./face-detect.js'));
  else root.Live = factory(root.FaceDetect);
})(typeof self !== 'undefined' ? self : this, function (FaceDetect) {
  'use strict';

  var N = 478;
  var IRIS_MM = FaceDetect.IRIS_MM, EYE_OFFSET = FaceDetect.EYE_OFFSET;
  var RAD = 180 / Math.PI;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ── 떨림 줄이기(One-Euro 필터) ─────────────────────────────────────
   * 가만히 있을 때는 많이, 빨리 움직일 때는 거의 안 거른다. 속도는 얼굴 크기(두 눈 사이 거리) 단위로 재서
   * 카메라 해상도나 얼굴까지의 거리와 상관없이 같은 설정이 통한다. 점 하나의 x·y·z는 같은 세기로 거른다. */
  /* 얼굴 인식 엔진이 영상 방식에서 이미 한 번 걸러 주므로(가만히 있으면 0.05 px 안쪽) 여기서는 가볍게만 거른다.
   * 세게 거르면 움직일 때 안경이 얼굴보다 늦게 따라온다(재 보니 반 장면쯤). */
  var SMOOTH = { minCutoff: 3, beta: 30, dCutoff: 1.2 };         // Hz, Hz/(눈 사이 거리/초), Hz
  function alphaOf(fc, dt) { return 1 / (1 + 1 / (2 * Math.PI * fc * dt)); }
  function Smoother(count, cfg) {
    this.n = count; this.cfg = cfg || SMOOTH;
    this.x = new Float64Array(count * 3); this.v = new Float64Array(count);
    this.ready = false; this.t = 0;
  }
  Smoother.prototype.reset = function () { this.ready = false; };
  /* raw: Float64Array(n*3) px, t: 초, unit: 두 눈 사이 거리(px) */
  Smoother.prototype.push = function (raw, t, unit) {
    var x = this.x, v = this.v, n = this.n, i, j;
    if (!this.ready || !(t - this.t < 0.4) || !(t > this.t)) {       // 처음이거나 한동안 끊겼으면 그대로 받는다
      x.set(raw); for (i = 0; i < n; i++) v[i] = 0;
      this.ready = true; this.t = t;
      return x;
    }
    var dt = t - this.t, cfg = this.cfg, aD = alphaOf(cfg.dCutoff, dt), u = 1 / (Math.max(unit, 1) * dt);
    this.t = t;
    for (i = 0, j = 0; i < n; i++, j += 3) {
      var dx = raw[j] - x[j], dy = raw[j + 1] - x[j + 1];
      v[i] += aD * (Math.sqrt(dx * dx + dy * dy) * u - v[i]);
      var a = alphaOf(cfg.minCutoff + cfg.beta * v[i], dt);
      x[j] += a * dx; x[j + 1] += a * dy; x[j + 2] += a * (raw[j + 2] - x[j + 2]);
    }
    return x;
  };

  /* ── 얼굴 점 → 기준점 묶음 ─────────────────────────────────────────── */
  var EYE_A = { iris: 468, ring: [469, 470, 471, 472], top: 159, bottom: 145, c1: 33, c2: 133,
    contour: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7] };
  var EYE_B = { iris: 473, ring: [474, 475, 476, 477], top: 386, bottom: 374, c1: 263, c2: 362,
    contour: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382] };
  var PAIRS = [[33, 263], [133, 362], [234, 454], [127, 356]];   // 좌우 짝(눈꼬리, 눈 앞머리, 얼굴 옆선, 관자놀이)
  var UP = [10, 151, 9], DOWN = [2];                              // 이마 가운데 → 코 밑
  var IRIS_DEPTH = -0.06;      // 홍채면은 눈꼬리·앞머리 가운데보다 앞(카메라 쪽)에 있다. 두 눈 사이 거리의 약 6%(표준 얼굴 모형에서 3.6 mm)
  var TAU_K = 2.5, TAU_K_LATE = 20, TAU_OFF = 3, TAU_PITCH = 5, TAU_BRIDGE = 4, BRIDGE_MIN_N = 20;   // 익히는 속도(초). 축척은 처음 몇 초 동안 익힌 뒤에는 아주 천천히만 바꾼다

  function Tracker() {
    this.smooth = new Smoother(N);
    this.raw = new Float64Array(N * 3);
    this.last = new Float64Array(N * 3); this.prev = new Float64Array(N * 3); this.pred = new Float64Array(N * 3);   // 얼굴을 찾은 마지막 두 장면(걸러 낸 뒤의 점)
    this.reset();
  }
  Tracker.prototype.reset = function () {
    this.smooth.reset();
    this.K = 0; this.nK = 0;                 // 홍채 반지름 ÷ 두 눈 사이 거리
    this.offA = { u: 0, v: 0, n: 0 }; this.offB = { u: 0, v: 0, n: 0 };   // 눈 기준점 → 정면을 볼 때의 눈동자(두 눈 사이 거리 단위, 머리 기준)
    this.pitch0 = 0; this.nP = 0;            // 평소 고개 숙임(이 값을 정면으로 본다)
    this.bridge = 0; this.nB = 0;            // 코허리가 눈꺼풀보다 앞으로 나온 거리 ÷ 두 눈 사이 거리(렌즈와 눈 사이 거리 어림에 쓴다)
    this.t = 0;
    this.nSeen = 0; this.tLast = 0; this.tPrev = 0;
  };
  /* 크기만 바뀐 같은 영상(작업 해상도를 낮췄을 때): 익힌 값은 그대로 두고 필터만 다시 시작 */
  Tracker.prototype.resized = function () { this.smooth.reset(); this.nSeen = 0; };

  function learn(n, dt, tau) { return Math.max(Math.min(1, dt / tau), 1 / n); }   // 처음에는 평균, 그다음에는 천천히 따라가기

  /* lm: 얼굴 점 478개({x, y, z}, x·y는 0~1, z는 가로와 같은 축척), t: 초. 기준점 묶음을 돌려준다(못 만들면 null) */
  Tracker.prototype.update = function (lm, W, H, t) {
    if (!lm || lm.length < N) return null;
    var raw = this.raw, i, j;
    for (i = 0, j = 0; i < N; i++, j += 3) { var q = lm[i]; raw[j] = q.x * W; raw[j + 1] = q.y * H; raw[j + 2] = q.z * W; }
    var unit = Math.hypot((raw[789] + raw[1086]) - (raw[99] + raw[399]), (raw[790] + raw[1087]) - (raw[100] + raw[400])) / 2;   // 263,362 − 33,133
    var dt = this.t ? clamp(t - this.t, 0.001, 0.2) : 0.033;
    this.t = t;
    var fresh = !this.smooth.ready || !(t - this.smooth.t < 0.4) || !(t > this.smooth.t);    // 필터가 새로 시작하는 장면
    var P = this.smooth.push(raw, t, unit);
    if (fresh) this.nSeen = 0;
    if (this.nSeen) { this.prev.set(this.last); this.tPrev = this.tLast; }
    this.last.set(P); this.tLast = t; this.nSeen++;
    return this.build(P, W, H, dt);
  };

  /* 얼굴을 찾지 않은 장면: 마지막 두 번 사이의 움직임을 그대로 이어서 지금 자리를 어림한다. 익히는 값은 건드리지 않는다.
   * 이어 가는 시간은 그 두 번 사이 간격의 1.5배까지만(그보다 오래면 거기서 멈춘다). 본 것이 한 번뿐이거나 오래됐으면 마지막 자리 그대로. */
  var PREDICT_MAX_GAP = 0.25, PREDICT_HOLD = 0.4;
  Tracker.prototype.predict = function (W, H, t) {
    if (!this.nSeen || !(t >= this.tLast) || t - this.tLast > PREDICT_HOLD) return null;
    var P = this.last, span = this.tLast - this.tPrev;
    if (this.nSeen >= 2 && span > 0.001 && span <= PREDICT_MAX_GAP) {
      var r = clamp((t - this.tLast) / span, 0, 1.5), a = this.last, b = this.prev, o = this.pred;
      for (var i = 0; i < N * 3; i++) o[i] = a[i] + r * (a[i] - b[i]);
      P = o;
    }
    return this.build(P, W, H, 0, true);
  };

  /* frozen: 어림한 점으로 그릴 때. 익히는 값(축척, 눈동자 자리, 평소 숙임, 코허리)을 바꾸지 않는다 */
  Tracker.prototype.build = function (P, W, H, dt, frozen) {
    function X(i) { return P[i * 3]; }
    function Y(i) { return P[i * 3 + 1]; }
    function Z(i) { return P[i * 3 + 2]; }
    function meanOf(list) {
      var x = 0, y = 0, z = 0;
      for (var k = 0; k < list.length; k++) { x += X(list[k]); y += Y(list[k]); z += Z(list[k]); }
      return [x / list.length, y / list.length, z / list.length];
    }

    /* 머리 좌표축(화면 기준: x 오른쪽, y 아래, z 화면 안쪽). ex: 머리의 가로, ey: 세로, ez: 얼굴 뒤쪽 */
    var sgn = X(263) - X(33) >= 0 ? 1 : -1, ex = [0, 0, 0], k;
    for (k = 0; k < PAIRS.length; k++) {
      var a = PAIRS[k][0], b = PAIRS[k][1];
      ex[0] += sgn * (X(b) - X(a)); ex[1] += sgn * (Y(b) - Y(a)); ex[2] += sgn * (Z(b) - Z(a));
    }
    var len = Math.hypot(ex[0], ex[1], ex[2]);
    if (!(len > 1e-6)) return null;
    ex[0] /= len; ex[1] /= len; ex[2] /= len;
    var up = meanOf(UP), down = meanOf(DOWN), d = [down[0] - up[0], down[1] - up[1], down[2] - up[2]];
    var ez = [ex[1] * d[2] - ex[2] * d[1], ex[2] * d[0] - ex[0] * d[2], ex[0] * d[1] - ex[1] * d[0]];
    len = Math.hypot(ez[0], ez[1], ez[2]);
    if (!(len > 1e-6)) return null;
    ez[0] /= len; ez[1] /= len; ez[2] /= len;
    var ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];

    /* 고개 숙임은 "평소 자세"를 0으로 본다. 얼굴 점의 깊이로는 절대 각도를 믿기 어렵고(사람마다 이마·코 모양이 다르다),
     * 사진 모드도 정면이라고 보고 그리기 때문이다. 좌우 돌림은 얼굴이 좌우 대칭이라 그대로 쓴다. */
    var yaw = -Math.asin(clamp(ex[2], -1, 1));
    var pitchRaw = Math.atan2(ey[2], ez[2]);
    if (frozen) { if (!this.nP) return null; }
    else if (!this.nP) { this.pitch0 = pitchRaw; this.nP = 1; }
    else if (Math.abs(yaw) < 0.35) { this.nP++; this.pitch0 += learn(this.nP, dt, TAU_PITCH) * (pitchRaw - this.pitch0); }
    var cb = Math.cos(this.pitch0), sb = Math.sin(this.pitch0);
    var ey2 = [cb * ey[0] - sb * ez[0], cb * ey[1] - sb * ez[1], cb * ey[2] - sb * ez[2]];
    var ez2 = [sb * ey[0] + cb * ez[0], sb * ey[1] + cb * ez[1], sb * ey[2] + cb * ez[2]];
    var pitch = pitchRaw - this.pitch0;

    /* 눈 기준점(눈꼬리와 앞머리의 가운데)과 두 눈 사이 거리. 깊이까지 넣어 재므로 고개를 돌려도 거의 그대로다 */
    var cA = [(X(33) + X(133)) / 2, (Y(33) + Y(133)) / 2, (Z(33) + Z(133)) / 2];
    var cB = [(X(263) + X(362)) / 2, (Y(263) + Y(362)) / 2, (Z(263) + Z(362)) / 2];
    var span = Math.hypot(cB[0] - cA[0], cB[1] - cA[1], cB[2] - cA[2]);
    if (!(span > 8)) return null;

    function irisR(def) {
      var r = 0;
      for (var m = 0; m < 4; m++) r += Math.hypot(X(def.ring[m]) - X(def.iris), Y(def.ring[m]) - Y(def.iris));
      return r / 4;
    }
    function openness(def) {
      var w = Math.hypot(X(def.c1) - X(def.c2), Y(def.c1) - Y(def.c2), Z(def.c1) - Z(def.c2));
      return w > 0 ? Math.hypot(X(def.top) - X(def.bottom), Y(def.top) - Y(def.bottom)) / w : 0;
    }
    var openA = openness(EYE_A), openB = openness(EYE_B), eyesOpen = openA > 0.15 && openB > 0.15;
    var kNow = (irisR(EYE_A) + irisR(EYE_B)) / 2 / span;
    if (frozen) { if (!this.nK) return null; }
    else if (!this.nK) { this.K = kNow; this.nK = 1; }
    else if (eyesOpen && Math.abs(yaw) < 0.21 && Math.abs(pitch) < 0.26) { this.nK++; this.K += learn(this.nK, dt, this.nK > 150 ? TAU_K_LATE : TAU_K) * (kNow - this.K); }
    if (!(this.K > 0.03 && this.K < 0.3)) return null;
    var mmPerPx = IRIS_MM / (2 * this.K * span);

    /* 정면을 볼 때의 눈동자 자리 = 렌즈 광학 중심이 놓일 자리 */
    var det = ex[0] * ey2[1] - ey2[0] * ex[1];
    var canLearn = !frozen && eyesOpen && det > 0.5 && Math.abs(yaw) < 0.44;
    function anchor(def, c, off) {
      if (canLearn || (!off.n && !frozen)) {
        var dx = (X(def.iris) - c[0]) / span - IRIS_DEPTH * ez2[0], dy = (Y(def.iris) - c[1]) / span - IRIS_DEPTH * ez2[1];
        var u = (dx * ey2[1] - ey2[0] * dy) / det, v = (ex[0] * dy - dx * ex[1]) / det;
        if (isFinite(u) && isFinite(v)) {
          u = clamp(u, -0.12, 0.12); v = clamp(v, -0.12, 0.12);
          off.n++;
          var w = learn(off.n, dt, TAU_OFF);
          off.u += w * (u - off.u); off.v += w * (v - off.v);
        }
      }
      return [
        c[0] + span * (off.u * ex[0] + off.v * ey2[0] + IRIS_DEPTH * ez2[0]),
        c[1] + span * (off.u * ex[1] + off.v * ey2[1] + IRIS_DEPTH * ez2[1]),
        c[2] + span * (off.u * ex[2] + off.v * ey2[2] + IRIS_DEPTH * ez2[2])
      ];
    }
    var aA = anchor(EYE_A, cA, this.offA), aB = anchor(EYE_B, cB, this.offB);
    var pdPx = Math.hypot(aB[0] - aA[0], aB[1] - aA[1], aB[2] - aA[2]);

    function eye(def, an) {
      var top = { x: X(def.top), y: Y(def.top) }, bottom = { x: X(def.bottom), y: Y(def.bottom) };
      var zRef = ((X(def.top) + X(def.bottom)) * ez2[0] + (Y(def.top) + Y(def.bottom)) * ez2[1] + (Z(def.top) + Z(def.bottom)) * ez2[2]) / 2;
      /* 깊이 표본: 머리 기준으로 얼굴 뒤쪽으로 들어간 정도(눈꺼풀 가운데 = 홍채면). 사진 모드와 같은 뜻이다 */
      var depth = [{ x: an[0], y: an[1], d: EYE_OFFSET }], rad2 = pdPx * 0.85 * pdPx * 0.85;
      for (var m = 0; m < 468; m++) {
        var qx = X(m), qy = Y(m), dx = qx - an[0], dy = qy - an[1];
        if (dx * dx + dy * dy > rad2) continue;
        depth.push({ x: qx, y: qy, d: clamp(EYE_OFFSET + (qx * ez2[0] + qy * ez2[1] + Z(m) * ez2[2] - zRef) * mmPerPx, -12, 38) });
      }
      return {
        pupil: { x: an[0], y: an[1], z: an[2] }, iris: { x: X(def.iris), y: Y(def.iris) }, irisR: IRIS_MM / (2 * mmPerPx),
        contour: def.contour.map(function (m) { return [X(m), Y(m)]; }),
        cA: { x: X(def.c1), y: Y(def.c1) }, cB: { x: X(def.c2), y: Y(def.c2) }, top: top, bottom: bottom, depth: depth
      };
    }
    var eA = eye(EYE_A, aA), eB = eye(EYE_B, aB);
    var L = eA.pupil.x <= eB.pupil.x ? eA : eB, R = L === eA ? eB : eA;
    var midX = (L.pupil.x + R.pupil.x) / 2;
    [L, R].forEach(function (e) {
      var nearA = Math.abs(e.cA.x - midX) < Math.abs(e.cB.x - midX);
      e.inner = nearA ? e.cA : e.cB; e.outer = nearA ? e.cB : e.cA;
    });
    /* 코허리가 눈꺼풀 가운데보다 머리 앞쪽으로 나온 거리(사진 모드와 같은 계산). 사람마다 정해진 값이므로 정면에 가까울 때만 조금씩 익힌다 */
    var bNow = FaceDetect.bridgeAheadOf(function (m) { return [X(m), Y(m), Z(m)]; }) / span;
    if (isFinite(bNow) && !frozen) {
      if (!this.nB) { this.bridge = bNow; this.nB = 1; }
      else if (eyesOpen && Math.abs(yaw) < 0.21 && Math.abs(pitch) < 0.26) { this.nB++; this.bridge += learn(this.nB, dt, TAU_BRIDGE) * (bNow - this.bridge); }
    }

    function pt(m) { return { x: X(m), y: Y(m) }; }
    var f1 = pt(234), f2 = pt(454), t1 = pt(127), t2 = pt(356);
    var g = {
      source: 'live', W: W, H: H, mmPerPx: mmPerPx, depthSource: 'mesh',
      eyes: { L: L, R: R },
      faceL: f1.x <= f2.x ? f1 : f2, faceR: f1.x <= f2.x ? f2 : f1,
      templeL: t1.x <= t2.x ? t1 : t2, templeR: t1.x <= t2.x ? t2 : t1,
      warnings: []
    };
    FaceDetect.finalize(g);
    g.mesh = FaceDetect.meshOf(pt);
    g.roll = Math.atan2(ex[1], ex[0]);
    g.pdPx = pdPx; g.pdMm = pdPx * mmPerPx;
    /* 안경면의 가로·세로 축과 얼굴 뒤쪽 축이 화면에서 향하는 방향(길이는 고개를 돌린 만큼 짧아진다) */
    g.pose = { ax: ex[0], ay: ex[1], bx: ey2[0], by: ey2[1], zx: ez2[0], zy: ez2[1], axes: [ex, ey2, ez2] };
    g.yaw = yaw * RAD; g.pitch = pitch * RAD;
    /* 처음 20장면(1초쯤)은 축척과 코허리 값이 아직 자리를 잡는 중이라 어림값을 내지 않는다(그동안 앱은 기본값 12 mm를 쓴다) */
    g.bridgeAhead = this.nB ? this.bridge * span * mmPerPx : NaN;
    g.vdEst = this.nB >= BRIDGE_MIN_N ? FaceDetect.vdFromBridge(g.bridgeAhead) : 0;
    return g;
  };

  /* ── 카메라 ────────────────────────────────────────────────────────── */
  var cam = null, startToken = 0;
  var WANT = { video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };

  function supported() {
    return typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof document !== 'undefined';
  }
  function active() { return !!cam; }

  /* 카메라를 켜고 장면마다 opts.onFrame(canvas, geometry|null, info)를 부른다.
   *   info = { engine: 'loading'|'ready'|'failed', t(ms) }
   * 꺼지면(끄기 단추가 아닌 이유로) opts.onEnd(reason)을 부른다.
   * 새 화면은 들어오자마자 부른다. 단추를 눌러야만 영상을 틀어 주는 브라우저에서는 err.stage === 'play'로 실패하고, 그때는 단추를 보여 준다. */
  async function start(opts) {
    if (cam) return;
    if (!supported()) { var e0 = new Error('camera unavailable'); e0.name = 'NotSupportedError'; throw e0; }
    var token = ++startToken;
    var stream = await navigator.mediaDevices.getUserMedia(WANT);
    function drop() { stream.getTracks().forEach(function (tr) { tr.stop(); }); }
    if (token !== startToken || cam) { drop(); var e1 = new Error('cancelled'); e1.name = 'AbortError'; throw e1; }
    var video = document.createElement('video');
    video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true');
    video.muted = true; video.autoplay = true;
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;';   // 아예 안 보이게 하면 장면을 멈추는 브라우저가 있다
    document.body.appendChild(video);
    video.srcObject = stream;
    try { await video.play(); }
    catch (err) { drop(); video.remove(); try { err.stage = 'play'; } catch (e2) { /* 표시를 못 붙여도 된다 */ } throw err; }   // 허용은 받았는데 영상을 틀지 못한 경우를 구분한다
    if (token !== startToken || cam) { drop(); video.remove(); var e2 = new Error('cancelled'); e2.name = 'AbortError'; throw e2; }

    var canvas = document.createElement('canvas');
    cam = {
      stream: stream, video: video, canvas: canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }),
      tracker: new Tracker(), opts: opts || {}, engine: 'loading', k: 1, fails: 0, tSeen: 0,
      frames: 0, slow: 0, ms: 0, fps: 0, tPrev: 0, handle: 0, watch: 0, useVfc: typeof video.requestVideoFrameCallback === 'function',
      every: forced || 1, since: 0, face: false, warm: 0, msDet: 0, msRest: 0, nD: 0, nR: 0, calm: 0
    };
    var mine = cam;
    stream.getVideoTracks().forEach(function (tr) { tr.addEventListener('ended', function () { if (cam === mine) end('ended'); }); });
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onLeave);
    FaceDetect.loadVideo().then(function () { if (cam === mine) mine.engine = 'ready'; }, function (err) {
      if (cam === mine) mine.engine = 'failed';
      if (typeof console !== 'undefined') console.warn('얼굴 인식 엔진을 불러오지 못했어요', err);
    });
    next();
  }
  function onHidden() { if (cam && document.hidden) end('hidden'); }
  function onLeave() { if (cam) end('hidden'); }

  function next() {
    var c = cam;
    if (!c) return;
    if (!c.useVfc) { c.handle = window.requestAnimationFrame(tick); return; }
    c.handle = c.video.requestVideoFrameCallback(tick);
    clearTimeout(c.watch);
    c.watch = setTimeout(function () {                           // 새 장면 알림이 오지 않는 브라우저에서는 화면 주기에 맞춰 돈다
      if (cam !== c || !c.useVfc) return;
      try { c.video.cancelVideoFrameCallback(c.handle); } catch (e) { /* 없어도 된다 */ }
      c.useVfc = false; next();
    }, 1500);
  }
  function tick() {
    var c = cam;
    if (!c) return;
    var v = c.video, vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh || v.readyState < 2) { next(); return; }
    var t0 = performance.now();
    if (!c.useVfc && c.tPrev && t0 - c.tPrev < 28) { next(); return; }     // 화면 주기로 돌 때 같은 장면을 두 번 처리하지 않게
    try {
      var W = Math.max(2, Math.round(vw * c.k)), H = Math.max(2, Math.round(vh * c.k));
      if (c.canvas.width !== W || c.canvas.height !== H) { c.canvas.width = W; c.canvas.height = H; c.tracker.resized(); }
      var x = c.ctx;
      x.setTransform(-1, 0, 0, 1, W, 0);                       // 거울처럼 좌우를 뒤집는다
      x.drawImage(v, 0, 0, W, H);
      x.setTransform(1, 0, 0, 1, 0, 0);
      var geom = null, tDet = 0, detected = false;
      if (c.engine === 'ready') {
        if (++c.since >= c.every) {
          /* 얼굴 찾기 */
          c.since = 0; detected = true;
          var lm = null, d0 = performance.now();
          try { lm = FaceDetect.track(c.canvas, t0); c.fails = 0; }
          catch (err) { if (++c.fails >= 8) c.engine = 'failed'; }
          if (lm) { geom = c.tracker.update(lm, W, H, t0 / 1000); c.tSeen = t0; }
          else if (c.tSeen && t0 - c.tSeen > 1500) { c.tracker.reset(); c.tSeen = 0; }      // 한동안 얼굴이 없었으면 다른 사람일 수 있다. 처음부터 다시 익힌다
          c.face = !!geom;
          tDet = performance.now() - d0;
        } else if (c.face) {
          geom = c.tracker.predict(W, H, t0 / 1000);             // 찾지 않는 장면: 앞의 움직임을 이어 그린다
        }
      }
      if (c.opts.onFrame) c.opts.onFrame(c.canvas, geom, { engine: c.engine, t: t0, predicted: !detected && !!geom });
    } catch (err) {
      if (typeof console !== 'undefined') console.error(err);
    }
    if (cam !== c) return;                                      // onFrame 안에서 꺼졌다
    var t1 = performance.now(), ms = Math.max(0, t1 - t0 - (c.aside || 0));       // 가끔 하는 다른 일(얼굴 색 재기)에 든 시간은 뺀다. 속도 맞추기가 그 때문에 화질을 낮추지 않게
    c.aside = 0;
    c.ms += (ms - c.ms) * (c.frames ? 0.1 : 1);
    if (c.tPrev) { var gap = t0 - c.tPrev; if (gap > 0) c.fps += (1000 / gap - c.fps) * (c.frames > 1 ? 0.1 : 1); }
    c.tPrev = t0; c.frames++;
    if (c.engine === 'ready') {
      /* 얼굴 찾기에 든 시간과 나머지(영상 옮기기 + 그리기)를 따로 잰다. 처음 몇 번은 엔진이 덜 데워져 느리므로 버린다 */
      /* 단계를 바꾼 직후에는 평균부터 다시 내고(1/n), 그다음에는 천천히 따라간다 */
      if (detected && c.warm < WARMUP) c.warm++;
      else {
        if (detected) c.msDet += (tDet - c.msDet) * Math.max(0.12, 1 / ++c.nD);
        if (c.nD) { c.msRest += (ms - tDet - c.msRest) * Math.max(0.12, 1 / ++c.nR); adapt(c, vw, vh); }
      }
    }
    next();
  }

  /* 속도 맞추기. 한 장면에 드는 시간 = 나머지 + 얼굴 찾기 ÷ (몇 장면에 한 번 찾는지).
   *   1) 50 ms를 넘으면(초당 20장면 아래) 얼굴을 두 장면에 한 번만 찾는다. 화질은 그대로다.
   *   2) 그래도 62 ms를 넘으면 작업 해상도를 3/4로, 다음에는 세 장면에 한 번, 70 ms를 넘으면 해상도를 절반으로.
   *   3) 여유가 생기면(한 단계 자주 찾아도 34 ms 아래인 상태가 3초) 얼굴 찾기만 다시 자주 한다. 해상도는 올리지 않는다(오르내리면 화면이 출렁인다). */
  var WARMUP = 4, forced = 0;
  function adapt(c, vw, vh) {
    if (forced) { c.every = forced; return; }
    if (c.nR < 8 || c.nD < 3) return;                           // 바꾼 뒤 새로 잰 값이 모일 때까지 기다린다
    var avg = c.msRest + c.msDet / c.every;
    function canShrink(to) { return c.k > to && Math.min(vw, vh) * to >= 300; }
    c.slow = avg > 50 ? c.slow + 1 : 0;
    if (c.slow >= 4) {
      var changed = true;
      /* 먼저 얼굴 찾기를 덜 자주 한다(2장면에 한 번, 3장면에 한 번). 그리는 화소를 줄이면 화면이 흐려지므로,
         그렇게 하고도 1초에 12장면이 안 나올 때만 줄인다(12/28: 전에는 16장면 아래면 바로 줄였다) */
      if (c.every < 2) c.every = 2;
      else if (avg > 62 && c.every < 3) c.every = 3;
      else if (avg > 84 && canShrink(0.75)) c.k = 0.75;
      else if (avg > 110 && canShrink(0.5)) c.k = 0.5;
      else changed = false;
      if (changed) { c.slow = 0; c.calm = 0; c.nR = 0; c.nD = 0; }
      return;
    }
    /* 여유가 생기면 되돌린다. 줄였던 화소부터(처음 켤 때 잠깐 느렸던 탓에 내내 흐린 화면으로 남지 않게. 오르내리기를 되풀이하지 않도록 두 번까지만),
       그다음에 얼굴 찾기 횟수. 그리는 시간은 화소 수에 비례한다고 보고 어림한다 */
    var up = c.k < 0.75 ? 0.75 : 1, grow = (up * up) / (c.k * c.k);
    if (c.k < 1 && (c.ups || 0) < 2 && c.msRest * grow + c.msDet / c.every < 40) {
      if (++c.calm >= 90) { c.k = up; c.ups = (c.ups || 0) + 1; c.calm = 0; c.slow = 0; c.nR = 0; c.nD = 0; }
    } else if (c.k >= 1 && c.every > 1 && c.msRest + c.msDet / (c.every - 1) < 34) {
      if (++c.calm >= 90) { c.every--; c.calm = 0; c.nR = 0; c.nD = 0; }
    } else c.calm = 0;
  }
  /* 시험용: 얼굴을 n장면에 한 번만 찾게 고정한다(0이면 자동) */
  function force(n) { forced = n > 0 ? Math.round(n) : 0; if (cam) { cam.every = forced || 1; cam.since = 0; } }

  function release() {
    var c = cam;
    if (!c) return;
    cam = null; startToken++;
    clearTimeout(c.watch);
    try { if (c.useVfc && c.video.cancelVideoFrameCallback) c.video.cancelVideoFrameCallback(c.handle); else window.cancelAnimationFrame(c.handle); } catch (e) { /* 이미 끝남 */ }
    c.stream.getTracks().forEach(function (tr) { tr.stop(); });
    try { c.video.pause(); c.video.srcObject = null; c.video.remove(); } catch (e) { /* 이미 떼어 냄 */ }
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('pagehide', onLeave);
    return c;
  }
  /* 끄기 단추: 조용히 끈다 */
  function stop() { startToken++; release(); }
  /* 다른 이유로 꺼짐: 화면 쪽에 알린다 */
  function end(reason) {
    var c = release();
    if (c && c.opts.onEnd) c.opts.onEnd(reason);
  }

  /* 지금 장면을 카메라 원래 해상도로 찍어 새 캔버스로 돌려준다(화면에 보이는 것과 같이 좌우를 뒤집은 그림) */
  function snapshot() {
    if (!cam) return null;
    var v = cam.video, vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return null;
    var c = document.createElement('canvas');
    c.width = vw; c.height = vh;
    var x = c.getContext('2d', { willReadFrequently: true });
    x.setTransform(-1, 0, 0, 1, vw, 0);
    x.drawImage(v, 0, 0, vw, vh);
    x.setTransform(1, 0, 0, 1, 0, 0);
    return c;
  }
  /* 장면을 처리하는 도중에 한 다른 일의 시간을 알려 준다(그 장면의 시간에서 뺀다) */
  function aside(ms) { if (cam && ms > 0) cam.aside = (cam.aside || 0) + ms; }
  function stats() {
    return cam ? { fps: cam.fps, ms: cam.ms, width: cam.canvas.width, height: cam.canvas.height, scale: cam.k, frames: cam.frames, engine: cam.engine,
      every: cam.every, msDet: cam.msDet, msRest: cam.msRest } : null;
  }

  return {
    Smoother: Smoother, Tracker: Tracker, SMOOTH: SMOOTH,
    supported: supported, active: active, start: start, stop: stop, snapshot: snapshot, stats: stats, force: force, aside: aside
  };
});
