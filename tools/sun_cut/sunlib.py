# 선글라스 제품 사진(밝은 단색 바탕의 정면 사진)에서 테 앞면을 오려 내는 데 쓰는 함수들
import json, numpy as np, cv2
from scipy import ndimage as ndi

S_OUT = 6.0                                   # 오려 낸 그림의 축척(1 mm = 6 화소). 매장 안경테 그림과 같다
TH = np.linspace(0, 2 * np.pi, 720, endpoint=False)


def biggest(mask):
    num, lab, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), 8)
    if num < 2: return mask.astype(bool)
    return lab == (1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])))


def hull_polar(mask, cx, cy, flip):
    """덩어리의 볼록 껍질을 (cx, cy) 둘레의 각도마다 반지름으로. flip 이면 좌우를 뒤집어(귀 쪽이 +x 가 되게) 잰다"""
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    hl = cv2.convexHull(max(cs, key=cv2.contourArea)).reshape(-1, 2).astype(np.float64)
    pts = []
    for a, b in zip(hl, np.roll(hl, -1, 0)):
        k = max(2, int(np.hypot(*(b - a)) * 4))
        pts.append(a + (b - a) * np.linspace(0, 1, k, endpoint=False)[:, None])
    p = np.concatenate(pts)
    x = (p[:, 0] - cx) * (-1 if flip else 1); y = p[:, 1] - cy
    ang = np.arctan2(y, x) % (2 * np.pi); r = np.hypot(x, y)
    o = np.argsort(ang); ang, r = ang[o], r[o]
    return np.interp(TH, np.r_[ang[-1] - 2 * np.pi, ang, ang[0] + 2 * np.pi], np.r_[r[-1], r, r[0]])


def two_lenses(lens_mask):
    """렌즈 덩어리 둘(왼쪽, 오른쪽)의 마스크와 상자"""
    num, lab, st, cen = cv2.connectedComponentsWithStats(lens_mask.astype(np.uint8), 8)
    two = sorted((np.argsort(-st[1:, cv2.CC_STAT_AREA])[:2] + 1).tolist(), key=lambda i: cen[i][0])
    out = []
    for i in two:
        m = lab == i
        cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        hl = cv2.convexHull(max(cs, key=cv2.contourArea)).reshape(-1, 2)
        out.append((m, (hl[:, 0].min(), hl[:, 0].max(), hl[:, 1].min(), hl[:, 1].max())))
    return out


def lens_geometry(lens_mask, smooth=9):
    """두 렌즈 구멍 → 테의 한가운데(cxm), 렌즈 가운데 높이(cyl), 가운데에서 렌즈 가운데까지(half_px), 좌우를 평균한 구멍 모양(cont_px: 귀 쪽 +x)"""
    (mL, bL), (mR, bR) = two_lenses(lens_mask)
    cxm = (bL[0] + bL[1] + bR[0] + bR[1]) / 4.0
    cyl = (bL[2] + bL[3] + bR[2] + bR[3]) / 4.0
    half = ((bR[0] + bR[1]) / 2.0 - (bL[0] + bL[1]) / 2.0) / 2.0
    rL = hull_polar(mL, cxm - half, cyl, True)
    rR = hull_polar(mR, cxm + half, cyl, False)
    diff = np.abs(rL - rR)
    r = (rL + rR) / 2
    if smooth: r = np.convolve(np.r_[r[-smooth:], r, r[:smooth]], np.ones(smooth) / smooth, 'same')[smooth:-smooth]
    cont = np.stack([r * np.cos(TH), r * np.sin(TH)], 1)
    return dict(cxm=cxm, cyl=cyl, half=half, cont=cont, diff=(float(diff.mean()), float(diff.max())), boxes=(bL, bR))


def hole_mask(shape, g, scale=1.0, ox=0.0, oy=0.0, grow=0.0, ss=4):
    """두 렌즈 구멍을 덮는 정도(0~1). 좌표 = (원본 − (ox, oy)) × scale. grow: 구멍을 바깥으로 넓히는 화소 수(결과 화소)"""
    h, w = shape
    big = np.zeros((h * ss, w * ss), np.uint8)
    c = g['cont']
    rr = np.hypot(c[:, 0], c[:, 1])
    c2 = c * ((rr * scale + grow) / np.maximum(rr * scale, 1e-6))[:, None] * scale
    for side in (-1, 1):
        px = ((g['cxm'] + side * g['half'] - ox) * scale + side * c2[:, 0]) * ss
        py = ((g['cyl'] - oy) * scale + c2[:, 1]) * ss
        cv2.fillPoly(big, [np.round(np.stack([px, py], 1)).astype(np.int32)], 255)
    return cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0


def soft_alpha(mask, sigma=0.7):
    """딱딱한 마스크의 가장자리만 부드럽게(안쪽 가장자리 화소는 0.75쯤, 바깥은 0)"""
    g = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), sigma)
    return np.clip((g - 0.5) / 0.35, 0, 1) * mask


def decontaminate(im, mask, bg, cover, reach=2.5):
    """가장자리 화소에 섞인 바탕색을 뺀다. cover: 그 화소를 물체가 덮은 정도의 어림(0~1)"""
    F = im.astype(np.float32).copy()
    dist = cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, 3)
    near = mask & (dist < reach)
    c = np.clip(cover, 0.25, 1.0)[near][:, None]
    F[near] = (F[near] - (1 - c) * bg[None, :].astype(np.float32)) / c
    return np.clip(F, 0, 255)


