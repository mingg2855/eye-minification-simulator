# 매장 안경테 정면 사진에서 테 앞면만 오려 내는 데 쓰는 함수들.
#   사진(c{n}.png: 테가 가로로 놓이게 돌려서 오려 둔 원본 해상도 그림) 위에서
#   렌즈 구멍의 가장자리(림 안쪽)와 림 바깥쪽을 따라간다. 시작점은 12/26에 눈으로 찍어 둔 점(shop_trace.json).
import json, math, os
import numpy as np, cv2
from scipy.interpolate import splprep, splev

N = 720                                     # 각도 표본 수(0.5도)
HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('SHOP_SRC', os.path.join(HERE, 'src'))                          # c{n}.png 가 있는 폴더
TRACE = os.environ.get('SHOP_TRACE', os.path.join(HERE, '..', 'shop_trace.json'))    # 눈으로 찍어 둔 점과 치수
OUT = os.environ.get('SHOP_OUT', os.path.join(HERE, 'out'))                          # 결과를 쓰는 폴더
TH = np.linspace(-np.pi, np.pi, N, endpoint=False)


def spline_closed(pts, n=2400, smooth=4.0):
    a = np.array(list(pts) + [pts[0]], float)
    tck, _ = splprep([a[:, 0], a[:, 1]], s=len(a) * smooth, per=True)
    x, y = splev(np.linspace(0, 1, n, endpoint=False), tck)
    return np.stack([x, y], 1)


def polar_of(curve, cx, cy):
    """닫힌 곡선(별 모양) → 각도 TH 에서의 반지름"""
    ang = np.arctan2(curve[:, 1] - cy, curve[:, 0] - cx)
    r = np.hypot(curve[:, 0] - cx, curve[:, 1] - cy)
    o = np.argsort(ang)
    ang, r = ang[o], r[o]
    return np.interp(TH, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[r[-1], r, r[0]])


def lum(img):
    f = img.astype(np.float32)
    return 0.114 * f[..., 0] + 0.587 * f[..., 1] + 0.299 * f[..., 2]          # cv2 는 BGR


def polar_strip(L, cx, cy, r0, offs):
    """L 을 (각도, 반지름 = r0(각도) + offs) 격자로 뽑는다 → (N, len(offs))"""
    rr = r0[:, None] + offs[None, :]
    mx = (cx + rr * np.cos(TH)[:, None]).astype(np.float32)
    my = (cy + rr * np.sin(TH)[:, None]).astype(np.float32)
    return cv2.remap(L, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def dp_track(E, lam, maxstep=3):
    """보상 E(각도, 자리)의 합이 크고 이웃 각도끼리 자리가 덜 튀는 길을 찾는다(한 바퀴 닫힌 길)."""
    n, m = E.shape
    E2 = np.concatenate([E, E, E], 0)
    cost = E2[0].astype(np.float64).copy()
    back = np.zeros((3 * n, m), np.int8)
    for i in range(1, 3 * n):
        best = np.full(m, -1e18)
        arg = np.zeros(m, np.int8)
        for d in range(-maxstep, maxstep + 1):
            sh = np.full(m, -1e18)
            if d > 0: sh[d:] = cost[:m - d]
            elif d < 0: sh[:m + d] = cost[-d:]
            else: sh[:] = cost
            val = sh - lam * d * d
            up = val > best
            best[up] = val[up]; arg[up] = d
        cost = best + E2[i]
        back[i] = arg
    j = int(np.argmax(cost))
    path = np.zeros(3 * n, int)
    for i in range(3 * n - 1, -1, -1):
        path[i] = j
        if i > 0: j = j - int(back[i][j])
    return path[n:2 * n]


def smooth_periodic(r, win):
    k = np.ones(win) / win
    return np.convolve(np.r_[r[-win:], r, r[:win]], k, 'same')[win:-win]


def track_edge(L, cx, cy, r0, lo, hi, sign, lam=0.6, maxstep=3, power=0.7, step=1.0, weight=None):
    """r0(각도) 둘레 [lo, hi] px 안에서 밝기 경계를 따라간다. sign=-1: 바깥으로 갈수록 어두워지는 경계(림 안쪽), +1: 밝아지는 경계(림 바깥쪽)"""
    offs = np.arange(lo, hi + 1e-6, step, dtype=np.float32)
    S = polar_strip(L, cx, cy, r0, offs)
    S = cv2.GaussianBlur(S, (0, 0), sigmaX=1.0, sigmaY=1.5)                    # 각도 쪽으로 조금 더 문댄다
    G = np.gradient(S, axis=1) * sign
    E = np.clip(G, 0, None) ** power
    if weight is not None: E = E * weight[:, None]
    p = dp_track(E, lam, maxstep)
    return r0 + offs[p], S, E


def cart(r, cx, cy):
    return np.stack([cx + r * np.cos(TH), cy + r * np.sin(TH)], 1)


def load(n, shop=None, trace=None):
    shop, trace = shop or SRC, trace or TRACE
    P = json.load(open(trace, encoding='utf-8'))[str(n)]
    img = cv2.imread(f'{shop}/c{n}.png', cv2.IMREAD_COLOR)
    f = img.shape[1] / 1400.0
    pts = [[x * f, y * f] for x, y in P['pts']]
    return img, P, pts, f
