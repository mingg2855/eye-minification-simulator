// 새 화면(사진이 화면을 가득 채우는 화면) 시험. node newui.js <name> [width height] — IMG=<사진> 이면 사진을 올려 추천·피부 보정까지 본다
const { chromium } = require('playwright-core');
(async () => {
  const [name, w, h] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: +(w || 390), height: +(h || 800) }, deviceScaleFactor: +(process.env.DPR || 1), isMobile: !!process.env.MOBILE, hasTouch: !!process.env.MOBILE, colorScheme: process.env.DARK ? 'dark' : 'light' });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() !== 'log' && !/404|willReadFrequently/.test(m.text())) logs.push('[' + m.type() + '] ' + m.text().slice(0, 400)); });
  await page.goto((process.env.URL || 'http://127.0.0.1:8765/index.html') + (process.env.Q || '?ui=new'), { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(700);
  const shot = async tag => { await page.screenshot({ path: 'out/nu_' + name + '_' + tag + '.png' }); };
  const over = () => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, hero: document.getElementById('heroValue').textContent, rx: document.getElementById('hudRx').textContent, label: document.getElementById('hudLabel').textContent }));
  await shot('1sample'); console.log('sample', JSON.stringify(await over()));
  await page.click('#hudMinus'); await page.click('#hudMinus'); await page.click('#hudTabBase'); await page.click('#hudRail [data-id=round]'); await page.waitForTimeout(500);
  console.log('after steps', JSON.stringify(await over()));
  await page.click('#hudAstig'); await page.click('#hudCylMinus'); await page.waitForTimeout(300); await shot('2astig'); await page.click('#hudAstig');
  await page.click('#hudTabReco'); await page.waitForTimeout(500);
  console.log('tone(sample):', await page.evaluate(() => document.getElementById('toneLine').textContent + ' | n=' + document.getElementById('recoRail').children.length));
  await page.click('#recoRail button:first-child'); await page.waitForTimeout(600); await shot('3reco');
  console.log('reco label:', await page.evaluate(() => document.getElementById('recoLabel').textContent + ' | frame ' + document.getElementById('frameNow').textContent));
  if (process.env.IMG) {
    await page.setInputFiles('#fileInput', process.env.IMG);
    await page.waitForFunction(() => { const s = document.getElementById('photoNow'); return s && /내 사진/.test(s.textContent); }, null, { timeout: 150000 });
    await page.waitForTimeout(1200);
    console.log('tone(photo):', await page.evaluate(() => document.getElementById('toneLine').textContent + ' | ' + Array.from(document.querySelectorAll('#toneLine .dot')).map(d => d.style.background).join(' ') + ' | n=' + document.getElementById('recoRail').children.length + ' | status ' + document.getElementById('hudStatus').textContent));
    await page.click('#recoRail button:first-child'); await page.waitForTimeout(600); await shot('4photo');
    console.log('reco label:', await page.evaluate(() => document.getElementById('recoLabel').textContent));
    if (await page.locator('#hudBefore').isVisible()) { await page.click('#hudBefore'); await page.waitForTimeout(300); await shot('6before'); await page.click('#hudBefore'); }
  }
  await page.click('#hudMore'); await page.waitForTimeout(500); await shot('7sheet');
  console.log('sheet', JSON.stringify(await page.evaluate(() => { const w = document.getElementById('sheet').getBoundingClientRect(), s = document.getElementById('screen').getBoundingClientRect(); return { sheet: [w.left, w.top, w.width, w.height].map(Math.round), screen: [s.width, s.height].map(Math.round) }; })));
  await page.click('#sheetClose'); await page.waitForTimeout(300);
  console.log(logs.join('\n') || 'no console errors');
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
