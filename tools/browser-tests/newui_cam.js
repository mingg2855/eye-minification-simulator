// 새 화면에서 카메라(가짜 영상) 시험. node newui_cam.js [phone|pc] [mjpeg]
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', file = process.argv[3] || '/tmp/cam/fake.mjpeg', tag = phone ? 'phone' : 'pc';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1366, height: 768 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/404|XNNPACK|willReadFrequently|face_landmarker_graph|gl_context|inference_feedback_manager|GPU stall|TensorFlow Lite|Graph successfully/.test(m.text())) logs.push('[' + m.type() + '] ' + m.text()); });
  await page.goto('http://127.0.0.1:8765/index.html?ui=new', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(600);
  const stats = () => page.evaluate(() => { const s = window.Live.stats(); return s && { fps: +s.fps.toFixed(1), ms: +s.ms.toFixed(1), size: s.width + 'x' + s.height, every: s.every }; });
  const shot = async name => { await page.screenshot({ path: 'out/nuc_' + tag + '_' + name + '.png' }); };
  await page.click('#hudCam');
  await page.waitForFunction(() => { const s = window.Live.stats(); return s && s.engine === 'ready' && s.frames > 30; }, null, { timeout: 120000 });
  await page.waitForTimeout(2500);
  console.log('camera on:', JSON.stringify(await stats()), '| cam pill:', await page.evaluate(() => document.getElementById('hudCam').textContent), '| hero', await page.evaluate(() => document.getElementById('heroValue').textContent));
  await shot('1live');
  await page.click('#hudTabReco');
  await page.waitForFunction(() => document.getElementById('recoRail').children.length > 0, null, { timeout: 20000 });
  console.log('tone(camera):', await page.evaluate(() => document.getElementById('toneLine').textContent + ' | ' + Array.from(document.querySelectorAll('#toneLine .dot')).map(d => d.style.background).join(' ')));
  await page.click('#recoRail button:nth-child(2)'); await page.waitForTimeout(1200);
  console.log('picked:', await page.evaluate(() => document.getElementById('recoLabel').textContent)); await shot('2reco');
  await page.waitForTimeout(1500); const a = await stats();
  if (phone) { await page.click('#hudBefore'); await page.waitForTimeout(500); await shot('4before'); await page.click('#hudBefore'); }
  await page.click('#hudMore'); await page.waitForTimeout(900); await shot('5sheet'); await page.click('#sheetClose');
  await page.click('#hudCam'); await page.waitForTimeout(800);
  console.log('camera off: pill', await page.evaluate(() => document.getElementById('hudCam').textContent), '| photo', await page.evaluate(() => document.getElementById('photoNow').textContent));
  console.log(logs.join('\n') || 'no console errors');
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
