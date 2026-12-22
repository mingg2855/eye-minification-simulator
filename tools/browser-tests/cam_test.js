// 카메라 실시간 모드 시험(가짜 카메라 영상). node cam_test.js [mjpeg] [light|dark] [phone]
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const file = process.argv[2] || '/tmp/cam/fake.mjpeg';
  const theme = process.argv[3] === 'dark' ? 'dark' : 'light';
  const phone = process.argv[4] === 'phone';
  const tag = (phone ? 'phone' : 'pc') + '_' + theme;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1280, height: 900 }, deviceScaleFactor: phone ? 2 : 1, colorScheme: theme, hasTouch: phone, isMobile: phone });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/404|XNNPACK|willReadFrequently|face_landmarker_graph|gl_context|inference_feedback_manager|GPU stall|TensorFlow Lite|Graph successfully/.test(m.text())) logs.push('[' + m.type() + '] ' + m.text()); });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(600);
  const txt = id => page.evaluate(id => document.getElementById(id).textContent, id);
  const hidden = id => page.evaluate(id => { const e = document.getElementById(id); return e.hidden || getComputedStyle(e).display === 'none'; }, id);
  const stats = () => page.evaluate(() => { const s = window.Live.stats(); return s && { fps: +s.fps.toFixed(1), ms: +s.ms.toFixed(1), size: s.width + 'x' + s.height, k: s.scale, frames: s.frames, engine: s.engine }; });
  const shot = async name => { await page.screenshot({ path: 'out/cam_' + tag + '_' + name + '.png' }); };
  const setRange = (id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);

  console.log('start: camera button hidden?', await hidden('btnCam'), '| upload primary?', await page.evaluate(() => document.getElementById('btnUpload').classList.contains('btn-primary')), '| liveChip hidden?', await hidden('liveChip'));
  await shot('0_before');

  // 1) 카메라 켜기
  const t0 = Date.now();
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden, null, { timeout: 15000 });
  console.log('live chip shown after', Date.now() - t0, 'ms | now:', await txt('photoNow'), '| busy:', JSON.stringify(await txt('busyChip')), 'hidden', await hidden('busyChip'));
  await page.waitForFunction(() => document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  console.log('face found after', Date.now() - t0, 'ms | rows: photoRow hidden', await hidden('photoRow'), 'camRow hidden', await hidden('camRow'), '| adjust hidden', await hidden('btnAdjust'), '| sample chip hidden', await hidden('sampleChip'));
  await page.waitForTimeout(1500);
  await shot('1_live');
  console.log('stats', JSON.stringify(await stats()), '| hero', await txt('heroValue'), '|', await txt('heroPillText'), '|', await txt('heroPillMm'));

  // 2) 실시간으로 도수 바꾸기
  await setRange('rxQuick', 8);
  await page.waitForTimeout(700);
  console.log('after -8: hero', await txt('heroValue'), '|', await txt('heroPillText'), '| lens seg', await page.evaluate(() => Array.from(document.querySelectorAll('#lensSeg button span')).map(s => s.textContent).join(' ')));
  await shot('2_live_m8');
  // 3) 보기 방식
  for (const mode of ['slider', 'blink', 'side']) {
    await page.click('#modeSeg button[data-mode="' + mode + '"]');
    await page.waitForTimeout(500);
    await shot('3_mode_' + mode);
  }
  await page.click('#zoomSeg button[data-zoom="' + (phone ? 'face' : 'eyes') + '"]');
  await page.waitForTimeout(1200);
  await shot('4_zoom_other');
  console.log('stats(other zoom)', JSON.stringify(await stats()));
  await page.click('#zoomSeg button[data-zoom="' + (phone ? 'eyes' : 'face') + '"]');
  await page.waitForTimeout(600);
  // 움직이는 구간 몇 장
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(1300); await shot('5_motion_' + i); }
  console.log('stats(after 10s+)', JSON.stringify(await stats()));
  // 세부 옵션: 눈 윤곽선
  await page.evaluate(() => { const e = document.getElementById('optOutline'); e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(600);
  await shot('6_outline');
  await page.evaluate(() => { const e = document.getElementById('optOutline'); e.checked = false; e.dispatchEvent(new Event('change', { bubbles: true })); });

  // 4) 이 장면 찍기 → 내 사진
  await page.click('#btnShot');
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  console.log('shot: now', await txt('photoNow'), '| live active', await page.evaluate(() => window.Live.active()), '| liveChip hidden', await hidden('liveChip'), '| rows: photoRow hidden', await hidden('photoRow'), 'camRow hidden', await hidden('camRow'), '| adjust hidden', await hidden('btnAdjust'), '| status', JSON.stringify(await txt('photoStatus')), '| hero', await txt('heroValue'));
  await shot('7_shot');

  // 5) 다시 켰다가 끄기 → 찍어 둔 사진으로 돌아온다
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.click('#btnCamOff');
  await page.waitForTimeout(500);
  console.log('off: now', await txt('photoNow'), '| live active', await page.evaluate(() => window.Live.active()), '| adjust hidden', await hidden('btnAdjust'), '| sample chip hidden', await hidden('sampleChip'), '| status', JSON.stringify(await txt('photoStatus')));
  await shot('8_off');

  // 6) 켠 채로 사진 올리기 → 카메라가 꺼지고 새 사진
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  await page.setInputFiles('#fileInput', '/home/user/work/dl/testimg/portrait.jpg');
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(400);
  console.log('upload while live: now', await txt('photoNow'), '| live active', await page.evaluate(() => window.Live.active()), '| liveChip hidden', await hidden('liveChip'), '| photoRow hidden', await hidden('photoRow'));
  await shot('9_upload');

  // 7) 켠 채로 예시 얼굴(단추는 가려져 있으니 코드로) → 꺼지고 예시
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  await page.evaluate(() => document.getElementById('btnSample').click());
  await page.waitForTimeout(400);
  console.log('sample while live: now', await txt('photoNow'), '| live active', await page.evaluate(() => window.Live.active()), '| sample chip hidden', await hidden('sampleChip'));

  // 8) 켜고 화면을 떠나면 꺼진다
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForTimeout(300);
  console.log('hidden: now', await txt('photoNow'), '| live active', await page.evaluate(() => window.Live.active()), '| status', JSON.stringify(await txt('photoStatus')));
  await page.evaluate(() => { delete document.hidden; });

  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  console.log('sideways overflow', over, '| errors:', logs.length ? logs : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
