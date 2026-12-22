// 시험용: 카메라 모드에서 렌즈와 눈 사이 거리 어림값이 시간에 따라 어떻게 나오는지 본다
const { chromium } = require('playwright-core');
(async () => {
  const file = process.argv[2] || '/tmp/cam/fake.mjpeg';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['camera'] });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.route('**/js/app.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    const end = body.lastIndexOf('})();');
    body = body.slice(0, end) + '  window.__t = { geom: function () { return photo && photo.geom; }, live: function () { return live; }, vd: vdNow };\n' + body.slice(end);
    route.fulfill({ response: r, body });
  });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(400);
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden, null, { timeout: 15000 });
  const rows = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 24000) {
    const r = await page.evaluate(() => { const g = window.__t.geom(), l = window.__t.live(); return g ? { raw: g.vdEst, ahead: g.bridgeAhead, held: l && l.vd, now: window.__t.vd(), yaw: g.yaw, pitch: g.pitch, pd: g.pdMm, out: document.getElementById('vdOut').textContent, hero: document.getElementById('heroValue').textContent } : null; });
    rows.push([(Date.now() - t0) / 1000, r]);
    await page.waitForTimeout(250);
  }
  let prev = '';
  for (const [t, r] of rows) {
    if (!r) { console.log(t.toFixed(1), 'no geom'); continue; }
    const line = `held ${r.held} now ${r.now} out "${r.out}" hero ${r.hero}`;
    if (line !== prev || Math.round(t * 4) % 16 === 0) console.log(t.toFixed(1).padStart(5), 'ahead', (r.ahead || 0).toFixed(2), 'raw', (r.raw || 0).toFixed(2), '| yaw', (r.yaw || 0).toFixed(1), 'pitch', (r.pitch || 0).toFixed(1), 'pd', (r.pd || 0).toFixed(1), '|', line);
    prev = line;
  }
  const ah = rows.filter(x => x[1] && x[1].ahead).map(x => x[1].ahead);
  console.log('ahead min/max', Math.min(...ah).toFixed(2), Math.max(...ah).toFixed(2), '| samples', ah.length);
  await page.click('#btnShot');
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  console.log('shot:', await page.evaluate(() => { const g = window.__t.geom(); return { ahead: g.bridgeAhead, vdEst: g.vdEst, now: window.__t.vd(), out: document.getElementById('vdOut').textContent, hero: document.getElementById('heroValue').textContent, pd: g.pdMm }; }));
  console.log('errors:', logs.length ? logs : 'none');
  await browser.close();
})();
