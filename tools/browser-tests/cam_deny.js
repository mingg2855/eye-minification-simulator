// 카메라를 못 쓰는 경우들: 거절, 허용 뒤 새로 열림, 카메라 없음, 화면이 "쓸 수 없음"이라고 알려 줌, 카메라 기능 자체가 없음
const { chromium } = require('playwright-core');
(async () => {
  let fail = 0;
  const ok = (name, cond, extra) => { if (!cond) fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); };
  async function open(args, init) {
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'].concat(args) });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    if (init) await page.addInitScript(init);
    await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(500);
    return { browser, page, errs };
  }
  const info = page => page.evaluate(() => ({
    cam: !document.getElementById('btnCam').hidden, primary: document.getElementById('btnUpload').classList.contains('btn-primary'),
    hasCam: document.getElementById('photoRow').classList.contains('has-cam'), status: document.getElementById('photoStatus').textContent,
    now: document.getElementById('photoNow').textContent, flag: localStorage.getItem('eyeMinifSim.camAsk'), live: window.Live.active(),
    camRow: !document.getElementById('camRow').hidden, tops: ['btnCam', 'btnUpload', 'btnSample'].map(id => Math.round(document.getElementById(id).getBoundingClientRect().top))
  }));

  // 1) 거절(머리 없는 크롬은 묻는 창 없이 바로 거절한다)
  // Claude 화면 안(허용하면 화면이 새로 열리는 곳)에서의 흐름
  const onClaude = () => { window.claude = { use: name => Promise.resolve(name === 'permissions' ? { state: () => Promise.resolve('prompt') } : null) }; };
  let s = await open(['--use-fake-device-for-media-stream'], onClaude);
  await s.page.evaluate(() => localStorage.clear());
  await s.page.reload({ waitUntil: 'load' }); await s.page.waitForTimeout(400);
  let a = await info(s.page);
  ok('처음: 카메라 단추가 보이고 세 단추가 한 줄', a.cam && !a.primary && a.hasCam && a.tops[0] === a.tops[1] && a.tops[1] === a.tops[2], a.tops);
  await s.page.click('#btnCam'); await s.page.waitForTimeout(600);
  a = await info(s.page);
  ok('첫 거절: 허용 안내, 적어 둠, 사진은 그대로', /허용한 뒤/.test(a.status) && !!a.flag && a.now === '예시 얼굴' && !a.live && !a.camRow, a.status);
  await s.page.click('#btnCam'); await s.page.waitForTimeout(600);
  a = await info(s.page);
  ok('두 번째 거절: 쓸 수 없다고만 알리고 적은 것을 지움', /여기서는 카메라를 쓸 수 없어요/.test(a.status) && !a.flag && a.cam, a.status);
  // 2) 허용한 뒤 화면이 새로 열린 경우
  await s.page.evaluate(() => localStorage.setItem('eyeMinifSim.camAsk', String(Date.now())));
  await s.page.reload({ waitUntil: 'load' }); await s.page.waitForTimeout(500);
  a = await info(s.page);
  ok('새로 열림: 한 번 더 누르라는 안내, 적은 것은 지움', /한 번 더 눌러/.test(a.status) && !a.flag, a.status);
  await s.page.click('#btnCam'); await s.page.waitForTimeout(600);
  a = await info(s.page);
  ok('새로 열린 뒤에도 거절: 쓸 수 없다고 알림', /여기서는 카메라를 쓸 수 없어요/.test(a.status) && !a.flag, a.status);
  // 오래된 기록은 무시
  await s.page.evaluate(() => localStorage.setItem('eyeMinifSim.camAsk', String(Date.now() - 600000)));
  await s.page.reload({ waitUntil: 'load' }); await s.page.waitForTimeout(500);
  a = await info(s.page);
  ok('오래된 기록: 안내 없음', a.status === '' && !a.flag, a.status);
  ok('오류 없음(거절)', s.errs.length === 0, s.errs);
  await s.browser.close();
  // 1-2) 보통 웹사이트(깃허브 주소 등): 브라우저 설정에서 풀라고 알린다
  s = await open(['--use-fake-device-for-media-stream']);
  await s.page.evaluate(() => localStorage.clear());
  await s.page.reload({ waitUntil: 'load' }); await s.page.waitForTimeout(400);
  await s.page.click('#btnCam'); await s.page.waitForTimeout(600);
  a = await info(s.page);
  ok('웹사이트에서 거절: 사이트 설정에서 허용하라는 안내', /막혀 있어요/.test(a.status) && /사이트 설정/.test(a.status) && a.cam && !a.live, a.status);
  await s.browser.close();
  // 1-3) 카카오톡 안 브라우저: 다른 브라우저로 열라는 안내
  {
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--use-fake-device-for-media-stream'] });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36;KAKAOTALK 10.4.5' });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message));
    await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' }); await page.waitForTimeout(500);
    await page.click('#btnCam'); await page.waitForTimeout(600);
    a = await info(page);
    ok('카카오톡 안에서 거절: 다른 브라우저로 열라는 안내', /카카오톡 안에서/.test(a.status) && /다른 브라우저/.test(a.status) && errs.length === 0, a.status);
    s = { browser, page, errs };
  }
  await s.browser.close();

  // 3) 카메라가 없는 기기
  s = await open(['--use-fake-ui-for-media-stream']);
  await s.page.click('#btnCam'); await s.page.waitForTimeout(800);
  a = await info(s.page);
  ok('카메라 없음: 찾지 못했다는 안내', /찾지 못했어요/.test(a.status) && !a.flag && !a.live && a.now === '예시 얼굴', a.status);
  ok('오류 없음(카메라 없음)', s.errs.length === 0, s.errs);
  await s.browser.close();

  // 4) 화면이 "쓸 수 없음"이라고 알려 주는 곳
  s = await open(['--use-fake-device-for-media-stream'], () => { window.claude = { use: name => Promise.resolve(name === 'permissions' ? { state: () => 'unavailable' } : null) }; });
  a = await info(s.page);
  ok('쓸 수 없음: 카메라 단추를 감추고 사진 올리기가 첫 단추', !a.cam && a.primary && !a.hasCam, a);
  await s.browser.close();
  s = await open(['--use-fake-device-for-media-stream'], () => { window.claude = { use: name => Promise.resolve(name === 'permissions' ? { state: () => Promise.resolve('prompt') } : null) }; });
  a = await info(s.page);
  ok('물어볼 수 있음: 카메라 단추 그대로', a.cam && !a.primary && a.hasCam);
  await s.browser.close();
  s = await open(['--use-fake-device-for-media-stream'], () => { window.claude = { use: () => Promise.reject(new Error('x')) }; });
  a = await info(s.page);
  ok('알 수 없음(오류): 카메라 단추 그대로', a.cam && a.hasCam && s.errs.length === 0, s.errs);
  await s.browser.close();

  // 5) 카메라 기능 자체가 없는 브라우저
  s = await open([], () => { Object.defineProperty(navigator, 'mediaDevices', { configurable: true, get: () => undefined }); });
  a = await info(s.page);
  ok('기능 없음: 카메라 단추 없이 예전 그대로', !a.cam && a.primary && !a.hasCam && a.tops[0] === 0, a);
  ok('오류 없음(기능 없음)', s.errs.length === 0, s.errs);
  await s.browser.close();
  console.log(fail ? fail + ' FAILED' : 'all ok');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
