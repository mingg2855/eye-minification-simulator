// 조작 흐름 시험: 수동 맞추기 끌기, 보정, 저장, 복원, 다크 모드
const { chromium } = require('playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/404|XNNPACK/.test(m.text())) logs.push(m.text()); });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  const txt = id => page.evaluate(id => document.getElementById(id).textContent, id);
  const setRange = (id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, [id, v]);

  // 1) 수동 맞추기: '눈 위치 맞추기'는 내 사진일 때만 보인다. 사진을 올린 뒤 왼쪽 동그라미를 옮겼다가 적용
  console.log('sample: adjust hidden', await page.evaluate(() => document.getElementById('btnAdjust').hidden), '| now', await txt('photoNow'));
  await page.setInputFiles('#fileInput', process.argv[2] || '/home/user/work/dl/testimg/portrait.jpg');
  await page.waitForFunction(() => document.getElementById('photoNow').textContent === '내 사진' && document.getElementById('busyChip').hidden, null, { timeout: 60000 });
  console.log('uploaded: now', await txt('photoNow'), '| status', JSON.stringify(await txt('photoStatus')), '| adjust hidden', await page.evaluate(() => document.getElementById('btnAdjust').hidden), '| sample chip hidden', await page.evaluate(() => document.getElementById('sampleChip').hidden));
  await page.click('#btnAdjust'); await page.waitForTimeout(300);
  const hit = page.locator('#adjustLayer circle.hit').first();
  const box = await hit.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 4, { steps: 4 }); await page.mouse.up();
  await page.locator('#viewerCard').screenshot({ path: 'out/fl_adjust.png' });
  await page.click('#adjustDone'); await page.waitForTimeout(300);
  console.log('after adjust:', JSON.stringify(await txt('photoStatus')), '| now', await txt('photoNow'), '| mode', await page.evaluate(() => document.getElementById('viewer').dataset.mode), '| hero', await txt('heroValue'));
  await page.click('#btnSample'); await page.waitForTimeout(300);
  console.log('back to sample: now', await txt('photoNow'), '| adjust hidden', await page.evaluate(() => document.getElementById('btnAdjust').hidden));

  // 2) 세부 조정 + 보정
  await page.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
  await setRange('vd', 14); await setRange('camDist', 100);
  console.log('vd14 cam100 hero', await txt('heroValue'), '| vdOut', await txt('vdOut'), '| cam', await txt('camDistOut'));
  await page.fill('#calibMeasured', '7.5'); await page.click('#calibApply'); await page.waitForTimeout(300);
  console.log('calib:', await txt('calibNote'), '| hero', await txt('heroValue'), '| lens', await txt('lensSummary'));
  await page.locator('.controls').screenshot({ path: 'out/fl_controls.png' });
  await page.click('#calibReset'); await page.waitForTimeout(200);
  console.log('calib reset hero', await txt('heroValue'));
  // PD 입력
  await page.fill('#pdMm', '66'); await page.waitForTimeout(300);
  console.log('pd66 hero', await txt('heroValue'), '| frameNote', await txt('frameNote'), '| basis', await page.evaluate(() => document.getElementById('basisLive').lastChild.textContent));
  await page.click('#pdModeIris'); await page.waitForTimeout(200);

  // 3) 저장
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnSave')]);
  await dl.saveAs('out/fl_saved.png');
  console.log('saved as', dl.suggestedFilename(), '| note', await txt('saveNote'));
  await page.click('#zoomSeg [data-zoom=eyes]'); await page.waitForTimeout(200);
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#btnSave')]);
  await dl2.saveAs('out/fl_saved_eyes.png');

  // 4) 새로고침 뒤 복원
  await setRange('rxQuick', 6.5); await page.click('#frameGrid [data-id=round]'); await page.click('#lensSeg [data-key="174"]'); await page.waitForTimeout(700);
  await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(600);
  console.log('restored:', await txt('rxQuickOut'), '|', await txt('lensNow'), '|', await txt('frameNow'), '| lens', await page.evaluate(() => document.querySelector('#lensSeg [aria-pressed=true]').dataset.key), '| zoom', await page.evaluate(() => document.getElementById('viewer').dataset.zoom), '| frame', await page.evaluate(() => document.querySelector('#frameGrid [aria-pressed=true]').dataset.id));
  // 5) 초기화
  await page.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
  await page.click('#btnReset'); await page.waitForTimeout(300);
  console.log('reset:', await txt('rxQuickOut'), '|', await txt('lensNow'), '|', await txt('frameNow'));
  console.log(logs.join('\n') || 'no errors');
  await browser.close();
})().catch(e => { console.error('FAILED', e); process.exit(1); });
