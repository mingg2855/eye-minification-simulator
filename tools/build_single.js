// 한 파일짜리 버전을 만든다. node build_single.js <out.html> [--embed]
//   기본: CSS·JS만 한 파일에 넣는다(얼굴 인식 엔진은 인터넷에서 받는다).
//   --embed: 얼굴 인식 엔진(MediaPipe)과 모델(얼굴, 머리카락), 글꼴까지 넣어 인터넷 없이도 돌아가게 한다(약 21 MB).
//            글꼴은 tools/fonts/ 의 작은 woff2(화면에 나오는 글자만 남긴 것, build_fonts.py 로 만든다)를 쓴다.
// 코드는 줄이거나 바꾸지 않고 그대로 넣는다.
const fs = require('fs');
const path = require('path');

const APP = process.env.APP ? path.resolve(process.env.APP) : path.join(__dirname, '..', 'app');
const [out, flag] = process.argv.slice(2);
if (!out) { console.error('usage: node build_single.js <out.html> [--embed]'); process.exit(1); }
const embed = flag === '--embed';
const WANT = +process.env.COUNT || 17;

const read = p => fs.readFileSync(path.join(APP, p), 'utf8');
const inlineJs = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

let html = read('index.html');
let count = 0;

html = html.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g, (m, p) => { count++; return '<style>\n' + read(p).replace(/<\/style/gi, '<\\/style') + '\n</style>'; });
html = html.replace(/<script src="(js\/[^"]+)"><\/script>/g, (m, p) => { count++; return '<script>\n/* ── ' + p + ' ── */\n' + inlineJs(read(p)) + '\n</script>'; });
if (count !== WANT) { console.error('expected ' + WANT + ' inlined files, got ' + count); process.exit(1); }
if (/(src|href)="(js|css|vendor)\//.test(html)) { console.error('a local file reference is left'); process.exit(1); }

if (embed) {
  /* 글꼴: 인터넷에서 받는 Google Fonts 링크를 빼고, 함께 넣어 둔 글꼴로 바꾼다.
     (인터넷이 없거나 느린 곳에서 글꼴 주소를 기다리느라 화면이 늦게 뜨는 일을 막는다.) */
  const FONTS = path.join(__dirname, 'fonts');
  const faces = [
    ['Bagel Fat One', 400, 'BagelFatOne-400.woff2'],
    ['Gothic A1', 400, 'GothicA1-400.woff2'], ['Gothic A1', 500, 'GothicA1-500.woff2'], ['Gothic A1', 600, 'GothicA1-600.woff2'],
    ['Gothic A1', 700, 'GothicA1-700.woff2'], ['Gothic A1', 800, 'GothicA1-800.woff2']
  ];
  const linkRe = /<link rel="preconnect" href="https:\/\/fonts\.g[^>]*>\n|<link href="https:\/\/fonts\.googleapis\.com\/[^>]*>\n/g;
  const links = html.match(linkRe) || [];
  if (links.length !== 3) { console.error('expected 3 Google Fonts tags, got ' + links.length); process.exit(1); }
  const fontCss = faces.map(([family, weight, file]) =>
    '@font-face { font-family: "' + family + '"; font-style: normal; font-weight: ' + weight + '; font-display: swap; src: url(data:font/woff2;base64,' +
    fs.readFileSync(path.join(FONTS, file)).toString('base64') + ') format("woff2"); }').join('\n');
  let put = false;
  html = html.replace(linkRe, () => { if (put) return ''; put = true; return '<style>\n/* 함께 넣어 둔 글꼴(화면에 나오는 글자만 남긴 것). Bagel Fat One, Gothic A1. SIL Open Font License 1.1. */\n' + fontCss + '\n</style>\n'; });
  if (/fonts\.(googleapis|gstatic)\.com/.test(html)) { console.error('a Google Fonts reference is left'); process.exit(1); }
  /* 글꼴을 만든 뒤에 화면 문구에 새 글자가 생겼는지 확인한다. */
  const known = new Set(Array.from(fs.readFileSync(path.join(FONTS, 'chars.txt'), 'utf8')));
  const sources = ['index.html'].concat(fs.readdirSync(path.join(APP, 'css')).map(n => 'css/' + n), fs.readdirSync(path.join(APP, 'js')).map(n => 'js/' + n));
  const fresh = new Set();
  sources.forEach(p => { for (const ch of read(p)) if (ch.codePointAt(0) > 0x20 && !known.has(ch)) fresh.add(ch); });
  if (fresh.size) console.warn('주의: 함께 넣은 글꼴에 없는 글자가 ' + fresh.size + '개 있어요(' + Array.from(fresh).join('') + '). python tools/build_fonts.py 를 다시 돌려 주세요.');

  const MP = path.join(APP, 'vendor', 'mediapipe');
  const b64 = p => fs.readFileSync(p).toString('base64');
  const model = fs.readFileSync(path.join(MP, 'face_landmarker.model.js'), 'utf8').match(/"([A-Za-z0-9+/=]+)"/);
  if (!model) { console.error('model module not understood'); process.exit(1); }
  const hair = fs.readFileSync(path.join(MP, 'hair_segmenter.model.js'), 'utf8').match(/"([A-Za-z0-9+/=]+)"/);
  if (!hair) { console.error('hair model module not understood'); process.exit(1); }
  const parts = {
    'mp-bundle': b64(path.join(MP, 'vision_bundle.js')),
    'mp-wasm-loader': b64(path.join(MP, 'wasm', 'vision_wasm_internal.js')),
    'mp-wasm': b64(path.join(MP, 'wasm', 'vision_wasm_internal.wasm')),
    'mp-model': model[1],
    'mp-hair': hair[1]
  };
  const hook = `<script>
/* 이 파일에 함께 넣어 둔 얼굴 인식 엔진(MediaPipe Face Landmarker)과 머리카락 모델을 꺼내 쓴다. 인터넷 연결이 필요 없다. */
window.__MP_EMBED__ = async function () {
  if (document.readyState === 'loading') await new Promise(function (r) { document.addEventListener('DOMContentLoaded', r, { once: true }); });
  function bytes(id) {
    var el = document.getElementById(id);
    if (!el) throw new Error('함께 넣어 둔 파일이 없어요: ' + id);
    var bin = atob(el.textContent.trim()), n = bin.length, outBytes = new Uint8Array(n);
    for (var i = 0; i < n; i++) outBytes[i] = bin.charCodeAt(i);
    return outBytes;
  }
  function url(id, type) { return URL.createObjectURL(new Blob([bytes(id)], { type: type })); }
  return {
    bundle: url('mp-bundle', 'text/javascript'),
    fileset: { wasmLoaderPath: url('mp-wasm-loader', 'text/javascript'), wasmBinaryPath: url('mp-wasm', 'application/wasm') },
    modelBuffer: bytes('mp-model'),
    hairBuffer: function () { return bytes('mp-hair'); }
  };
};
</script>
`;
  const first = html.indexOf('<script>\n/* ── js/optics.js');
  if (first < 0) { console.error('script anchor not found'); process.exit(1); }
  html = html.slice(0, first) + hook + html.slice(first);
  const blocks = Object.keys(parts).map(id => '<script type="application/octet-stream" id="' + id + '">' + parts[id] + '</script>').join('\n');
  const end = html.lastIndexOf('</body>');
  html = html.slice(0, end) + '\n<!-- 아래는 얼굴 인식 엔진과 모델(base64)이에요. 화면 코드는 위에서 끝나요.\n     MediaPipe Tasks Vision 0.10.21, Face Landmarker 모델(float16, v1), Hair Segmentation 모델(v0.8.9). Copyright The MediaPipe Authors.\n     Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0). 원본 그대로이며 base64 글자로만 바꿔 담았어요(머리카락 모델은 가중치는 그대로이고 입력 정보만 덧붙인 파일). -->\n' + blocks + '\n' + html.slice(end);
}

fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, html);
console.log(out, (fs.statSync(out).size / 1048576).toFixed(2) + ' MB', embed ? '(embedded engine)' : '(engine from CDN)');
