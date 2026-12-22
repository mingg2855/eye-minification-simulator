// 카메라 실시간: 가짜 카메라 영상(장면 번호가 적혀 있음)으로 안경 자리의 떨림과 뒤처짐을 잰다(시험용).
// node cam_lag.js [mjpeg] [초]      EVERY=2 를 앞에 붙이면 얼굴을 두 장면에 한 번만 찾을 때의 값
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const file = process.argv[2] || '/tmp/cam/fake.mjpeg', secs = +(process.argv[3] || 13);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  // 시험에서만: 안쪽 값을 꺼내는 손잡이(제품 코드는 그대로)
  await page.route('**/js/app.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    const end = body.lastIndexOf('})();');
    body = body.slice(0, end) + '  window.__t = { photo: function () { return photo; }, sim: function () { return sim; }, live: function () { return live; } };\n' + body.slice(end);
    route.fulfill({ response: r, body });
  });
  await page.route('**/js/live.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    const end = body.lastIndexOf('  return {');
    body = body.slice(0, end) + '  if (typeof window !== "undefined") window.__cam = function () { return cam; };\n' + body.slice(end);
    route.fulfill({ response: r, body });
  });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  if (+process.env.EVERY) await page.evaluate(n => window.Live.force(n), +process.env.EVERY);     // 얼굴을 n장면에 한 번만 찾게 고정(느린 기기 흉내)
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  const rows = await page.evaluate(async (secs) => {
    const rows = []; let last = -1;
    const t0 = performance.now();
    await new Promise(done => {
      function poll() {
        const cam = window.__cam(), ph = window.__t.photo(), sim = window.__t.sim();
        if (cam && cam.frames !== last && ph && ph.kind === 'camera') {
          last = cam.frames;
          const W = cam.canvas.width;
          const d = cam.ctx.getImageData(W - 16 * 12, 0, 16 * 12, 16).data;
          const bit = j => d[(8 * 16 * 12 + (16 * 12 - 1 - (j * 16 + 8))) * 4] > 127 ? 1 : 0;
          let code = -1;
          if (bit(0) === 1 && bit(1) === 0) { code = 0; for (let b = 0; b < 10; b++) code |= bit(2 + b) << b; }
          const row = { t: performance.now() - t0, code, found: !ph.detecting, ms: cam.ms, fps: cam.fps };
          if (!ph.detecting) {
            const g = ph.geom, raw = cam.tracker.raw, sm = cam.tracker.smooth.x;
            const cm = a => [(a[99] + a[399] + a[789] + a[1086]) / 4, (a[100] + a[400] + a[790] + a[1087]) / 4];
            row.raw = cm(raw); row.sm = cm(sm); row.mid = [g.mid.x, g.mid.y]; row.roll = g.roll * 180 / Math.PI; row.mm = g.mmPerPx; row.pd = g.pdMm;
            row.yaw = g.yaw; row.pitch = g.pitch;
            if (sim && sim.layout && sim.layout.org) row.org = [sim.layout.org.x, sim.layout.org.y];
            row.K = cam.tracker.K;
          }
          rows.push(row);
        }
        if (performance.now() - t0 > secs * 1000) return done();
        requestAnimationFrame(poll);
      }
      poll();
    });
    return rows;
  }, secs);
  fs.writeFileSync('/tmp/cam/lag.json', JSON.stringify(rows));
  await browser.close();

  // ── 분석 ──
  const W = 1280, H = 720, FPS = 30;
  const good = rows.filter(r => r.found && r.code >= 0);
  console.log('frames', rows.length, '| with face+code', good.length, '| fps', rows[rows.length - 1].fps.toFixed(1), 'ms/frame', rows[rows.length - 1].ms.toFixed(1));
  const seg = (a, b) => good.filter(r => r.code >= a * FPS && r.code < b * FPS);
  const stat = arr => { const m = arr.reduce((s, v) => s + v, 0) / arr.length; return { m, sd: Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length) }; };
  const st = seg(1.2, 2.9);
  const f2 = v => v.toFixed(3);
  console.log('static (' + st.length + ' frames): mid sd x', f2(stat(st.map(r => r.mid[0])).sd), 'y', f2(stat(st.map(r => r.mid[1])).sd), 'px | raw sd x', f2(stat(st.map(r => r.raw[0])).sd), 'y', f2(stat(st.map(r => r.raw[1])).sd),
    '| roll sd', f2(stat(st.map(r => r.roll)).sd), '° | scale sd', (stat(st.map(r => r.mm)).sd / stat(st.map(r => r.mm)).m * 100).toFixed(3), '% | yaw', stat(st.map(r => r.yaw)).m.toFixed(2), '±' + f2(stat(st.map(r => r.yaw)).sd), 'pitch', stat(st.map(r => r.pitch)).m.toFixed(2), '±' + f2(stat(st.map(r => r.pitch)).sd),
    '| glasses origin sd x', f2(stat(st.map(r => r.org[0])).sd), 'y', f2(stat(st.map(r => r.org[1])).sd), '| PD', stat(st.map(r => r.pd)).m.toFixed(2), 'mm, mm/px', stat(st.map(r => r.mm)).m.toFixed(4));
  function truth(code, p0) {       // p0: 정지 구간에서의 (거울 좌표) 위치
    const t = code / FPS; let dx = 0, dy = 0, rot = 0, sc = 1;
    if (t >= 3 && t < 7) { const u = t - 3; dx = 70 * Math.sin(2 * Math.PI * u / 4); rot = 6 * Math.sin(2 * Math.PI * u / 4); dy = 12 * Math.sin(2 * Math.PI * u / 2); }
    else if (t >= 7 && t < 10) { const u = t - 7; sc = 1 + 0.12 * Math.sin(2 * Math.PI * u / 3); dx = 45 * Math.sin(2 * Math.PI * u / 1.5); dy = 20 * Math.sin(2 * Math.PI * u / 1.0); }
    const a = rot * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const q = [W - p0[0] - W / 2, p0[1] - H * 0.45];
    const x = W / 2 + dx + sc * (ca * q[0] - sa * q[1]), y = H * 0.45 + dy + sc * (sa * q[0] + ca * q[1]);
    return [W - x, y, sc];
  }
  for (const key of ['raw', 'sm', 'mid']) {
    const p0 = [stat(st.map(r => r[key][0])).m, stat(st.map(r => r[key][1])).m];
    for (const [a, b, name] of [[3, 7, 'sway+tilt (max 110 px/s)'], [7, 10, 'fast+zoom (max 190 px/s)']]) {
      const s = seg(a, b);
      const errs = s.map(r => { const tr = truth(r.code, p0); return [r[key][0] - tr[0], r[key][1] - tr[1]]; });
      const mag = errs.map(e => Math.hypot(e[0], e[1]));
      // 뒤처진 시간: 한 장면 앞뒤의 참값 위치와 비교
      let best = null;
      for (let lag = -1; lag <= 4; lag += 0.25) {
        const m = s.map(r => { const tr = truth(r.code - lag, p0); return Math.hypot(r[key][0] - tr[0], r[key][1] - tr[1]); });
        const rms = Math.sqrt(m.reduce((q, v) => q + v * v, 0) / m.length);
        if (!best || rms < best.rms) best = { lag, rms };
      }
      const mm = stat(s.map(r => r.mm)).m;
      console.log(key.padEnd(4), name.padEnd(26), 'error rms', (Math.sqrt(mag.reduce((q, v) => q + v * v, 0) / mag.length)).toFixed(2), 'px (' + (Math.sqrt(mag.reduce((q, v) => q + v * v, 0) / mag.length) * mm).toFixed(2) + ' mm) max', Math.max(...mag).toFixed(2), 'px | best-fit delay', best.lag, 'frames (rms', best.rms.toFixed(2) + ')');
    }
  }
  const mv = seg(3, 10);
  console.log('moving: PD', stat(mv.map(r => r.pd)).m.toFixed(2), '±' + stat(mv.map(r => r.pd)).sd.toFixed(2), 'mm | K', stat(mv.map(r => r.K)).m.toFixed(4), '±' + stat(mv.map(r => r.K)).sd.toFixed(4), '| yaw ±' + stat(mv.map(r => r.yaw)).sd.toFixed(2), 'pitch ±' + stat(mv.map(r => r.pitch)).sd.toFixed(2));
  // 크기: 다가왔다 멀어질 때 축척이 참값(±12%)을 따라가는지
  const z = seg(7, 10), mm0 = stat(st.map(r => r.mm)).m;
  const ze = z.map(r => { const sc = truth(r.code, [0, 0])[2]; return (mm0 / r.mm) / sc - 1; });
  console.log('zoom segment: scale error mean', (stat(ze).m * 100).toFixed(2), '% sd', (stat(ze).sd * 100).toFixed(2), '% max', (Math.max(...ze.map(Math.abs)) * 100).toFixed(2), '%');
  const nf = rows.filter(r => r.code >= 10 * FPS + 3 && r.code < 11 * FPS - 3);
  console.log('no-face segment frames', nf.length, '| still "found"', nf.filter(r => r.found).length);
})().catch(e => { console.error(e); process.exit(1); });