def pack(key, F, alpha, g, S, out, end, end_h, temple, total, extra=None, pre_bg=(150, 178, 222), nohole=False):
    """원본 해상도의 색 F(BGR), 알파(구멍을 뚫기 전) → 1 mm = S_OUT 화소 그림과 그림자, 치수 파일"""
    f = S_OUT / S
    ys, xs = np.where(alpha > 0.02)
    m = 3
    reach = max(g['cxm'] - xs.min(), xs.max() - g['cxm']) + m            # 가운데에서 좌우로 같은 폭
    xa, xb = int(np.floor(g['cxm'] - reach)), int(np.ceil(g['cxm'] + reach)) + 1
    ya, yb = max(0, ys.min() - m), min(alpha.shape[0], ys.max() + m + 1)
    xa2, xb2 = max(0, xa), min(alpha.shape[1], xb)
    P = np.zeros((yb - ya, xb - xa, 4), np.float32)
    P[:, xa2 - xa:xb2 - xa, :3] = F[ya:yb, xa2:xb2] * alpha[ya:yb, xa2:xb2, None]
    P[:, xa2 - xa:xb2 - xa, 3] = alpha[ya:yb, xa2:xb2] * 255.0
    W, H = int(round(P.shape[1] * f)), int(round(P.shape[0] * f))
    fx, fy = W / P.shape[1], H / P.shape[0]
    R = cv2.resize(P, (W, H), interpolation=cv2.INTER_CUBIC if f > 1.02 else cv2.INTER_AREA)
    # 구멍은 결과 해상도에서 바로 그린다(가장자리가 또렷하게). 무테는 구멍을 뚫지 않는다(금속이 렌즈 위에 겹쳐 있다)
    g2 = dict(cxm=(g['cxm'] - xa) * fx, cyl=(g['cyl'] - ya) * fy, half=g['half'] * fx, cont=g['cont'] * fx)
    hole = np.zeros((H, W), np.float32) if nohole else hole_mask((H, W), g2)
    a = np.clip(R[..., 3], 0, 255) / 255.0
    col = np.where(a[..., None] > 1e-3, R[..., :3] / np.maximum(a[..., None], 1e-3), 0)
    a = a * (1 - hole)
    full = np.dstack([np.clip(col, 0, 255), a * 255.0]).astype(np.uint8)
    full[full[..., 3] == 0, :3] = 0
    cv2.imwrite(f'{out}/cut_{key}.png', full)
    # 그림자(매장 안경테와 같은 방식): 알파를 문대서 1 mm = 1.5 화소로
    SH, padmm = 1.5, 5.0
    pad = int(round(padmm * S_OUT))
    al = cv2.copyMakeBorder(full[..., 3], pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0).astype(np.float32)
    al = cv2.GaussianBlur(al, (0, 0), 1.25 * S_OUT)
    shw, shh = int(round(al.shape[1] * SH / S_OUT)), int(round(al.shape[0] * SH / S_OUT))
    cv2.imwrite(f'{out}/sh_{key}.png', np.clip(cv2.resize(al, (shw, shh), interpolation=cv2.INTER_AREA), 0, 255).astype(np.uint8))
    cmm = g['cont'] / S
    A = float(cmm[:, 0].max() - cmm[:, 0].min()); B = float(cmm[:, 1].max() - cmm[:, 1].min())
    off = [float(cmm[:, 0].max() + cmm[:, 0].min()) / 2, float(cmm[:, 1].max() + cmm[:, 1].min()) / 2]
    meta = {'key': key, 'S': S_OUT, 'src_S': round(S, 3), 'w': W, 'h': H, 'cx': round(g2['cxm'], 2), 'cy': round(g2['cyl'], 2),
            'A_vis': round(A, 2), 'B_vis': round(B, 2), 'DBL': round(2 * g['half'] / S - A, 2), 'total': total, 'box_off': [round(v, 3) for v in off],
            'end': [round(end[0], 2), round(end[1], 2)], 'end_h': round(end_h, 2), 'temple': [int(v) for v in temple],
            'sh': {'s': SH, 'pad': padmm, 'w': shw, 'h': shh, 'a': 1.0},
            'contour': [[round(float(x), 3), round(float(y), 3)] for x, y in cmm[::2]]}
    if extra: meta.update(extra)
    json.dump(meta, open(f'{out}/cut_{key}.json', 'w'))
    # 확인 그림: 살색 바탕 위(그림자 포함)
    p = 30
    bg = np.zeros((H + 2 * p, W + 2 * p, 3), np.float32); bg[:] = pre_bg
    aa = np.zeros(bg.shape[:2], np.float32); aa[p:-p, p:-p] = full[..., 3] / 255.0
    sh = cv2.GaussianBlur(np.roll(aa, 5, 0), (0, 0), 5) * 0.32
    bg *= (1 - sh[..., None] * 0.8)
    fg = np.zeros_like(bg); fg[p:-p, p:-p] = full[..., :3]
    cv2.imwrite(f'{out}/pre_{key}.png', (bg * (1 - aa[..., None]) + fg * aa[..., None]).astype(np.uint8))
    print(key, 'sprite %dx%d' % (W, H), 'S %.3f→%.1f' % (S, S_OUT), 'A %.1f B %.1f DBL %.1f total %s' % (A, B, meta['DBL'], total), 'end', meta['end'], 'box_off', meta['box_off'])
    return meta
