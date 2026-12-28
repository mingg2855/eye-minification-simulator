// 새 화면: 더보기 → 관리자 → "새 안경 등록" 시험. node newui_reg.js [phone|pc]   (URL=<주소> 로 다른 주소, OFFLINE=1 이면 인터넷을 끊고)
// 시험에 쓰는 안경 사진은 이 파일이 그 자리에서 그린 그림이다(남의 제품 사진을 쓰지 않는다).
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', file = process.argv[3] || (phone ? '/tmp/cam/phone720.mjpeg' : '/tmp/cam/fake.mjpeg'), tag = phone ? 'phone' : 'pc';
  let fail = 0;
  const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 760 } : { width: 1366, height: 768 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone });
  if (process.env.OFFLINE) await ctx.setOffline(true);          // 한 파일판을 인터넷 없이 열어 볼 때
  const page = await ctx.newPage();
  if (phone) await page.addInitScript(() => { const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md); md.getUserMedia = () => orig({ video: true, audio: false }); });
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/404|XNNPACK|TensorFlow Lite/.test(m.text())) logs.push('[console] ' + m.text()); });
  page.on('request', r => { if (process.env.OFFLINE && /^https?:/.test(r.url())) logs.push('[바깥 주소를 불렀다] ' + r.url().slice(0, 120)); });
  const shot = async name => { await page.screenshot({ path: 'out/nur_' + tag + '_' + name + '.png' }); };
  const boot = async () => { await page.waitForFunction(() => document.getElementById('boot').classList.contains('out'), null, { timeout: 120000 });
    await page.waitForFunction(() => !!document.querySelector('#hudRail em'), null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(700); };
  /* 그 자리에서 그린 안경 사진: 밝은 바탕에 둥근 네모 테 두 개와 코걸이, 엔드피스. kind: clear(투명 렌즈) / sun(색 렌즈) / blank(안경 없음) / busy(무늬 바탕) */
  const picture = kind => page.evaluate(kind => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 800;
    const x = c.getContext('2d');
    x.fillStyle = '#F4F3F0'; x.fillRect(0, 0, 1200, 800);
    if (kind === 'busy') { for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#F4F3F0' : '#59636B'; x.fillRect(i * 100, j * 100, 100, 100); } }
    const box = (cx, w, h, r) => { x.beginPath(); x.roundRect(cx - w / 2, 400 - h / 2, w, h, r); x.fill(); };
    if (kind !== 'blank') {
      x.fillStyle = '#1B1B1E';
      [-185, 185].forEach(d => box(600 + d, 336, 256, 88));          // 테(렌즈 구멍보다 18화소 넓게)
      x.fillRect(560, 352, 80, 26);                                   // 코걸이
      x.fillRect(225, 340, 40, 24); x.fillRect(935, 340, 40, 24);     // 엔드피스
      x.fillStyle = kind === 'sun' ? '#3A3F45' : (kind === 'busy' ? '#59636B' : '#F4F3F0');
      [-185, 185].forEach(d => box(600 + d, 300, 220, 70));           // 렌즈
    }
    return c.toDataURL('image/png');
  }, kind).then(u => Buffer.from(u.split(',')[1], 'base64'));
  const pick = async kind => {
    await page.setInputFiles('#newFile', { name: kind + '.png', mimeType: 'image/png', buffer: await picture(kind) });
    await page.waitForFunction(() => { const t = document.getElementById('newSay').textContent; return t && !/읽는 중/.test(t); }, null, { timeout: 15000 });
    await page.waitForTimeout(150);
  };
  const form = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
    const c = $('newPreview'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let dark = 0, skin = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] < 70 && d[i + 1] < 70 && d[i + 2] < 75) dark++; else if (Math.abs(d[i] - 217) < 12 && Math.abs(d[i + 1] - 174) < 12 && Math.abs(d[i + 2] - 148) < 12) skin++; }
    const mid = (X, Y) => { const k = (Y * c.width + X) * 4; return [d[k], d[k + 1], d[k + 2]]; };
    return { open: vis($('newForm')), say: $('newSay').textContent, size: $('newSize').textContent, kind: ($('newKind').querySelector('[aria-pressed="true"]') || { getAttribute: () => '' }).getAttribute('data-kind'),
      short: $('newShort').value, name: $('newName').value, price: $('newPrice').value, lens: $('newLens').value, color: $('newColor').value, colors: $('newColor').options.length,
      dark: +(dark / (c.width * c.height)).toFixed(3), skin: +(skin / (c.width * c.height)).toFixed(3), lensPx: mid(Math.round(c.width * 0.3), Math.round(c.height / 2)), w: Math.round(c.getBoundingClientRect().width) };
  });
  const state = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), on = document.querySelector('#hudRail [aria-pressed="true"]');
    let st = null; try { st = JSON.parse(localStorage.getItem('eyeMinifSim.customFrames') || 'null'); } catch (e) {}
    return { wear: document.documentElement.getAttribute('data-wear'), rail: Array.from($('hudRail').children).map(b => b.getAttribute('data-id')), on: on && on.getAttribute('data-id'), label: $('hudLabel').textContent,
      admin: Array.from($('adminList').children).map(d => d.getAttribute('data-id') + ':' + d.querySelector('[data-k="name"]').value + ':' + d.querySelector('[data-k="price"]').value + (d.querySelector('[data-k="del"]') ? ':del' : '')),
      say: $('adminSay').textContent, stored: st && { n: st.n, ids: st.list.map(p => p && p.id), bytes: JSON.stringify(st).length },
      shop: window.Shop.LIST.length, sun: window.Sun.LIST.length };
  });
  const openAdmin = async () => {
    await page.click('#hudMore'); await page.waitForTimeout(700);
    await page.evaluate(() => { const d = document.getElementById('adminCard'); d.open = true; d.scrollIntoView({ block: 'start' }); });
    await page.fill('#adminPw', '0000'); await page.press('#adminPw', 'Enter'); await page.waitForTimeout(300);
    await page.evaluate(() => document.getElementById('adminNew').scrollIntoView({ block: 'start' }));
  };

  await page.goto(process.env.URL || 'http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await boot();
  let s = await state();
  ok('처음에는 등록한 안경이 없다(안경 8, 선글라스 4)', s.shop === 8 && s.sun === 4 && s.rail.length === 8 && !s.stored, [s.shop, s.sun, s.stored]);
  await openAdmin();
  let f = await form();
  ok('관리자 칸을 열면 새 안경 등록 칸이 있고, 양식은 사진을 고르기 전에는 접혀 있다', !f.open && f.colors >= 16 && (await page.isVisible('#adminNew')), f.colors);

  // 1. 안 되는 사진: 알맞은 까닭을 말하고 양식은 열리지 않는다
  await pick('blank'); f = await form();
  ok('안경이 없는 사진: 못 찾았다고 알린다', !f.open && /찾지 못했어요/.test(f.say), f.say);
  await pick('busy'); f = await form();
  ok('무늬 바탕 사진: 바탕을 바꿔 달라고 알린다', !f.open && /바탕/.test(f.say), f.say);
  s = await state();
  ok('안 된 사진은 등록되지 않는다', s.shop === 8 && s.sun === 4 && !s.stored);

  // 2. 되는 사진: 미리 보기, 잰 크기, 알아서 채운 값
  await pick('clear'); f = await form();
  const m1 = /렌즈 가로 ([\d.]+) · 세로 ([\d.]+) · 브리지 ([\d.]+) mm/.exec(f.size) || [];
  ok('밝은 바탕의 정면 사진: 양식이 열리고 오려 냈다고 알린다', f.open && /오려 냈어요/.test(f.say), f.say);
  ok('잰 크기(전체 폭 140 mm 로 어림): 렌즈 가로 56, 세로 41, 브리지 13 근처', Math.abs(m1[1] - 56) < 1.6 && Math.abs(m1[2] - 41.1) < 1.6 && Math.abs(m1[3] - 13.1) < 1.6 && /어림했어요/.test(f.size), f.size);
  ok('종류는 안경, 테 색은 블랙, 이름은 알아서 "블랙 뿔테"', f.kind === 'glasses' && f.color === 'black' && f.short === '블랙 뿔테', [f.kind, f.color, f.short]);
  ok('미리 보기: 얼굴색 바탕에 검은 테가 그려지고 렌즈 자리는 비어 있다', f.dark > 0.03 && f.skin > 0.5 && Math.abs(f.lensPx[0] - 217) < 14, { dark: f.dark, skin: f.skin, lens: f.lensPx });
  await shot('1form');
  await page.fill('#newLens', '500'); await page.dispatchEvent('#newLens', 'change'); await page.waitForTimeout(200);
  ok('렌즈 가로에 엉뚱한 값을 넣으면 알려 주고 그대로 둔다', /30에서 70/.test((await form()).say));
  await page.fill('#newLens', '50'); await page.dispatchEvent('#newLens', 'change'); await page.waitForTimeout(500);
  f = await form();
  const m2 = /렌즈 가로 ([\d.]+) · 세로 ([\d.]+) · 브리지 ([\d.]+) mm/.exec(f.size) || [];
  ok('렌즈 가로 50 을 넣으면 그 값에 맞춰 다시 잰다(세로 36.7, 브리지 11.7 근처)', +m2[1] === 50 && Math.abs(m2[2] - 36.7) < 1.2 && Math.abs(m2[3] - 11.7) < 1.2 && /맞췄어요/.test(f.size), f.size);
  await page.selectOption('#newColor', 'tortoise'); await page.waitForTimeout(150);
  ok('테 색을 바꾸면 알아서 지은 이름도 따라 바뀐다', (await form()).short === '호피 뿔테');
  await page.selectOption('#newColor', 'black');
  await page.fill('#newName', '시험 등록테 T-1'); await page.fill('#newPrice', '99,000원');

  // 3. 등록: 고르는 줄에 붙고, 바로 쓰고, 이 기기에 저장된다
  await page.click('#newAdd'); await page.waitForTimeout(700);
  f = await form(); s = await state();
  ok('등록하면 알리고 양식은 접힌다', !f.open && /등록했어요/.test(f.say) && !/저장하지 못/.test(f.say), f.say);
  ok('고르는 줄에 9번째로 붙고 바로 쓴다', s.rail.length === 9 && s.rail.indexOf('c1') >= 0 && s.on === 'c1' && s.label === '블랙 뿔테', [s.rail, s.on, s.label]);
  ok('관리자 목록에도 나오고 삭제 단추가 있다(처음부터 있던 테에는 없다)', s.admin.length === 13 && s.admin.filter(r => /:del$/.test(r)).join() === 'c1:시험 등록테 T-1:99000:del', s.admin.filter(r => /^c|:del$/.test(r)));
  ok('이 기기에 저장된다', s.stored && s.stored.ids.join() === 'c1' && s.stored.n === 2, s.stored);
  const worn = await page.evaluate(() => { const fr = window.Frames.byId('c1'), p = window.Shop.byId('c1'); return { tex: !!(fr.tex && fr.tex.img), sh: !!(fr.tex.sh && fr.tex.sh.img), A: p.A, DBL: p.DBL, est: p.est, total: p.total, custom: p.custom, n: p.contour.length, thumb: p.thumb.slice(0, 22) }; });
  ok('등록한 테: 오려 낸 그림과 그림자, 렌즈 모양 96점, 고르는 줄 사진이 있다', worn.tex && worn.sh && worn.A === 50 && worn.est && worn.custom && worn.n === 96 && /^data:image\/jpeg/.test(worn.thumb), worn);
  await shot('2added');
  await page.click('#sheetClose'); await page.waitForTimeout(700);
  await shot('3worn');
  let open = false;
  for (let i = 0; i < 5 && !open; i++) { await page.click('#hudShot'); await page.waitForTimeout(500); open = await page.evaluate(() => !document.getElementById('shotPanel').hidden); if (!open) await page.waitForTimeout(800); }
  const pn = await page.evaluate(() => { const $ = id => document.getElementById(id); return { name: $('shotName').textContent, kind: $('shotKind').textContent, price: $('shotPrice').textContent, pic: ($('shotPic').getAttribute('src') || '').slice(0, 22) }; });
  ok('찍은 뒤 화면에 등록한 제품명·크기·가격·사진이 나온다', open && pn.name === '시험 등록테 T-1' && /^블랙 뿔테 · 렌즈 가로 약 50 · 브리지 약 12 mm$/.test(pn.kind) && pn.price === '99,000원' && /^data:image\/jpeg/.test(pn.pic), pn);
  await shot('4shot');
  await page.click('#shotBack'); await page.waitForTimeout(300);

  // 4. 다시 열어도 남아 있다
  await page.reload({ waitUntil: 'load' });
  await boot();
  await page.waitForFunction(() => { const fr = window.Frames.byId('c1'); return !!(fr && fr.tex && fr.tex.img); }, null, { timeout: 10000 }).catch(() => {});
  s = await state();
  const again = await page.evaluate(() => { const fr = window.Frames.byId('c1'), b = document.querySelector('#hudRail [data-id="c1"] img'); return { id: fr.id, tex: !!(fr.tex && fr.tex.img && fr.tex.img.naturalWidth > 0), pic: !!b && /^data:image\/jpeg/.test(b.getAttribute('src')) }; });
  ok('다시 열어도 고르는 줄에 있고 그림도 풀린다', s.rail.length === 9 && s.rail.indexOf('c1') >= 0 && again.id === 'c1' && again.tex && again.pic, [s.rail, again]);
  await page.click('#hudRail [data-id="c1"]'); await page.waitForTimeout(400);
  ok('다시 연 뒤에도 골라서 쓸 수 있다', (await state()).on === 'c1');

  // 5. 색 렌즈 사진은 선글라스로
  await openAdmin();
  await pick('sun'); f = await form();
  ok('색이 있는 렌즈의 사진은 선글라스로 골라 둔다', f.open && f.kind === 'sun' && /선글라스로/.test(f.say) && f.short === '블랙 선글라스', [f.kind, f.say, f.short]);
  ok('선글라스 미리 보기: 렌즈 자리에 색이 입혀진다', f.lensPx[0] < 190 && f.lensPx[0] > 20, f.lensPx);
  await shot('5sunform');
  await page.click('#newKind [data-kind="glasses"]'); await page.waitForTimeout(150);
  f = await form();
  ok('안경으로 바꾸면 렌즈 색이 빠지고 이름도 바뀐다', f.kind === 'glasses' && Math.abs(f.lensPx[0] - 217) < 14 && f.short === '블랙 뿔테', [f.kind, f.lensPx, f.short]);
  await page.click('#newKind [data-kind="sun"]'); await page.waitForTimeout(150);
  await page.click('#newAdd'); await page.waitForTimeout(900);
  s = await state();
  ok('선글라스로 등록하면 선글라스 줄로 넘어가서 바로 쓴다', s.wear === 'sun' && s.rail.length === 5 && s.on === 'c2' && /^블랙 선글라스 · .+ 렌즈$/.test(s.label) && s.stored.ids.join() === 'c1,c2', [s.wear, s.rail, s.on, s.label, s.stored]);
  await page.evaluate(() => document.getElementById('adminNew').scrollIntoView({ block: 'start' }));

  // 6. 삭제: 두 번 눌러야 지우고, 쓰고 있던 테면 다른 테로 바꾼다
  const del = id => '#adminList [data-id="' + id + '"] [data-k="del"]';
  await page.click(del('c2')); await page.waitForTimeout(150);
  ok('삭제는 한 번 더 눌러야 지운다', /한 번 더/.test(await page.textContent(del('c2'))) && (await state()).sun === 5);
  await page.click(del('c2')); await page.waitForTimeout(600);
  s = await state();
  ok('쓰고 있던 선글라스를 지우면 다른 선글라스로 바뀌고 줄에서 빠진다', s.sun === 4 && s.rail.length === 4 && s.rail.indexOf('c2') < 0 && /^g\d$/.test(s.on) && /지웠어요/.test(s.say) && s.stored.ids.join() === 'c1', [s.rail, s.on, s.say, s.stored]);
  await page.click(del('c1')); await page.waitForTimeout(150); await page.click(del('c1')); await page.waitForTimeout(600);
  s = await state();
  ok('안경도 지우면 목록과 저장소에서 빠진다(번호는 다시 쓰지 않는다)', s.shop === 8 && s.admin.length === 12 && s.stored.ids.length === 0 && s.stored.n === 3, [s.shop, s.admin.length, s.stored]);
  await page.click('#sheetClose'); await page.waitForTimeout(600);
  await page.click('#wearTabs [data-wear="glasses"]'); await page.waitForTimeout(700);
  s = await state();
  ok('안경 줄로 돌아오면 처음 8종만 있고 그중 하나를 쓰고 있다', s.wear === 'glasses' && s.rail.length === 8 && /^s\d$/.test(s.on), [s.rail, s.on]);

  // 7. 저장소에 엉뚱한 값이 있어도 열린다
  await page.evaluate(() => localStorage.setItem('eyeMinifSim.customFrames', JSON.stringify({ n: 9, list: [{ id: 'c7', wear: 'glasses', model: '<img src=x onerror=alert(1)>', A: 50, B: 40, DBL: 18, total: 140, contour: 'x', tex: { src: 'https://example.com/a.png' } }, 7, null] })));
  await page.reload({ waitUntil: 'load' });
  await boot();
  s = await state();
  ok('저장소의 값이 맞지 않으면 버리고 그대로 열린다', s.shop === 8 && s.rail.length === 8, [s.shop, s.rail.length]);

  console.log(logs.length ? logs.join('\n') : 'no console errors');
  if (logs.length) fail++;
  console.log(fail ? fail + '개 실패' : '모두 통과');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
