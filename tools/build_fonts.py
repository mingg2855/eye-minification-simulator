#!/usr/bin/env python3
"""한 파일짜리 버전에 함께 넣을 글꼴을 만든다.

    pip install fonttools brotli
    python tools/build_fonts.py <원본 TTF가 있는 폴더>

화면(app/index.html, app/css, app/js)에 실제로 나오는 글자만 남겨서
tools/fonts/ 아래에 작은 woff2 파일로 저장한다. 화면 문구에 새 글자가 생기면
build_single.js 가 알려 주니, 그때 이 스크립트를 다시 돌리면 된다.

원본 글꼴(둘 다 SIL Open Font License 1.1, Google Fonts 배포본):
    BagelFatOne-Regular.ttf                      제목·결과 숫자
    GothicA1-{Regular,Medium,SemiBold,Bold,ExtraBold}.ttf   본문
    https://github.com/google/fonts/tree/main/ofl/bagelfatone
    https://github.com/google/fonts/tree/main/ofl/gothica1
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..', 'app')
OUT = os.path.join(HERE, 'fonts')

FACES = [
    # (원본 파일, 저장 이름, CSS 글꼴 이름, 굵기)
    ('BagelFatOne-Regular.ttf', 'BagelFatOne-400.woff2', 'Bagel Fat One', 400),
    ('GothicA1-Regular.ttf', 'GothicA1-400.woff2', 'Gothic A1', 400),
    ('GothicA1-Medium.ttf', 'GothicA1-500.woff2', 'Gothic A1', 500),
    ('GothicA1-SemiBold.ttf', 'GothicA1-600.woff2', 'Gothic A1', 600),
    ('GothicA1-Bold.ttf', 'GothicA1-700.woff2', 'Gothic A1', 700),
    ('GothicA1-ExtraBold.ttf', 'GothicA1-800.woff2', 'Gothic A1', 800),
]


def used_chars():
    """화면 코드에 나오는 글자 전부 + 자판에 있는 글자."""
    chars = set(chr(c) for c in range(0x20, 0x7F))
    paths = [os.path.join(APP, 'index.html')]
    for sub in ('css', 'js'):
        folder = os.path.join(APP, sub)
        paths += [os.path.join(folder, n) for n in sorted(os.listdir(folder)) if n.endswith(('.css', '.js'))]
    for p in paths:
        with open(p, encoding='utf-8') as f:
            chars.update(ch for ch in f.read() if ord(ch) > 0x20)
    return ''.join(sorted(chars))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    text = used_chars()
    wanted = set(ord(c) for c in text)
    for ttf, out_name, family, weight in FACES:
        opts = subset.Options()
        opts.flavor = 'woff2'
        opts.layout_features = ['*']
        opts.name_IDs = ['*']            # 저작권·라이선스 표시는 그대로 둔다
        opts.notdef_outline = True
        font = TTFont(os.path.join(src, ttf))
        have = wanted & set(font.getBestCmap().keys())
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=sorted(have))
        sub.subset(font)
        out = os.path.join(OUT, out_name)
        font.flavor = 'woff2'
        font.save(out)
        missing = ''.join(chr(c) for c in sorted(wanted - have))
        print('%-24s %6.1f KB  %4d자  (이 글꼴에 없는 글자 %d개: %s)' % (
            out_name, os.path.getsize(out) / 1024, len(have), len(missing), missing[:60]))
    with open(os.path.join(OUT, 'chars.txt'), 'w', encoding='utf-8') as f:
        f.write(text)
    print('chars.txt  %d자' % len(text))


if __name__ == '__main__':
    main()
