# 매장 안경테 정면 사진에서 테 앞면(림 + 코걸이 + 엔드피스)만 오려서, 좌우 대칭인 투명 배경 그림으로 만든다.
#   python cut.py <번호…>      (입력·출력 폴더는 cutlib.py 맨 위의 SHOP_SRC, SHOP_TRACE, SHOP_OUT)
#   → out/cut_<n>.png   (RGBA, 1 mm = S 화소, 가운데 = 코걸이 한가운데)
#     out/cut_<n>.json  (그림 안에서 렌즈 중심 자리, 엔드피스 끝, 다리 색과 굵기, 렌즈 안쪽 테두리 등)
#     out/sh_<n>.png    (얼굴에 지는 그림자로 쓰는 흐린 그림), out/hi_<n>.png (비치는 테만: 가장자리의 반짝임)
#     out/chk_<n>.jpg   (사진 위에 오린 선을 겹친 확인용 그림), out/pre_<n>.jpg (살색 바탕에 올려 본 그림)
# 방법: 림은 렌즈 중심 둘레로 0.5도마다 안쪽·바깥쪽 가장자리를 따라가고(접힌 다리가 겹친 곳은 HINT 의 각도 범위만큼 건너뛰고 매끈하게 이음),
#       코걸이·엔드피스는 HINT 의 네모나 다각형(zone) 안에서 종이가 아닌 화소만 고른다. 덜 가려진 쪽 절반을 좌우로 뒤집어 붙인다.
#       테의 종류에 따라 림을 다루는 방식이 셋이다(hints.py 의 inner, clear).
#         뿔테              : 림의 안쪽·바깥쪽 가장자리를 찾아 그 사이의 사진 화소를 그대로 쓴다.
#         가는 금속 림(ridge): 철사 한가운데를 따라간 뒤 일정한 굵기로 다시 그리고, 색은 사진 속 철사에서 각도마다 읽은 값을 쓴다
#                             (철사가 1 mm가 안 되고 바로 옆에 그림자가 붙어 있어서, 화소를 그대로 오리면 그림자와 종이가 섞인다). 코걸이·엔드피스는 사진 화소 그대로다.
#         비치는 테(clear)   : 사진에는 뒤의 다리와 라벨이 비치므로 화소를 쓰지 않는다. 가려지지 않은 구간에서 잰 단면으로
#                             '빛이 통과하는 비율' 그림을 만들어 얼굴에 곱하고, 반짝임(hi)은 따로 얹는다.
import sys, json, os
import numpy as np, cv2
from scipy.interpolate import CubicSpline
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutlib import *
from hints import HINT

S = 6.0                                         # 결과 그림의 화소/mm
WIDTH = {'metal': (0.35, 2.8), 'acetate': (1.4, 9.0), 'brow': (0.35, 8.0)}


def in_ranges(deg, ranges):
    m = np.zeros(len(deg), bool)
    for a, b in ranges:
        if a <= b: m |= (deg >= a) & (deg <= b)
        else: m |= (deg >= a) | (deg <= b)
    return m


def bridge_gaps(r, bad, win=7):
    """bad 인 각도는 버리고 나머지를 주기 3차 스플라인으로 이어 붙인다."""
    good = ~bad
    if good.all(): return smooth_periodic(r, win)
    rs = smooth_periodic(np.where(good, r, np.interp(np.arange(N), np.flatnonzero(good), r[good], period=N)), win)
    idx = np.flatnonzero(good)
    # 경계 바로 옆 표본은 따라가다 끌려간 값일 수 있어 조금 더 버린다
    keep = idx[::6]
    th = TH[keep]; v = rs[keep]
    cs = CubicSpline(np.r_[th, th[0] + 2 * np.pi], np.r_[v, v[0]], bc_type='periodic')
    out = rs.copy()
    out[bad] = cs(TH[bad])
    return smooth_periodic(out, 5)


def robust_fourier(v, good, order=6, iters=12):
    """주기 함수 v(각도)를 낮은 차수로 맞춘다. 튀는 값은 무게를 줄인다(Tukey)."""
    cols = [np.ones(N)]
    for m in range(1, order + 1): cols += [np.cos(m * TH), np.sin(m * TH)]
    X = np.stack(cols, 1)
    wgt = good.astype(float)
    fit = v.copy()
    for _ in range(iters):
        W = wgt[:, None]
        beta, *_ = np.linalg.lstsq(X * W, v * wgt, rcond=None)
        fit = X @ beta
        res = v - fit
        sc = 1.4826 * np.median(np.abs(res[good])) + 0.6
        u = np.clip(res / (4.0 * sc), -1, 1)
        wgt = good * (1 - u * u) ** 2
    return fit


