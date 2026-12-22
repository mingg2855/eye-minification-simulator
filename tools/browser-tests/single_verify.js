const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(/^https?:/, r => r.abort());
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///home/user/work/dist/single_offline.html');
  const img = '/home/user/work/dl/testimg/business-person.png';
  await p.setInputFiles('#fileInput', img);
  await p.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 90000 });
  await p.evaluate(() => document.getElementById('verify').open = true);
  await p.setInputFiles('#realInput', img);
  await p.waitForFunction(() => !document.getElementById('realResult').hidden || /못/.test(document.getElementById('realStatus').textContent), null, { timeout: 90000 });
  console.log(await p.evaluate(() => ['realMeasured','realPredicted','realDiff','realStatus'].map(i => document.getElementById(i).textContent).join(' | ')), 'errors', errs);
  await b.close();
})();
