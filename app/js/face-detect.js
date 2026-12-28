/* face-detect.js — 얼굴 인식과 얼굴 기준점
 *
 * 사진에서 두 눈동자·홍채 크기·눈 윤곽·얼굴 옆선을 찾아 "기준점 묶음(geometry)"으로 만든다.
 *   자동: MediaPipe Face Landmarker(얼굴 478점, 홍채 포함). 사진은 기기 안에서만 처리한다.
 *   수동: 사용자가 눈동자 위치와 홍채 크기를 직접 맞춘다.
 * 길이 환산은 홍채 가로 지름이 사람마다 거의 같다는 점(평균 11.7 mm)을 쓴다.
 *
 * geometry = {
 *   source, W, H, mmPerPx, roll(rad), mid{x,y}, pdPx, pdMm,
 *   eyes: { L: 화면 왼쪽 눈, R: 화면 오른쪽 눈 } — 각각 { pupil, irisR, contour[[x,y]], inner, outer, top, bottom, depth[{x,y,d}] }
 *   faceL, faceR (얼굴 폭), templeL, templeR (안경다리가 닿는 옆선), warnings[]
 * }
 * depth 의 d 는 "각막 꼭짓점 평면에서 뒤로 들어간 깊이(mm)". 눈꼬리·관자놀이는 각막보다 깊어서 더 작게 보인다.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FaceDetect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IRIS_MM = 11.7;            // 홍채 가로 지름 평균(HVID)
  var EYE_OFFSET = 3;            // 각막 꼭짓점 → 홍채·동공면 (mm)
  var MP_VERSION = '0.10.21';
  var CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + MP_VERSION;
  var MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  var HAIR_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/hair_segmenter/float32/latest/hair_segmenter.tflite';

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* 평균 얼굴의 깊이 모형. u: 눈동자에서 귀 쪽(+)·코 쪽(−) 거리, v: 아래(+)·위(−) 거리 (mm)
   * 눈꼬리(귀 쪽 15 mm)는 각막 꼭짓점보다 약 11 mm, 눈 앞머리(코 쪽 14 mm)는 약 7 mm 깊다고 둔다.
   * (안구돌출계 기준 가쪽 안와연이 각막보다 16~17 mm 뒤, 눈꼬리는 그보다 5~6 mm 앞. 얼굴 메시로 잰 값과도 비슷하다.) */
  function genericDepth(u, v) {
    var d;
    if (u >= 0) d = u <= 16 ? EYE_OFFSET + 0.036 * u * u : 12.216 + 0.9 * (u - 16);
    else { var a = -u; d = a <= 15 ? EYE_OFFSET + 0.02 * a * a : Math.max(-8, 7.5 - 0.8 * (a - 15)); }
    var dv = v < 0 ? -3 * Math.pow(Math.min(-v, 18) / 18, 2) : 3 * Math.pow(Math.min(v, 14) / 14, 2);
    return clamp(d + dv, -10, 36);
  }

  function genericDepthSamples(pupil, side, pxPerMm, roll) {
    var cr = Math.cos(roll), sr = Math.sin(roll), out = [];
    for (var v = -28; v <= 28; v += 4) {
      for (var u = -32; u <= 36; u += 4) {
        var lx = side * u, ly = v;                         // 머리 기준 좌표(mm)
        out.push({ x: pupil.x + (lx * cr - ly * sr) * pxPerMm, y: pupil.y + (lx * sr + ly * cr) * pxPerMm, d: genericDepth(u, v) });
      }
    }
    return out;
  }

  /* 깊이 표본에서 한 점의 깊이를 구한다(거리 역수 가중 평균) */
  function depthAt(samples, x, y, soft) {
    if (!samples || !samples.length) return EYE_OFFSET;
    var e = soft || 16, num = 0, den = 0;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i], dx = s.x - x, dy = s.y - y;
      var q = dx * dx + dy * dy + e;
      var w = 1 / (q * Math.sqrt(q));
      num += w * s.d; den += w;
    }
    return num / den;
  }

  /* ── 렌즈와 눈 사이 거리(정점거리) 어림 ─────────────────────────────
   * 안경은 코허리에 얹힌다. 그래서 코허리(두 눈 사이 콧등과 그 바로 아래·양옆의 점 네 개)가 눈꺼풀 가운데(= 홍채면)보다
   * 앞으로 많이 나온 얼굴일수록 렌즈가 눈에서 멀다고 본다. 표준 얼굴(MediaPipe canonical face model, 17.1 mm 앞)을 12 mm에
   * 맞추고, 코허리가 1 mm 더 나올 때마다 0.5 mm씩 더한다. 1:1로 옮기지 않고 절반만 옮기는 까닭은 두 가지다. 코받침을
   * 조정하거나 얼굴에 맞는 테를 골라 차이의 일부가 상쇄되고, 사진 한 장에서 읽은 얼굴 깊이가 정밀하지 않아서 평균 쪽으로
   * 당겨 두는 편이 안전하다(시험 사진 다섯 사람의 코허리 값이 13.7~19.5 mm로 퍼져 있었다).
   * 실제 값은 테와 조정에 따라 달라지므로 어림값이고(9~15 mm로 자른다), 실제로 잰 값과 맞춰 본 적은 아직 없다.
   *
   * "앞으로 나온 거리"는 화면 깊이(z)가 아니라 머리 방향을 기준으로 잰다(bridgeAheadOf). 화면 깊이만 쓰면 고개를 8° 숙인
   * 사진에서 코허리 값이 1 mm쯤 달라졌다(시험 얼굴을 계산으로 돌려 본 값). 머리 기준으로 재면 숙임 12°·좌우 10° 안에서 0.2 mm,
   * 좌우 15°에서 0.3 mm쯤만 달라진다. 남는 차이는 홍채가 비스듬히 찍혀 사진 축척(mm/px)이 조금 커지는 몫이다. */
  var VD_BASE = 12, BRIDGE_BASE = 17.1, VD_SLOPE = 0.5, VD_MIN = 9, VD_MAX = 15;
  var BRIDGE = [168, 6, 122, 351], LIDS = [159, 145, 386, 374];
  function vdFromBridge(aheadMm) {
    if (!isFinite(aheadMm)) return 0;
    return clamp(VD_BASE + VD_SLOPE * (aheadMm - BRIDGE_BASE), VD_MIN, VD_MAX);
  }

  /* 머리의 "뒤쪽" 방향(화면 좌표: x 오른쪽, y 아래, z 화면 안쪽)을 얼굴 점에서 구한다. get(i)는 점 i의 [x, y, z](세 값이 같은 단위).
   * 가로축은 좌우 짝 점(눈꼬리, 눈 앞머리, 얼굴 옆선, 관자놀이)을 이은 방향, 세로 기준선은 이마 가운데 → 코 밑이다.
   * 이 기준선은 표준 얼굴(MediaPipe canonical face model)에서 진짜 세로축보다 7.2° 누워 있어서 그만큼 되돌린다.
   * 사람마다 이마·코 모양이 달라 숙임 각도는 몇 도쯤 틀릴 수 있지만, 코허리 점들이 눈꺼풀과 거의 같은 높이라
   * 그 오차는 거리 값에 거의 들어오지 않는다(5° 틀려도 0.1~0.4 mm). */
  var POSE_PAIRS = [[33, 263], [133, 362], [234, 454], [127, 356]], POSE_UP = [10, 151, 9], POSE_DOWN = [2];
  var POSE_PITCH0 = -0.12571;
  function meanOfPts(get, ids) {
    var s = [0, 0, 0];
    for (var k = 0; k < ids.length; k++) { var p = get(ids[k]); s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
    return [s[0] / ids.length, s[1] / ids.length, s[2] / ids.length];
  }
  function headBackAxis(get) {
    var sgn = get(263)[0] - get(33)[0] >= 0 ? 1 : -1, ex = [0, 0, 0], k;
    for (k = 0; k < POSE_PAIRS.length; k++) {
      var a = get(POSE_PAIRS[k][0]), b = get(POSE_PAIRS[k][1]);
      ex[0] += sgn * (b[0] - a[0]); ex[1] += sgn * (b[1] - a[1]); ex[2] += sgn * (b[2] - a[2]);
    }
    var len = Math.hypot(ex[0], ex[1], ex[2]);
    if (!(len > 1e-9)) return null;
    ex[0] /= len; ex[1] /= len; ex[2] /= len;
    var up = meanOfPts(get, POSE_UP), down = meanOfPts(get, POSE_DOWN), d = [down[0] - up[0], down[1] - up[1], down[2] - up[2]];
    var ez = [ex[1] * d[2] - ex[2] * d[1], ex[2] * d[0] - ex[0] * d[2], ex[0] * d[1] - ex[1] * d[0]];
    len = Math.hypot(ez[0], ez[1], ez[2]);
    if (!(len > 1e-9)) return null;
    ez[0] /= len; ez[1] /= len; ez[2] /= len;
    var ey = [ez[1] * ex[2] - ez[2] * ex[1], ez[2] * ex[0] - ez[0] * ex[2], ez[0] * ex[1] - ez[1] * ex[0]];
    var c = Math.cos(POSE_PITCH0), s = Math.sin(POSE_PITCH0);
    return [s * ey[0] + c * ez[0], s * ey[1] + c * ez[1], s * ey[2] + c * ez[2]];
  }
  /* 코허리가 눈꺼풀 가운데(= 홍채면)보다 머리 앞쪽으로 나온 거리. get과 같은 단위. 머리 방향을 못 구하면 NaN */
  function bridgeAheadOf(get) {
    var back = headBackAxis(get);
    if (!back) return NaN;
    var lid = meanOfPts(get, LIDS), br = meanOfPts(get, BRIDGE);
    return (lid[0] - br[0]) * back[0] + (lid[1] - br[1]) * back[1] + (lid[2] - br[2]) * back[2];
  }

  /* 눈 두 개와 축척이 정해진 뒤 공통 값(가운데, 기울기, 동공간거리 등)을 채운다 */
  function finalize(g) {
    var L = g.eyes.L, R = g.eyes.R;
    g.mid = { x: (L.pupil.x + R.pupil.x) / 2, y: (L.pupil.y + R.pupil.y) / 2 };
    g.roll = Math.atan2(R.pupil.y - L.pupil.y, R.pupil.x - L.pupil.x);
    g.pdPx = Math.hypot(R.pupil.x - L.pupil.x, R.pupil.y - L.pupil.y);
    g.pdMm = g.pdPx * g.mmPerPx;
    var s = 1 / g.mmPerPx, cr = Math.cos(g.roll), sr = Math.sin(g.roll);
    function side(k, mmX, mmY) { return { x: g.mid.x + (k * mmX * cr - mmY * sr) * s, y: g.mid.y + (k * mmX * sr + mmY * cr) * s }; }
    if (!g.faceL) g.faceL = side(-1, 70, -3);
    if (!g.faceR) g.faceR = side(1, 70, -3);
    if (!g.templeL) g.templeL = side(-1, 71, -8);
    if (!g.templeR) g.templeR = side(1, 71, -8);
    if (!L.depth) L.depth = genericDepthSamples(L.pupil, -1, s, g.roll);
    if (!R.depth) R.depth = genericDepthSamples(R.pupil, 1, s, g.roll);
    g.depthSource = g.depthSource || 'generic';
    g.warnings = g.warnings || [];
    return g;
  }

  /* 축척을 바꾼다(동공간거리를 직접 입력했을 때). 얼굴 메시에서 잰 깊이(mm)도 같은 비율로 바뀐다. */
  function rescale(g, mmPerPx) {
    var ratio = mmPerPx / g.mmPerPx;
    g.mmPerPx = mmPerPx;
    g.pdMm = g.pdPx * mmPerPx;
    if (g.bridgeAhead != null) { g.bridgeAhead *= ratio; g.vdEst = vdFromBridge(g.bridgeAhead); }
    if (g.depthSource === 'generic') {
      var s = 1 / mmPerPx;
      g.eyes.L.depth = genericDepthSamples(g.eyes.L.pupil, -1, s, g.roll);
      g.eyes.R.depth = genericDepthSamples(g.eyes.R.pupil, 1, s, g.roll);
    } else {
      [g.eyes.L, g.eyes.R].forEach(function (e) {
        e.depth.forEach(function (p) { p.d = clamp(EYE_OFFSET + (p.d - EYE_OFFSET) * ratio, -12, 38); });
      });
    }
    return g;
  }

  /* ── 수동 지정 ─────────────────────────────────────────────────────── */
  function ellipseEye(pupil, irisR, side, roll) {
    var cr = Math.cos(roll), sr = Math.sin(roll), dia = irisR * 2;
    var a = dia * 1.24, b = dia * 0.44, contour = [];
    function P(lx, ly) { return { x: pupil.x + lx * cr - ly * sr, y: pupil.y + lx * sr + ly * cr }; }
    for (var i = 0; i < 16; i++) {
      var t = Math.PI * 2 * i / 16, p = P(a * Math.cos(t), b * Math.sin(t) + dia * 0.02);
      contour.push([p.x, p.y]);
    }
    return {
      pupil: { x: pupil.x, y: pupil.y }, irisR: irisR, contour: contour,
      inner: P(-side * a, dia * 0.02), outer: P(side * a, dia * 0.02), top: P(0, -b + dia * 0.02), bottom: P(0, b + dia * 0.02)
    };
  }

  function manualGeometry(W, H, pA, pB, irisR) {
    var pl = pA.x <= pB.x ? pA : pB, pr = pA.x <= pB.x ? pB : pA;
    var roll = Math.atan2(pr.y - pl.y, pr.x - pl.x);
    var g = {
      source: 'manual', W: W, H: H, mmPerPx: IRIS_MM / (2 * irisR),
      eyes: { L: ellipseEye(pl, irisR, -1, roll), R: ellipseEye(pr, irisR, 1, roll) }
    };
    return finalize(g);
  }

  /* 사진 크기만 보고 눈 위치를 어림한다(인식 실패 시 수동 조정의 출발점) */
  function guessGeometry(W, H) {
    var pd = Math.min(W, H) * 0.22;
    return manualGeometry(W, H, { x: W / 2 - pd / 2, y: H * 0.42 }, { x: W / 2 + pd / 2, y: H * 0.42 }, pd * (IRIS_MM / 63) / 2);
  }

  /* ── MediaPipe 결과 → geometry ─────────────────────────────────────── */
  var EYE_A = { iris: 468, ring: [469, 470, 471, 472], top: 159, bottom: 145, c1: 33, c2: 133,
    contour: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7] };
  var EYE_B = { iris: 473, ring: [474, 475, 476, 477], top: 386, bottom: 374, c1: 263, c2: 362,
    contour: [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382] };

  /* 피부색 재기와 피부 보정에 쓰는 얼굴 점(MediaPipe 얼굴 메시 번호). get(i) → {x, y} (픽셀) */
  var MESH = {
    oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
    lips: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185],
    browA: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
    browB: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
    cheekA: [50, 101, 118, 205], cheekB: [280, 330, 347, 425], forehead: [151, 9, 108, 337]
  };
  function meshOf(get) {
    function poly(ids) { return ids.map(function (i) { var q = get(i); return [q.x, q.y]; }); }
    function mean(ids) { var x = 0, y = 0; ids.forEach(function (i) { var q = get(i); x += q.x; y += q.y; }); return { x: x / ids.length, y: y / ids.length }; }
    return { oval: poly(MESH.oval), lips: poly(MESH.lips), browA: poly(MESH.browA), browB: poly(MESH.browB),
             cheekA: mean(MESH.cheekA), cheekB: mean(MESH.cheekB), forehead: mean(MESH.forehead) };
  }

  function fromLandmarks(lm, W, H) {
    if (!lm || lm.length < 478) return null;
    function P(i) { return { x: lm[i].x * W, y: lm[i].y * H, z: lm[i].z * W }; }
    function eye(def) {
      var c = P(def.iris), r = 0;
      for (var i = 0; i < 4; i++) { var q = P(def.ring[i]); r += Math.hypot(q.x - c.x, q.y - c.y); }
      return {
        pupil: { x: c.x, y: c.y }, irisR: r / 4,
        contour: def.contour.map(function (i) { var q = P(i); return [q.x, q.y]; }),
        cA: P(def.c1), cB: P(def.c2), top: P(def.top), bottom: P(def.bottom),
        zRef: (P(def.top).z + P(def.bottom).z) / 2
      };
    }
    var a = eye(EYE_A), b = eye(EYE_B);
    var L = a.pupil.x <= b.pupil.x ? a : b, R = a.pupil.x <= b.pupil.x ? b : a;
    var midX = (L.pupil.x + R.pupil.x) / 2;
    [L, R].forEach(function (e) {                         // 코 쪽 끝이 inner
      var nearA = Math.abs(e.cA.x - midX) < Math.abs(e.cB.x - midX);
      e.inner = nearA ? e.cA : e.cB; e.outer = nearA ? e.cB : e.cA;
    });
    var irisR = (L.irisR + R.irisR) / 2;
    if (!(irisR > 1.5)) return null;
    var mmPerPx = IRIS_MM / (2 * irisR);
    var pdPx = Math.hypot(R.pupil.x - L.pupil.x, R.pupil.y - L.pupil.y);

    /* 깊이 표본: 얼굴 메시의 z(가로와 같은 축척, 작을수록 카메라 쪽)를 눈마다의 기준(눈꺼풀 가운데 = 홍채면 깊이)으로 환산 */
    function depthFor(e) {
      var out = [{ x: e.pupil.x, y: e.pupil.y, d: EYE_OFFSET }], rad = pdPx * 0.85;
      for (var i = 0; i < 468; i++) {
        var q = P(i), dx = q.x - e.pupil.x, dy = q.y - e.pupil.y;
        if (dx * dx + dy * dy > rad * rad) continue;
        out.push({ x: q.x, y: q.y, d: clamp(EYE_OFFSET + (q.z - e.zRef) * mmPerPx, -12, 38) });
      }
      return out;
    }
    L.depth = depthFor(L); R.depth = depthFor(R);

    /* 코허리가 눈꺼풀 가운데보다 머리 앞쪽으로 나온 거리(mm) */
    var bridgeAhead = bridgeAheadOf(function (i) { return [lm[i].x * W, lm[i].y * H, lm[i].z * W]; }) * mmPerPx;

    var f1 = P(234), f2 = P(454), t1 = P(127), t2 = P(356);
    var g = {
      source: 'mediapipe', W: W, H: H, mmPerPx: mmPerPx, depthSource: 'mesh',
      eyes: { L: L, R: R },
      faceL: f1.x <= f2.x ? f1 : f2, faceR: f1.x <= f2.x ? f2 : f1,
      templeL: t1.x <= t2.x ? t1 : t2, templeR: t1.x <= t2.x ? t2 : t1,
      warnings: []
    };
    finalize(g);
    g.mesh = meshOf(P);
    g.bridgeAhead = bridgeAhead; g.vdEst = vdFromBridge(bridgeAhead);
    var left = g.mid.x - g.faceL.x, right = g.faceR.x - g.mid.x;
    if (left > 0 && right > 0) {
      var ratio = left / right;
      if (ratio > 1.4 || ratio < 0.71) g.warnings.push('얼굴이 옆으로 돌아가 있어요. 정면 사진이면 더 정확해요.');
    }
    if (irisR < 7) g.warnings.push('얼굴이 작게 찍혀서 크기 환산이 거칠 수 있어요. 더 가까이서 찍은 사진을 권해요.');
    if (Math.abs(g.roll) > 0.26) g.warnings.push('고개가 많이 기울어져 있어요.');
    return g;
  }

  /* ── MediaPipe 불러오기 ────────────────────────────────────────────── */
  var landmarker = null, loading = null, loadedFrom = null;
  var kit = null;                 // 엔진을 한 번 더 만들 때 쓰는 재료 { vision, fileset, base, hair }. hair: 머리카락 모델을 주는 함수
  var videoLm = null, videoLoading = null;

  function attempts() {
    var list = [];
    var emb = typeof window !== 'undefined' && window.__MP_EMBED__;
    if (emb) list.push({ name: 'embedded', embed: emb });
    if (typeof location !== 'undefined' && location.protocol !== 'file:') {
      /* 이 페이지와 함께 올려 둔 파일. 모델은 어떤 서버에서도 열리도록 base64 글자를 담은 JS 모듈로 둔다. */
      var base = new URL('vendor/mediapipe/', document.baseURI).href;
      list.push({ name: 'local', bundle: base + 'vision_bundle.js', wasm: base + 'wasm', modelModule: base + 'face_landmarker.model.js', hairModule: base + 'hair_segmenter.model.js' });
    }
    list.push({ name: 'cdn', bundle: CDN + '/vision_bundle.mjs', wasm: CDN + '/wasm', model: MODEL_URL });
    return list;
  }

  function base64Bytes(b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function withTimeout(promise, ms, label) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(label + ' 시간 초과')); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  async function tryLoad(src) {
    var bundleUrl = src.bundle, fileset = null, base = { delegate: 'CPU' }, hair = null;
    if (src.embed) {
      var parts = await src.embed();                       // { bundle, fileset, modelBuffer, hairBuffer() }
      bundleUrl = parts.bundle; fileset = parts.fileset; base.modelAssetBuffer = parts.modelBuffer;
      if (parts.hairBuffer) hair = function () { return Promise.resolve().then(parts.hairBuffer); };
    } else if (src.modelModule) {
      base.modelAssetBuffer = base64Bytes((await import(src.modelModule)).default);
      hair = function () { return import(src.hairModule).then(function (m) { return base64Bytes(m.default); }); };
    } else {
      base.modelAssetPath = src.model;
      hair = function () { return Promise.resolve(HAIR_URL); };
    }
    var vision = await import(bundleUrl);
    if (!fileset) fileset = await vision.FilesetResolver.forVisionTasks(src.wasm);
    var lm = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: base, runningMode: 'IMAGE', numFaces: 1,
      outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false
    });
    kit = { vision: vision, fileset: fileset, base: base, hair: hair };
    return lm;
  }

  /* 인식 엔진을 준비한다. 한 번 성공하면 다시 받지 않는다. */
  function load() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    loading = (async function () {
      var list = attempts(), lastErr = null;
      for (var i = 0; i < list.length; i++) {
        try {
          landmarker = await withTimeout(tryLoad(list[i]), 90000, '얼굴 인식 엔진');
          loadedFrom = list[i].name;
          return landmarker;
        } catch (e) { lastErr = e; }
      }
      loading = null;
      throw lastErr || new Error('얼굴 인식 엔진을 불러오지 못했어요');
    })();
    return loading;
  }

  /* 머리카락 모델(퍼스널컬러 판정용)을 만들 재료. 얼굴 인식과 같은 프로그램을 쓰고 모델만 하나 더 읽는다.
   * → { vision, fileset, model }  model: 모델 파일의 바이트(함께 올려 둔 파일) 또는 주소(인터넷에서 받는 경우) */
  function hairKit() {
    return load().then(function () {
      if (!kit.hair) throw new Error('머리카락 모델이 없어요');
      return kit.hair().then(function (model) { return { vision: kit.vision, fileset: kit.fileset, model: model }; });
    });
  }

  /* 캔버스에서 얼굴을 찾는다. 얼굴이 없으면 null */
  async function detect(canvas) {
    var lm = await load();
    var res = lm.detect(canvas);
    var faces = res && res.faceLandmarks;
    if (!faces || !faces.length) return null;
    return fromLandmarks(faces[0], canvas.width, canvas.height);
  }

  /* ── 카메라 영상용 ─────────────────────────────────────────────────────
   * 영상은 앞 장면의 얼굴 위치를 이어받아 찾으므로(사진보다 빠르고 덜 떨린다) 엔진을 영상 방식으로 하나 더 만든다.
   * 사진용 엔진과 재료(프로그램·모델)는 같이 쓴다. */
  function loadVideo() {
    if (videoLm) return Promise.resolve(videoLm);
    if (videoLoading) return videoLoading;
    videoLoading = load().then(function () {
      return withTimeout(kit.vision.FaceLandmarker.createFromOptions(kit.fileset, {
        baseOptions: kit.base, runningMode: 'VIDEO', numFaces: 1,
        outputFaceBlendshapes: false, outputFacialTransformationMatrixes: false
      }), 90000, '얼굴 인식 엔진');
    }).then(function (lm) { videoLm = lm; return lm; }, function (e) { videoLoading = null; throw e; });
    return videoLoading;
  }
  /* 영상 한 장면에서 얼굴 점 478개(가로·세로 0~1, 깊이는 가로와 같은 축척)를 찾는다. 얼굴이 없으면 null.
   * loadVideo()가 끝난 뒤에만 쓸 수 있고, tMs는 부를 때마다 커져야 한다. */
  function track(source, tMs) {
    if (!videoLm) return null;
    var res = videoLm.detectForVideo(source, tMs);
    var faces = res && res.faceLandmarks;
    return faces && faces.length && faces[0].length >= 478 ? faces[0] : null;
  }

  return {
    IRIS_MM: IRIS_MM, EYE_OFFSET: EYE_OFFSET, MP_VERSION: MP_VERSION,
    genericDepth: genericDepth, genericDepthSamples: genericDepthSamples, depthAt: depthAt,
    finalize: finalize, rescale: rescale, manualGeometry: manualGeometry, guessGeometry: guessGeometry,
    vdFromBridge: vdFromBridge, bridgeAheadOf: bridgeAheadOf, headBackAxis: headBackAxis, BRIDGE: BRIDGE, LIDS: LIDS, VD_BASE: VD_BASE, BRIDGE_BASE: BRIDGE_BASE, VD_SLOPE: VD_SLOPE,
    fromLandmarks: fromLandmarks, meshOf: meshOf, MESH: MESH, load: load, detect: detect,
    loadVideo: loadVideo, track: track, hairKit: hairKit,
    loadedFrom: function () { return loadedFrom; }
  };
});
