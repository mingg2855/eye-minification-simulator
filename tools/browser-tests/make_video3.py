# 시험용 가짜 카메라 영상(MJPEG): 얼굴이 사라졌다 돌아오거나(away: 22초 가운데 10~14초에 얼굴 없음), 도중에 빛 색이 노랗게 달라지는(shift: 30초 가운데 13초부터) 판.
# python make_video3.py <얼굴사진> <out.mjpeg> <away|shift> [W H k]
import sys, math, io
import numpy as np
from PIL import Image
src = Image.open(sys.argv[1]).convert('RGB')
out, kind = sys.argv[2], sys.argv[3]
W, H, base = (int(sys.argv[4]), int(sys.argv[5]), float(sys.argv[6])) if len(sys.argv) > 6 else (640, 480, 0.62)
FPS = 30
cx, cy = 501.0, 300.0
ramp = np.linspace(150, 190, H, dtype=np.float32)[:, None, None] * np.ones((1, W, 3), dtype=np.float32)
bg = Image.fromarray(ramp.astype(np.uint8))
rng = np.random.default_rng(7)
noise = rng.integers(-4, 5, size=(8, H, W, 3), dtype=np.int16)
TOTAL = 22 if kind == 'away' else 30
gain = np.array([1.10, 1.0, 0.74], dtype=np.float32)          # 노란 전구 쪽으로
def frame(t, i):
    face = not (kind == 'away' and 10 <= t < 14)
    dx = 14 * math.sin(2 * math.pi * t / 5); dy = 6 * math.sin(2 * math.pi * t / 3.1); rot = 2.5 * math.sin(2 * math.pi * t / 4.3)
    im = bg.copy()
    if face:
        k = base
        a = math.radians(rot); ca, sa = math.cos(a), math.sin(a)
        ox, oy = W / 2 + dx, H * 0.42 + dy
        m = [ca / k, sa / k, cx - (ca * ox + sa * oy) / k, -sa / k, ca / k, cy - (-sa * ox + ca * oy) / k]
        layer = src.transform((W, H), Image.AFFINE, m, resample=Image.BILINEAR)
        mask = Image.new('L', src.size, 255).transform((W, H), Image.AFFINE, m, resample=Image.BILINEAR)
        im.paste(layer, (0, 0), mask)
    arr = np.asarray(im, dtype=np.int16) + noise[i % 8]
    if kind == 'shift' and t >= 13:
        arr = (arr.astype(np.float32) * gain).astype(np.int16)
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
with open(out, 'wb') as f:
    n = TOTAL * FPS
    for i in range(n):
        im = frame(i / FPS, i)
        buf = io.BytesIO(); im.save(buf, 'JPEG', quality=85); f.write(buf.getvalue())
        if i in (0, 15 * FPS):
            im.save(out.replace('.mjpeg', '_%03d.jpg' % i), 'JPEG', quality=80)
print('frames', n, W, H)
