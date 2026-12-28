// 새 화면: 카메라를 못 쓰는 경우의 안내 화면, 사진으로 해 보기, 화면을 떠났다 돌아오기 시험.
// node newui.js [nocam|deny|blocked|play|pending|photo|shortphoto|adjust|away|noface|tonevague|tonefail|tonelight|nohair|nomodule|toneaway|toneshift ...]   (아무것도 안 적으면 전부)
// toneaway, toneshift 는 make_video3.py 로 만든 영상을 쓴다(AWAY=, SHIFT= 로 다른 파일을 줄 수 있다. 기본 /tmp/cam/away.mjpeg, /tmp/cam/shift.mjpeg)
// photo, shortphoto, adjust 는 W=1366 H=768 처럼 창 크기를 주면 그 크기로 본다(기본은 휴대폰 390×800)
// IMG=<얼굴 사진> 으로 올릴 사진을 정한다(기본: ../dl/testimg/business-person.png). 결과 그림은 out/nu_*.png
const { chromium } = require('playwright-core');
const IMG = process.env.IMG || require('path').join(__dirname, '../dl/testimg/business-person.png');
const URL0 = process.env.URL || 'http://127.0.0.1:8765/index.html';
let fail = 0;
const NAMES = ['검정 메탈', '투명 뿔테', '검정 라운드', '호피 뿔테', '검정 뿔테', '하금테', '갈색 라운드', '스퀘어 메탈'];   // 줄 아래에 나오는 간단한 이름(제품명·가격 대신)
const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + (process.env.CAM || '/tmp/cam/fake.mjpeg')];

