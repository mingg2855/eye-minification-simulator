// 실제 안경과 비교하기 시험.
// 1번 칸에 맨눈 사진을 올리고, 앱이 만든 '쓴 후' 그림(정답 축소율을 아는 합성 사진)을 안경 쓴 사진으로 올려
// 잰 값이 예측과 맞는지 본다. 크기를 바꾸고 기울인 사진, 맨눈 사진 그대로(0%여야 함)도 넣어 본다.
// node verify_test.js [맨눈 사진] [light|dark]
const { chromium } = require('playwright-core');
const fs = require('fs');
(async () => {
  const img = process.argv[2] || '/home/user/work/dl/testimg/business-person.png';   // 눈동자가 충분히 크게(반지름 11 px쯤) 찍힌 사진. portrait.jpg는 8 px라 "더 가까이 찍어 주세요"가 나온다
  const theme = process.argv[3] === 'dark' ? 'dark' : 'light';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true, colorScheme: theme });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/404|XNNPACK/.test(m.text())) logs.push(m.text()); });
  // 시험에서만: app.js 끝에 내부 그림을 꺼내는 손잡이를 붙인다(제품 코드는 그대로)
  await page.route('**/js/app.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    const end = body.lastIndexOf('})();');
    body = body.slice(0, end) + '  window.__t = { after: function () { return afterCanvas; }, before: function () { return beforeCanvas; }, sim: function () { return sim; } };\n' + body.slice(end);
    route.fulfill({ response: r, body });
  });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  const txt = id => page.evaluate(id => document.getElementById(id).textContent, id);
  const hidden = id => page.evaluate(id => document.getElementById(id).hidden, id);
  const setRange = (id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);

  // 0) 맨눈 사진 없이(예시 얼굴) 올리면 안내만 나와야 한다
  await page.evaluate(() => { document.getElementById('verify').open = true; });
  await page.setInputFiles('#realInput', img);
  await page.waitForTimeout(400);
  console.log('sample face -> status:', JSON.stringify(await txt('realStatus')), '| result hidden', await hidden('realResult'));

  // 1) 맨눈 사진 올리기
  await page.setInputFiles('#fileInput', img);
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  console.log('bare photo:', await txt('photoNow'), '| hero', await txt('heroValue'));

  // 앱 안의 그림(또는 그걸 돌리고 줄인 그림)을 '안경 쓴 사진' 칸에 올린다
  async function uploadReal(which, tf) {
    await page.evaluate(async ([which, tf]) => {
      const src = which === 'before' ? window.__t.before() : window.__t.after();
      let c = src;
      if (tf) {
        c = document.createElement('canvas');
        c.width = Math.round(src.width * tf.s + 120); c.height = Math.round(src.height * tf.s + 120);
        const x = c.getContext('2d');
        x.fillStyle = '#777'; x.fillRect(0, 0, c.width, c.height);
        x.translate(c.width / 2 + tf.dx, c.height / 2 + tf.dy); x.rotate(tf.deg * Math.PI / 180); x.scale(tf.s, tf.s);
        x.imageSmoothingQuality = 'high';
        x.drawImage(src, -src.width / 2, -src.height / 2);
      }
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
      const dt = new DataTransfer(); dt.items.add(new File([blob], 'glasses.jpg', { type: 'image/jpeg' }));
      const inp = document.getElementById('realInput'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    }, [which, tf || null]);
    await page.waitForFunction(() => !document.getElementById('realResult').hidden || /못|없어요|먼저/.test(document.getElementById('realStatus').textContent), null, { timeout: 60000 });
    await page.waitForTimeout(150);
    return {
      measured: await txt('realMeasured'), sub: await txt('realMeasuredSub'), predicted: await txt('realPredicted'),
      diff: await txt('realDiff'), diffSub: await txt('realDiffSub'), status: await txt('realStatus'),
      exact: await page.evaluate(() => { const s = window.__t.sim(); return { pred: s.summary.minif * 100, L: (1 - s.eyes.L.mag.Mmean) * 100, R: (1 - s.eyes.R.mag.Mmean) * 100 }; })
    };
  }

  const rows = [];
  for (const d of [2, 4, 8]) {
    await setRange('rxQuick', d); await page.waitForTimeout(700);
    for (const [name, which, tf] of [['after', 'after', null], ['after scaled 0.8 rot 4deg', 'after', { s: 0.8, deg: 4, dx: 30, dy: -20 }], ['bare (should be 0)', 'before', null]]) {
      const r = await uploadReal(which, tf);
      rows.push({ D: -d, case: name, measured: r.measured, predicted: r.predicted, diff: r.diff, eyes: r.sub, exactPred: r.exact.pred.toFixed(2), status: r.status });
    }
    if (d === 4) {
      await page.click('#realAdd');
      await page.waitForTimeout(150);
    }
  }
  console.table(rows);

  // 2) 기록·CSV·지우기·보정
  await page.click('#realAdd'); await page.waitForTimeout(100);
  console.log('records:', await txt('recordsSummary'), '| rows', await page.evaluate(() => document.querySelectorAll('#recRows tr').length), '| status', await txt('realStatus'));
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#recCsv')]);
  await dl.saveAs('out/vt_records.csv');
  console.log('csv name', dl.suggestedFilename(), '\n' + fs.readFileSync('out/vt_records.csv', 'utf8'));
  await page.locator('#verify .verify-card').screenshot({ path: `out/vt_card_${theme}.png` });
  await page.click('#realCalib'); await page.waitForTimeout(400);
  console.log('calib from real:', await page.inputValue('#calibMeasured'), '|', await txt('calibNote'), '| hero', await txt('heroValue'));
  await page.click('#calibReset'); await page.waitForTimeout(200);
  await page.click('#recClear'); await page.waitForTimeout(100);
  console.log('clear once:', await txt('recClear'), '| rows', await page.evaluate(() => document.querySelectorAll('#recRows tr').length));
  await page.click('#recClear'); await page.waitForTimeout(100);
  console.log('clear twice: records hidden', await hidden('records'), '| status', await txt('realStatus'));

  // 3) 새로고침 뒤 기록 유지 확인용으로 하나 넣고 새로고침
  await page.click('#realAdd'); await page.waitForTimeout(100);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(600);
  await page.evaluate(() => { document.getElementById('verify').open = true; });
  console.log('after reload: records hidden', await hidden('records'), '|', await txt('recordsSummary'), '| compare hidden', await hidden('realCompare'));

  // 4) 휴대폰 폭에서 보기
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setInputFiles('#fileInput', img);
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  await setRange('rxQuick', 6); await page.waitForTimeout(600);
  const r6 = await uploadReal('after', null);
  console.log('phone -6D:', r6.measured, r6.predicted, r6.diff, r6.status);
  await page.locator('#verify .verify-card').screenshot({ path: `out/vt_card_phone_${theme}.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  console.log('phone sideways overflow px', overflow);
  // 1번 사진을 바꾸면 비교가 지워져야 한다
  await page.click('#btnSample'); await page.waitForTimeout(300);
  console.log('after switching to sample: result hidden', await hidden('realResult'), '| compare hidden', await hidden('realCompare'));

  console.log('errors:', logs.length ? logs : 'none');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
