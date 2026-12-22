// 카메라 실시간: 한 장면을 그리는 데 드는 시간을 단계별로 잰다(시험용). node cam_prof.js [mjpeg] [phone]
const { chromium } = require('playwright-core');
(async () => {
  const file = process.argv[2] || '/tmp/cam/fake.mjpeg', phone = process.argv[3] === 'phone';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + file] });
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 800 } : { width: 1280, height: 900 }, deviceScaleFactor: phone ? 2 : 1 });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.route('**/js/app.js', async route => {
    const r = await route.fetch(); let body = await r.text();
    const a = "    applyScale();\n    sim = Sim.compute(S(), photo.geom);\n    liveCrop(dt);\n    compose(); paint();\n";
    if (!body.includes(a)) throw new Error('pattern not found');
    body = body.replace(a, "    var _p = window.__prof = window.__prof || { n: 0, sim: 0, compose: 0, paint: 0, grid: 0, warp: 0, glasses: 0, copy: 0, read: 0 }, _a = performance.now();\n    applyScale();\n    sim = Sim.compute(S(), photo.geom);\n    liveCrop(dt);\n    var _b = performance.now(); compose(); var _c = performance.now(); paint(); var _d = performance.now();\n    _p.n++; _p.sim += _b - _a; _p.compose += _c - _b; _p.paint += _d - _c;\n");
    // compose 안쪽
    function sub(from, to) { if (!body.includes(from)) throw new Error('pattern not found: ' + from.slice(0, 50)); body = body.replace(from, to); }
    sub("    var src, win = null;\n", "    var _t1 = performance.now();\n    var src, win = null;\n");
    sub("    } else src = Render.sourceData(photo.canvas);\n", "    } else src = Render.sourceData(photo.canvas);\n    if (window.__prof) window.__prof.read += performance.now() - _t1;\n");
    sub("      var eye = sim.eyes[key];\n      Render.warpLens(actx, src, win ? win.w : W, win ? win.h : H, {", "      var eye = sim.eyes[key];\n      var _g0 = performance.now(); var _grid = state.opts.depth ? depthGridFor(key) : null; var _g1 = performance.now(); if (window.__prof) window.__prof.grid += _g1 - _g0;\n      Render.warpLens(actx, src, win ? win.w : W, win ? win.h : H, {");
    sub("        depth: state.opts.depth ? { grid: depthGridFor(key), cfg: eye.depthCfg } : null,\n        ox: win ? win.x : 0, oy: win ? win.y : 0\n      });\n    });\n", "        depth: state.opts.depth ? { grid: _grid, cfg: eye.depthCfg } : null,\n        ox: win ? win.x : 0, oy: win ? win.y : 0\n      });\n      if (window.__prof) window.__prof.warp += performance.now() - _g1;\n    });\n    var _w = performance.now();\n");
    sub("      fx: { L: { et: sim.eyes.L.et }, R: { et: sim.eyes.R.et } }\n    });\n", "      fx: { L: { et: sim.eyes.L.et }, R: { et: sim.eyes.R.et } }\n    });\n    if (window.__prof) window.__prof.glasses += performance.now() - _w;\n");
    route.fulfill({ response: r, body });
  });
  await page.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'load' });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(500);
  await page.click('#btnCam');
  await page.waitForFunction(() => !document.getElementById('liveChip').hidden && document.getElementById('busyChip').hidden, null, { timeout: 30000 });
  for (const zoom of ['face', 'eyes']) {
    await page.click('#zoomSeg button[data-zoom="' + zoom + '"]');
    await page.waitForTimeout(600);
    await page.evaluate(() => { window.__prof = null; });
    await page.waitForTimeout(4000);
    const p = await page.evaluate(() => { const p = window.__prof, s = window.Live.stats(); const o = { n: p.n }; for (const k in p) if (k !== 'n') o[k] = +(p[k] / p.n).toFixed(2); o.total = +s.ms.toFixed(1); o.fps = +s.fps.toFixed(1); o.size = s.width + 'x' + s.height; return o; });
    console.log(zoom, JSON.stringify(p));
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
