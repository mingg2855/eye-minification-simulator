// 도수 칸 직접 입력 점검
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2 })).newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(500);
  const get = () => page.evaluate(() => ({ out: document.getElementById('rxQuickOut').textContent, hero: document.getElementById('heroValue').textContent, note: document.getElementById('heroNote').textContent,
    cyl: document.getElementById('cylQuick').value, ax: document.getElementById('axisQuick').value, axDis: document.getElementById('axisQuick').disabled, rs: document.getElementById('rxRS').value, ls: document.getElementById('rxLS').value }));
  const type = async (id, v) => { await page.fill('#' + id, v); await page.press('#' + id, 'Enter'); await page.waitForTimeout(250); };
  let fail = 0; const ok = (n, c, x) => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + n + '  ' + JSON.stringify(x)); };
  let a = await get(); ok('처음', a.cyl === '0.00' && a.axDis && a.rs === '-4.00', a);
  await type('cylQuick', '0.3'); a = await get(); ok('난시 0.3 → −0.30', a.cyl === '-0.30' && !a.axDis && /0\.30/.test(a.out), a);
  await type('axisQuick', '37'); a = await get(); ok('축 37', a.ax === '37' && /×37/.test(a.out), a);
  await type('axisQuick', '0'); a = await get(); ok('축 0 → 180', a.ax === '180', a);
  await type('cylQuick', ''); a = await get(); ok('빈 칸은 앞의 값', a.cyl === '-0.30', a);
  await type('cylQuick', '9'); a = await get(); ok('난시 한도 −4', a.cyl === '-4.00', a);
  await type('cylQuick', '0'); a = await get(); ok('난시 0', a.cyl === '0.00' && a.axDis, a);
  await page.click('#rxMore summary'); await page.waitForTimeout(200);
  await type('rxRS', '5.3'); a = await get(); ok('근시 5.3 → −5.30, 왼쪽도 같이', a.rs === '-5.30' && a.ls === '-5.30' && /5\.30/.test(a.out), a);
  await type('rxRS', '-2.75'); a = await get(); ok('음수 그대로', a.rs === '-2.75', a);
  await type('rxRS', '30'); a = await get(); ok('근시 한도 −12', a.rs === '-12.00', a);
  await page.waitForTimeout(700); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(900);
  a = await get(); ok('다시 열어도 값 유지', a.rs === '-12.00', a);
  await page.screenshot({ path: 'out/rx_input.png' });
  console.log(fail ? fail + ' FAILED' : 'all ok', '| errors', JSON.stringify(errs));
  await browser.close();
})();
