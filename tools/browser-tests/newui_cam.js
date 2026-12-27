// 새 화면: 들어오자마자 카메라(가짜 영상)가 켜지는 흐름 시험. node newui_cam.js [phone|pc] [mjpeg]   (앞에 DARK=1 을 붙이면 어두운 화면, URL=<주소> 로 다른 주소, OFFLINE=1 이면 인터넷을 끊고)
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', file = process.argv[3] || '/tmp/cam/fake.mjpeg', tag = phone ? 'phone' : 'pc';
  let fail = 0;
  const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1366, height: 768 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, colorScheme: process.env.DARK ? 'dark' : 'light' });
  if (process.env.OFFLINE) await ctx.setOffline(true);          // 한 파일판을 인터넷 없이 열어 볼 때
  const page = await ctx.newPage();
  const logs = [];
  page.on('request', r => { if (process.env.OFFLINE && /^https?:/.test(r.url())) logs.push('[바깥 주소를 불렀다] ' + r.url().slice(0, 120)); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/404|XNNPACK|willReadFrequently|face_landmarker_graph|gl_context|inference_feedback_manager|GPU stall|TensorFlow Lite|Graph successfully/.test(m.text())) logs.push('[' + m.type() + '] ' + m.text()); });
  const shot = async name => { await page.screenshot({ path: 'out/nuc_' + tag + '_' + name + '.png' }); };
  const stats = () => page.evaluate(() => { const s = window.Live.stats(); return s && { fps: +s.fps.toFixed(1), ms: +s.ms.toFixed(1), size: s.width + 'x' + s.height, every: s.every }; });
  const view = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
    return {
      boot: !$('boot').classList.contains('out'), note: $('bootNote').textContent, gate: vis($('gate')), gateTitle: $('gateTitle').textContent,
      live: window.Live.active(), chip: vis($('busyChip')) ? $('busyChip').textContent : '', sample: vis($('sampleChip')),
      pills: ['hudCam', 'hudPhoto'].filter(id => vis($(id))), hero: $('heroValue').textContent, line: $('heroPillText').textContent, sub: $('heroPillMm').textContent,
      rx: $('hudRx').textContent, word: $('hudRxWord').textContent, tone: $('hudTone').textContent,
      rail: Array.from($('hudRail').children).map(b => b.getAttribute('data-id') + (b.querySelector('em') ? '#' + b.querySelector('em').textContent : '') + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '),
      label: $('hudLabel').textContent, info: $('hudInfo').textContent, status: $('hudStatus').textContent
    };
  });
  const t0 = Date.now();
  await page.goto(process.env.URL || 'http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(700);
  let v = await view();
  ok('들어오면 로딩 화면이 덮고 있다', v.boot, { note: v.note });
  ok('누르지 않아도 카메라를 켜기 시작한다', await page.evaluate(() => window.Live.active() || document.getElementById('gate').getAttribute('data-state') === 'starting'));
  await shot('0boot');
  await page.waitForFunction(() => document.getElementById('boot').classList.contains('out'), null, { timeout: 120000 });
  const tBoot = Date.now();
  await page.waitForTimeout(900);
  v = await view();
  ok('로딩 화면이 걷히면 바로 카메라 화면', v.live && !v.gate && !v.sample, v);
  ok('얼굴을 이미 찾았고 어울리는 순서로 줄을 세웠다', !v.chip && /#1/.test(v.rail) && /톤에 어울리는/.test(v.tone), v.rail);
  ok('1위 테를 씌워 놓았다', /^s\d#1\*/.test(v.rail) && /추천 1위/.test(v.info), v.label + ' / ' + v.info);
  ok('결과가 한 문장으로 나온다', /^눈이 \d+\.\d% 작아 보여요$/.test(v.line) && /눈동자/.test(v.sub), v.line + ' / ' + v.sub);
  ok('왼쪽 위 단추는 없다', v.pills.length === 0, v.pills);
  await shot('1live');
  console.log('로딩 화면이 걷히기까지', ((tBoot - t0) / 1000).toFixed(1) + '초(다시 불러온 시간 포함) |', JSON.stringify(await stats()));

  // 도수: 막대와 화살표
  const box = await page.locator('#hudSlide').boundingBox();
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2); await page.waitForTimeout(400);
  v = await view();
  ok('막대 가운데를 누르면 −6.00', v.rx === '\u22126.00' && v.word === '높은 편', v.rx + ' ' + v.word);
  await page.click('#hudPlus'); await page.click('#hudPlus'); await page.waitForTimeout(300);
  v = await view();
  ok('왼쪽 화살표 두 번이면 −5.50', v.rx === '\u22125.50' && v.word === '높은 편', v.rx + ' ' + v.word);
  await page.click('#hudMinus'); await page.waitForTimeout(1300);
  v = await view();
  ok('오른쪽 화살표 한 번이면 −5.75, 결과도 따라 바뀐다', v.rx === '\u22125.75' && /^눈이 [789]\.\d% 작아 보여요$/.test(v.line), v.rx + ' / ' + v.line);
  await page.click('#hudAstig'); await page.waitForTimeout(200);
  await page.click('#hudCylMinus'); await page.click('#hudCylMinus'); await page.waitForTimeout(300);
  ok('난시를 펼쳐 −0.50', await page.evaluate(() => !document.getElementById('hudAstigRow').hidden && document.getElementById('hudCyl').textContent === '\u22120.50' && /난시 .0\.50/.test(document.getElementById('hudAstig').textContent)));
  await shot('2rx');
  await page.click('#hudCylPlus'); await page.click('#hudCylPlus'); await page.click('#hudAstig');

  // 안경테: 직접 고르면 그 뒤로는 추천이 바꾸지 않는다
  // 도수를 바꾼 뒤 0.5초쯤 지나 줄이 다시 서므로, 줄이 자리를 잡은 다음에 누르고 '누른 그 테'가 골라졌는지 본다(자리로 보면 줄이 바뀔 때 어긋난다)
  await page.waitForTimeout(900);
  const picked = await page.evaluate(() => { const b = document.querySelectorAll('#hudRail button')[3]; b.click(); return b.getAttribute('data-id'); });
  await page.waitForTimeout(1500);
  v = await view();
  ok('네 번째 테를 누르면 그 테로 바뀐다', new RegExp('(^| )' + picked + '(#\\d)?\\*').test(v.rail), picked + ' / ' + v.rail + ' / ' + v.label + ' / ' + v.info);
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2); await page.waitForTimeout(1600);
  const v2 = await view();
  ok('도수를 크게 바꿔도 고른 테는 그대로', v2.label === v.label && /^\u2212(8\.75|9\.00|9\.25)$/.test(v2.rx), v2.rx + ' / ' + v2.rail);
  await shot('3picked');
  if (phone) {
    await page.click('#hudBefore'); await page.waitForTimeout(500);
    ok('쓰기 전 단추', await page.evaluate(() => document.getElementById('viewer').getAttribute('data-show') === 'before'));
    await shot('4before'); await page.click('#hudBefore');
  }
  // 더보기: 카메라를 보는 중에도 사진 올리기가 있고, 예시 얼굴 단추는 없다
  await page.click('#hudMore'); await page.waitForTimeout(900);
  const sheet = await page.evaluate(() => { const vis = id => { const e = document.getElementById(id); return !e.hidden && e.getClientRects().length > 0; }; return { upload: vis('btnUpload'), sample: vis('btnSample'), cam: vis('btnCam'), shot: vis('btnShot'), off: vis('btnCamOff'), lens: vis('lensCard') }; });
  ok('더보기의 사진 칸', sheet.upload && !sheet.sample && !sheet.cam && sheet.shot && sheet.off && !sheet.lens, sheet);
  await shot('5sheet');
  // 카메라 끄기 → 안내 화면, 다시 켜기
  await page.click('#btnCamOff'); await page.waitForTimeout(700);
  v = await view();
  ok('카메라를 끄면 안내 화면(예시 얼굴 아님)', v.gate && v.gateTitle === '카메라가 꺼져 있어요' && !v.live && !v.sample, v.gateTitle);
  ok('더보기는 닫힌다', await page.evaluate(() => document.documentElement.getAttribute('data-sheet') !== '1'));
  await shot('6off');
  await page.click('#gateCam');
  await page.waitForFunction(() => { const s = window.Live.stats(); return s && s.frames > 20 && document.getElementById('gate').hidden; }, null, { timeout: 30000 });
  await page.waitForTimeout(1800);
  v = await view();
  ok('카메라 켜기를 누르면 다시 카메라 화면', v.live && !v.gate, v.rail);
  console.log('끝:', JSON.stringify(await stats()));
  console.log(logs.join('\n') || 'no console errors');
  if (logs.some(l => /pageerror|\[error\]/.test(l))) fail++;
  await browser.close();
  if (fail) { console.log(fail + '개 실패'); process.exit(1); }
})().catch(e => { console.error('FAILED', e); process.exit(1); });
