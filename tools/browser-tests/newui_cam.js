// 새 화면: 들어오자마자 카메라(가짜 영상)가 켜지는 흐름 시험. node newui_cam.js [phone|pc] [mjpeg]   (앞에 DARK=1 을 붙이면 어두운 화면, URL=<주소> 로 다른 주소, OFFLINE=1 이면 인터넷을 끊고)
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', file = process.argv[3] || '/tmp/cam/fake.mjpeg', tag = phone ? 'phone' : 'pc';
  let fail = 0;
  const NAMES = ['검정 메탈', '투명 뿔테', '검정 라운드', '호피 뿔테', '검정 뿔테', '하금테', '갈색 라운드', '스퀘어 메탈'];   // 줄 아래에 나오는 간단한 이름(제품명·가격 대신)
  const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1366, height: 768 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, colorScheme: process.env.DARK ? 'dark' : 'light' });
  if (process.env.OFFLINE) await ctx.setOffline(true);          // 한 파일판을 인터넷 없이 열어 볼 때
  const page = await ctx.newPage();
  const logs = [];
  page.on('request', r => { if (process.env.OFFLINE && /^https?:/.test(r.url())) logs.push('[바깥 주소를 불렀다] ' + r.url().slice(0, 120)); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/404|XNNPACK|willReadFrequently|face_landmarker_graph|image_segmenter_graph|gl_context|inference_feedback_manager|GPU stall|TensorFlow Lite|Graph successfully/.test(m.text())) logs.push('[' + m.type() + '] ' + m.text()); });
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
      label: $('hudLabel').textContent, labelAll: $('hudLabel').parentNode.textContent.trim(), status: $('hudStatus').textContent,
      titles: Array.from($('hudRail').children).map(b => (b.getAttribute('title') || '') + '|' + (b.getAttribute('aria-label') || '')).join(' / ')
    };
  });
  // 로딩 화면이 걷힌 때를 적어 둔다(들어온 때부터 잰 밀리초)
  await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const b = document.getElementById('boot'); if (!b) return;
    new MutationObserver(() => { if (b.classList.contains('out') && !window.__bootOutAt) { window.__bootOutAt = performance.now();
      window.__atBootOut = { tone: document.getElementById('hudTone').textContent, ranked: !!document.querySelector('#hudRail em') }; } }).observe(b, { attributes: true, attributeFilter: ['class'] });
    const rail = document.getElementById('hudRail'), bottom = document.getElementById('hudBottom'); window.__fresh = 0;      // 줄에 번호표가 처음 붙은 때와, 번호표가 튄 횟수
    new MutationObserver(() => { if (!window.__rankAt && rail.querySelector('em')) window.__rankAt = performance.now(); }).observe(rail, { childList: true, subtree: true });
    new MutationObserver(() => { if (bottom.getAttribute('data-fresh') === '1') window.__fresh++; }).observe(bottom, { attributes: true, attributeFilter: ['data-fresh'] });
    const n = document.getElementById('bootNote'); window.__bootNotes = [];                    // 로딩 화면 아래 한 줄이 바뀔 때마다 적어 둔다
    new MutationObserver(() => { window.__bootNotes.push(n.textContent); }).observe(n, { childList: true, characterData: true, subtree: true }); }); });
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
  const bootAt = await page.evaluate(() => window.__bootOutAt);
  ok('로딩 화면(브랜드 화면)은 적어도 5초 동안 보인다', bootAt >= 4900, Math.round(bootAt));
  v = await view();
  ok('로딩 화면이 걷히면 바로 카메라 화면', v.live && !v.gate && !v.sample, v);
  // 톤은 로딩 화면 뒤에서 미리 재지 않는다: 화면이 걷힐 때는 아직 번호표가 없고, 얼굴이 보인 뒤에 재서 줄을 세운다
  const atOut = await page.evaluate(() => window.__atBootOut);
  ok('로딩 화면이 걷힐 때는 아직 줄을 세우지 않았다(재는 중이라고만 알린다)', atOut && !atOut.ranked && /톤을 찾는 중/.test(atOut.tone) && /하얀 빛/.test(atOut.tone), atOut);
  await page.waitForFunction(() => !!document.querySelector('#hudRail em'), null, { timeout: 20000 });
  await page.waitForTimeout(700);
  const rankGap = await page.evaluate(() => Math.round(window.__rankAt - window.__bootOutAt));
  ok('얼굴이 보인 뒤 1~4초 사이에 톤을 재서 줄을 세운다', rankGap >= 900 && rankGap <= 4000, rankGap);
  ok('줄을 세울 때 번호표와 톤 한 줄이 튄다(방금 정해졌다는 표시)', await page.evaluate(() => window.__fresh) === 1, await page.evaluate(() => window.__fresh));
  v = await view();
  // 어울리는 톤(퍼스널컬러 모듈): 계절 이름을 말하거나, 1순위가 35% 아래면 이름을 말하지 않는다
  const SEASON = '(봄 웜|여름 쿨|가을 웜|겨울 쿨)', toneSure = new RegExp('^' + SEASON + '톤에 어울리는 순서예요$'), toneVague = /^여러 톤에 걸쳐 있어요고루 어울리는 순서예요$/;
  ok('얼굴을 찾았고 어울리는 순서로 줄을 세웠다', !v.chip && /#1/.test(v.rail) && (toneSure.test(v.tone) || toneVague.test(v.tone)), v.rail + ' / ' + v.tone);
  const bootNotes = await page.evaluate(() => window.__bootNotes || []);
  ok('로딩 화면에서 얼굴을 찾으면 하얀 빛 안내를 보여 줬다', bootNotes.some(t => /얼굴을 찾았어요/.test(t) && /하얀 빛/.test(t)), bootNotes);
  ok('1위 테를 씌워 놓았다', /^s\d#1\*/.test(v.rail), v.rail);
  ok('줄 아래에는 간단한 이름 하나만(제품명·가격·까닭 없음)', NAMES.includes(v.label) && v.labelAll === v.label, v.labelAll);
  ok('줄의 단추 이름에도 제품명·가격이 없다', !/[A-Z]{3}|원|\d{2}/.test(v.titles) && NAMES.every(n => v.titles.includes(n)), v.titles);
  // 배치: 오른쪽 위에는 더보기만, 도수는 오른쪽 가장자리의 가는 세로 막대, 결과 한 줄은 맨 위 가운데, 찍기는 맨 아래 가운데, 쓰기 전은 그 왼쪽. 왼쪽 위의 '실시간' 문구는 뺐다
  const lay = await page.evaluate(() => {
    const r = id => { const e = document.getElementById(id); if (!e || e.hidden || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), cx: Math.round(b.left + b.width / 2), cy: Math.round(b.top + b.height / 2) }; };
    const side = document.querySelector('.hud-side');
    return { vw: innerWidth, vh: innerHeight, more: r('hudMore'), sideButtons: Array.from(side.querySelectorAll('button')).filter(b => !b.hidden).map(b => b.id), rx: r('hudRxBox'), slide: r('hudSlide'), shot: r('hudShot'), before: r('hudBefore'),
      verdict: r('verdict'), rail: r('hudRail'), label: r('hudLabel'), chip: document.getElementById('liveChip').getClientRects().length > 0, tabs: r('wearTabs'),
      tone: r('hudTone'), toneGo: (() => { const e = document.querySelector('#hudTone .tone-go'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; })() };
  });
  ok("왼쪽 위의 '실시간' 문구는 없다", !lay.chip);
  ok('오른쪽 위에는 더보기만 있다', lay.sideButtons.join() === 'hudMore' && lay.more.cx > lay.vw - 80 && lay.more.y < 40, lay.sideButtons);
  ok('도수는 오른쪽 가장자리의 가는 세로 막대(더보기 아래, 안경테 줄 위)', lay.rx && lay.rx.x + lay.rx.w > lay.vw - 12 && lay.rx.w <= 50 && lay.slide.h > lay.slide.w * 1.8 && lay.rx.y > lay.more.y + lay.more.h - 4 && lay.rx.y + lay.rx.h <= lay.rail.y + 2, { rx: lay.rx, slide: lay.slide, rail: lay.rail });
  ok('결과 한 줄은 맨 위 가운데의 작은 알약', lay.verdict && Math.abs(lay.verdict.cx - lay.vw / 2) <= 4 && lay.verdict.y + lay.verdict.h < 110 && lay.verdict.h <= 60, lay.verdict);
  ok('톤 한 줄은 안경테 줄 바로 위에 한 줄로, 화면 안에', lay.tone && lay.toneGo && lay.tone.h <= 26 && lay.tone.y + lay.tone.h <= lay.rail.y + 2 && lay.toneGo.x >= 4 && lay.toneGo.x + lay.toneGo.w <= lay.vw - 4, { tone: lay.tone, go: lay.toneGo, rail: lay.rail.y });
  const bottomFrom = Math.min(lay.rail.y, lay.tone ? lay.tone.y : lay.rail.y, lay.tabs ? lay.tabs.y : lay.rail.y);                 // 톤 한 줄과 안경 | 선글라스 단추도 아래 묶음에 넣어 센다
  ok('아래 단추 묶음(안경 | 선글라스 단추부터)은 화면 높이의 30% 아래', lay.vh - bottomFrom < lay.vh * 0.3, { from: bottomFrom, vh: lay.vh, share: +((lay.vh - bottomFrom) / lay.vh).toFixed(3) });
  ok('찍기 단추는 맨 아래 가운데', lay.shot && Math.abs(lay.shot.cx - lay.vw / 2) <= 6 && lay.shot.y + lay.shot.h > lay.vh - 30 && lay.shot.y > lay.label.y, lay.shot);
  if (phone) ok('쓰기 전 단추는 찍기 왼쪽, 같은 줄', lay.before && lay.before.x + lay.before.w <= lay.shot.x && Math.abs(lay.before.cy - lay.shot.cy) < 24, lay.before);
  else ok('나란히 보는 화면에는 쓰기 전 단추가 없다', !lay.before, lay.before);
  // 카메라를 확대하지 않는다: 휴대폰에서는 장면 전체, 넓은 화면(나란히)에서는 장면의 높이 전체
  const zoom = await page.evaluate(() => { const s = window.Live.stats(), c = document.getElementById('cvAfter'), b = c.getBoundingClientRect(); return { cam: [s.width, s.height], canvas: [c.width, c.height], shown: [Math.round(b.width), Math.round(b.height)] }; });
  if (phone) ok('카메라 장면 전체가 보인다(잘라 키우지 않는다)', Math.abs(zoom.canvas[0] / zoom.canvas[1] - zoom.cam[0] / zoom.cam[1]) < 0.01, zoom);
  else ok('나란히 보기에서도 장면의 높이 전체가 보인다(잘라 키우지 않는다)', zoom.canvas[1] === zoom.cam[1], zoom);
  ok('결과가 한 문장으로 나온다', /^눈이 \d+\.\d% 작아 보여요$/.test(v.line) && /눈동자/.test(v.sub), v.line + ' / ' + v.sub);
  ok('왼쪽 위 단추는 없다', v.pills.length === 0, v.pills);
  await shot('1live');
  console.log('로딩 화면이 걷히기까지', ((tBoot - t0) / 1000).toFixed(1) + '초(다시 불러온 시간 포함) |', JSON.stringify(await stats()));

  // 어울리는 톤 칸: 톤 한 줄을 누르면 더보기가 열리고 네 계절의 비중, 잰 색, 하얀 빛 안내가 보인다
  const toneCard = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0, q = s => document.querySelector(s);
    const c = $('toneCard').getBoundingClientRect(), s = $('sheet').getBoundingClientRect();
    return { open: document.documentElement.getAttribute('data-sheet') === '1', inView: vis($('toneCard')) && c.top >= s.top - 2 && c.top < s.top + s.height * 0.5,
      now: $('toneNow').textContent, say: (q('#toneBody .tone-say') || {}).textContent || '',
      rows: Array.from(document.querySelectorAll('#toneBody .tone-row')).map(r => ({ name: r.querySelector('.tone-name').textContent, pct: parseInt(r.querySelector('.tone-pct').textContent, 10), w: Math.round(r.querySelector('.tone-track i').getBoundingClientRect().width), top: r.getAttribute('data-top') })),
      seen: (q('#toneBody .tone-seen') || {}).textContent || '', dots: document.querySelectorAll('#toneBody .tone-seen .dot').length,
      tip: vis(q('#toneCard .tone-tip')) ? q('#toneCard .tone-tip').textContent : '', retry: vis($('toneRetry')), line: $('hudTone').textContent,
      words: ($('sheet').textContent + ' ' + $('hud').textContent).replace(/\s+/g, ' ') };
  });
  const tone0 = v.tone, sure = toneSure.test(tone0), season = sure ? tone0.replace('톤에 어울리는 순서예요', '') : '';
  await page.click('#hudTone .tone-go'); await page.waitForTimeout(900);
  let card = await toneCard();
  ok('톤 한 줄을 누르면 더보기가 열리고 어울리는 톤 칸이 보인다', card.open && card.inView, { open: card.open, inView: card.inView });
  ok('네 계절의 비중이 큰 순서로 나오고 더하면 100%', card.rows.length === 4 && card.rows.reduce((a, r) => a + r.pct, 0) === 100 && card.rows.every((r, i) => i === 0 || card.rows[i - 1].pct >= r.pct) && new Set(card.rows.map(r => r.name)).size === 4 && card.rows.every(r => new RegExp('^' + SEASON + '$').test(r.name)), card.rows);
  ok('막대 길이는 비중을 따른다', card.rows.length === 4 && card.rows[0].w > 20 && card.rows.every((r, i) => i === 0 || card.rows[i - 1].w >= r.w), card.rows.map(r => r.w));
  ok('칸의 1순위와 화면의 톤 한 줄이 같다(35% 아래면 이름을 말하지 않는다)', sure ? (card.now === season && card.rows[0].name === season && card.rows[0].top === '1' && card.rows[0].pct >= 35 && card.say.indexOf(season + '에 가장 가깝고') === 0)
    : (card.now === '뚜렷하지 않아요' && card.rows[0].pct <= 35 && card.rows[0].top === '0'), { line: tone0, now: card.now, say: card.say });
  ok('잰 색(피부, 머리)을 보여 준다: 머리카락 모델이 돌았다', card.dots === 2 && /피부/.test(card.seen) && /머리/.test(card.seen), card.seen);
  ok('하얀 빛에서 재라는 안내가 있다', /하얀 빛/.test(card.tip) && /노란 조명/.test(card.tip), card.tip);
  ok("화면 글에 '진단'이라는 말이 없다", !/진단/.test(card.words));
  ok('카메라에서는 다시 재기 단추가 있다', card.retry);
  await shot('1tone');
  await page.click('#toneRetry');
  await page.waitForFunction(() => /톤을 찾는 중/.test(document.getElementById('hudTone').textContent), null, { timeout: 4000 });
  card = await toneCard();
  ok('다시 재기: 재는 중이라고 알리고 하얀 빛 안내를 다시 보여 준다', /하얀 빛/.test(card.line) && card.now === '재는 중…' && card.rows.length === 0 && /재고 있어요/.test(card.say), { line: card.line, now: card.now, say: card.say });
  await page.waitForFunction(() => document.querySelectorAll('#toneBody .tone-row').length === 4, null, { timeout: 20000 });
  card = await toneCard();
  ok('다시 재기: 잠시 뒤 결과가 다시 나온다', card.rows.reduce((a, r) => a + r.pct, 0) === 100 && (toneSure.test(card.line) || toneVague.test(card.line)) && card.retry, { line: card.line, rows: card.rows.map(r => r.name + ' ' + r.pct) });
  await page.click('#sheetClose'); await page.waitForTimeout(600);
  v = await view();
  ok('톤 칸을 닫으면 다시 카메라 화면이고 1위 테가 씌워져 있다', v.live && !v.gate && /^s\d#1\*/.test(v.rail), v.rail);

  // 도수: 세로 막대(위로 올릴수록 높은 도수)와 위아래 화살표
  const box = await page.locator('#hudSlide').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.5); await page.waitForTimeout(400);
  v = await view();
  ok('막대 가운데를 누르면 −6.00', v.rx === '\u22126.00' && v.word === '높은 편', v.rx + ' ' + v.word);
  await page.click('#hudPlus'); await page.click('#hudPlus'); await page.waitForTimeout(300);
  v = await view();
  ok('아래 화살표 두 번이면 −5.50', v.rx === '\u22125.50' && v.word === '높은 편', v.rx + ' ' + v.word);
  await page.click('#hudMinus'); await page.waitForTimeout(1300);
  v = await view();
  ok('위 화살표 한 번이면 −5.75, 결과도 따라 바뀐다', v.rx === '\u22125.75' && /^눈이 [789]\.\d% 작아 보여요$/.test(v.line), v.rx + ' / ' + v.line);
  await page.click('#hudAstig'); await page.waitForTimeout(200);
  await page.click('#hudCylMinus'); await page.click('#hudCylMinus'); await page.waitForTimeout(300);
  ok('난시를 펼쳐 −0.50', await page.evaluate(() => !document.getElementById('hudAstigRow').hidden && document.getElementById('hudCyl').textContent === '\u22120.50' && /난시\s.0\.50/.test(document.getElementById('hudAstig').textContent)));
  await shot('2rx');
  await page.click('#hudCylPlus'); await page.click('#hudCylPlus'); await page.click('#hudAstig');

  // 안경테: 직접 고르면 그 뒤로는 추천이 바꾸지 않는다
  // 도수를 바꾼 뒤 0.5초쯤 지나 줄이 다시 서므로, 줄이 자리를 잡은 다음에 누르고 '누른 그 테'가 골라졌는지 본다(자리로 보면 줄이 바뀔 때 어긋난다)
  await page.waitForTimeout(900);
  const picked = await page.evaluate(() => { const b = document.querySelectorAll('#hudRail button')[3]; b.click(); return b.getAttribute('data-id'); });
  await page.waitForTimeout(1500);
  v = await view();
  ok('네 번째 테를 누르면 그 테로 바뀐다', new RegExp('(^| )' + picked + '(#\\d)?\\*').test(v.rail), picked + ' / ' + v.rail + ' / ' + v.label);
  const box2 = await page.locator('#hudSlide').boundingBox();      // 세로 막대의 길이는 아래 단추 묶음의 높이에 따라 달라지므로 다시 잰다
  // 손잡이(지름 26)가 막대 끝을 넘지 않으므로 값은 '막대 길이 − 26' 위에서 고르게 나뉜다. −9.00 자리를 누른다
  await page.mouse.click(box2.x + box2.width / 2, box2.y + box2.height - 13 - (9 / 12) * (box2.height - 26)); await page.waitForTimeout(1600);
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
  const sheet = await page.evaluate(() => { const vis = id => { const e = document.getElementById(id); return !e.hidden && e.getClientRects().length > 0; }; return { upload: vis('btnUpload'), sample: vis('btnSample'), cam: vis('btnCam'), shot: vis('btnShot'), off: vis('btnCamOff'), lens: vis('lensCard'), frame: vis('frameCard') || vis('frameGrid') }; });
  ok('더보기의 사진 칸', sheet.upload && !sheet.sample && !sheet.cam && sheet.shot && sheet.off && !sheet.lens, sheet);
  ok('더보기에 안경테 칸이 없다', !sheet.frame, sheet);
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

  // ── 안경 | 선글라스(12/28): 안경테 줄 위의 두 단추. 선글라스를 누르면 줄이 선글라스 4종(제품 사진에서 오려 낸 테)으로 바뀌고 렌즈 안쪽이 어두워진다. 테는 그대로 줄에서 고른다
  const SUN = ['오벌 뿔테', '캣아이 뿔테', '무테 메탈', '투브릿지'];
  const wv = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
    const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2) }; };
    const tabs = Array.from($('wearTabs').children);
    return { wear: document.documentElement.getAttribute('data-wear'), tabs: tabs.map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '),
      tabBox: vis($('wearTabs')) ? box($('wearTabs')) : null, each: tabs.map(box), rail: box($('hudRail')), railName: $('hudRail').getAttribute('aria-label'), vw: innerWidth, vh: innerHeight,
      sun: vis($('hudSun')) ? box($('hudSun')) : null, sunText: $('hudSun').textContent, shot: box($('hudShot')), card: vis($('sunCard')), now: $('sunNow').textContent,
      picks: Array.from($('sunPicks').children).map(b => b.textContent.trim() + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '), dens: $('sunDens').value + '/' + $('sunDensOut').textContent,
      pics: Array.from($('hudRail').children).map(b => { const im = b.querySelector('img'); return im ? im.getAttribute('src').length : 0; }),
      photos: Array.from($('hudRail').children).map(b => { const im = b.querySelector('img'), g = window.Sun && window.Sun.byId(b.getAttribute('data-id')); return !!im && !!g && /^data:image\/webp/.test(g.thumb) && im.getAttribute('src') === g.thumb; }),
      tex: window.Sun ? window.Sun.LIST.map(g => !!(g.tex && g.tex.img && g.tex.sh && g.tex.sh.img)) : [] };
  });
  /* 쓰기 전 그림과 쓴 후 그림(같은 장면)을 같은 크기로 줄여 견준다: 쓴 후가 뚜렷이 어두워진 화소의 몫, 왼쪽·오른쪽 개수, 남은 밝기의 평균, 그 화소들의 빨강/파랑 */
  const dark = () => page.evaluate(() => {
    const a = document.getElementById('cvAfter'), b = document.getElementById('cvBefore'), W = 240, H = Math.max(2, Math.round(240 * a.height / a.width));
    const px = c => { const t = document.createElement('canvas'); t.width = W; t.height = H; const x = t.getContext('2d'); x.drawImage(c, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const da = px(a), db = px(b);
    let n = 0, left = 0, right = 0, keep = 0, r = 0, bl = 0;
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
      const la = 0.2126 * da[i] + 0.7152 * da[i + 1] + 0.0722 * da[i + 2], lb = 0.2126 * db[i] + 0.7152 * db[i + 1] + 0.0722 * db[i + 2];
      if (lb > 80 && lb - la > 36) { n++; keep += la / lb; r += da[i]; bl += da[i + 2]; if (x < W / 2) left++; else right++; }
    }
    return { share: +(n / (W * H)).toFixed(4), left, right, keep: n ? +(keep / n).toFixed(3) : null, rb: n && bl ? +(r / bl).toFixed(3) : null };
  });
  const face = () => page.waitForFunction(() => !document.getElementById('hudStatus').textContent.trim() && !document.getElementById('busyChip').getClientRects().length, null, { timeout: 30000 }).then(() => page.waitForTimeout(450));
  /* 시험 영상에는 얼굴이 안 잡히는 구간이 있다. 그때는 안경이 안 그려져 어두워진 화소가 없으므로, 렌즈가 보일 때까지 몇 번 다시 잰다 */
  const darkSun = async () => { let d = null; for (let i = 0; i < 8; i++) { await face(); d = await dark(); if (d.keep !== null && d.share > 0.004) return d; await page.waitForTimeout(600); } return d; };
  await face();
  let w = await wv();
  const glassesRail = (await view()).rail, glassesLine = (await view()).line;
  ok('안경테 줄 위에 "안경 | 선글라스" 두 단추가 있고 안경이 눌려 있다', w.tabs === '안경* 선글라스' && w.wear === 'glasses' && !!w.tabBox && w.tabBox.y + w.tabBox.h <= w.rail.y + 2, { tabs: w.tabs, box: w.tabBox, rail: w.rail.y });
  ok('두 단추는 화면 가운데에 있고 누르기 넉넉하다(높이 30, 폭 84 이상)', !!w.tabBox && Math.abs(w.tabBox.cx - w.vw / 2) <= 4 && w.each.every(b => b.h >= 30 && b.w >= 84), w.each);
  ok('안경일 때는 렌즈 색 단추와 선글라스 렌즈 칸이 없다', !w.sun && !w.card);
  const d0 = await dark();
  await page.click('#wearTabs [data-wear="sun"]'); await page.waitForTimeout(900);
  await face();
  w = await wv(); v = await view();
  ok('선글라스를 누르면 줄이 선글라스 4종으로 바뀐다(고글형은 없다)', w.wear === 'sun' && w.tabs === '안경 선글라스*' && /^(g\d(#\d)?\*?( |$)){4}$/.test(v.rail) && !/g4/.test(v.rail) && w.railName === '선글라스', v.rail);
  ok('선글라스도 어울리는 순서로 세우고 1위를 씌운다', /^g\d#1\*/.test(v.rail), v.rail);
  ok('줄 아래에는 간단한 이름과 렌즈 색', SUN.some(n => v.label.indexOf(n + ' · ') === 0) && / 렌즈$/.test(v.label) && v.labelAll === v.label, v.label);
  ok('줄의 그림은 네 장 모두 제품 사진이다', w.pics.length === 4 && w.pics.every(n => n > 2000) && w.photos.every(Boolean), { pics: w.pics, photos: w.photos });
  ok('오려 낸 테 그림 네 장과 그림자가 모두 풀려 있다', w.tex.length === 4 && w.tex.every(Boolean), w.tex);
  ok('찍기 단추 오른쪽에 렌즈 색 단추가 생긴다', !!w.sun && w.sun.x >= w.shot.x + w.shot.w - 2 && Math.abs(w.sun.cy - w.shot.cy) < 24 && /렌즈 색/.test(w.sunText), { sun: w.sun, shot: w.shot });
  ok('도수는 선글라스에도 그대로 적용된다(결과 한 줄이 있다)', /^눈이 \d+\.\d% 작아 보여요$/.test(v.line), v.line + ' / 안경일 때 ' + glassesLine);
  await page.click('#hudRail [data-id="g1"]'); await page.waitForTimeout(600); await face();
  v = await view();
  ok('줄에서 다른 선글라스를 누르면 그 테로 바뀐다', /g1(#\d)?\*/.test(v.rail) && v.label === '오벌 뿔테 · 스모크 렌즈', v.rail + ' / ' + v.label);
  const d1 = await darkSun();
  ok('두 렌즈 안쪽이 어두워진다', d1.share > 0.006 && d1.share > d0.share * 1.8 && d1.left > 20 && d1.right > 20 && d1.keep < 0.55, { 안경: d0, 선글라스: d1 });
  await shot('7sun');
  await page.click('#hudSun'); await page.waitForTimeout(600); await face();
  v = await view(); w = await wv();
  const d2 = await darkSun();
  ok('렌즈 색 단추를 누르면 다음 색(브라운)으로 바뀐다', v.label === '오벌 뿔테 · 브라운 렌즈' && d2.rb > d1.rb * 1.15, { label: v.label, smoke: d1.rb, brown: d2.rb });
  ok('고른 테의 그림만 그 렌즈 색으로 다시 그린 그림이 되고 나머지는 제품 사진 그대로', w.photos.filter(Boolean).length === 3 && w.pics.every(n => n > 2000), { photos: w.photos, pics: w.pics });
  // 더보기의 선글라스 렌즈 칸: 색과 농도
  await page.click('#hudMore'); await page.waitForTimeout(700);
  w = await wv();
  ok('더보기에 선글라스 렌즈 칸이 있고 지금 렌즈를 보여 준다', w.card && w.now === '브라운 80%' && /브라운\*/.test(w.picks) && w.dens === '80/80%', { now: w.now, picks: w.picks, dens: w.dens });
  await page.evaluate(() => { const r = document.getElementById('sunDens'); r.value = '40'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.waitForTimeout(600); await face();
  w = await wv();
  const d3 = await darkSun();
  ok('농도를 40%로 낮추면 렌즈가 밝아진다', w.now === '브라운 40%' && d3.keep > d2.keep + 0.15, { now: w.now, before: d2.keep, after: d3.keep });
  await page.click('#sunPicks [data-tint=""]'); await page.waitForTimeout(500);
  w = await wv();
  ok('처음 렌즈를 누르면 그 테에 처음 들어 있던 색과 농도로 돌아간다', w.now === '스모크 80%' && /처음 렌즈\*/.test(w.picks), { now: w.now, picks: w.picks });
  await page.click('#sheetClose'); await page.waitForTimeout(500);
  // 안경으로 돌아가면 쓰던 안경테가 그대로, 다시 선글라스로 가면 쓰던 선글라스가 그대로
  await page.click('#wearTabs [data-wear="glasses"]'); await page.waitForTimeout(900); await face();
  w = await wv(); v = await view();
  const d4 = await dark();
  ok('안경을 누르면 매장 안경테 8종과 쓰던 테로 돌아온다', w.wear === 'glasses' && v.rail.split(' ').length === 8 && v.rail.replace(/#\d/g, '').split(' ').sort().join() === glassesRail.replace(/#\d/g, '').split(' ').sort().join() && NAMES.includes(v.label) && !w.sun && w.railName === '매장 안경테', v.rail + ' / ' + v.label);
  ok('안경으로 돌아오면 렌즈는 다시 맑다', d4.share < d1.share * 0.6, { 안경: d4.share, 선글라스: d1.share });
  await page.click('#wearTabs [data-wear="sun"]'); await page.waitForTimeout(900);
  v = await view();
  ok('다시 선글라스를 누르면 쓰던 선글라스가 그대로', /g1(#\d)?\*/.test(v.rail) && v.label === '오벌 뿔테 · 스모크 렌즈', v.rail + ' / ' + v.label);
  await page.click('#wearTabs [data-wear="glasses"]'); await page.waitForTimeout(600);
  console.log('끝:', JSON.stringify(await stats()));
  console.log(logs.join('\n') || 'no console errors');
  if (logs.some(l => /pageerror|\[error\]/.test(l))) fail++;
  await browser.close();
  if (fail) { console.log(fail + '개 실패'); process.exit(1); }
})().catch(e => { console.error('FAILED', e); process.exit(1); });