async function open(args, init, size, before) {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'].concat(args || []) });
  const ctx = await browser.newContext({ viewport: size || { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: process.env.DARK ? 'dark' : 'light' });
  if (process.env.OFFLINE) await ctx.setOffline(true);          // 한 파일판을 인터넷 없이 열어 볼 때
  const page = await ctx.newPage();
  const logs = [];
  page.on('request', r => { if (process.env.OFFLINE && /^https?:/.test(r.url())) logs.push('[바깥 주소를 불렀다] ' + r.url().slice(0, 120)); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
  page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource|XNNPACK|TensorFlow Lite/.test(m.text())) logs.push('[error] ' + m.text().slice(0, 300)); });
  if (init) await page.addInitScript(init);
  if (before) await before(page);                                 // 주소를 가로채는 등, 열기 전에 해 둘 일
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('t')) { localStorage.clear(); sessionStorage.setItem('t', '1'); } } catch (e) {} });
  const t0 = Date.now();
  await page.goto(URL0, { waitUntil: 'load' });
  return { browser, page, logs, t0 };
}
const view = page => page.evaluate(() => {
  const $ = id => document.getElementById(id), vis = el => !!el && !el.hidden && el.getClientRects().length > 0;
  return {
    boot: !$('boot').classList.contains('out'), note: $('bootNote').textContent,
    gate: vis($('gate')), state: $('gate').getAttribute('data-state'), title: $('gateTitle').textContent, msg: $('gateMsg').textContent,
    gateCam: vis($('gateCam')), gatePhoto: vis($('gatePhoto')), inert: !!$('screen').inert,
    live: window.Live.active(), chip: vis($('busyChip')) ? $('busyChip').textContent : '', sample: vis($('sampleChip')), now: $('photoNow').textContent,
    pills: ['hudCam', 'hudPhoto'].filter(id => vis($(id))).map(id => $(id).textContent),
    line: $('heroPillText').textContent, sub: $('heroPillMm').textContent, rx: $('hudRx').textContent, tone: $('hudTone').textContent,
    rail: Array.from($('hudRail').children).map(b => b.getAttribute('data-id') + (b.querySelector('em') ? '#' + b.querySelector('em').textContent : '') + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(' '),
    label: $('hudLabel').textContent, labelAll: $('hudLabel').parentNode.textContent.trim(), status: $('hudStatus').textContent, swatches: $('hudColors').children.length,
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, flag: localStorage.getItem('eyeMinifSim.camAsk')
  };
});
/* 퍼스널컬러 모듈의 판정을 바꿔 끼운다(색 재기는 그대로 돌리고 결과만 바꾼다). vague: 고른 비중, fail: 못 잼, flicker: 번갈아 웜·쿨 */
const pcWrap = mode => new Function('(' + (function (mode) {
  var real; window.__pcCalls = 0;
  Object.defineProperty(window, 'PersonalColor', { configurable: true, get: function () { return real; }, set: function (v) {
    real = v; var a = v.analyze;
    v.analyze = function (c, g, o) {
      var r = a.call(v, c, g, o), n = window.__pcCalls++;
      if (!r.ok) return r;
      if (mode === 'fail') return { ok: false, why: 'gray' };
      var m = mode === 'vague' ? { spring: 0.24, summer: 0.3, autumn: 0.22, winter: 0.24 }
        : (n % 2 ? { spring: 0.5, summer: 0.1, autumn: 0.3, winter: 0.1 } : { spring: 0.1, summer: 0.3, autumn: 0.1, winter: 0.5 });
      r.mix = m; r.order = Object.keys(m).sort(function (p, q) { return m[q] - m[p]; }); r.warm = m.spring + m.autumn; r.light = m.spring + m.summer; r.unsure = v.unsure(m);
      return r;
    };
  } });
}).toString() + ')(' + JSON.stringify(mode) + ')');
const toneBox = page => page.evaluate(() => {
  const $ = id => document.getElementById(id), q = s => document.querySelector(s), text = s => (q(s) || {}).textContent || '';
  return { now: $('toneNow').textContent, say: text('#toneBody .tone-say'), seen: text('#toneBody .tone-seen'), warn: text('#toneBody .tone-warn'), dots: document.querySelectorAll('#toneBody .tone-seen .dot').length,
    rows: Array.from(document.querySelectorAll('#toneBody .tone-row')).map(r => ({ name: r.querySelector('.tone-name').textContent, pct: parseInt(r.querySelector('.tone-pct').textContent, 10), top: r.getAttribute('data-top') })) };
});
const bootOut = (page, ms) => page.waitForFunction(() => document.getElementById('boot').classList.contains('out'), null, { timeout: ms || 30000 });
/* 톤은 로딩 화면이 걷힌 뒤 얼굴이 보이는 데서 잰다. 재서 줄을 세울 때까지 기다린다 */
const ranked = async (page, ms) => { await page.waitForFunction(() => /순서예요$/.test(document.getElementById('hudTone').textContent) && !!document.querySelector('#hudRail em'), null, { timeout: ms || 20000 }); await page.waitForTimeout(300); };
/* 번호표가 튄 횟수(줄을 새로 세운 횟수)와, 한 번 줄을 세운 뒤에 톤 한 줄이 비거나 '찾는 중'으로 돌아간 횟수를 센다 */
const countFresh = () => { window.__fresh = 0; window.__blank = 0; document.addEventListener('DOMContentLoaded', () => {
  const bottom = document.getElementById('hudBottom'), line = document.getElementById('hudTone'); let had = false;
  new MutationObserver(() => { if (bottom.getAttribute('data-fresh') === '1') window.__fresh++; }).observe(bottom, { attributes: true, attributeFilter: ['data-fresh'] });
  new MutationObserver(() => { const t = line.textContent; if (/순서예요$/.test(t)) had = true; else if (had) window.__blank++; }).observe(line, { childList: true, subtree: true, characterData: true }); }); };
async function upload(page) {
  await page.setInputFiles('#fileInput', IMG);
  await page.waitForFunction(() => /내 사진/.test(document.getElementById('photoNow').textContent), null, { timeout: 150000 });
  await page.waitForTimeout(1200);
}
/* 시험용 사진을 그 자리에서 만든다(브라우저의 캔버스로). box 가 있으면 IMG 에서 그 범위([x, y, 폭, 높이], 원본에 대한 비율)를 오려 내고, 없으면 얼굴이 없는 무늬 그림 */
async function makePng(page, box) {
  const src = box ? 'data:image/' + (/\.jpe?g$/i.test(IMG) ? 'jpeg' : 'png') + ';base64,' + require('fs').readFileSync(IMG).toString('base64') : null;
  const url = await page.evaluate(async ({ src, box }) => {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    if (!src) {
      c.width = 1280; c.height = 720; g.fillStyle = '#5a7896'; g.fillRect(0, 0, 1280, 720); g.strokeStyle = '#c8c8c8'; g.lineWidth = 2;
      for (let i = 0; i < 1280; i += 80) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 720); g.stroke(); }
      for (let j = 0; j < 720; j += 80) { g.beginPath(); g.moveTo(0, j); g.lineTo(1280, j); g.stroke(); }
      return c.toDataURL('image/png');
    }
    const im = new Image(); im.src = src; await im.decode();
    c.width = Math.round(im.naturalWidth * box[2]); c.height = Math.round(im.naturalHeight * box[3]);
    g.drawImage(im, -Math.round(im.naturalWidth * box[0]), -Math.round(im.naturalHeight * box[1]));
    return c.toDataURL('image/png');
  }, { src, box });
  return { name: box ? 'crop.png' : 'pattern.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}
/* 눈 위치 맞추기 화면: 동그라미가 그림(캔버스) 위의 제자리에 있는지. 그림이 칸 안에서 놓인 자리를 캔버스의 object-fit 값으로 셈해서 견준다 */
const rings = page => page.evaluate(() => {
  const $ = id => document.getElementById(id), svg = $('adjustLayer'), cv = $('cvBefore');
  if (!svg || svg.hasAttribute('hidden')) return null;               // SVG 요소에는 hidden 속성값(.hidden)이 없어 속성으로 본다
  const vb = svg.getAttribute('viewBox').split(' ').map(Number), cr = cv.getBoundingClientRect(), cs = getComputedStyle(cv), ar = vb[2] / vb[3];
  let cw = cr.width, ch = cr.width / ar; if (ch > cr.height) { ch = cr.height; cw = ch * ar; }
  const pos = cs.objectPosition.split(' '), at = (v, room) => /%$/.test(v) ? parseFloat(v) / 100 * room : parseFloat(v);
  const fx = at(pos[0], cr.width - cw), fy = at(pos[1], cr.height - ch);
  const out = { mode: $('viewer').getAttribute('data-mode'), sheet: document.documentElement.getAttribute('data-sheet'), pic: [cr.left + fx, cr.top + fy, cw, ch].map(Math.round), bar: Math.round($('adjustBar').getBoundingClientRect().top), list: [] };
  svg.querySelectorAll('.ring').forEach(r => {
    const b = r.getBoundingClientRect(), cx = +r.getAttribute('cx'), cy = +r.getAttribute('cy');
    out.list.push({ x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, wantX: cr.left + fx + (cx - vb[0]) / vb[2] * cw, wantY: cr.top + fy + (cy - vb[1]) / vb[3] * ch });
  });
  return out;
});
const ringsOk = r => !!r && r.list.length === 2 && r.list.every(q => Math.abs(q.x - q.wantX) <= 1.5 && Math.abs(q.y - q.wantY) <= 1.5 && Math.abs(q.w - q.h) <= 1.5 && q.w >= 6);
const ringsSay = r => r && { mode: r.mode, sheet: r.sheet, pic: r.pic, bar: r.bar, list: r.list.map(q => [q.x, q.y, q.wantX, q.wantY, q.w, q.h].map(Math.round).join(',')) };
const noCam = () => { try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch (e) {} };
const sizeArg = () => process.env.W ? { width: +process.env.W, height: +process.env.H } : undefined;
function done(s, name) { ok(name + ': 콘솔 오류 없음', s.logs.length === 0, s.logs.length ? s.logs : undefined); return s.browser.close(); }

const cases = {
  /* 카메라 기능 자체가 없는 곳 */
  async nocam() {
    const s = await open([], () => { try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch (e) {} });
    await bootOut(s.page); const tBoot = Date.now() - s.t0; await s.page.waitForTimeout(900);
    let v = await view(s.page);
    ok('카메라 없음: 로딩 화면이 5초 뒤 곧 걷히고 안내 화면', v.gate && !v.sample && tBoot >= 4900 && tBoot < 6500, { ms: tBoot, title: v.title, msg: v.msg });
    ok('카메라 없음: 쓸 수 없다고 알리고 사진 단추만', v.title === '여기서는 카메라를 쓸 수 없어요' && /사진을 올리면/.test(v.msg) && !v.gateCam && v.gatePhoto && v.inert, v);
    await s.page.screenshot({ path: 'out/nu_nocam_gate.png' });
    const [chooser] = await Promise.all([s.page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), s.page.click('#gatePhoto')]);
    ok('카메라 없음: 사진으로 해 보기를 누르면 사진 고르는 창이 뜬다', !!chooser);
    await upload(s.page);
    v = await view(s.page);
    ok('카메라 없음: 사진을 올리면 안내 화면이 걷힌다', !v.gate && !v.inert && v.now === '내 사진', v.now);
    ok('카메라 없음: 왼쪽 위에는 사진 바꾸기만', v.pills.join('|') === '사진 바꾸기', v.pills);
    const [chooser2] = await Promise.all([s.page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), s.page.click('#hudPhoto')]);
    ok('카메라 없음: 사진 바꾸기를 누르면 사진 고르는 창이 뜬다', !!chooser2);
    await done(s, 'nocam');
  },
  /* 거절(머리 없는 크롬은 묻는 창 없이 바로 거절한다) */
  async deny() {
    const s = await open(['--use-fake-device-for-media-stream']);
    await bootOut(s.page); const tBoot = Date.now() - s.t0; await s.page.waitForTimeout(900);
    let v = await view(s.page);
    ok('거절: 안내 화면에 까닭과 단추 두 개', v.gate && v.title === '카메라를 켜지 못했어요' && /카메라가 막혀 있어요/.test(v.msg) && v.gateCam && v.gatePhoto && !v.sample && !v.live, { ms: tBoot, msg: v.msg });
    await s.page.screenshot({ path: 'out/nu_deny_gate.png' });
    await s.page.click('#gateCam'); await s.page.waitForTimeout(700);
    v = await view(s.page);
    ok('거절: 다시 눌러도 같은 안내', v.gate && v.title === '카메라를 켜지 못했어요' && v.gateCam, v.msg);
    await upload(s.page);
    v = await view(s.page);
    ok('거절: 사진 모드에서는 카메라 켜기와 사진 바꾸기', v.pills.join('|') === '카메라 켜기|사진 바꾸기' && !v.gate, v.pills);
    await s.page.click('#hudCam'); await s.page.waitForTimeout(700);
    v = await view(s.page);
    ok('거절: 사진을 보다가 켜기에 실패하면 사진은 그대로, 까닭은 위에', !v.gate && v.now === '내 사진' && /카메라가 막혀 있어요/.test(v.status), v.status);
    await done(s, 'deny');
  },
  /* Claude 화면이 "여기서는 카메라를 못 쓴다"고 알려 주는 곳(휴대폰 앱) */
  async blocked() {
    const s = await open(FAKE, () => {
      window.__gum = 0;
      const md = navigator.mediaDevices, real = md.getUserMedia.bind(md);
      md.getUserMedia = c => { window.__gum++; return real(c); };
      window.claude = { use: name => Promise.resolve(name === 'permissions' ? { state: () => Promise.resolve('unavailable') } : null) };
    });
    await bootOut(s.page); await s.page.waitForTimeout(900);
    const v = await view(s.page), gum = await s.page.evaluate(() => window.__gum);
    ok('쓸 수 없는 곳: 카메라를 묻지 않고 바로 안내', v.gate && v.title === '여기서는 카메라를 쓸 수 없어요' && !v.gateCam && v.gatePhoto && gum === 0, { gum, title: v.title });
    await done(s, 'blocked');
  },
  /* 허용은 됐지만 단추를 눌러야 영상을 틀어 주는 브라우저 */
  async play() {
    const s = await open(FAKE, () => {
      const real = HTMLMediaElement.prototype.play; let n = 0;
      HTMLMediaElement.prototype.play = function () { if (n++ === 0) { const e = new Error('play() needs a user gesture'); e.name = 'NotAllowedError'; return Promise.reject(e); } return real.apply(this, arguments); };
    });
    await bootOut(s.page); await s.page.waitForTimeout(900);
    let v = await view(s.page);
    ok('영상이 안 틀어짐: 단추를 누르라고 안내', v.gate && /단추를 누르면/.test(v.msg) && v.gateCam && !v.live, v.msg);
    await s.page.click('#gateCam');
    await s.page.waitForFunction(() => { const st = window.Live.stats(); return st && st.frames > 15 && document.getElementById('gate').hidden; }, null, { timeout: 60000 });
    v = await view(s.page);
    ok('영상이 안 틀어짐: 누르면 카메라 화면', v.live && !v.gate && !v.inert);
    await done(s, 'play');
  },
  /* 허용 창에서 답이 오지 않는 경우(앱 안 브라우저 등) */
  async pending() {
    const s = await open(FAKE, () => { navigator.mediaDevices.getUserMedia = () => new Promise(() => {}); });
    await s.page.waitForTimeout(3200);
    let v = await view(s.page);
    ok('답 없음: 로딩 화면에서 허용을 눌러 달라고 알린다', v.boot && /허용을 눌러 주세요/.test(v.note) && /내 기기에서만/.test(v.note), v.note);
    await s.page.screenshot({ path: 'out/nu_pending_boot.png' });
    await bootOut(s.page, 15000); const tBoot = Date.now() - s.t0; await s.page.waitForTimeout(900);
    v = await view(s.page);
    ok('답 없음: 9초쯤에 로딩 화면을 걷고 안내 화면으로', v.gate && v.state === 'starting' && v.title === '카메라를 켜는 중이에요' && /허용/.test(v.msg) && !v.gateCam && v.gatePhoto && tBoot > 8000 && tBoot < 11500, { ms: tBoot, msg: v.msg });
    await s.page.screenshot({ path: 'out/nu_pending_gate.png' });
    await upload(s.page);
    v = await view(s.page);
    ok('답 없음: 기다리는 중에도 사진으로 해 볼 수 있다', !v.gate && v.now === '내 사진' && /#1/.test(v.rail), v.rail);
    await done(s, 'pending');
  },
  /* 사진으로 해 보기: 어울리는 순서, 1위 씌우기, 도수, 직접 고르기, 더보기 */
  async photo() {
    const s = await open([], () => { try { Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }); } catch (e) {} },
      process.env.W ? { width: +process.env.W, height: +process.env.H } : undefined);
    const page = s.page, tag = process.env.W ? process.env.W + 'x' + process.env.H : 'phone';
    await bootOut(page); await page.waitForTimeout(500);
    await upload(page);
    let v = await view(page);
    ok('사진: 어울리는 순서로 줄을 세우고 1위를 씌운다', /^s\d#1\* s\d#2 s\d#3/.test(v.rail) && /^((봄 웜|여름 쿨|가을 웜|겨울 쿨)톤에 어울리는 순서예요|여러 톤에 걸쳐 있어요고루 어울리는 순서예요)$/.test(v.tone), { rail: v.rail, tone: v.tone, label: v.label });
    const tc = await page.evaluate(() => { const $ = id => document.getElementById(id); return { rows: Array.from(document.querySelectorAll('#toneBody .tone-row')).map(r => parseInt(r.querySelector('.tone-pct').textContent, 10)), seen: ($('toneBody').querySelector('.tone-seen') || {}).textContent || '', retry: !$('toneRetry').hidden }; });
    ok('사진: 톤 칸에 네 계절의 비중(합 100%)과 잰 색이 있고, 다시 재기 단추는 없다', tc.rows.length === 4 && tc.rows.reduce((a, b) => a + b, 0) === 100 && /피부/.test(tc.seen) && !tc.retry, tc);
    ok('사진: 줄 아래에는 간단한 이름 하나만', NAMES.includes(v.label) && v.labelAll === v.label, v.labelAll);
    ok('사진: 결과 한 문장', /^눈이 \d\.\d% 작아 보여요$/.test(v.line) && /달라 보여요 · 눈동자 11\.7 → \d+\.\d\smm/.test(v.sub), v.line + ' / ' + v.sub);
    ok('사진: 옆으로 넘치지 않는다', v.sw <= v.cw, { sw: v.sw, cw: v.cw });
    await page.screenshot({ path: 'out/nu_' + tag + '_1photo.png' });
    // 둥근 단추: 올린 사진에서도 고른 안경의 정보가 뜨고, 돌아가기로 닫힌다
    await page.click('#hudShot'); await page.waitForTimeout(400);
    let sp = await page.evaluate(() => { const $ = id => document.getElementById(id), on = document.querySelector('#hudRail [aria-pressed="true"]'), p = on && window.Shop.byId(on.getAttribute('data-id'));
      return { open: !$('shotPanel').hidden, name: $('shotName').textContent, want: p && p.brand + ' ' + p.model, back: $('shotBack').textContent, bottom: getComputedStyle($('hudBottom')).visibility }; });
    ok('사진: 둥근 단추를 누르면 고른 안경 정보가 뜬다', sp.open && sp.name === sp.want && sp.back === '돌아가기' && sp.bottom === 'hidden', sp);
    await page.screenshot({ path: 'out/nu_' + tag + '_1shot.png' });
    await page.click('#shotBack'); await page.waitForTimeout(300);
    sp = await page.evaluate(() => ({ open: !document.getElementById('shotPanel').hidden, bottom: getComputedStyle(document.getElementById('hudBottom')).visibility }));
    ok('사진: 돌아가기를 누르면 원래 화면', !sp.open && sp.bottom === 'visible', sp);
    const first = v.rail;
    // 도수를 0으로: 도수 없음, 그대로
    const box = await page.locator('#hudSlide').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 4); await page.waitForTimeout(900);
    v = await view(page);
    ok('사진: 세로 막대를 맨 아래로', v.rx === '0.00' && v.line === '눈 크기가 거의 그대로예요' && await page.evaluate(() => document.getElementById('hudRxWord').textContent === '도수 없음' && document.getElementById('hudPlus').disabled), v.rx + ' / ' + v.line + ' / ' + v.sub);
    await page.mouse.click(box.x + box.width / 2, box.y + 4); await page.waitForTimeout(900);
    v = await view(page);
    ok('사진: 세로 막대를 맨 위로', v.rx === '\u221212.00' && await page.evaluate(() => document.getElementById('hudMinus').disabled && document.getElementById('heroPill').getAttribute('data-level') === '4'), v.rx + ' / ' + v.line + ' / ' + v.sub);
    await page.screenshot({ path: 'out/nu_' + tag + '_2strong.png' });
    await page.focus('#hudSlide');
    for (let i = 0; i < 32; i++) await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(1400);
    v = await view(page);
    ok('사진: 글쇠로 −4.00까지, 1위 테는 그대로 씌워져 있다', v.rx === '\u22124.00' && /#1\*/.test(v.rail), v.rail);
    // 직접 고르기
    await page.locator('#hudRail button').nth(5).click(); await page.waitForTimeout(800);
    v = await view(page);
    const picked = v.label;
    ok('사진: 여섯 번째 테를 직접 고른다(줄 아래 이름도 그 테로)', /^(\S+ ){5}s\d\*/.test(v.rail) && NAMES.includes(v.label) && v.labelAll === v.label, v.label);
    await page.screenshot({ path: 'out/nu_' + tag + '_3picked.png' });
    // 사진을 다시 올려도(얼굴 색을 다시 재도) 직접 고른 테는 그대로
    await upload(page);
    v = await view(page);
    ok('사진: 다시 올려도 직접 고른 테는 그대로', v.label === picked && /#1/.test(v.rail), v.rail);
    // 더보기: 안경테 칸은 없다(안경테는 화면 아래 줄에서만 고른다)
    await page.click('#hudMore'); await page.waitForTimeout(600);
    const geo = await page.evaluate(() => { const w = document.getElementById('sheet').getBoundingClientRect(), sc = document.getElementById('screen').getBoundingClientRect(); return { sheet: [w.left, w.top, w.width, w.height].map(Math.round), screen: [sc.width, sc.height].map(Math.round), vw: innerWidth, vh: innerHeight }; });
    ok('사진: 더보기가 열린다', geo.sheet[3] > 200 && geo.screen[1] >= 150, geo);
    await page.screenshot({ path: 'out/nu_' + tag + '_4sheet.png' });
    ok('사진: 더보기에 안경테 칸이 없다', await page.evaluate(() => ['frameCard', 'frameGrid', 'colorRow'].every(id => { const e = document.getElementById(id); return !e || e.getClientRects().length === 0; })));
    await page.click('#sheetClose'); await page.waitForTimeout(400);
    v = await view(page);
    ok('사진: 더보기를 닫아도 고른 테는 그대로', v.label === picked && /\*/.test(v.rail), v.label);
    await done(s, 'photo');
  },
  /* 화면을 떠났다가 돌아오기 */
  /* 얼굴이 꽉 찬 낮은 사진: 사진이 화면보다 낮으면 남는 곳은 화면 바탕색 그대로다(전에는 사진의 맨 가장자리 줄을 늘여 채워서 줄무늬가 보였다) */
  async shortphoto() {
    const s = await open([], noCam, sizeArg());
    const page = s.page, tag = process.env.W ? process.env.W + 'x' + process.env.H : 'phone';
    await bootOut(page); await page.waitForTimeout(500);
    await page.setInputFiles('#fileInput', await makePng(page, [0.30, 0.06, 0.45, 0.285]));
    await page.waitForFunction(() => /내 사진/.test(document.getElementById('photoNow').textContent), null, { timeout: 150000 });
    await page.waitForTimeout(1500);
    const look = () => page.evaluate(() => {
      const $ = id => document.getElementById(id), cv = $('cvAfter'), p = $('paneAfter'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
      const stage = d => d[0] === 6 && d[1] === 20 && d[2] === 12, px = (x, y) => g.getImageData(Math.min(W - 1, Math.max(0, Math.round(x))), Math.min(H - 1, Math.max(0, Math.round(y))), 1, 1).data;
      const xs = [0.04, 0.2, 0.35, 0.5, 0.65, 0.8, 0.96].map(f => f * W);
      let top = 0; while (top < H && xs.every(x => stage(px(x, top)))) top++;                 // 위쪽 바탕이 끝나는 줄
      let bot = H - 1; while (bot > top && xs.every(x => stage(px(x, bot)))) bot--;           // 아래쪽 바탕이 시작하는 줄
      let mixed = 0;                                                                           // 바탕이어야 할 줄에 사진 색이 섞여 있는가(늘인 줄무늬)
      for (let y = 0; y < top - 2; y += 3) if (!xs.every(x => stage(px(x, y)))) mixed++;
      for (let y = H - 1; y > bot + 2; y -= 3) if (!xs.every(x => stage(px(x, y)))) mixed++;
      const eye = px(W / 2, top + (bot - top) * 0.5);
      return { cv: [W, H], pane: [p.clientWidth, p.clientHeight], top: Math.round(top / H * 1000) / 1000, bot: Math.round(bot / H * 1000) / 1000, mixed, mid: Array.from(eye).slice(0, 3),
        free: Math.round((p.clientHeight - $('hudBottom').offsetHeight) / p.clientHeight * 1000) / 1000, mode: $('viewer').getAttribute('data-mode'), fit: $('viewer').style.getPropertyValue('--fit-top') };
    });
    let k = await look();
    ok('낮은 사진: 그림 칸은 화면과 같은 모양(화면을 가득 채운다)', Math.abs(k.cv[0] / k.cv[1] - k.pane[0] / k.pane[1]) < 0.01 && k.fit === '0px', k);
    ok('낮은 사진: 사진 위나 아래로 남는 곳은 화면 바탕색(늘인 줄무늬 없음)', (k.top > 0.03 || k.bot < 0.97) && k.mixed === 0, k);
    ok('낮은 사진: 사진은 단추들 위에 다 보이고 가운데에는 사진이 그려져 있다', k.bot <= (k.mode === 'blink' ? k.free : 1) + 0.01 && k.bot - k.top > 0.3 && !(k.mid[0] === 6 && k.mid[1] === 20 && k.mid[2] === 12), k);
    const v = await view(page);
    ok('낮은 사진: 결과 한 문장과 안경테 줄은 그대로', /^눈이 \d\.\d% 작아 보여요$/.test(v.line) && /^s\d#1\*/.test(v.rail), v.line + ' / ' + v.rail);
    await page.screenshot({ path: 'out/nu_' + tag + '_short1.png' });
    // 더보기를 열어도 줄무늬 없이, 눈이 위쪽 단추와 결과 문장 아래에 온다
    await page.click('#hudMore'); await page.waitForTimeout(700);
    k = await look();
    ok('낮은 사진: 더보기를 열어도 남는 곳은 바탕색', k.mixed === 0 && Math.abs(k.cv[0] / k.cv[1] - k.pane[0] / k.pane[1]) < 0.01, k);
    await page.screenshot({ path: 'out/nu_' + tag + '_short2.png' });
    await page.click('#sheetClose'); await page.waitForTimeout(400);
    await done(s, 'shortphoto');
  },
  /* 눈 위치 맞추기: 동그라미가 그림 위의 눈 자리에 놓이고 끌면 그만큼 따라온다. 더보기에서 들어가면 더보기는 닫힌다. 얼굴을 못 찾은 사진도 같다 */
  async adjust() {
    const s = await open([], noCam, sizeArg());
    const page = s.page, tag = process.env.W ? process.env.W + 'x' + process.env.H : 'phone';
    await bootOut(page); await page.waitForTimeout(500);
    await upload(page);
    await page.click('#hudMore'); await page.waitForTimeout(500);
    await page.click('#btnAdjust'); await page.waitForTimeout(700);
    let r = await rings(page);
    ok('눈 위치 맞추기: 더보기에서 들어가면 더보기는 닫히고 맞추는 화면이 된다', !!r && r.mode === 'adjust' && r.sheet === null, ringsSay(r));
    ok('눈 위치 맞추기: 동그라미 둘이 그림의 눈 자리에 둥글게 놓인다', ringsOk(r), ringsSay(r));
    ok('눈 위치 맞추기: 동그라미는 안내 칸에 가리지 않는다', !!r && r.list.every(q => q.y + q.h / 2 < r.bar - 4), ringsSay(r));
    await page.screenshot({ path: 'out/nu_' + tag + '_adjust1.png' });
    if (r && r.list.length) {
      const a = r.list[0];
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(200);
      const r2 = await rings(page), b = r2.list[0];
      ok('눈 위치 맞추기: 끌면 끈 만큼 따라온다', Math.abs(b.x - a.x - 30) <= 1.5 && Math.abs(b.y - a.y - 20) <= 1.5 && ringsOk(r2), { from: [a.x, a.y].map(Math.round), to: [b.x, b.y].map(Math.round) });
    }
    await page.click('#adjustCancel'); await page.waitForTimeout(500);
    let m = await page.evaluate(() => ({ mode: document.getElementById('viewer').getAttribute('data-mode'), layer: document.getElementById('adjustLayer').hasAttribute('hidden'), line: document.getElementById('heroPillText').textContent }));
    ok('눈 위치 맞추기: 취소하면 원래 화면', m.mode !== 'adjust' && m.layer && /^눈이 \d\.\d% 작아 보여요$/.test(m.line), m);
    // 얼굴을 못 찾은 사진: 사진 전체를 보여 주고 바로 맞추는 화면이 된다
    await page.setInputFiles('#fileInput', await makePng(page, null));
    await page.waitForFunction(() => document.getElementById('viewer').getAttribute('data-mode') === 'adjust', null, { timeout: 150000 });
    await page.waitForTimeout(700);
    r = await rings(page);
    const st = await page.evaluate(() => document.getElementById('photoStatus').textContent);
    ok('얼굴을 못 찾은 사진: 맞추라는 안내가 나오고, 동그라미가 그림 위 제자리에 둥글게 놓인다', ringsOk(r) && /동그라미/.test(st), Object.assign({ st: st.slice(0, 60) }, ringsSay(r)));
    ok('얼굴을 못 찾은 사진: 동그라미는 그림 안에 있다', !!r && r.list.every(q => q.x > r.pic[0] && q.x < r.pic[0] + r.pic[2] && q.y > r.pic[1] && q.y < r.pic[1] + r.pic[3]), ringsSay(r));
    await page.screenshot({ path: 'out/nu_' + tag + '_adjust2.png' });
    await done(s, 'adjust');
  },
  async away() {
    const s = await open(FAKE);
    const page = s.page;
    await bootOut(page, 120000); await page.waitForTimeout(600);
    const hide = on => page.evaluate(on => { Object.defineProperty(document, 'hidden', { get: () => on, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (on ? 'hidden' : 'visible'), configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, on);
    await hide(true); await page.waitForTimeout(400);
    let v = await view(page);
    ok('떠남: 카메라를 끄고 안내 화면', !v.live && v.gate && /화면을 떠나서/.test(v.msg) && !v.sample, v.title + ' / ' + v.msg);
    await hide(false);
    await page.waitForFunction(() => { const st = window.Live.stats(); return st && st.frames > 10 && document.getElementById('gate').hidden; }, null, { timeout: 60000 });
    v = await view(page);
    ok('돌아옴: 누르지 않아도 다시 카메라 화면', v.live && !v.gate && v.status === '', v.status);
    // 사진을 보다가 켠 카메라는, 떠났다 돌아와도 다시 켜진다(그 사이에는 보던 사진)
    await page.click('#hudMore'); await page.waitForTimeout(400);
    await upload(page);
    await page.click('#sheetClose'); await page.waitForTimeout(300);
    v = await view(page);
    ok('사진으로 바꾸면 카메라는 꺼지고 왼쪽 위에 단추 둘', !v.live && v.pills.join('|') === '카메라 켜기|사진 바꾸기' && !v.gate, v.pills);
    await page.screenshot({ path: 'out/nu_away_photo.png' });
    await page.click('#hudCam');
    await page.waitForFunction(() => { const st = window.Live.stats(); return st && st.frames > 10; }, null, { timeout: 60000 });
    await hide(true); await page.waitForTimeout(400);
    v = await view(page);
    ok('떠남(사진에서 켠 카메라): 보던 사진으로', !v.live && !v.gate && v.now === '내 사진', v.now);
    await hide(false);
    await page.waitForFunction(() => { const st = window.Live.stats(); return st && st.frames > 10; }, null, { timeout: 60000 });
    ok('돌아옴: 다시 카메라', (await view(page)).live);
    await done(s, 'away');
  },
  /* 얼굴이 안 보이는 영상 */
  async noface() {
    const s = await open(FAKE.slice(0, 2).concat('--use-file-for-fake-video-capture=' + (process.env.NOFACE || '/tmp/cam/noface.mjpeg')));
    const page = s.page;
    await bootOut(page, 120000); await page.waitForTimeout(900);
    const v = await view(page);
    ok('얼굴 없음: 카메라 화면에서 얼굴을 비춰 달라고 알린다', v.live && !v.gate && /얼굴을 화면 가운데에/.test(v.chip) && !/#1/.test(v.rail) && v.tone === '', { chip: v.chip, rail: v.rail, line: v.line });
    await page.screenshot({ path: 'out/nu_noface.png' });
    await done(s, 'noface');
  },
  /* 어울리는 톤: 1순위가 35% 아래면 계절 이름을 말하지 않는다(판정 결과를 고르게 바꿔서 본다) */
  async tonevague() {
    const s = await open(FAKE, pcWrap('vague'));
    const page = s.page;
    await bootOut(page, 120000); await ranked(page);
    const v = await view(page), c = await toneBox(page);
    ok('뚜렷하지 않음: 계절 이름 없이 고루 어울리는 순서라고 알린다', v.tone === '여러 톤에 걸쳐 있어요고루 어울리는 순서예요' && !/(봄 웜|여름 쿨|가을 웜|겨울 쿨)/.test(v.tone), v.tone);
    ok('뚜렷하지 않음: 그래도 순서를 세우고 1위를 씌운다', /^s\d#1\* s\d#2 s\d#3/.test(v.rail), v.rail);
    ok('뚜렷하지 않음: 톤 칸에도 1순위를 내세우지 않는다', c.now === '뚜렷하지 않아요' && c.rows.length === 4 && c.rows.every(r => r.top === '0') && c.rows[0].pct < 35 && /뚜렷하게 기울지 않았어요/.test(c.say), c);
    await page.screenshot({ path: 'out/nu_tonevague.png' });
    await page.click('#hudShot'); await page.waitForTimeout(800);
    const chip = await page.evaluate(() => { const e = document.getElementById('shotTone'); return e.hidden ? '' : e.textContent; });
    ok('뚜렷하지 않음: 찍은 뒤 꼬리표에도 계절 이름이 없다', /^추천 [123]위$/.test(chip), chip);
    await done(s, 'tonevague');
  },
  /* 어울리는 톤: 색을 못 재는 영상(흑백 등)이면 까닭을 알리고, 화면은 그대로 쓸 수 있다 */
  async tonefail() {
    const s = await open(FAKE, pcWrap('fail'));
    const page = s.page;
    await bootOut(page, 120000);
    await page.waitForFunction(() => /잘 안 보여요/.test(document.getElementById('hudTone').textContent), null, { timeout: 20000 });
    const v = await view(page), c = await toneBox(page);
    ok('못 잼: 밝은 곳에서 다시 해 보라고 알린다', /얼굴 색이 잘 안 보여요/.test(v.tone) && /밝은 곳/.test(v.tone), v.tone);
    ok('못 잼: 순위 번호는 붙이지 않지만 화면은 그대로 쓴다', v.live && !v.gate && !/#\d/.test(v.rail) && /^눈이 \d+\.\d% 작아 보여요$/.test(v.line), { rail: v.rail, line: v.line });
    ok('못 잼: 톤 칸에도 까닭이 나온다', c.rows.length === 0 && /잘 안 보여요/.test(c.say) && c.now === '', c);
    await page.screenshot({ path: 'out/nu_tonefail.png' });
    await done(s, 'tonefail');
  },
  /* 어울리는 톤: 재는 동안 결과가 많이 흔들리면 더 재고(여덟 번까지), 그래도 흔들리면 조명을 확인하라고 알린다 */
  async tonelight() {
    const s = await open(FAKE, pcWrap('flicker'));
    const page = s.page;
    await bootOut(page, 120000);
    await page.waitForFunction(() => document.querySelectorAll('#toneBody .tone-row').length === 4, null, { timeout: 20000 });
    const c = await toneBox(page), n = await page.evaluate(() => window.__pcCalls);
    ok('빛이 흔들림: 네 번이 아니라 여덟 번 잰다', n === 8, n);
    ok('빛이 흔들림: 조명을 확인하라고 알린다', /빛이 달라졌어요/.test(c.warn) && /조명을 확인/.test(c.warn), c.warn);
    await done(s, 'tonelight');
  },
  /* 어울리는 톤: 머리카락 모델을 못 읽어도 피부와 눈 색으로 잰다 */
  async nohair() {
    if (/^file:/.test(URL0)) { console.log('건너뜀 nohair: 한 파일판은 모델이 파일 안에 있다'); return; }
    const s = await open(FAKE, null, null, page => page.route('**/hair_segmenter.model.js', r => r.abort()));
    const page = s.page;
    await bootOut(page, 120000); await ranked(page);
    const v = await view(page), c = await toneBox(page);
    ok('머리카락 모델 없음: 그래도 톤과 순서가 나온다', /톤에 어울리는 순서예요$|고루 어울리는 순서예요$/.test(v.tone) && /^s\d#1\*/.test(v.rail), v.tone + ' / ' + v.rail);
    ok('머리카락 모델 없음: 피부와 눈 색으로 봤다고 알린다', c.rows.length === 4 && c.dots === 1 && /머리카락은 재지 못해서/.test(c.seen), c.seen);
    await done(s, 'nohair');
  },
  /* 어울리는 톤: 모듈 파일을 못 읽으면 예전 규칙으로 잰다 */
  async nomodule() {
    if (/^file:/.test(URL0)) { console.log('건너뜀 nomodule: 한 파일판은 모듈이 파일 안에 있다'); return; }
    const s = await open(FAKE, null, null, page => page.route('**/js/personal-color.js', r => r.abort()));
    const page = s.page;
    await bootOut(page, 120000); await ranked(page);
    const v = await view(page), c = await toneBox(page);
    ok('모듈 없음: 예전 규칙으로 톤과 순서가 나온다', /^(봄 웜|여름 쿨|가을 웜|겨울 쿨)톤에 어울리는 순서예요$/.test(v.tone) && /^s\d#1\*/.test(v.rail), v.tone + ' / ' + v.rail);
    ok('모듈 없음: 톤 칸은 비중 막대 없이 이름만', c.rows.length === 0 && /^(봄 웜|여름 쿨|가을 웜|겨울 쿨) · /.test(c.say) && /눈썹/.test(c.seen), c);
    await done(s, 'nomodule');
  },
  /* 얼굴이 4초 사라졌다 돌아오는 영상: 2.5초 넘게 얼굴이 없으면 추천(톤 한 줄과 번호표)을 지우고, 돌아오면 새로 재서 다시 세운다 */
  async toneaway() {
    const s = await open(FAKE.slice(0, 2).concat('--use-file-for-fake-video-capture=' + (process.env.AWAY || '/tmp/cam/away.mjpeg')), countFresh);
    const page = s.page;
    await bootOut(page, 120000); await ranked(page);
    let v = await view(page);
    ok('얼굴이 사라짐: 먼저 톤을 재서 줄을 세웠다', /^s\d#1\*/.test(v.rail) && /순서예요$/.test(v.tone), v.rail + ' / ' + v.tone);
    await page.waitForFunction(() => { const c = document.getElementById('busyChip'); return !c.hidden && /얼굴을 화면 가운데에/.test(c.textContent); }, null, { timeout: 30000 });
    const t1 = Date.now();
    v = await view(page);
    ok('얼굴이 사라짐: 잠깐은 추천을 그대로 둔다', /#1/.test(v.rail) && /순서예요$/.test(v.tone), v.rail);
    await page.waitForFunction(() => !document.querySelector('#hudRail em') && document.getElementById('hudTone').textContent === '', null, { timeout: 8000 });
    const gone = Date.now() - t1;
    ok('얼굴이 사라짐: 2.5초쯤 지나면 톤 한 줄과 번호표를 지운다', gone > 1500 && gone < 3600, gone);
    await page.waitForFunction(() => /톤을 찾는 중/.test(document.getElementById('hudTone').textContent), null, { timeout: 15000 });
    await ranked(page);
    v = await view(page);
    ok('얼굴이 돌아옴: 새로 재서 줄을 다시 세우고 1위를 씌운다', /^s\d#1\*/.test(v.rail) && /순서예요$/.test(v.tone), v.rail + ' / ' + v.tone);
    ok('얼굴이 돌아옴: 줄을 다시 세운 것이 보이게 번호표가 한 번 더 튄다', await page.evaluate(() => window.__fresh) === 2, await page.evaluate(() => window.__fresh));
    await done(s, 'toneaway');
  },
  /* 도중에 빛 색이 노랗게 바뀌는 영상: 얼굴이 계속 보여도 볼 색이 달라진 것을 알아채고 조용히 다시 재서, 비중이 달라지면 줄을 다시 세운다 */
  async toneshift() {
    const s = await open(FAKE.slice(0, 2).concat('--use-file-for-fake-video-capture=' + (process.env.SHIFT || '/tmp/cam/shift.mjpeg')), countFresh);
    const page = s.page;
    await bootOut(page, 120000); await ranked(page);
    const a = await toneBox(page), key = c => c.rows.map(r => r.name + ' ' + r.pct).join(', ');
    ok('빛이 바뀜: 처음 잰 결과가 있다', a.rows.length === 4 && await page.evaluate(() => window.__fresh) === 1, key(a));
    await page.waitForFunction(was => Array.from(document.querySelectorAll('#toneBody .tone-row')).map(r => r.querySelector('.tone-name').textContent + ' ' + parseInt(r.querySelector('.tone-pct').textContent, 10)).join(', ') !== was, key(a), { timeout: 40000 });
    await page.waitForTimeout(400);
    const b = await toneBox(page), v = await view(page);
    ok('빛이 바뀜: 얼굴이 계속 보여도 다시 재서 비중이 달라졌다', b.rows.length === 4 && key(b) !== key(a) && b.rows.reduce((t, r) => t + r.pct, 0) === 100, { 처음: key(a), 뒤: key(b) });
    ok('빛이 바뀜: 줄을 다시 세우고(번호표가 한 번 더 튄다) 1위를 씌운다', await page.evaluate(() => window.__fresh) === 2 && /^s\d#1\*/.test(v.rail), v.rail);
    ok('빛이 바뀜: 다시 재는 동안에도 앞 결과를 지우지 않았다', await page.evaluate(() => window.__blank) === 0, await page.evaluate(() => window.__blank));
    await done(s, 'toneshift');
  }
};

(async () => {
  const want = process.argv.slice(2);
  for (const name of (want.length ? want : Object.keys(cases))) {
    if (!cases[name]) { console.log('모르는 시험: ' + name); fail++; continue; }
    try { await cases[name](); } catch (e) { fail++; console.log('FAIL ' + name + ': ' + String(e && e.message || e).split('\n')[0]); }
  }
  console.log(fail ? fail + '개 실패' : '모두 통과');
  process.exit(fail ? 1 : 0);
})();
