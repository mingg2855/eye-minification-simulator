// 지금 화면에서 추천 칸과 피부 보정 확인. node classic_reco.js <name> [w h] (env IMG, DARK)
const { chromium } = require('playwright-core');
(async () => {
  const name = process.argv[2] || 'cr', w = +process.argv[3] || 1366, h = +process.argv[4] || 900, phone = w < 700;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, colorScheme: process.env.DARK ? 'dark' : 'light' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(600);
  if (process.env.IMG) { await page.setInputFiles('#fileInput', process.env.IMG); await page.waitForFunction(() => !/찾는 중|불러오는/.test(document.getElementById('photoStatus').textContent), null, { timeout: 120000 }); await page.waitForTimeout(1500); }
  console.log('hud visible', await page.evaluate(() => { const e = document.getElementById('hud'); return !!e && e.getClientRects().length > 0; }), '| ui', await page.evaluate(() => document.documentElement.getAttribute('data-ui')));
  await page.locator('#recoCard').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `out/${name}_0card.png` });
  await page.click('#btnTone'); await page.waitForTimeout(1200);
  console.log('tone', await page.evaluate(() => document.getElementById('toneLine').innerText.replace(/\n/g, ' ')), '| n', await page.evaluate(() => document.querySelectorAll('#recoRail .rail-btn').length), '| now', await page.evaluate(() => document.getElementById('recoNow').textContent));
  await page.locator('#recoRail .rail-btn').nth(1).click(); await page.waitForTimeout(600);
  console.log('picked', await page.evaluate(() => document.getElementById('recoLabel').innerText.replace(/\n/g, ' ')), '| frame now', await page.evaluate(() => document.getElementById('frameNow') ? document.getElementById('frameNow').textContent : ''));
  await page.locator('#recoCard').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `out/${name}_1reco.png` });
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await page.screenshot({ path: `out/${name}_2top.png` });
  await page.click('#skinBtn'); await page.waitForTimeout(900);
  console.log('skin btn', await page.getAttribute('#skinBtn', 'aria-pressed'), '| rail', await page.evaluate(() => Array.from(document.querySelectorAll('#recoRail .rail-btn')).findIndex(b => b.getAttribute('aria-pressed') === 'true') + ' scroll ' + document.getElementById('recoRail').scrollLeft));
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await page.screenshot({ path: `out/${name}_3skin.png` });
  await page.screenshot({ path: `out/${name}_4full.png`, fullPage: true });
  console.log('overflow', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), '| errors', errs.filter(e => !/TensorFlow|XNNPACK|GL version|gl_context|Graph successfully/.test(e)));
  await page.reload(); await page.waitForTimeout(1200);
  console.log('after reload: frame', await page.evaluate(() => document.getElementById('frameNow') ? document.getElementById('frameNow').textContent : ''), '| skin', await page.evaluate(() => document.getElementById('optSkin').checked));
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