def spline_smooth(y, bad, sig_good=1.2, sig_bad=3.0):
    """닫힌 곡선의 반지름 y(θ) 를 주기 스플라인으로 매끈하게 한다. 가려져서 이어 붙인 곳(bad)은 덜 믿는다."""
    from scipy.interpolate import splrep, splev
    x = np.r_[TH, TH[0] + 2 * np.pi].astype(np.float64)
    yy = np.r_[y, y[0]].astype(np.float64)
    w = np.where(np.r_[bad, bad[0]], 1.0 / sig_bad, 1.0 / sig_good)
    tck = splrep(x, yy, w=w, per=1, s=float(len(x)))
    return splev(TH.astype(np.float64), tck).astype(np.float32)


def angle_table(tab, sm=6):
    """(각도, 값) 목록 → 각도 TH 마다의 값(둘레를 돌아 이어지게 선으로 잇고 조금 고른다)"""
    a = np.array(sorted(tab), float)
    return smooth_periodic(np.interp(np.rad2deg(TH), a[:, 0], a[:, 1], period=360), sm).astype(np.float32)


def clean_width(wraw, bad, order=2, tol=3.0):
    good = ~bad
    fit = robust_fourier(wraw, good, order)
    lo_, hi_ = np.percentile(wraw[good], [8, 92])                # 믿을 수 있는 각도에서 본 폭의 범위를 벗어나지 않게
    fit = np.clip(fit, lo_, hi_)
    off = np.abs(wraw - fit) > tol
    bad2 = bad | off
    # 벗어난 구간은 양옆으로 조금 넓혀서 버린다
    bad2 = np.convolve(np.r_[bad2[-6:], bad2, bad2[:6]].astype(float), np.ones(9), 'same')[6:-6] > 0
    out = np.where(bad2, fit, wraw)
    return smooth_periodic(out, 15)


def predicate(img, spec, P):
    """종이·그림자가 아닌(테로 보이는) 화소. spec = ('dark', L) | ('warm', L, dRB) | ('thin', bh, th) | ('tint', 비율, L)"""
    f = cv2.GaussianBlur(img, (0, 0), 0.8).astype(np.float32)
    L = 0.114 * f[..., 0] + 0.587 * f[..., 1] + 0.299 * f[..., 2]
    kind = spec[0]
    if kind == 'dark':
        return L < spec[1]
    if kind == 'warm':                                   # 갈색 계열: 어둡거나, 붉은 기가 뚜렷한 화소(그림자는 회색이라 빠진다)
        return (L < spec[1]) | (((f[..., 2] - f[..., 0]) > spec[2]) & (L < 190))
    if kind == 'thin':                                   # 가는 금속: 넓게 문댄 바탕(종이·그림자)과 다른 화소
        k = int(P['k'] * 3.2) | 1
        se = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
        bh = cv2.morphologyEx(L, cv2.MORPH_CLOSE, se) - L            # 바탕보다 어두운 가는 것
        th = L - cv2.morphologyEx(L, cv2.MORPH_OPEN, se)             # 바탕보다 밝은 가는 것(반짝임)
        return (bh > spec[1]) | (th > spec[2])
    if kind == 'tint':                                   # 비치는 색 테: 밝기에 견준 붉은 기(종이·그림자·회색 다리는 0에 가깝다)
        return (((f[..., 2] - f[..., 0]) / np.maximum(L, 40)) > spec[1]) & (L < spec[2])
    raise ValueError(kind)


def radial_width(pm, cx, cy, rin, maxw, gap=6, miss=4):
    """각도마다 안쪽 가장자리에서 바깥으로 pm 이 이어지는 길이"""
    offs = np.arange(0, maxw + 1e-6, 1.0, dtype=np.float32)
    S_ = polar_strip(pm.astype(np.float32), cx, cy, rin, offs) > 0.5
    S_ = cv2.morphologyEx(S_.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((1, gap), np.uint8)) > 0      # 반짝임 틈 메우기
    w = np.zeros(N, np.float32)
    for i in range(N):
        row = S_[i]; run_false = 0; last = 0
        for d in range(2, len(row)):
            if row[d]: last = d; run_false = 0
            else:
                run_false += 1
                if run_false >= miss and last > 0: break
        w[i] = last + 0.5
    from scipy.signal import medfilt
    return medfilt(np.r_[w[-20:], w, w[:20]], 9)[20:-20]


