// 느린 기기 흉내(CPU 느리게)로 카메라 속도와 속도 맞추기 단계를 본다.
// node phone_speed.js <CPU 느리게 배율> [고정: 0=자동, n=n장면에 한 번] [초] [mjpeg]
const { chromium } = require('playwright-core');
(async () => {
  const rate = +(process.argv[2] || 4), force = +(process.argv[3] || 0), secs = +(process.argv[4] || 14), file = process.argv[5] || '/tmp/cam/phone720.mjpeg';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(500);
  const client = await ctx.newCDPSession(page);
  if (force) await page.evaluate(n => window.Live.force(n), force);
  await page.click('#btnCam');
  await page.waitForFunction(() => window.Live.stats() && window.Live.stats().engine === 'ready', null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  if (rate > 1) await client.send('Emulation.setCPUThrottlingRate', { rate });
  const rows = [];
  for (let s = 0; s < secs; s += 2) {
    await page.waitForTimeout(2000);
    const st = await page.evaluate(() => { const s = window.Live.stats(); return s && [s.fps.toFixed(1), s.ms.toFixed(0), s.every, s.scale, s.msDet.toFixed(0), s.msRest.toFixed(0), s.width + 'x' + s.height].join(' '); });
    rows.push(st);
  }
  const hero = await page.evaluate(() => document.getElementById('heroValue').textContent);
  console.log('rate ' + rate + (force ? ' force ' + force : ' auto') + ' | fps ms every k det rest size');
  rows.forEach((r, i) => console.log('  ' + (i * 2 + 2) + 's  ' + r));
  console.log('  hero ' + hero + ' | errors ' + (errs.length ? errs.join(' / ') : 'none'));
  await page.screenshot({ path: 'out/speed_r' + rate + '_f' + force + '.png' });
  await browser.close();
})();
