// 지금 화면의 카메라에서 추천과 피부 보정 확인. node classic_cam.js [phone|pc]
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', tag = phone ? 'phone' : 'pc';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=/tmp/cam/fake.mjpeg'] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1366, height: 900 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' }); await page.waitForTimeout(500);
  await page.click('#btnCam');
  await page.waitForFunction(() => { const s = window.Live.stats(); return s && s.engine === 'ready' && s.frames > 30; }, null, { timeout: 120000 });
  const st = () => page.evaluate(() => { const s = window.Live.stats(); return { fps: +s.fps.toFixed(1), rest: +s.msRest.toFixed(1), size: s.width + 'x' + s.height, every: s.every }; });
  await page.waitForTimeout(4000); const a = await st();
  await page.click('#btnTone');
  await page.waitForFunction(() => document.querySelectorAll('#recoRail .rail-btn').length > 0, null, { timeout: 20000 });
  console.log('tone(camera)', await page.evaluate(() => document.getElementById('toneLine').innerText.replace(/\n/g, ' ')));
  await page.locator('#recoRail .rail-btn').nth(0).click(); await page.waitForTimeout(500);
  console.log('picked', await page.evaluate(() => document.getElementById('recoLabel').innerText.replace(/\n/g, ' ').slice(0, 90)));
  await page.click('#skinBtn'); await page.waitForTimeout(5000); const b = await st();
  console.log('skin off', JSON.stringify(a), '→ on', JSON.stringify(b));
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await page.screenshot({ path: `out/cc_${tag}.png` });
  await page.click('#btnCamOff').catch(async () => { await page.click('#btnCam'); }); await page.waitForTimeout(800);
  console.log('after off: reco n', await page.evaluate(() => document.querySelectorAll('#recoRail .rail-btn').length), '| errors', errs.filter(e => !/TensorFlow|XNNPACK|GL version|gl_context|Graph successfully/.test(e)));
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
