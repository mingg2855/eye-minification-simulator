/* sample-face.js — 예시 얼굴(그림)
 *
 * 실제 사람 사진을 넣지 않으려고, 치수를 아는 얼굴 그림을 캔버스에 직접 그린다.
 * 그림 속 치수는 평균적인 성인 얼굴에 맞췄다(mm): 동공간거리 63, 홍채 지름 11.7, 눈 가로 29, 얼굴 폭 141.
 * 좌표 원점은 두 눈동자의 가운데, x 오른쪽, y 아래.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SampleFace = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var W = 1200, H = 1500, S = 6;          // 6 px = 1 mm
  var OX = 600, OY = 690;                 // 원점(눈동자 가운데)의 픽셀 위치
  var PD = 63, IRIS_R = 5.85;

  /* 눈꺼풀 곡선(눈 기준 좌표: 귀 쪽이 +x). 3차 베지에 두 개 */
  var INNER = [-14.2, 1.7], OUTER = [15.0, -1.0];
  var UPPER = [INNER, [-8.6, -5.6], [5.6, -7.9], OUTER];
  var LOWER = [OUTER, [8.8, 6.3], [-6.2, 7.2], INNER];

  function bez(P, t) {
    var u = 1 - t;
    return [u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0],
            u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]];
  }

  function rng(seed) {
    var s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  function eyePath(ctx) {
    ctx.beginPath();
    ctx.moveTo(INNER[0], INNER[1]);
    ctx.bezierCurveTo(UPPER[1][0], UPPER[1][1], UPPER[2][0], UPPER[2][1], OUTER[0], OUTER[1]);
    ctx.bezierCurveTo(LOWER[1][0], LOWER[1][1], LOWER[2][0], LOWER[2][1], INNER[0], INNER[1]);
    ctx.closePath();
  }

  function drawEye(ctx, side) {
    var rand = rng(side < 0 ? 11 : 29);
    ctx.save();
    ctx.translate(side * PD / 2, 0);
    ctx.scale(side, 1);                                   // 귀 쪽이 +x 가 되게

    /* 눈 주변 살짝 어두운 그늘 */
    var sh = ctx.createRadialGradient(0.5, -1, 4, 0.5, -1, 20);
    sh.addColorStop(0, 'rgba(150,96,72,0.20)'); sh.addColorStop(1, 'rgba(150,96,72,0)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.ellipse(0.5, -1, 21, 12, 0, 0, Math.PI * 2); ctx.fill();

    /* 흰자 + 홍채: 눈꺼풀 안쪽만 */
    ctx.save();
    eyePath(ctx); ctx.clip();
    ctx.fillStyle = '#f5f0eb'; ctx.fillRect(-18, -10, 36, 20);
    var cg = ctx.createRadialGradient(-12.8, 1.9, 0.2, -12.8, 1.9, 3.4);      // 눈 안쪽 살
    cg.addColorStop(0, 'rgba(222,150,138,0.95)'); cg.addColorStop(1, 'rgba(222,150,138,0)');
    ctx.fillStyle = cg; ctx.fillRect(-18, -4, 9, 9);
    var sg = ctx.createLinearGradient(-15, 0, 15, 0);                           // 흰자 양끝 음영
    sg.addColorStop(0, 'rgba(120,96,92,0.20)'); sg.addColorStop(0.3, 'rgba(120,96,92,0)');
    sg.addColorStop(0.72, 'rgba(120,96,92,0)'); sg.addColorStop(1, 'rgba(120,96,92,0.26)');
    ctx.fillStyle = sg; ctx.fillRect(-18, -10, 36, 20);

    var ig = ctx.createRadialGradient(0, 0.1, 1.6, 0, 0.1, IRIS_R);
    ig.addColorStop(0, '#8a5d35'); ig.addColorStop(0.55, '#5f3d24'); ig.addColorStop(0.86, '#3c2618'); ig.addColorStop(1, '#1e130d');
    ctx.fillStyle = ig; ctx.beginPath(); ctx.arc(0, 0.1, IRIS_R, 0, Math.PI * 2); ctx.fill();
    ctx.lineCap = 'round';
    for (var i = 0; i < 64; i++) {                         // 홍채 결
      var a = (i / 64) * Math.PI * 2 + rand() * 0.06;
      var r0 = 2.3 + rand() * 0.5, r1 = 4.2 + rand() * 1.2;
      ctx.strokeStyle = rand() > 0.5 ? 'rgba(214,160,104,0.20)' : 'rgba(30,18,10,0.20)';
      ctx.lineWidth = 0.10 + rand() * 0.10;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r0, 0.1 + Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, 0.1 + Math.sin(a) * r1); ctx.stroke();
    }
    ctx.fillStyle = '#0a0706'; ctx.beginPath(); ctx.arc(0, 0.1, 2.05, 0, Math.PI * 2); ctx.fill();
    var lg = ctx.createLinearGradient(0, -8, 0, 0.5);       // 윗눈꺼풀 그림자
    lg.addColorStop(0, 'rgba(40,24,18,0.62)'); lg.addColorStop(1, 'rgba(40,24,18,0)');
    ctx.fillStyle = lg; ctx.fillRect(-18, -10, 36, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.94)';              // 눈빛(반사)
    ctx.beginPath(); ctx.ellipse(-side * 1.9, -2.0, 1.25, 1.0, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath(); ctx.arc(side * 2.3, 2.5, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    /* 쌍꺼풀 선 */
    ctx.strokeStyle = 'rgba(128,78,58,0.50)'; ctx.lineWidth = 0.42; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-11.2, -3.6); ctx.bezierCurveTo(-5.5, -9.4, 7.5, -10.6, 15.6, -3.9); ctx.stroke();
    /* 아랫눈꺼풀 */
    ctx.strokeStyle = 'rgba(140,84,66,0.55)'; ctx.lineWidth = 0.34;
    ctx.beginPath(); ctx.moveTo(OUTER[0], OUTER[1]); ctx.bezierCurveTo(LOWER[1][0], LOWER[1][1], LOWER[2][0], LOWER[2][1], INNER[0], INNER[1]); ctx.stroke();
    /* 윗눈꺼풀 선(속눈썹 라인) */
    ctx.strokeStyle = '#2a1b15'; ctx.lineWidth = 0.95;
    ctx.beginPath(); ctx.moveTo(INNER[0], INNER[1]); ctx.bezierCurveTo(UPPER[1][0], UPPER[1][1], UPPER[2][0], UPPER[2][1], OUTER[0], OUTER[1]); ctx.stroke();
    ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(OUTER[0], OUTER[1]); ctx.quadraticCurveTo(16.6, -1.6, 17.6, -2.9); ctx.stroke();
    /* 속눈썹 */
    ctx.strokeStyle = 'rgba(34,22,17,0.85)';
    for (i = 0; i <= 15; i++) {
      var t = 0.22 + 0.76 * (i / 15);
      var p = bez(UPPER, t), q = bez(UPPER, Math.min(1, t + 0.02));
      var tx = q[0] - p[0], ty = q[1] - p[1], tl = Math.hypot(tx, ty) || 1;
      var nx = ty / tl, ny = -tx / tl;                       // 위쪽 법선
      var len = 1.0 + 1.4 * t + rand() * 0.4, lean = 0.25 + 0.75 * t;
      ctx.lineWidth = 0.26;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]);
      ctx.quadraticCurveTo(p[0] + nx * len * 0.6 + lean * 0.3, p[1] + ny * len * 0.6, p[0] + nx * len + lean * 1.1, p[1] + ny * len + 0.15);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBrow(ctx, side) {
    ctx.save(); ctx.scale(side, 1);
    var g = ctx.createLinearGradient(12, 0, 54, 0);
    g.addColorStop(0, 'rgba(46,33,27,0.78)'); g.addColorStop(0.25, 'rgba(40,28,23,0.95)'); g.addColorStop(1, 'rgba(40,28,23,0.80)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(12.6, -14.4);
    ctx.bezierCurveTo(12.2, -17.0, 13.4, -19.3, 15.4, -19.6);
    ctx.bezierCurveTo(24, -22.6, 34, -24.0, 41, -22.6);
    ctx.bezierCurveTo(47, -21.2, 51.5, -18.4, 54.2, -15.2);
    ctx.bezierCurveTo(49.5, -17.6, 43.5, -19.2, 38.5, -19.0);
    ctx.bezierCurveTo(29, -18.8, 20.5, -16.6, 12.6, -14.4);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function headPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(0, -112);
    ctx.bezierCurveTo(46, -112, 72, -78, 71, -22);
    ctx.bezierCurveTo(70.6, 8, 67.5, 36, 58.5, 61);
    ctx.bezierCurveTo(51, 85, 32, 109.5, 13, 115.5);
    ctx.quadraticCurveTo(6, 117.5, 0, 117.5);
    ctx.quadraticCurveTo(-6, 117.5, -13, 115.5);
    ctx.bezierCurveTo(-32, 109.5, -51, 85, -58.5, 61);
    ctx.bezierCurveTo(-67.5, 36, -70.6, 8, -71, -22);
    ctx.bezierCurveTo(-72, -78, -46, -112, 0, -112);
    ctx.closePath();
  }

  function draw(canvas) {
    canvas.width = W; canvas.height = H;
    var ctx = canvas.getContext('2d');
    var bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#d3dce1'); bg.addColorStop(1, '#b4c1c9');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    var vg = ctx.createRadialGradient(OX, OY - 40, 200, OX, OY - 40, 980);
    vg.addColorStop(0, 'rgba(255,255,255,0.30)'); vg.addColorStop(1, 'rgba(60,80,92,0.20)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(OX, OY); ctx.scale(S, S);
    ctx.lineJoin = 'round';

    /* 목 */
    var ng = ctx.createLinearGradient(0, 78, 0, 132);
    ng.addColorStop(0, '#bd8b6c'); ng.addColorStop(1, '#dcae8f');
    ctx.fillStyle = ng;
    ctx.beginPath(); ctx.moveTo(-49, 66); ctx.bezierCurveTo(-50, 92, -52, 112, -56, 137);
    ctx.lineTo(56, 137); ctx.bezierCurveTo(52, 112, 50, 92, 49, 66); ctx.closePath(); ctx.fill();
    var ns = ctx.createLinearGradient(0, 86, 0, 128);        // 턱 밑 그림자
    ns.addColorStop(0, 'rgba(104,58,40,0.62)'); ns.addColorStop(1, 'rgba(104,58,40,0)');
    ctx.fillStyle = ns; ctx.fill();

    /* 옷(둥근 목선) */
    ctx.fillStyle = '#31404d';
    ctx.beginPath(); ctx.moveTo(-100, 137); ctx.lineTo(-100, 127);
    ctx.bezierCurveTo(-82, 122, -67, 117, -56, 109);
    ctx.bezierCurveTo(-42, 126, -21, 131.5, 0, 131.5);
    ctx.bezierCurveTo(21, 131.5, 42, 126, 56, 109);
    ctx.bezierCurveTo(67, 117, 82, 122, 100, 127); ctx.lineTo(100, 137); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-55, 110.5); ctx.bezierCurveTo(-41, 127, -21, 132.6, 0, 132.6);
    ctx.bezierCurveTo(21, 132.6, 41, 127, 55, 110.5); ctx.stroke();

    /* 귀 */
    for (var sd = -1; sd <= 1; sd += 2) {
      ctx.save(); ctx.translate(sd * 72.5, 22); ctx.rotate(sd * -0.10);
      ctx.fillStyle = '#dba98a';
      ctx.beginPath(); ctx.ellipse(0, 0, 7.2, 15.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(140,84,62,0.50)'; ctx.lineWidth = 0.7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(sd * 1.8, -9.5); ctx.bezierCurveTo(sd * 5.5, -8, sd * 5, 3, sd * 1.4, 7.5); ctx.stroke();
      ctx.restore();
    }

    /* 뒷머리 */
    ctx.fillStyle = '#241a16';
    ctx.beginPath(); ctx.moveTo(-75.5, 9);
    ctx.bezierCurveTo(-87, -66, -52, -124, 0, -124);
    ctx.bezierCurveTo(52, -124, 87, -66, 75.5, 9);
    ctx.lineTo(70, 6); ctx.lineTo(70, -40); ctx.lineTo(-70, -40); ctx.lineTo(-70, 6); ctx.closePath(); ctx.fill();

    /* 얼굴 */
    var fg = ctx.createRadialGradient(0, 6, 14, 0, 10, 118);
    fg.addColorStop(0, '#f3ccae'); fg.addColorStop(0.62, '#eabf9f'); fg.addColorStop(1, '#dcaa8a');
    ctx.fillStyle = fg; headPath(ctx); ctx.fill();

    ctx.save(); headPath(ctx); ctx.clip();
    var side = ctx.createLinearGradient(-72, 0, 72, 0);       // 얼굴 옆 그늘
    side.addColorStop(0, 'rgba(150,92,66,0.34)'); side.addColorStop(0.16, 'rgba(150,92,66,0)');
    side.addColorStop(0.84, 'rgba(150,92,66,0)'); side.addColorStop(1, 'rgba(150,92,66,0.34)');
    ctx.fillStyle = side; ctx.fillRect(-80, -120, 160, 245);
    var jaw = ctx.createLinearGradient(0, 84, 0, 120);         // 턱 밑 그늘
    jaw.addColorStop(0, 'rgba(150,92,66,0)'); jaw.addColorStop(1, 'rgba(150,92,66,0.30)');
    ctx.fillStyle = jaw; ctx.fillRect(-80, 84, 160, 40);
    for (sd = -1; sd <= 1; sd += 2) {                          // 볼
      var ch = ctx.createRadialGradient(sd * 40, 42, 2, sd * 40, 42, 21);
      ch.addColorStop(0, 'rgba(232,128,118,0.24)'); ch.addColorStop(1, 'rgba(232,128,118,0)');
      ctx.fillStyle = ch; ctx.fillRect(sd * 40 - 22, 20, 44, 44);
    }
    var fh = ctx.createRadialGradient(0, -44, 4, 0, -44, 40);  // 이마 밝은 부분
    fh.addColorStop(0, 'rgba(255,240,226,0.34)'); fh.addColorStop(1, 'rgba(255,240,226,0)');
    ctx.fillStyle = fh; ctx.fillRect(-50, -90, 100, 90);
    ctx.restore();

    /* 앞머리 */
    ctx.fillStyle = '#2a1e19';
    ctx.beginPath(); ctx.moveTo(-75.5, 9);
    ctx.bezierCurveTo(-86, -66, -52, -123, 0, -123);
    ctx.bezierCurveTo(52, -123, 86, -66, 75.5, 9);
    ctx.bezierCurveTo(73.8, -3, 72.6, -14, 71.5, -24);          // 구레나룻 안쪽
    ctx.bezierCurveTo(70, -50, 54, -72, 30, -76.5);             // 이마선(오른쪽)
    ctx.bezierCurveTo(12, -79.5, -12, -79.5, -30, -76.5);       // 이마선(가운데)
    ctx.bezierCurveTo(-54, -72, -70, -50, -71.5, -24);          // 이마선(왼쪽)
    ctx.bezierCurveTo(-72.6, -14, -73.8, -3, -75.5, 9);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';   // 머릿결
    var hr = rng(7);
    for (var k = 0; k < 26; k++) {
      var hx = -60 + k * 4.8 + hr() * 2, top = -118 + Math.abs(hx) * 0.22;
      ctx.beginPath(); ctx.moveTo(hx * 0.5 + 6, top);
      ctx.quadraticCurveTo(hx * 0.9, -99 + Math.abs(hx) * 0.2, hx * 1.05, -81 + Math.abs(hx) * 0.44); ctx.stroke();
    }

    /* 코 */
    for (sd = -1; sd <= 1; sd += 2) {
      var nb = ctx.createLinearGradient(sd * 3, 0, sd * 12, 0);
      nb.addColorStop(0, 'rgba(160,100,74,0)'); nb.addColorStop(0.55, 'rgba(160,100,74,0.20)'); nb.addColorStop(1, 'rgba(160,100,74,0)');
      ctx.fillStyle = nb;
      ctx.beginPath(); ctx.moveTo(sd * 3, -10); ctx.bezierCurveTo(sd * 6, 10, sd * 6, 28, sd * 13, 40);
      ctx.lineTo(sd * 15, 40); ctx.bezierCurveTo(sd * 11, 22, sd * 12, 4, sd * 12, -12); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(134,82,60,0.62)'; ctx.lineWidth = 0.6; ctx.lineCap = 'round';   // 콧방울
      ctx.beginPath(); ctx.moveTo(sd * 12.6, 37.5); ctx.bezierCurveTo(sd * 17.6, 39.5, sd * 17.2, 47.5, sd * 11.4, 48.6); ctx.stroke();
      ctx.fillStyle = 'rgba(96,50,38,0.78)';                 // 콧구멍
      ctx.beginPath(); ctx.ellipse(sd * 6.6, 47.6, 3.3, 1.55, sd * 0.28, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(134,82,60,0.40)'; ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(-9.2, 49.2); ctx.quadraticCurveTo(0, 52.6, 9.2, 49.2); ctx.stroke();
    var nt = ctx.createRadialGradient(0, 39, 0.5, 0, 39, 8);
    nt.addColorStop(0, 'rgba(255,244,232,0.42)'); nt.addColorStop(1, 'rgba(255,244,232,0)');
    ctx.fillStyle = nt; ctx.fillRect(-9, 30, 18, 18);

    /* 입 */
    ctx.fillStyle = '#c0736a';
    ctx.beginPath(); ctx.moveTo(-23.5, 72.4);
    ctx.bezierCurveTo(-14, 67.6, -5.5, 66.2, 0, 68.4);
    ctx.bezierCurveTo(5.5, 66.2, 14, 67.6, 23.5, 72.4);
    ctx.bezierCurveTo(12, 73.6, -12, 73.6, -23.5, 72.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#cf877b';
    ctx.beginPath(); ctx.moveTo(-23.5, 72.4);
    ctx.bezierCurveTo(-12, 73.8, 12, 73.8, 23.5, 72.4);
    ctx.bezierCurveTo(14, 81.2, -14, 81.2, -23.5, 72.4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(112,52,48,0.85)'; ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(-23.5, 72.4); ctx.bezierCurveTo(-12, 73.9, 12, 73.9, 23.5, 72.4); ctx.stroke();
    ctx.fillStyle = 'rgba(255,236,228,0.26)';
    ctx.beginPath(); ctx.ellipse(0, 76.4, 8.5, 1.7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(150,92,66,0.22)'; ctx.lineWidth = 0.8;   // 입술 아래 그늘
    ctx.beginPath(); ctx.moveTo(-10, 85.5); ctx.quadraticCurveTo(0, 88, 10, 85.5); ctx.stroke();

    /* 눈썹, 눈 */
    drawBrow(ctx, -1); drawBrow(ctx, 1);
    drawEye(ctx, -1); drawEye(ctx, 1);

    ctx.restore();
    return canvas;
  }

  /* 그림의 기준점(픽셀). side: -1 = 화면 왼쪽 눈, +1 = 화면 오른쪽 눈 */
  function eyeInfo(side) {
    function g(p) { return { x: OX + (side * PD / 2 + side * p[0]) * S, y: OY + p[1] * S }; }
    var contour = [], i, top = null, bottom = null;
    for (i = 0; i <= 8; i++) { var u = bez(UPPER, i / 8); contour.push(u); if (!top || u[1] < top[1]) top = u; }
    for (i = 1; i <= 7; i++) { var l = bez(LOWER, i / 8); contour.push(l); if (!bottom || l[1] > bottom[1]) bottom = l; }
    return {
      pupil: { x: OX + side * PD / 2 * S, y: OY + 0.1 * S },
      irisR: IRIS_R * S,
      contour: contour.map(function (p) { var q = g(p); return [q.x, q.y]; }),
      inner: g(INNER), outer: g(OUTER), top: g(top), bottom: g(bottom)
    };
  }

  /* 피부색을 잴 자리(그림에 맞춰 손으로 잡은 값, mm). 사진에서는 얼굴 인식이 같은 이름의 점을 준다 */
  function mesh() {
    function q(x, y) { return [OX + x * S, OY + y * S]; }
    function o(x, y) { return { x: OX + x * S, y: OY + y * S }; }
    var oval = [];
    for (var i = 0; i < 36; i++) {
      var t = 2 * Math.PI * i / 36, cx = Math.sin(t), cy = -Math.cos(t);
      oval.push(q(66 * cx * (cy > 0 ? 1 - 0.28 * cy * cy : 1), cy > 0 ? 14 + 76 * cy : 14 + 70 * cy));
    }
    function brow(k) { return [q(k * 15, -21), q(k * 30, -23.5), q(k * 46, -21), q(k * 46, -18.5), q(k * 30, -20), q(k * 15, -18)]; }
    return { oval: oval, lips: [q(-17, 53), q(0, 50), q(17, 53), q(0, 58)], browA: brow(-1), browB: brow(1),
             cheekA: o(-37, 27), cheekB: o(37, 27), forehead: o(0, -38) };
  }

  function geometry() {
    return {
      source: 'sample', W: W, H: H, mmPerPx: 1 / S,
      eyes: { L: eyeInfo(-1), R: eyeInfo(1) },
      faceL: { x: OX - 70.6 * S, y: OY - 4 * S }, faceR: { x: OX + 70.6 * S, y: OY - 4 * S },
      templeL: { x: OX - 71.5 * S, y: OY - 9 * S }, templeR: { x: OX + 71.5 * S, y: OY - 9 * S },
      mesh: mesh()
    };
  }

  return { draw: draw, geometry: geometry, W: W, H: H };
});