def run(n, show=True):
    img, P, pts, f = load(n)
    H = HINT[n]
    h, w = img.shape[:2]
    L = cv2.GaussianBlur(lum(img), (0, 0), 1.2)
    c0 = spline_closed(pts)
    cx, cy = (c0[:, 0].min() + c0[:, 0].max()) / 2, (c0[:, 1].min() + c0[:, 1].max()) / 2
    r0 = polar_of(c0, cx, cy)
    k0 = (c0[:, 0].max() - c0[:, 0].min()) / P['A']
    deg = np.rad2deg(TH)
    if 'r0_off' in H:                                             # 손으로 그린 선이 그림자를 따라간 곳: (각도, 화소) 만큼 옮겨 놓고 시작한다
        r0 = r0 + angle_table(H['r0_off']).astype(r0.dtype)
    lo, hi = H.get('width', WIDTH[P['rim']['type']])
    spec = H['pred']
    pm = predicate(img, spec, {'k': k0})
    # ── 림 안쪽 가장자리
    inbad = in_ranges(deg, H.get('in_bad', []))
    if H.get('inner') == 'pred':                                  # 테 화소가 시작되는 자리(렌즈 안쪽에 비치는 림 옆면은 렌즈로 친다)
        offs = np.arange(-34, 34.5, 1.0, dtype=np.float32)
        St = polar_strip(pm.astype(np.float32), cx, cy, r0, offs) > 0.5
        rin = r0.copy()
        for i in range(N):
            row = St[i]
            if row[:4].all(): inbad[i] = True; continue            # 처음부터 어둡다: 뒤에 다리가 겹친 곳
            hit = -1
            for d in range(len(row) - 8):
                if row[d:d + 8].all(): hit = d; break
            if hit < 0: inbad[i] = True
            else: rin[i] = r0[i] + offs[hit]
        from scipy.signal import medfilt
        rin = medfilt(np.r_[rin[-20:], rin, rin[:20]], 9)[20:-20]
        inbad = np.convolve(np.r_[inbad[-4:], inbad, inbad[:4]].astype(float), np.ones(7), 'same')[4:-4] > 0
    elif H.get('inner') == 'ridge':                               # 가는 금속 림: 어두운 가는 줄의 한가운데를 따라간다
        kk = int(k0 * H.get('bh', 1.3)) | 1                        # 철사보다 조금 큰 틀: 철사 옆에 넓게 깔린 그림자에는 반응하지 않는다
        se = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (kk, kk))
        Lr = cv2.GaussianBlur(lum(img), (0, 0), 1.0)
        resp = cv2.morphologyEx(Lr, cv2.MORPH_CLOSE, se) - Lr
        if H.get('thw'): resp = np.maximum(resp, (Lr - cv2.morphologyEx(Lr, cv2.MORPH_OPEN, se)) * H['thw'])
        band = H.get('band', 45)
        if band > 0:
            offs = np.arange(-band, band + 0.5, 1.0, dtype=np.float32)
            St = cv2.GaussianBlur(polar_strip(resp, cx, cy, r0, offs), (0, 0), sigmaX=1.5, sigmaY=2.0)
            pth = dp_track(np.clip(St, 0, 160), H.get('lam', 3.0), 2)
            rc = r0 + offs[pth]
            rc = r0 + bridge_gaps(rc - r0, inbad)                 # 가려진 곳은 손으로 그린 선의 모양을 따라 잇고
        else:
            rc = r0.copy()                                        # band=0: 단면에서 읽어 준 자리(r0_off)를 그대로 쓴다(밝은 금색 철사처럼 자동으로 따라가기 어려운 테)
        wire_w = angle_table(H['wtab']) if 'wtab' in H else np.full(N, float(H.get('wire', 10)), np.float32)   # 철사 굵기(화소). 윗테만 굵은 테는 각도마다 준다
        if 'dark_ranges' in H:                                    # 검은 윗테처럼 또렷한 곳: 어두운 띠의 가운데와 폭을 직접 잰다
            offs_d = np.arange(-40, 41, 1.0, dtype=np.float32)
            Sd = polar_strip(pm.astype(np.float32), cx, cy, rc, offs_d) > 0.5
            sel = in_ranges(deg, H['dark_ranges'])
            got = np.zeros(N, bool); dc = np.zeros(N, np.float32); dw = np.zeros(N, np.float32)
            for i in np.flatnonzero(sel):
                idx = np.flatnonzero(Sd[i])
                if not len(idx): continue
                j = int(idx[np.argmin(np.abs(idx - 40))]); a = b = j
                while a > 0 and Sd[i, a - 1]: a -= 1
                while b < 80 and Sd[i, b + 1]: b += 1
                if a == 0 or b == 80 or b - a + 1 > 45: continue  # 뒤의 다리와 붙어 버린 곳은 건너뛴다
                got[i] = True; dc[i] = (a + b) / 2.0 - 40; dw[i] = b - a + 1
            if got.sum() > 20:
                from scipy.signal import medfilt
                gi = np.flatnonzero(got)
                dcs = medfilt(dc[gi], 9); dws = medfilt(dw[gi], 9)
                blend = np.clip(np.minimum(np.arange(len(gi)), np.arange(len(gi))[::-1]) / 12.0, 0, 1)   # 범위 끝에서는 준 값으로 부드럽게 넘어간다
                rc[gi] = rc[gi] + dcs * blend
                wire_w[gi] = wire_w[gi] * (1 - blend) + dws * blend
        rc = spline_smooth(rc, inbad)                             # 철사는 매끈하게 휘므로 전체를 한 번 고른다
        wire_w = smooth_periodic(wire_w, 7).astype(np.float32)
        rin = rc - wire_w / 2
    else:
        rin, _, _ = track_edge(L, cx, cy, r0, -30, 30, -1)
    if H.get('inner') != 'ridge': rin = r0 + bridge_gaps(rin - r0, inbad)                       # 손으로 그린 선에서 벗어난 양을 잇는다(모양은 손으로 그린 선을 따름)
    def fixed(lst):                                               # (각도, 손으로 그린 선 r0 에서 벗어난 화소) 목록 → 그 각도 범위의 반지름
        a = np.array(lst, float)
        m = (deg >= a[:, 0].min()) & (deg <= a[:, 0].max())
        return m, r0[m] + np.interp(deg[m], a[:, 0], a[:, 1])
    if 'in_off' in H:
        for lst in H['in_off']:
            m, v = fixed(lst); rin[m] = v
        rin = smooth_periodic(rin, 5)
    if H.get('smooth_in'): rin = spline_smooth(rin, inbad, sig_good=H['smooth_in'])
    # ── 림 바깥쪽 가장자리: 안쪽 가장자리에서 바깥으로 테 화소가 이어지는 데까지
    wraw = radial_width(pm, cx, cy, rin, hi * k0) if H.get('inner') != 'ridge' else wire_w.copy()
    if H.get('inner') == 'ridge': wid = wraw.copy()
    elif H.get('wfit', True): wid = clean_width(wraw, in_ranges(deg, H.get('out_bad', [])), order=H.get('order', 2), tol=H.get('tol', 3.0))
    else: wid = bridge_gaps(wraw, in_ranges(deg, H.get('out_bad', [])), win=9)       # 폭이 갑자기 바뀌는 테(하금테): 맞춤 없이 잇기만 한다
    wid = np.clip(wid, lo * k0 * 0.8, None)
    for a0, a1, px in H.get('wset', []):                          # 가는 금속 림: 폭을 정해 준다
        wid[in_ranges(deg, [(a0, a1)])] = px
    rout = rin + wid
    if 'out_off' in H:
        for lst in H['out_off']:
            m, v = fixed(lst); rout[m] = v
        rout = rin + np.clip(smooth_periodic(rout - rin, 5), 4, None)
    ci = cart(rin, cx, cy)
    bx0, bx1, by0, by1 = ci[:, 0].min(), ci[:, 0].max(), ci[:, 1].min(), ci[:, 1].max()
    lcx, lcy = (bx0 + bx1) / 2, (by0 + by1) / 2                   # 보이는 렌즈 구멍의 네모 중심
    sgn = 1 if P['side'] == 'R' else -1
    xm = float(H['mid'])
    half_mm = (P['A'] + P['DBL']) / 2
    k = abs(lcx - xm) / half_mm                                   # 화소/mm: 두 렌즈 중심 사이 거리(A + DBL)로 맞춤
    # ── 마스크
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ang = np.arctan2(yy - cy, xx - cx); rad = np.hypot(xx - cx, yy - cy)
    ia = ((ang + np.pi) / (2 * np.pi) * N)
    i0 = np.floor(ia).astype(int) % N; fr = ia - np.floor(ia); i1 = (i0 + 1) % N
    Rin = rin[i0] * (1 - fr) + rin[i1] * fr
    Rout = rout[i0] * (1 - fr) + rout[i1] * fr
    hole = rad < Rin
    ring = (rad >= Rin) & (rad <= Rout)
    mask = ring.copy()
    for z in H.get('zones', []):
        zp = predicate(img, z['pred'], {'k': k0}) if 'pred' in z else pm
        zm = np.zeros((h, w), np.uint8)
        cv2.fillPoly(zm, [np.array(z['poly'], np.int32).reshape(-1, 1, 2)], 1)
        m = (zm > 0) & ~hole
        if not z.get('solid'): m &= zp
        mask |= m
    for z in H.get('cuts', []):                                   # 반드시 지울 곳(다리 끝 등)
        zm = np.zeros((h, w), np.uint8)
        cv2.fillPoly(zm, [np.array(z, np.int32).reshape(-1, 1, 2)], 1)
        mask &= ~(zm > 0)
    mask &= ~hole
    m8 = mask.astype(np.uint8)
    se3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    m8 = cv2.morphologyEx(m8, cv2.MORPH_CLOSE, se3)
    # 구멍(반짝임·장식) 메우기: 렌즈 구멍은 그대로 둔다
    inv = (1 - m8).astype(np.uint8)
    nlab, lab, stats, _ = cv2.connectedComponentsWithStats(inv, 8)
    hl = lab[int(round(lcy)), int(round(lcx))]
    maxhole = (H.get('fill', 2.2) * k) ** 2
    for i in range(1, nlab):
        if i == hl: continue
        x, y, ww, hh, area = stats[i]
        if x == 0 or y == 0 or x + ww >= w or y + hh >= h: continue
        if area < maxhole: m8[lab == i] = 1
    m8[hole] = 0
    m8 = cv2.morphologyEx(m8, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    # 림에 이어진 덩어리만 남긴다
    nlab, lab = cv2.connectedComponents(m8, 8)
    ringlab = np.bincount(lab[ring & (m8 > 0)].ravel(), minlength=nlab); ringlab[0] = 0
    m8 = (lab == int(np.argmax(ringlab))).astype(np.uint8)
    # 대칭축 바깥(반대쪽)은 버린다
    if sgn > 0: m8[:, :int(np.floor(xm))] = 0
    else: m8[:, int(np.ceil(xm)):] = 0
    me = m8.copy()                                                  # 대칭축에서 잘린 자리가 가장자리로 보이지 않게 반대쪽을 접어 붙인 것
    xi = int(np.floor(xm)) if sgn > 0 else int(np.ceil(xm)); wl = min(xi, w - xi)
    if sgn > 0: me[:, xi - wl:xi] = m8[:, xi:xi + wl][:, ::-1]
    else: me[:, xi:xi + wl] = m8[:, xi - wl:xi][:, ::-1]
    # ── 색: 가장자리 바깥 화소는 안쪽 색으로 채운다(밝은 종이 테두리가 남지 않게)
    inner = cv2.erode(m8, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    if inner.sum() < m8.sum() * 0.3: inner = cv2.erode(m8, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
    if H.get('thin_color'): inner = m8.copy()
    _, lbl = cv2.distanceTransformWithLabels((1 - inner).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(inner)
    idx = np.zeros(lbl.max() + 1, np.int64); idx[lbl[ys, xs]] = np.arange(len(ys))
    near = idx[lbl]
    ext = img[ys[near], xs[near]]
    if H.get('inner') == 'ridge':
        blur = cv2.GaussianBlur(img, (0, 0), 1.2)
        rcen = rin + wid / 2.0
        offs_c = np.arange(-2.0, 2.5, 1.0, dtype=np.float32)
        cols3 = np.stack([np.median(polar_strip(np.ascontiguousarray(blur[..., c]).astype(np.float32), cx, cy, rcen, offs_c), 1) for c in range(3)], 1)
        bad_c = in_ranges(deg, H.get('in_bad', []))
        from scipy.signal import medfilt
        for c in range(3):
            v = cols3[:, c].copy()
            v[bad_c] = np.interp(np.flatnonzero(bad_c), np.flatnonzero(~bad_c), v[~bad_c], period=N) if bad_c.any() else v[bad_c]
            v = medfilt(np.r_[v[-12:], v, v[:12]], 9)[12:-12]
            cols3[:, c] = smooth_periodic(v, 5)
        if 'col_set' in H:                                        # 사진에서 색을 읽기 어려운 곳: 다른 각도의 색을 가져오거나 (R, G, B) 로 정한다
            for a0, a1, src in H['col_set']:
                cc = cols3[int(round((np.deg2rad(src) + np.pi) / (2 * np.pi) * N)) % N].copy() if np.isscalar(src) else np.array(src[::-1], float)
                cols3[in_ranges(deg, [(a0, a1)])] = cc
            for c in range(3): cols3[:, c] = smooth_periodic(cols3[:, c], 9)
        # 줄의 가운데는 조금 밝게, 가장자리는 조금 어둡게(둥근 철사 느낌)
        tt = np.clip((rad - Rin) / np.maximum(Rout - Rin, 1e-3), 0, 1)
        shade = 0.86 + 0.28 * np.sin(np.pi * tt) ** 1.5
        wirecol = cols3[i0] * (1 - fr)[..., None] + cols3[i1] * fr[..., None]
        ringsel = ring & (m8 > 0)
        ext = ext.copy()
        ext[ringsel] = np.clip(wirecol[ringsel] * shade[ringsel][:, None], 0, 255).astype(np.uint8)
        # 림 바로 바깥(가장자리 화소가 섞이는 띠)도 같은 색으로
        near_ring = cv2.dilate(ring.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        only_ring = near_ring & ~(m8 > 0)
        ext[only_ring] = np.clip(wirecol[only_ring] * 0.86, 0, 255).astype(np.uint8)
    hi8 = None
    if H.get('clear'):
        C = H['clear']
        fb = cv2.GaussianBlur(img, (0, 0), 1.0).astype(np.float32)
        sel = np.flatnonzero(in_ranges(deg, C['prof']))             # 뒤에 흰 종이만 있는 깨끗한 구간에서 단면을 잰다
        ts = np.linspace(0, 1, 25, dtype=np.float32)
        prof = []
        for i in sel:
            rr = rin[i] + ts * wid[i]
            xs_ = (cx + rr * np.cos(TH[i])).astype(np.float32); ys_ = (cy + rr * np.sin(TH[i])).astype(np.float32)
            line = cv2.remap(fb, xs_[None], ys_[None], cv2.INTER_LINEAR)[0]
            ro = rin[i] + wid[i] + np.arange(12, 27, 2, dtype=np.float32)
            pap = cv2.remap(fb, (cx + ro * np.cos(TH[i])).astype(np.float32)[None], (cy + ro * np.sin(TH[i])).astype(np.float32)[None], cv2.INTER_LINEAR)[0]
            prof.append(line / np.median(pap, 0))
        prof = np.median(np.array(prof), 0)                         # (25, 3) BGR 투과율: 안쪽 가장자리 → 바깥 가장자리
        fold = (prof + prof[::-1]) / 2                              # 가장자리에서 가운데까지(양쪽 평균)
        fold = np.minimum(fold[:13], C.get('tmax', 0.95))
        print('   투과율(가장자리→가운데, R G B):', ' '.join('%.2f/%.2f/%.2f' % (v[2], v[1], v[0]) for v in fold[::3]), ' 림 폭 %.1f mm' % (2 * float(np.median(wid[sel])) / 2.0 / k))
        wref = float(np.median(wid[sel])) / 2.0                     # 가장자리에서 가운데까지 화소
        dist = cv2.distanceTransform(me, cv2.DIST_L2, 5)
        u = np.clip(dist / wref, 0, 1) * 12
        u0 = np.floor(u).astype(int).clip(0, 11); uf = (u - u0)[..., None]
        Tm = fold[u0] * (1 - uf) + fold[u0 + 1] * uf
        deep = np.clip((dist - wref) / (1.5 * k), 0, 1)[..., None]  # 두꺼운 곳(코걸이·엔드피스 안쪽)은 조금 더 짙게
        Tm = Tm * (1 - C.get('deep', 0.14) * deep)
        # 위를 보는 모서리에는 가는 반짝임 줄, 아래를 보는 쪽은 조금 어둡게
        dsm = cv2.GaussianBlur(dist, (0, 0), 2.0)
        gy = cv2.Sobel(dsm, cv2.CV_32F, 0, 1, ksize=3); gx = cv2.Sobel(dsm, cv2.CV_32F, 1, 0, ksize=3)
        gn = np.maximum(np.hypot(gx, gy), 1e-3)
        upf = np.clip(gy / gn, 0, 1)                                # 가장 가까운 가장자리가 위쪽에 있으면 1(안으로 갈수록 dist 가 커지므로 기울기는 아래를 향한다)
        dnf = np.clip(-gy / gn, 0, 1)
        Tm = Tm * (1 - 0.10 * (dnf * np.clip(1 - dist / wref, 0, 1))[..., None])
        rng = np.random.default_rng(7)
        noise = cv2.GaussianBlur(rng.random((h // 8 + 2, w // 8 + 2)).astype(np.float32), (0, 0), 3)
        noise = cv2.resize((noise - noise.min()) / (noise.max() - noise.min()), (w, h), interpolation=cv2.INTER_CUBIC)
        dh, sg = C.get('hi_d', 0.36) * k, C.get('hi_s', 0.17) * k
        hi = np.exp(-((dist - dh) / sg) ** 2) * upf ** 1.5 * np.clip((noise - 0.35) * 2.6, 0, 1) * (me > 0)
        hi8 = np.clip(hi * 255 * C.get('hi_a', 0.6), 0, 255).astype(np.uint8)
        ext = np.clip(Tm * 255, 0, 255).astype(np.uint8)
        H = dict(H, gain=1.0)
    # 흰 종이 기준 색 맞춤
    paper = img[(L > np.percentile(L, 80))]
    pw = np.median(paper, 0).astype(np.float32)
    gain = pw.mean() / pw
    if H.get('clear'): gain = np.ones(3, np.float32)                # 투과율은 이미 종이에 견준 값이다
    ext = np.clip(ext.astype(np.float32) * gain[None, None, :] * H.get('gain', 1.0), 0, 255).astype(np.uint8)
    # ── 절반을 잘라 결과 그림으로: 대칭축이 화소 경계에 오게 옮기고 S/k 배로 줄인다
    scale = S / k
    ys2, xs2 = np.nonzero(m8)
    ext_px = (xs2.max() - xm) if sgn > 0 else (xm - xs2.min())
    half_w = int(np.ceil((ext_px + 6) * scale))
    top = lcy - (ys2.min() - 6); bot = (ys2.max() + 6) - lcy
    up = int(np.ceil(top * scale)); dn = int(np.ceil(bot * scale))
    # 결과 좌표 (u, v): u = sgn * (x - xm) * scale, v = (y - lcy) * scale + up
    M = np.float32([[sgn * scale, 0, -sgn * xm * scale], [0, scale, -lcy * scale + up]])
    size = (half_w, up + dn)
    big = 4
    Mb = M.copy(); Mb[:, :] *= big                                   # 4배로 그린 뒤 넓이 평균으로 줄여 계단을 없앤다
    col = cv2.warpAffine(ext, Mb, (size[0] * big, size[1] * big), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    al = cv2.warpAffine(me * 255, Mb, (size[0] * big, size[1] * big), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    col = cv2.resize(col, size, interpolation=cv2.INTER_AREA); al = cv2.resize(al, size, interpolation=cv2.INTER_AREA)
    halfimg = np.dstack([col, al])
    full = np.concatenate([halfimg[:, ::-1], halfimg], 1)
    cv2.imwrite(f'{OUT}/cut_{n}.png', full)
    if hi8 is not None:                                              # 반짝임만 따로(흰색 + 알파): 곱해서 그리는 본체 위에 보통 방식으로 얹는다
        hl = cv2.resize(cv2.warpAffine(hi8, Mb, (size[0] * big, size[1] * big), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0),
                        size, interpolation=cv2.INTER_AREA)
        hfull = np.concatenate([hl[:, ::-1], hl], 1)
        cv2.imwrite(f'{OUT}/hi_{n}.png', np.dstack([np.full(hfull.shape + (3,), 255, np.uint8), hfull]))
    # 엔드피스 끝(안경다리가 나오는 자리)과 그 둘레의 색
    cols_ = np.flatnonzero(halfimg[..., 3].max(0) > 128)
    xe = int(cols_.max())
    band = halfimg[:, max(0, xe - int(2.2 * S)):xe + 1]
    rows_ = np.flatnonzero(band[..., 3].max(1) > 128)
    ye = (rows_.min() + rows_.max()) / 2.0
    eh = (rows_.max() - rows_.min() + 1) / S
    sel = band[..., 3] > 200
    tc = np.median(band[sel][:, :3], 0) if sel.any() else np.array([40, 40, 40])
    if 'temple' in H: tc = np.array(H['temple'][::-1], float)       # 엔드피스 끝이 다리와 색이 다를 때(은색 경첩 등) 다리 색을 정해 준다
    # 얼굴에 지는 그림자: 알파를 문대서 작게(1 mm = SH 화소) 따로 둔다
    SH, padmm = 1.5, 5.0
    pad = int(round(padmm * S))
    al_full = cv2.copyMakeBorder(full[..., 3], pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0).astype(np.float32)
    al_full = cv2.GaussianBlur(al_full, (0, 0), 1.25 * S)
    shw, shh = int(round(al_full.shape[1] * SH / S)), int(round(al_full.shape[0] * SH / S))
    sh_small = cv2.resize(al_full, (shw, shh), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f'{OUT}/sh_{n}.png', np.clip(sh_small, 0, 255).astype(np.uint8))
    # 렌즈 안쪽 테두리(mm, 렌즈 네모 중심 기준, 귀 쪽 +x)
    cmm = np.stack([sgn * (ci[:, 0] - lcx) / k, (ci[:, 1] - lcy) / k], 1)
    cmo = np.stack([sgn * (cart(rout, cx, cy)[:, 0] - lcx) / k, (cart(rout, cx, cy)[:, 1] - lcy) / k], 1)
    meta = {'n': n, 'S': S, 'w': int(full.shape[1]), 'h': int(full.shape[0]), 'cx': half_w, 'cy': up, 'half': half_mm, 'k': k,
            'A_vis': (bx1 - bx0) / k, 'B_vis': (by1 - by0) / k, 'gap_vis': 2 * abs((bx0 if sgn > 0 else bx1) - xm) / k,
            'end_mm': ext_px / k - half_mm - (bx1 - bx0) / k / 2,
            'end': [round(xe / S, 2), round((ye - up) / S, 2)], 'end_h': round(float(eh), 2),
            'temple': [int(tc[2]), int(tc[1]), int(tc[0])], 'sh': {'s': SH, 'pad': padmm, 'w': shw, 'h': shh, 'a': float(H.get('shadow', 1.0))},
            'mode': 'multiply' if H.get('clear') else 'normal',
            'contour': [[round(float(a), 3), round(float(b), 3)] for a, b in cmm[::2]],
            'outer': [[round(float(a), 3), round(float(b), 3)] for a, b in cmo[::4]]}
    json.dump(meta, open(f'{OUT}/cut_{n}.json', 'w'))
    print(n, P['model'], 'k %.2f px/mm' % k, 'visible lens %.1f x %.1f mm (nominal A %s)' % (meta['A_vis'], meta['B_vis'], P['A']),
          'gap %.1f (DBL %s)' % (meta['gap_vis'], P['DBL']), 'end +%.1f mm' % meta['end_mm'], 'sprite', full.shape[1], 'x', full.shape[0])
    if show:
        # 확인 1: 사진 위에 오린 선
        vis = img.copy()
        cnts, _ = cv2.findContours(m8, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        cv2.drawContours(vis, cnts, -1, (0, 255, 0), 1, cv2.LINE_AA)
        cv2.line(vis, (int(xm), 0), (int(xm), h), (0, 200, 255), 1)
        for z in H.get('zones', []):
            cv2.polylines(vis, [np.array(z['poly'], np.int32).reshape(-1, 1, 2)], True, (255, 160, 0), 1, cv2.LINE_AA)
        for a in range(-180, 180, 15):
            i = int(round((np.deg2rad(a) + np.pi) / (2 * np.pi) * N)) % N
            px = cx + (rout[i] + 30) * np.cos(TH[i]); py = cy + (rout[i] + 30) * np.sin(TH[i])
            cv2.putText(vis, str(a), (int(px) - 16, int(py) + 6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1, cv2.LINE_AA)
        xa, xb = (int(xm - 20), int(min(w, xm + ext_px + 40))) if sgn > 0 else (int(max(0, xm - ext_px - 40)), int(xm + 20))
        ya, yb = int(max(0, ys2.min() - 40)), int(min(h, ys2.max() + 40))
        crop = vis[ya:yb, xa:xb]
        z = min(1.0, 1500 / crop.shape[1])
        cv2.imwrite(f'{OUT}/chk_{n}.jpg', cv2.resize(crop, None, fx=z, fy=z, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 90])
        # 확인 2: 살색 바탕
        pad = 30
        bg = np.zeros((full.shape[0] + 2 * pad, full.shape[1] + 2 * pad, 3), np.float32)
        bg[:] = (150, 178, 222)                                   # BGR 살색
        a = np.zeros(bg.shape[:2], np.float32); a[pad:-pad, pad:-pad] = full[..., 3] / 255.0
        sh = cv2.GaussianBlur(np.roll(a, 5, 0), (0, 0), 5) * 0.32
        bg *= (1 - sh[..., None] * 0.8)
        fg = np.zeros_like(bg); fg[pad:-pad, pad:-pad] = full[..., :3]
        if meta['mode'] == 'multiply':                             # 비치는 테: 바탕에 곱하고 반짝임을 얹는다
            outp = bg * (1 - a[..., None]) + bg * fg / 255.0 * a[..., None]
            ha = np.zeros(bg.shape[:2], np.float32); ha[pad:-pad, pad:-pad] = cv2.imread(f'{OUT}/hi_{n}.png', cv2.IMREAD_UNCHANGED)[..., 3] / 255.0
            outp = outp * (1 - ha[..., None]) + 255.0 * ha[..., None]
        else:
            outp = bg * (1 - a[..., None]) + fg * a[..., None]
        outp = cv2.resize(outp.astype(np.uint8), None, fx=1.5, fy=1.5, interpolation=cv2.INTER_CUBIC)
        cv2.imwrite(f'{OUT}/pre_{n}.jpg', outp, [cv2.IMWRITE_JPEG_QUALITY, 92])
    return meta


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for a in sys.argv[1:]:
        run(int(a))
