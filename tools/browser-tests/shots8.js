// 매장 안경테 8종을 시험 얼굴에 씌운 모습을 한 장씩 찍는다. node shots8.js <이름표> [사진]   → out/s8_<이름표>_<id>.png
const { chromium } = require('playwright-core');
(async () => {
  const tag = process.argv[2] || 'now', img = process.argv[3] || require('path').join(__dirname, '../dl/testimg/business-person.png');
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 430, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const logs = []; page.on('pageerror', e => logs.push(e.message));
  await page.goto(process.env.URL || 'http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('boot').classList.contains('out'), null, { timeout: 60000 });
  await page.setInputFiles('#fileInput', img);
  await page.waitForFunction(() => document.getElementById('hudRail').querySelector('em'), null, { timeout: 60000 });
  await page.waitForTimeout(500);
  for (const id of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']) {
    await page.click('#hudRail [data-id=' + id + ']'); await page.waitForTimeout(450);
    await page.screenshot({ path: 'out/s8_' + tag + '_' + id + '.png', clip: { x: 0, y: 40, width: 430, height: 400 } });
  }
  console.log(logs.join('\n') || 'no errors'); await browser.close();
})();
