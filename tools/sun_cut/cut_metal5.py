# 투브릿지 금속 선글라스(5번): 흰 바탕, 은색 금속 테, 푸른 기가 도는 회색 렌즈
#   림(구멍 둘레의 고리), 윗막대와 아래 브리지, 엔드피스만 남긴다. 뒤로 접힌 다리와 코받침은 뺀다(화면에서 그린다).
#   실물 사진이라 좌우가 조금 달라서, 렌즈가 더 깨끗하게 나뉜 왼쪽 절반을 뒤집어 붙인다.
#   cut_metal5.py <사진 폴더> <결과 폴더>
import sys, numpy as np, cv2
from scipy import ndimage as ndi
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import sunlib as sl
src, out = sys.argv[1], sys.argv[2]
TOTAL = 140.0
im = cv2.imread(f'{src}/u5', cv2.IMREAD_UNCHANGED)[..., :3]
h, w = im.shape[:2]
L = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
B, R = im[..., 0].astype(np.int16), im[..., 2].astype(np.int16)
bg = np.array([255.0, 255.0, 255.0])
nonwhite = (255 - im.min(2).astype(np.int16)) > 18
# 렌즈: 푸른 기(B > R)가 도는 회색. 금속은 따뜻한 기(R > B)
lens = nonwhite & ((B - R) >= 2) & (L > 110) & (L < 240)
lens = cv2.morphologyEx(lens.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
(mL, bL), (mR, bR) = sl.two_lenses(lens)
ys, xs = np.where(sl.biggest(nonwhite))
X0, X1 = xs.min(), xs.max()
cxm = (X0 + X1) / 2.0                                           # 좌우 끝의 가운데 = 테의 한가운데
cxL, cyl = (bL[0] + bL[1]) / 2.0, (bL[2] + bL[3]) / 2.0
half = cxm - cxL
r = sl.hull_polar(mL, cxL, cyl, True)
k = 9; r = np.convolve(np.r_[r[-k:], r, r[:k]], np.ones(k) / k, 'same')[k:-k]
g = dict(cxm=cxm, cyl=cyl, half=half, cont=np.stack([r * np.cos(sl.TH), r * np.sin(sl.TH)], 1))
S = (X1 - X0 + 1) / TOTAL
print('centre x %.1f (렌즈 상자로는 %.1f) cyl %.1f half %.1f S %.3f' % (cxm, (bL[0] + bL[1] + bR[0] + bR[1]) / 4.0, cyl, half, S))
hole = sl.hole_mask((h, w), g) > 0.5
# 림 굵기: 구멍 가장자리에서 바깥으로 흰 바탕이 나올 때까지(각도마다), 그 중앙값
dist = cv2.distanceTransform((~hole).astype(np.uint8), cv2.DIST_L2, 5)
ws = []
for i in range(0, 720, 4):
    th = sl.TH[i]; r0 = np.hypot(*g['cont'][i])
    for d in range(2, 60):
        x = int(round(cxL - (r0 + d) * np.cos(th))); y = int(round(cyl + (r0 + d) * np.sin(th)))
        if not nonwhite[y, x]: ws.append(d); break
Wr = float(np.median(ws))
print('rim width px: median %.1f (10%% %.1f, 90%% %.1f) = %.2f mm' % (Wr, np.percentile(ws, 10), np.percentile(ws, 90), Wr / S))
ring = nonwhite & ~hole & (dist <= Wr + 2.0)
# 윗막대와 아래 브리지: 가운데 세로줄에서 금속이 있는 줄의 범위
colm = nonwhite[:, int(cxm) - 3:int(cxm) + 4].any(1)
runs = np.where(colm)[0]
runs = runs[(runs > bL[2] - 40) & (runs < cyl)]
ytop, ybot = runs.min(), runs.max()
print('bar/bridge rows at centre', ytop, ybot)
xx, yy = np.meshgrid(np.arange(w), np.arange(h))
bars = nonwhite & ~hole & (xx >= cxL) & (xx <= cxm + 1) & (yy >= ytop - 3) & (yy <= ybot + 3)
# 엔드피스: 가장 바깥 25화소 안에 금속이 있는 줄의 범위, 구멍의 귀 쪽 끝보다 바깥
er = np.where(nonwhite[:, X0:X0 + 25].any(1))[0]
er = er[(er > bL[2] - 30) & (er < cyl)]
e0, e1 = er.min(), er.max()
endz = nonwhite & ~hole & (xx <= bL[0] + 6) & (yy >= e0 - 1) & (yy <= e1 + 1)
print('end piece rows', e0, e1, 'height %.1f mm' % ((e1 - e0 + 1) / S))
keep = ring | bars | endz
keep[:, int(np.ceil(cxm)) + 1:] = False
keep = sl.biggest(keep)
keep = ndi.binary_fill_holes(keep | hole) & ~hole              # 금속 안의 흰 반짝임(구멍으로 잡힌 것)을 메운다. 막대 사이의 빈 곳은 바깥과 이어져 있어 그대로 남는다
keep = (cv2.medianBlur(keep.astype(np.uint8) * 255, 5) > 127) & ~hole      # 밝은 금속 면과 흰 바탕의 경계가 우툴두툴한 것을 다듬는다
keep[:, int(np.ceil(cxm)) + 1:] = False
# 왼쪽 절반을 뒤집어 오른쪽에 붙인다
c2 = int(round(2 * cxm))
full_keep = keep.copy(); imf = im.copy()
xs_l = np.arange(0, int(np.floor(cxm)) + 1)
xs_r = c2 - xs_l
ok = xs_r < w
full_keep[:, xs_r[ok]] = keep[:, xs_l[ok]]
imf[:, xs_r[ok]] = im[:, xs_l[ok]]
Lf = cv2.cvtColor(imf, cv2.COLOR_BGR2GRAY).astype(np.float32)
alpha = sl.soft_alpha(full_keep)
F = sl.decontaminate(imf, full_keep, bg, np.clip((255.0 - Lf) / 60.0, 0.5, 1.0), reach=1.6)
end = [(cxm - X0) / S, ((e0 + e1) / 2.0 - cyl) / S]
blk = keep & (xx < X0 + 60) & (yy >= e0) & (yy <= e1)
temple = np.median(im[blk], 0)[::-1]
hm = sl.hole_mask((h, w), g) > 0.99
lens_rgb = np.median(im[hm & (xx < cxm)], 0)[::-1]
print('temple colour', temple.round().tolist(), 'lens colour', lens_rgb.round().tolist())
ky, kx = np.where(full_keep)
sl.pack('g5', F, alpha, g, S, out, end, (e1 - e0 + 1) / S, temple, TOTAL,
        extra={'templeH': 1.8, 'lens_rgb': [int(v) for v in lens_rgb], 'bg_rgb': [255, 255, 255], 'rim_w': round(Wr / S, 2),
               'src_box': [int(X0), int(ky.min()), int(X1), int(ky.max())], 'src_centre': [float(cxm), float(cyl)]})
# 확인 그림
vis = im.copy()
cs, _ = cv2.findContours(full_keep.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
cv2.drawContours(vis, cs, -1, (0, 0, 255), 1)
cv2.line(vis, (int(round(cxm)), 250), (int(round(cxm)), 800), (255, 0, 0), 1)
cv2.imwrite(f'{out}/chk_5.png', cv2.resize(vis[250:800, 290:1520], None, fx=1.3, fy=1.3, interpolation=cv2.INTER_AREA))
