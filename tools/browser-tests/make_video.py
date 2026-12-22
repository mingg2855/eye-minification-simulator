# 시험용 가짜 카메라 영상(MJPEG). 정면 얼굴 사진 한 장을 움직여서 만든다.
import sys, math, io
import numpy as np
from PIL import Image
src = Image.open(sys.argv[1]).convert('RGB')
out = sys.argv[2]
W, H, FPS = 1280, 720, 30
# 얼굴이 화면 폭의 약 20%가 되게: 원본 얼굴 폭 약 280px → 250px
base = 0.9
sw, sh = src.size
# 배경: 얼굴이 없는 밋밋한 벽(위아래로 살짝 밝기 차이)
ramp = np.linspace(150, 190, H, dtype=np.float32)[:, None, None] * np.ones((1, W, 3), dtype=np.float32)
bg = Image.fromarray(ramp.astype(np.uint8))
rng = np.random.default_rng(7)
def frame(t):
    # 구간: 0~3 정지, 3~7 좌우 흔들기+기울기, 7~10 다가왔다 멀어지기+빠른 움직임, 10~11 얼굴 없음
    dx = dy = 0.0; rot = 0.0; sc = 1.0; face = True
    if 3 <= t < 7:
        u = t - 3
        dx = 70 * math.sin(2 * math.pi * u / 4); rot = 6 * math.sin(2 * math.pi * u / 4); dy = 12 * math.sin(2 * math.pi * u / 2)
    elif 7 <= t < 10:
        u = t - 7
        sc = 1 + 0.12 * math.sin(2 * math.pi * u / 3); dx = 45 * math.sin(2 * math.pi * u / 1.5); dy = 20 * math.sin(2 * math.pi * u / 1.0)
    elif t >= 10:
        face = False
    im = bg.copy()
    if face:
        k = base * sc
        # 얼굴 중심(원본에서 눈 사이 대략 위치)을 화면 가운데 약간 위로
        cx, cy = sw * 0.5, sh * 0.36
        a = math.radians(rot); ca, sa = math.cos(a), math.sin(a)
        # 출력 → 원본 좌표의 역변환 행렬
        ox, oy = W / 2 + dx, H * 0.45 + dy
        m = [ca / k, sa / k, cx - (ca * ox + sa * oy) / k, -sa / k, ca / k, cy - (-sa * ox + ca * oy) / k]
        layer = src.transform((W, H), Image.AFFINE, m, resample=Image.BILINEAR)
        mask = Image.new('L', src.size, 255).transform((W, H), Image.AFFINE, m, resample=Image.BILINEAR)
        im.paste(layer, (0, 0), mask)
    arr = np.asarray(im, dtype=np.uint8)
    noise = rng.integers(-5, 6, size=arr.shape, dtype=np.int16)      # 센서 잡음 흉내
    arr = np.clip(arr.astype(np.int16) + noise, 0, 255).astype(np.uint8)
    # 장면 번호를 왼쪽 위 구석에 흑백 칸으로 적는다(시험에서 어느 장면인지 읽으려고): 흰 칸, 검은 칸, 그리고 10비트
    i = int(round(t * FPS))
    bits = [1, 0] + [(i >> b) & 1 for b in range(10)]
    for j, b in enumerate(bits):
        arr[0:16, j * 16:(j + 1) * 16, :] = 255 if b else 0
    return Image.fromarray(arr)
with open(out, 'wb') as f:
    n = 11 * FPS
    for i in range(n):
        buf = io.BytesIO(); frame(i / FPS).save(buf, 'JPEG', quality=88); f.write(buf.getvalue())
print('frames', n)
