// 새 화면: 찍은 뒤 화면(얼굴과 안경만 크게 + 안경 사진·제품명·가격)과 더보기의 관리자 칸 시험. node newui_shot.js [phone|pc] [mjpeg]   (URL=<주소> 로 다른 주소)
// 휴대폰 시험은 실제 휴대폰처럼 세로로 긴 영상(9:16)을 그대로 받게 한다(크롬의 가짜 카메라는 요청한 크기에 맞춰 영상을 잘라 버린다).
const { chromium } = require('playwright-core');
(async () => {
  const phone = process.argv[2] !== 'pc', file = process.argv[3] || (phone ? '/tmp/cam/phone720.mjpeg' : '/tmp/cam/fake.mjpeg'), tag = phone ? 'phone' : 'pc';
  let fail = 0;
  const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 760 } : { width: 1366, height: 768 }, deviceScaleFactor: phone ? 2 : 1, hasTouch: phone, isMobile: phone, acceptDownloads: true });
  const page = await ctx.newPage();
  if (phone) await page.addInitScript(() => { const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md); md.getUserMedia = () => orig({ video: true, audio: false }); });
  const logs = [];
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/404|XNNPACK|TensorFlow Lite/.test(m.text())) logs.push('[console] ' + m.text()); });
  const shot = async name => { await page.screenshot({ path: 'out/nus_' + tag + '_' + name + '.png' }); };
  const boot = async () => { await page.waitForFunction(() => document.getElementById('boot').classList.contains('out'), null, { timeout: 120000 });
    await page.waitForFunction(() => !!document.querySelector('#hudRail em'), null, { timeout: 20000 }).catch(() => {});      // 톤은 로딩 화면이 걷힌 뒤에 잰다. 줄이 설 때까지 기다린다
    await page.waitForTimeout(700); };
  const sig = () => page.evaluate(() => { const c = document.getElementById('cvAfter'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let hsh = 0; for (let i = 0; i < d.length; i += 97) hsh = (hsh * 31 + d[i]) >>> 0; return hsh; });
  const panel = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0, box = el => { const b = el.getBoundingClientRect(); return { y: Math.round(b.top), h: Math.round(b.height), w: Math.round(b.width) }; };
    const on = document.querySelector('#hudRail [aria-pressed="true"]'), id = on && on.getAttribute('data-id'), p = id && window.Shop.byId(id);
    return { open: vis($('shotPanel')), flag: document.documentElement.getAttribute('data-shot'), id: id, name: $('shotName').textContent, kind: $('shotKind').textContent,
      tone: vis($('shotTone')) ? $('shotTone').textContent : '', rank: on && on.querySelector('em') ? on.querySelector('em').textContent : '', price: $('shotPrice').textContent, line: $('shotLine').textContent,
      pic: vis($('shotPic')) ? ($('shotPic').getAttribute('src') || '').slice(0, 22) : '', picSame: !!on && on.querySelector('img') && on.querySelector('img').getAttribute('src') === $('shotPic').getAttribute('src'),
      base: p && { name: p.brand + ' ' + p.model, short: p.short, price: p.price, A: p.A, DBL: p.DBL, est: !!p.est }, box: vis($('shotPanel')) ? box($('shotPanel')) : null, vh: innerHeight, vw: innerWidth,
      hidden: ['hudBottom', 'hudRxBox'].map(i => getComputedStyle($(i)).visibility).join(), save: vis($('shotSave')), back: vis($('shotBack')), note: $('shotNote').textContent, verdict: vis($('verdict')),
      cv: { w: $('cvAfter').width, h: $('cvAfter').height }, pane: { w: $('paneAfter').clientWidth, h: $('paneAfter').clientHeight }, side: $('viewer').getAttribute('data-mode') === 'side', chip: vis($('liveChip')) };
  });
  const admin = () => page.evaluate(() => {
    const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
    return { lock: vis($('adminLock')), body: vis($('adminBody')), msg: $('adminMsg').textContent, say: $('adminSay').textContent, items: $('adminList').children.length,
      rows: Array.from($('adminList').children).map(d => d.getAttribute('data-id') + ':' + d.querySelector('[data-k="name"]').value + ':' + d.querySelector('[data-k="price"]').value) };
  });
  // 얼굴을 못 찾는 동안에는 찍히지 않는다(시험 영상에는 얼굴이 없는 구간이 있다). 얼굴이 돌아올 때까지 몇 번 더 눌러 본다
  const shoot = async () => { for (let i = 0; i < 5; i++) { await page.click('#hudShot'); await page.waitForTimeout(450); if ((await panel()).open) return true; await page.waitForTimeout(800); } return false; };
  const won = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';

  await page.goto(process.env.URL || 'http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await boot();
  const cam = await page.evaluate(() => { const s = window.Live.stats(); return s && s.width + 'x' + s.height; });
  console.log('카메라 ' + cam);

  // 1. 찍기 전: 화면은 움직이고, 아래 단추 묶음은 화면의 30% 아래
  const lay = await page.evaluate(() => { const r = document.getElementById('hudRail').getBoundingClientRect(), t = document.getElementById('hudTone'), tb = t.getClientRects().length ? t.getBoundingClientRect() : r;      // 톤 한 줄이 보이면 거기부터 센다
    return { top: Math.round(Math.min(r.top, tb.top)), vh: innerHeight, tone: t.textContent }; });
  ok('아래 단추 묶음(톤 한 줄부터)은 화면 높이의 30% 아래', lay.vh - lay.top < lay.vh * 0.3, lay);
  const a1 = await sig(); await page.waitForTimeout(500); const a2 = await sig();
  ok('찍기 전에는 화면이 움직인다', a1 !== a2);
  let p = await panel();
  ok('찍기 전에는 안경 정보 화면이 없다', !p.open && !p.flag);
  ok("왼쪽 위의 '실시간' 문구는 없고, 결과 알약은 보인다", !p.chip && p.verdict);
  const full = p.cv, frame = await page.evaluate(() => { const st = window.Live.stats(); return { w: st.width, h: st.height }; });

  // 2. 찍기: 화면이 멈추고 단추들이 있던 자리에 고른 안경의 사진·제품명·가격
  await shoot();
  p = await panel();
  ok('찍으면 안경 정보 화면이 뜬다', p.open && p.flag === '1' && p.back, { name: p.name, kind: p.kind, price: p.price });
  ok('제품명은 고른 테의 것', p.base && p.name === p.base.name, [p.name, p.base && p.base.name]);
  const sizeOf = b => b.est ? '렌즈 가로 약 ' + Math.round(b.A) + ' · 브리지 약 ' + Math.round(b.DBL) + ' mm' : '렌즈 가로 ' + b.A + ' · 브리지 ' + b.DBL + ' mm';     // 어림한 치수는 '약'과 1 mm 단위
  ok('간단한 이름과 크기가 글로 같이 나온다(□ 표기는 쓰지 않는다)', p.base && p.kind === p.base.short + ' · ' + sizeOf(p.base) && p.kind.indexOf('□') < 0, p.kind);
  ok('추천 순위는 톤 이름과 함께 꼬리표로 나온다(순위 밖의 테면 꼬리표가 없다)', p.rank ? new RegExp('^((봄 웜|여름 쿨|가을 웜|겨울 쿨) 톤 )?추천 ' + p.rank + '위$').test(p.tone) && !/추천/.test(p.kind) : p.tone === '', [p.tone, p.rank, lay.tone]);
  ok('가격표가 읽힌 테면 가격이, 아니면 빈칸', p.base && p.price === (p.base.price ? won(p.base.price) : ''), [p.price, p.base && p.base.price]);
  ok('안경 사진은 고르는 줄의 사진과 같다', /^data:image\//.test(p.pic) && p.picSame, p.pic);
  ok('도수와 결과 한 줄이 같이 나온다', /^도수 .+ · 눈/.test(p.line), p.line);
  ok('아래 단추들과 도수 막대는 숨는다(자리만 남김)', p.hidden === 'hidden,hidden', p.hidden);
  ok('정보 칸은 화면 아래쪽에 붙어 있다', p.box && p.box.y + p.box.h > p.vh - 30 && p.box.h < p.vh * 0.42, p.box);
  ok('그림에는 얼굴과 안경만: 결과 알약도 숨는다(같은 문장이 정보 칸에 있다)', !p.verdict);
  // 멈춘 장면에서 얼굴 둘레만 크게 그린다: 그린 범위가 장면보다 좁고, 모양은 정보 칸 위쪽(한 장) 또는 칸 전체(나란히)에 맞는다
  const wantAr = p.side ? p.pane.w / p.pane.h : p.pane.w / (p.pane.h - p.box.h + 24), gotAr = p.cv.w / p.cv.h;
  ok('찍으면 얼굴 둘레만 크게 보인다', p.cv.w < frame.w * 0.8 && p.cv.w >= Math.min(frame.w, frame.h) / 3 - 2 && Math.abs(gotAr / wantAr - 1) < 0.02, { frame, drawn: p.cv, ar: +gotAr.toFixed(3), want: +wantAr.toFixed(3) });
  const b1 = await sig(); await page.waitForTimeout(700); const b2 = await sig();
  ok('찍은 뒤에는 화면이 멈춰 있다', b1 === b2);
  await shot('1shot');

  // 3. 사진 저장: 안경 쓴 얼굴 사진 한 장이 내려받아진다
  if (p.save) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#shotSave')]);
    const path = 'out/nus_' + tag + '_card.png';
    await dl.saveAs(path);
    await page.waitForTimeout(300);
    const png = require('fs').readFileSync(path), pw = png.readUInt32BE(16), phh = png.readUInt32BE(20);     // PNG 머리말의 가로·세로
    ok('사진 저장을 누르면 사진을 내려받는다', dl.suggestedFilename() === 'eye-size-preview.png' && png.length > 50000, dl.suggestedFilename());
    ok('저장한 사진은 안경 쓴 얼굴만(4:5 한 장. 쓰기 전·후 카드가 아니다)', pw >= 720 && pw <= 1600 && Math.abs(pw / phh - 0.8) < 0.01, { w: pw, h: phh });
    ok('저장했다고 그 칸에 알린다', /사진을 저장했어요/.test((await panel()).note));
  } else ok('저장 단추가 보인다', false);

  // 4. 다시 찍기 / Esc
  await page.click('#shotBack');
  await page.waitForTimeout(600);
  p = await panel();
  ok('다시 찍기를 누르면 카메라 화면으로 돌아온다', !p.open && !p.flag && p.hidden === 'visible,visible' && p.verdict);
  ok('돌아오면 다시 장면 전체를 보여 준다(확대 없음)', p.cv.w === full.w && p.cv.h === full.h, { now: p.cv, before: full });
  const c1 = await sig(); await page.waitForTimeout(500); const c2 = await sig();
  ok('돌아오면 화면이 다시 움직인다', c1 !== c2);
  await shoot();
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok('Esc 로도 닫힌다', !(await panel()).open);

  // 5. 관리자 칸: 틀린 비밀번호, 맞는 비밀번호, 제품명·가격·사진 고치기
  const id = p.id;
  await page.click('#hudMore'); await page.waitForTimeout(700);
  await page.evaluate(() => { const d = document.getElementById('adminCard'); d.open = true; d.scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(300);
  let a = await admin();
  ok('관리자 칸은 잠겨 있다', a.lock && !a.body && a.items === 0, a);
  await page.fill('#adminPw', '1234'); await page.click('#adminGo'); await page.waitForTimeout(200);
  a = await admin();
  ok('틀린 비밀번호로는 안 열린다', a.lock && !a.body && /달라요/.test(a.msg), a.msg);
  await page.fill('#adminPw', '0000'); await page.press('#adminPw', 'Enter'); await page.waitForTimeout(300);
  a = await admin();
  ok('0000 을 넣으면 열리고 안경테 8종과 선글라스 4종이 나온다', !a.lock && a.body && a.items === 12 && a.rows.map(r => r.split(':')[0]).join() === 's1,s2,s3,s4,s5,s6,s7,s8,g1,g2,g3,g5', a.rows);
  await shot('2admin');
  const row = '#adminList [data-id="' + id + '"] ';
  await page.fill(row + '[data-k="name"]', '시험 안경 A-100'); await page.dispatchEvent(row + '[data-k="name"]', 'change');
  await page.fill(row + '[data-k="price"]', '123,000원'); await page.dispatchEvent(row + '[data-k="price"]', 'change');
  await page.waitForTimeout(200);
  a = await admin();
  ok('제품명과 가격을 고치면 저장했다고 알린다', /저장했어요/.test(a.say) && a.rows.some(r => r === id + ':시험 안경 A-100:123000'), a.rows.filter(r => r.indexOf(id + ':') === 0));
  const png = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#2255aa'; x.fillRect(0, 0, 1200, 800); x.fillStyle = '#ffcc00'; x.fillRect(300, 250, 600, 300); return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  await page.setInputFiles(row + '[data-k="photo"]', { name: 'frame.png', mimeType: 'image/png', buffer: png });
  await page.waitForFunction(sel => /^data:image\/jpeg/.test(document.querySelector(sel).getAttribute('src') || ''), row + '.admin-pic', { timeout: 10000 });
  ok('사진을 넣으면 그 사진으로 바뀐다', true);
  await page.click('#sheetClose'); await page.waitForTimeout(700);
  a = await admin();
  ok('더보기를 닫으면 관리자 칸은 다시 잠긴다', !a.body && a.items === 0);
  await shoot();
  p = await panel();
  ok('찍은 뒤 화면에 고친 제품명·가격·사진이 보인다', p.name === '시험 안경 A-100' && p.price === '123,000원' && /^data:image\/jpeg/.test(p.pic) && p.picSame, { name: p.name, price: p.price, pic: p.pic });
  await shot('3shot_edited');
  await page.click('#shotBack');

  // 6. 다시 열어도 남아 있고, 처음 값으로 되돌릴 수 있다
  await page.reload({ waitUntil: 'load' });
  await boot();
  await page.evaluate(i => { const b = document.querySelector('#hudRail [data-id="' + i + '"]'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); }, id);
  await page.waitForTimeout(700);
  await shoot();
  p = await panel();
  ok('화면을 다시 열어도 고친 정보가 남아 있다', p.id === id && p.name === '시험 안경 A-100' && p.price === '123,000원', { id: p.id, name: p.name, price: p.price });
  await page.click('#shotBack');
  await page.click('#hudMore'); await page.waitForTimeout(700);
  await page.evaluate(() => { const d = document.getElementById('adminCard'); d.open = true; d.scrollIntoView({ block: 'start' }); });
  await page.fill('#adminPw', '0000'); await page.click('#adminGo'); await page.waitForTimeout(300);
  await page.fill(row + '[data-k="price"]', ''); await page.dispatchEvent(row + '[data-k="price"]', 'change'); await page.waitForTimeout(150);
  const cleared = await page.evaluate(i => { const o = JSON.parse(localStorage.getItem('eyeMinifSim.shopInfo') || '{}'); return o[i] && o[i].price; }, id);
  ok('가격을 지우면 가격 없이 둔다', cleared === '' || cleared === undefined, cleared);
  await page.click('#adminReset'); await page.waitForTimeout(150);
  ok('처음 값으로는 한 번 더 눌러야 지운다', /한 번 더/.test(await page.textContent('#adminReset')) && (await admin()).rows.some(r => r.indexOf(id + ':시험 안경 A-100') === 0));
  await page.click('#adminReset'); await page.waitForTimeout(300);
  a = await admin();
  const kept = await page.evaluate(() => localStorage.getItem('eyeMinifSim.shopInfo'));
  ok('두 번 누르면 처음 값으로 돌아간다', kept === '{}' && !a.rows.some(r => /시험 안경/.test(r)), kept);
  await page.click('#sheetClose'); await page.waitForTimeout(500);

  // 7. 찍은 화면을 띄운 채 화면을 떠났다 돌아오면: 찍은 뒤 화면은 닫히고, 카메라가 다시 켜진다
  const hide = on => page.evaluate(on => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (on ? 'hidden' : 'visible'), configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  await shoot();
  ok('다시 찍힌다', (await panel()).open);
  await hide(true); await page.waitForTimeout(400);
  p = await panel();
  ok('화면을 떠나면 찍은 뒤 화면도 닫힌다', !p.open && !p.flag);
  await hide(false);
  await page.waitForFunction(() => { const st = window.Live.stats(); return st && st.frames > 10 && document.getElementById('gate').hidden; }, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  p = await panel();
  ok('돌아오면 카메라 화면(장면 전체)', !p.open && p.hidden === 'visible,visible' && p.cv.w === full.w && p.cv.h === full.h, p.cv);
  await shoot();
  ok('돌아온 뒤에도 찍힌다', (await panel()).open);
  await page.click('#shotBack');

  // 8. 선글라스(12/28): 선글라스를 쓰고 찍으면 정보 칸에 선글라스 그림·이름·렌즈 색이 나오고, 저장한 사진에도 어두운 렌즈가 담긴다
  await page.waitForTimeout(500);
  const eyeBand = buf => page.evaluate(async b64 => {         // 저장한 사진을 가로 띠(가로 가운데 60%, 높이 25%)로 훑어 띠마다 어두운 화소의 몫을 낸다. 얼굴이 화면 위쪽에 있으면 눈이 사진 위쪽에 오므로 띠를 5%씩 내려 가며 본다
    const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
    const W = 200, H = Math.round(200 * im.height / im.width), c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, out = [];
    for (let top = 0.05; top < 0.46; top += 0.05) {
      let n = 0, dark = 0;
      for (let yy = Math.round(H * top); yy < Math.round(H * (top + 0.25)); yy++) for (let xx = Math.round(W * 0.2); xx < Math.round(W * 0.8); xx++) { const i = (yy * W + xx) * 4; n++; if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] < 80) dark++; }
      out.push(+(dark / n).toFixed(3));
    }
    return out;
  }, buf.toString('base64'));
  const glassesDark = await eyeBand(require('fs').readFileSync('out/nus_' + tag + '_card.png'));       // 3번에서 저장한, 안경을 쓴 사진
  await page.click('#wearTabs [data-wear="sun"]'); await page.waitForTimeout(900);
  await page.click('#hudRail [data-id="g2"]'); await page.waitForTimeout(600);
  await page.click('#hudSun'); await page.waitForTimeout(500);                                          // 스모크 → 브라운
  ok('선글라스로 바꾼 뒤에도 찍힌다', await shoot());
  p = await panel();
  const sp = await page.evaluate(() => { const on = document.querySelector('#hudRail [aria-pressed="true"]'), g = window.Sun.byId(on.getAttribute('data-id'));
    return { model: g.model, short: g.short, A: g.A, DBL: g.DBL, thumb: g.thumb, railPic: on.querySelector('img').getAttribute('src'), shotPic: document.getElementById('shotPic').getAttribute('src') || '' }; });
  ok('정보 칸에 선글라스 이름이 나온다', p.id === 'g2' && p.name === sp.model, p.name);
  ok('둘째 줄은 간단한 이름 · 크기 · 렌즈 색과 농도', p.kind === sp.short + ' · 렌즈 가로 약 ' + Math.round(sp.A) + ' · 브리지 약 ' + Math.round(sp.DBL) + ' mm · 브라운 렌즈 60%', p.kind);     // 어림한 치수는 1 mm 단위로 보여 준다
  ok('선글라스 가격은 관리자 칸에서 넣기 전까지 빈칸', p.price === '', p.price);
  ok('선글라스 그림은 고른 렌즈 색으로 다시 그린 그림이고(제품 사진 그대로가 아니다) 고르는 줄의 그림과 같다', /^data:image\/png/.test(sp.shotPic) && sp.shotPic === sp.railPic && sp.shotPic !== sp.thumb, sp.shotPic.slice(0, 22));
  ok('도수와 결과 한 줄은 선글라스에서도 같이 나온다', /^도수 .+ · 눈/.test(p.line), p.line);
  await shot('4sun_shot');
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('#shotSave')]);
  await dl2.saveAs('out/nus_' + tag + '_sun.png'); await page.waitForTimeout(300);
  const png2 = require('fs').readFileSync('out/nus_' + tag + '_sun.png'), sunDark = await eyeBand(png2), sw = png2.readUInt32BE(16), sh = png2.readUInt32BE(20);
  const more = Math.max.apply(null, sunDark.map((v, i) => v - glassesDark[i]));                        // 같은 띠끼리 견줘 가장 많이 어두워진 띠
  ok('저장한 사진(4:5)에도 어두운 렌즈가 담긴다', sw >= 720 && sw <= 1600 && Math.abs(sw / sh - 0.8) < 0.01 && more > 0.12, { w: sw, h: sh, 안경: glassesDark.join(' '), 선글라스: sunDark.join(' '), 차이: +more.toFixed(3) });
  await page.click('#shotBack'); await page.waitForTimeout(600);
  // 관리자 칸에서 선글라스의 제품명·가격도 넣을 수 있다
  await page.click('#hudMore'); await page.waitForTimeout(700);
  await page.evaluate(() => { const d = document.getElementById('adminCard'); d.open = true; d.scrollIntoView({ block: 'start' }); });
  await page.waitForTimeout(300);
  await page.fill('#adminPw', '0000'); await page.press('#adminPw', 'Enter'); await page.waitForTimeout(300);
  const srow = '#adminList [data-id="g2"] ';
  await page.fill(srow + '[data-k="name"]', '시험 선글라스 S-1'); await page.dispatchEvent(srow + '[data-k="name"]', 'change');
  await page.fill(srow + '[data-k="price"]', '89000'); await page.dispatchEvent(srow + '[data-k="price"]', 'change');
  await page.waitForTimeout(200);
  await page.click('#sheetClose'); await page.waitForTimeout(700);
  ok('관리자 칸을 닫은 뒤에도 찍힌다', await shoot());
  p = await panel();
  ok('관리자 칸에서 넣은 선글라스 제품명·가격이 찍은 뒤 화면에 보인다', p.id === 'g2' && p.name === '시험 선글라스 S-1' && p.price === '89,000원', { name: p.name, price: p.price });
  await page.click('#shotBack'); await page.waitForTimeout(400);
  await page.click('#wearTabs [data-wear="glasses"]'); await page.waitForTimeout(600);
  await shoot(); p = await panel();
  ok('안경으로 돌아와 찍으면 다시 안경 정보(렌즈 색 없음)', /^s\d$/.test(p.id) && !/렌즈 \d+%/.test(p.kind) && / mm$/.test(p.kind), p.kind);     // 크기 글("렌즈 가로 …")로 끝나고 렌즈 색 토막은 없다
  await page.click('#shotBack');

  console.log(logs.length ? logs.join('\n') : 'no console errors');
  if (logs.length) fail++;
  console.log(fail ? fail + '개 실패' : '모두 통과');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
