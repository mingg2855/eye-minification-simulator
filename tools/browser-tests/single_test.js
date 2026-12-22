// 한 파일짜리 버전을 file:// 로 열어 시험. node single_test.js <html> <offline|cdn> <image> [name]
//   offline: 모든 http(s) 요청을 막고(인터넷 없음) 파일 안의 엔진으로 얼굴을 찾는지 본다.
//   cdn: jsdelivr·모델 주소를 npm 패키지의 같은 파일로 대신 응답해(이 환경에선 jsdelivr 접속이 막혀 있다) 경로만 확인한다.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
(async () => {
  const [html, mode, img, name] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const logs = [], blocked = [], served = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/XNNPACK|net::ERR_FAILED|ERR_BLOCKED|Failed to load resource/.test(m.text())) logs.push('[error] ' + m.text().slice(0, 300)); });
  const PKG = path.join(__dirname, 'node_modules', '@mediapipe', 'tasks-vision');
  const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm' };
  await ctx.route(/^https?:\/\//, route => {
    const u = route.request().url();
    if (mode === 'cdn') {
      const m = u.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision@0\.10\.21\/(.+)$/);
      if (m && fs.existsSync(path.join(PKG, m[1]))) {
        served.push(m[1]);
        return route.fulfill({ status: 200, body: fs.readFileSync(path.join(PKG, m[1])), headers: { 'content-type': types[path.extname(m[1])] || 'application/octet-stream', 'access-control-allow-origin': '*' } });
      }
      if (/storage\.googleapis\.com\/mediapipe-models\/face_landmarker\//.test(u)) {
        served.push('model');
        return route.fulfill({ status: 200, body: fs.readFileSync(path.join(__dirname, '..', 'dl', 'model', 'face_landmarker.task')), headers: { 'content-type': 'application/octet-stream', 'access-control-allow-origin': '*' } });
      }
    }
    blocked.push(u.slice(0, 90));
    return route.abort();
  });
  const t00 = Date.now();
  await page.goto('file://' + path.resolve(html), { waitUntil: 'load' });
  console.log('page load ms', Date.now() - t00);
  await page.waitForTimeout(500);
  console.log('sample hero:', await page.evaluate(() => document.getElementById('heroValue').textContent), '| status:', await page.evaluate(() => document.getElementById('photoStatus').textContent));
  const t0 = Date.now();
  await page.setInputFiles('#fileInput', img);
  await page.waitForFunction(() => { const s = document.getElementById('photoStatus'); return s && !/찾는 중|여는 중/.test(s.textContent); }, null, { timeout: 150000 });
  const ms = Date.now() - t0;
  await page.waitForTimeout(500);
  console.log(JSON.stringify(await page.evaluate(() => ({ status: document.getElementById('photoStatus').textContent, from: window.FaceDetect.loadedFrom(), hero: document.getElementById('heroValue').textContent, pd: document.getElementById('pdAuto').textContent })), null, 1), 'detect ms', ms);
  await page.screenshot({ path: 'out/single_' + (name || mode) + '.png' });
  // 두 번째 사진(엔진 재사용)
  const t1 = Date.now();
  await page.setInputFiles('#fileInput', img);
  await page.waitForTimeout(150);
  await page.waitForFunction(() => { const s = document.getElementById('photoStatus'); return s && !/찾는 중|여는 중/.test(s.textContent); }, null, { timeout: 60000 });
  console.log('second detect ms', Date.now() - t1);
  // 저장
  const vis = await page.evaluate(() => !document.getElementById('saveRow').hidden);
  if (vis) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnSave')]);
    await dl.saveAs('out/single_saved_' + (name || mode) + '.png');
    console.log('saved as', dl.suggestedFilename(), fs.statSync('out/single_saved_' + (name || mode) + '.png').size, 'bytes');
  } else console.log('save row hidden');
  console.log('served:', served.join(', ') || '-');
  console.log('blocked:', Array.from(new Set(blocked)).join(' | ') || '-');
  console.log(logs.join('\n') || 'no errors');
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
