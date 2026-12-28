// 새 안경 등록의 오려 내기(app/js/cutout.js)를 사진 폴더에 돌려 본다(개발용).
//   node cut_probe.js <사진 폴더> <결과 폴더> [이름에 들어가는 글자…]
//   → <결과 폴더>/<이름>.png (살색 바탕에 올린 그림 + 렌즈 구멍 선), <이름>_t.jpg (고르는 줄 사진), probe.json (치수와 상태)
const { chromium } = require('playwright-core');
const fs = require('fs'), path = require('path');
(async () => {
  const dir = process.argv[2], out = process.argv[3], pick = process.argv.slice(4);
  fs.mkdirSync(out, { recursive: true });
  const files = fs.readdirSync(dir).filter(f => /\.(png|jpe?g|webp)$/i.test(f) && (!pick.length || pick.some(p => f.includes(p)))).sort();
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.route('**/__blank.html', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>probe</title><script src="/js/cutout.js"></script>' }));
  await page.goto((process.env.URL || 'http://127.0.0.1:8765') + '/__blank.html');
  const all = {};
  const mime = f => /\.png$/i.test(f) ? 'image/png' : (/\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg');
  for (const f of files) {
    const url = 'data:' + mime(f) + ';base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
    const r = await page.evaluate(async ({ url, lensMm }) => {
      const im = new Image(); im.src = url; await im.decode();
      const t0 = performance.now(), b = window.Cutout.build(im, { lensMm });
      const ms = Math.round(performance.now() - t0);
      if (!b.ok) return { ok: false, why: b.why, pass: b.pass, ms, size: [im.naturalWidth, im.naturalHeight] };
      const e = b.entry, t = e.tex, P = 30, c = document.createElement('canvas');
      c.width = t.w + 2 * P; c.height = t.h + 2 * P;
      const x = c.getContext('2d');
      x.fillStyle = 'rgb(222,178,150)'; x.fillRect(0, 0, c.width, c.height);
      x.globalAlpha = 0.36; x.drawImage(t.sh.img, P - t.sh.pad * t.s, P - t.sh.pad * t.s + 1.1 * t.s, t.sh.w / t.sh.s * t.s, t.sh.h / t.sh.s * t.s); x.globalAlpha = 1;
      x.drawImage(t.img, P, P);
      x.strokeStyle = '#00e5ff'; x.lineWidth = 1;
      [-1, 1].forEach(side => { x.beginPath(); e.contour.forEach((p, i) => { const X = P + t.cx + side * ((e.A + e.DBL) / 2 + p[0]) * t.s, Y = P + t.cy + p[1] * t.s; if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }); x.closePath(); x.stroke(); });
      x.fillStyle = '#ff0'; [-1, 1].forEach(side => x.fillRect(P + t.cx + side * t.end[0] * t.s - 2, P + t.cy + t.end[1] * t.s - 2, 4, 4));
      return { ok: true, ms, size: [im.naturalWidth, im.naturalHeight], png: c.toDataURL('image/png'), thumb: e.thumb, warn: b.warn, stat: b.stat,
        e: { A: e.A, B: e.B, DBL: e.DBL, total: e.total, est: e.est, color: e.color, rim: e.rim, tinted: e.tinted, lens: e.lens, bg: e.bg, mid: e.mid,
             tex: { w: t.w, h: t.h, cx: t.cx, cy: t.cy, s: t.s, end: t.end, templeH: t.templeH, temple: t.temple, bytes: t.src.length, sh: [t.sh.w, t.sh.h, t.sh.src.length] }, thumbBytes: e.thumb.length, n: e.contour.length } };
    }, { url, lensMm: +process.env.LENS || 0 });
    const name = f.replace(/\.[^.]+$/, '').slice(0, 28);
    if (r.ok) {
      fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(r.png.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(out, name + '_t.jpg'), Buffer.from(r.thumb.split(',')[1], 'base64'));
      delete r.png; delete r.thumb;
      console.log('ok  ', name.padEnd(28), r.ms + 'ms', r.stat.mode, 'A', r.e.A, 'B', r.e.B, 'DBL', r.e.DBL, 'tot', r.e.total, r.e.color, r.e.rim.type, r.e.rim.w, 'diff', r.stat.diff.rel.toFixed(3), 'fill', r.stat.fill.toFixed(2), 'ang', (r.stat.angle * 57.3).toFixed(1), r.warn.join(','), r.e.tinted ? 'TINT ' + r.e.lens.tint + r.e.lens.dens : '');
    } else console.log('FAIL', name.padEnd(28), r.ms + 'ms', r.why, 'pass', r.pass);
    all[name] = r;
  }
  fs.writeFileSync(path.join(out, 'probe.json'), JSON.stringify(all, null, 1));
  await browser.close();
})();
