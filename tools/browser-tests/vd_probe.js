// 시험용: 사진마다 얼굴 점을 꺼내 코허리가 눈보다 얼마나 앞에 있는지 잰다(렌즈~눈 거리 추정식 점검)
// node vd_probe.js 사진1 사진2 ...
const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const files = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.route('**/js/face-detect.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    body = body.replace('function fromLandmarks(lm, W, H) {', 'function fromLandmarks(lm, W, H) { try { window.__lm = { W: W, H: H, lm: lm.map(function (p) { return [p.x, p.y, p.z]; }) }; } catch (e) {}');
    route.fulfill({ response: r, body });
  });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  const out = [];
  for (const f of files) {
    await page.evaluate(() => { window.__lm = null; });
    await page.setInputFiles('#fileInput', f);
    try { await page.waitForFunction(() => window.__lm, null, { timeout: 20000 }); } catch (e) {}
    try { await page.waitForFunction(() => document.getElementById('busyChip').hidden, null, { timeout: 30000 }); } catch (e) {}
    await page.waitForTimeout(700);
    const got = await page.evaluate(() => ({ lm: window.__lm, now: document.getElementById('photoNow').textContent, vd: (document.getElementById('vdOut') || {}).textContent, hero: document.getElementById('heroValue').textContent, st: (document.getElementById('status') || {}).textContent }));
    out.push({ file: path.basename(f), now: got.now, vdOut: got.vd + ' ' + got.hero, data: got.lm, status: got.st });
  }
  await browser.close();
  if (process.env.LM_OUT) { const fs = require('fs'); fs.mkdirSync(process.env.LM_OUT, { recursive: true }); for (const o of out) if (o.data) fs.writeFileSync(path.join(process.env.LM_OUT, o.file.replace(/\.[a-z]+$/i, '') + '.json'), JSON.stringify(o.data)); }
  const SET = [168, 6, 122, 351];
  for (const o of out) {
    if (!o.data) { console.log(o.file.padEnd(28), 'no landmarks', o.now); continue; }
    const { W, H, lm } = o.data;
    const P = i => [lm[i][0] * W, lm[i][1] * H, lm[i][2] * W];
    const ir = (c, ring) => ring.reduce((s, k) => s + Math.hypot(P(k)[0] - P(c)[0], P(k)[1] - P(c)[1]), 0) / 4;
    const rA = ir(468, [469, 470, 471, 472]), rB = ir(473, [474, 475, 476, 477]), mm = 11.7 / (rA + rB);
    const lidZ = (P(159)[2] + P(145)[2] + P(386)[2] + P(374)[2]) / 4;
    const lidZa = (P(159)[2] + P(145)[2]) / 2, lidZb = (P(386)[2] + P(374)[2]) / 2;
    const ahead = k => (lidZ - P(k)[2]) * mm;
    const m = SET.reduce((s, k) => s + ahead(k), 0) / SET.length;
    const pd = Math.hypot(P(473)[0] - P(468)[0], P(473)[1] - P(468)[1]) * mm;
    console.log(o.file.padEnd(28), 'irisR', ((rA + rB) / 2).toFixed(1).padStart(5), 'PD', pd.toFixed(1), '| 168', ahead(168).toFixed(1), ' 6', ahead(6).toFixed(1), ' 122', ahead(122).toFixed(1), ' 351', ahead(351).toFixed(1),
      '| mean', m.toFixed(2), '| eye z diff(mm)', ((lidZa - lidZb) * mm).toFixed(1), '| vd(slope1)', (12 + m - 17.1).toFixed(2), '|', o.now, '| 화면:', o.vdOut || '', '|', o.status || '');
  }
})();
