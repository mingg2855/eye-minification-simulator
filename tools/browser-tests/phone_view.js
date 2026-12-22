// 휴대폰 화면에서 카메라 모드가 어떻게 보이는지 찍어 본다. 카메라는 세로 영상(기본 720x1280)을 캔버스로 만들어 넣는다.
// node phone_view.js <폭> <높이> <dpr> <tag> [영상 폭] [영상 높이] [얼굴 크기 배율] [url]
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const a = process.argv;
  const vw = +(a[2] || 390), vh = +(a[3] || 844), dpr = +(a[4] || 2), tag = a[5] || 'v', sw = +(a[6] || 720), sh = +(a[7] || 1280), zoomK = +(a[8] || 1);
  const url = a[9] || 'http://127.0.0.1:8765/index.html';
  const img = 'data:image/png;base64,' + fs.readFileSync('' + (process.env.IMG || '/home/user/work/dl/testimg/business-person.png') + '').toString('base64');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr, hasTouch: true, isMobile: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.addInitScript(([src, sw, sh, zoomK]) => {
    // 가짜 앞 카메라: 사진 한 장을 세로 화면에 채워 그리고 천천히 움직인다
    const im = new Image(); im.src = src;
    const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh;
    const x = cv.getContext('2d');
    let t0 = performance.now();
    function draw() {
      const t = (performance.now() - t0) / 1000;
      x.fillStyle = '#d8d8d8'; x.fillRect(0, 0, sw, sh);
      if (im.complete && im.naturalWidth) {
        const k = Math.max(sw / im.naturalWidth, sh / im.naturalHeight) * 0.62 * zoomK * (1 + 0.04 * Math.sin(t * 0.7));
        const w = im.naturalWidth * k, h = im.naturalHeight * k;
        x.drawImage(im, (sw - w) / 2 + 14 * Math.sin(t * 1.1), (sh - h) / 2 + sh * 0.02 + 10 * Math.sin(t * 0.8), w, h);
      }
      requestAnimationFrame(draw);
    }
    draw();
    window.__fakeCam = cv;
    const md = navigator.mediaDevices || (navigator.mediaDevices = {});
    md.getUserMedia = async function () { return cv.captureStream(30); };
  }, [img, sw, sh, zoomK]);
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(600);
  const shot = async name => { await page.screenshot({ path: 'out/pv_' + tag + '_' + name + '.png' }); };
  const info = () => page.evaluate(() => { const s = window.Live.stats(), v = document.getElementById('viewer'), c = document.getElementById('viewerCard'), r = c.getBoundingClientRect();
    return { stream: s && (s.width + 'x' + s.height), fps: s && +s.fps.toFixed(1), mode: v.getAttribute('data-mode'), zoom: v.getAttribute('data-zoom'), ar: v.style.getPropertyValue('--ar'), card: Math.round(r.width) + 'x' + Math.round(r.height), sticky: c.getAttribute('data-sticky'), innerH: window.innerHeight }; });
  await page.tap('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await shot('1_default'); console.log(tag, 'default', JSON.stringify(await info()));
  const steps = (process.env.STEPS || 'face,blink,slider').split(',');
  for (const s of steps) {
    if (s === 'face' || s === 'eyes') await page.tap('#zoomSeg button[data-zoom="' + s + '"]');
    else if (s === 'side' || s === 'blink' || s === 'slider') await page.tap('#modeSeg button[data-mode="' + s + '"]');
    else if (s === 'scroll') await page.evaluate(() => window.scrollTo(0, 520));
    else if (s === 'top') await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1600);
    await shot('2_' + s); console.log(tag, s, JSON.stringify(await info()));
  }
  console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), '| errors', logs.length ? JSON.stringify(logs) : 'none');
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
