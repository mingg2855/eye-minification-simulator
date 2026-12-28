# 무테 금속 선글라스(3번): 흰 바탕, 옅은 색 렌즈, 금속 브리지 막대와 넓적한 엔드피스
#   테두리가 없어서 그림에는 브리지 막대와 엔드피스(다리 앞쪽 넓적한 금속)만 남긴다. 렌즈 가장자리와 색은 화면에서 그린다.
#   실물 사진이라 왼쪽 절반을 뒤집어 붙인다.
#   cut_rimless3.py <사진 폴더> <결과 폴더>
import sys, numpy as np, cv2
from scipy import ndimage as ndi
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import sunlib as sl
src, out = sys.argv[1], sys.argv[2]
TOTAL = 138.0
im = cv2.imread(f'{src}/u3', cv2.IMREAD_UNCHANGED)[..., :3]
h, w = im.shape[:2]
L = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
B, R = im[..., 0].astype(np.int16), im[..., 2].astype(np.int16)
bg = np.array([255.0, 255.0, 255.0])
nonwhite = L < 240
ys, xs = np.where(sl.biggest(nonwhite))
X0, X1 = xs.min(), xs.max()
cxm = (X0 + X1) / 2.0
S = (X1 - X0 + 1) / TOTAL
xx, yy = np.meshgrid(np.arange(w), np.arange(h))
# 렌즈: 고른 옅은 색(밝기 194~206). 엔드피스의 넓은 면(187~192)과 코받침, 비쳐 보이는 다리는 빠진다
lens = (L >= 193.5) & (L <= 207) & (np.abs((R - B) - 12) <= 9)
lens = cv2.morphologyEx(lens.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
(mL, bL), (mR, bR) = sl.two_lenses(lens)
print('lens boxes', [float(v) for v in bL], [float(v) for v in bR], 'cxm %.1f (상자로는 %.1f)' % (cxm, (bL[0] + bL[1] + bR[0] + bR[1]) / 4.0), 'S %.3f' % S)
# 엔드피스 자리(줄 범위와 안쪽 끝)를 먼저 어림한다: 렌즈 바깥(귀 쪽)에 금속이 있는 줄, 렌즈 안에서 어두운 세로선이 끝나는 곳
er = np.where(nonwhite[:, X0:int(bL[0]) - 3].any(1))[0]
e0, e1 = er.min(), er.max()
band = L[e0 + 4:e1 - 3, int(bL[0]):int(bL[0]) + 45]
x_in = int(bL[0]) + int(np.where((band < 150).mean(0) > 0.4)[0].max()) + 2
# 둘째로, 아래쪽의 조금 어두운 곳까지 넣어서 렌즈를 다시 잡는다. 엔드피스 자리는 빼고, 첫 어림의 좌우·위 끝을 넘지 않게 한다(코받침이 딸려 오지 않게)
lens2 = (L >= 183) & (L <= 207) & (np.abs((R - B) - 12) <= 10) & (xx < cxm)
lens2 &= ~((xx <= x_in + 2) & (yy >= e0 - 2) & (yy <= e1 + 2))
lens2 &= (xx >= bL[0] - 1) & (xx <= bL[1] + 1) & (yy >= bL[2] - 1)
lens2 = cv2.morphologyEx(lens2.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)))
mL = sl.biggest(lens2)
yl, xl = np.where(mL)
bL = (float(xl.min()), float(xl.max()), float(yl.min()), float(yl.max()))
print('lens box (둘째)', bL)
cxL, cyl = (bL[0] + bL[1]) / 2.0, (bL[2] + bL[3]) / 2.0
r = sl.hull_polar(mL, cxL, cyl, True) + 1.3                    # 가장자리의 어두운 한 줄(렌즈 옆면)까지
k = 5; r = np.convolve(np.r_[r[-k:], r, r[:k]], np.ones(k) / k, 'same')[k:-k]
g = dict(cxm=cxm, cyl=cyl, half=cxm - cxL, cont=np.stack([r * np.cos(sl.TH), r * np.sin(sl.TH)], 1))
xe = cxL - (g['cont'][:, 0].max())                              # 렌즈의 귀 쪽 끝(화면 x)
# 엔드피스: 렌즈 바깥(귀 쪽)에 금속이 있는 줄의 범위 → 그 줄들에서 x 는 바깥 끝부터 나사 자리까지
print('end piece rows', e0, e1, 'x', X0, '→', x_in, '(lens edge %.1f)' % xe, 'height %.1f mm' % ((e1 - e0 + 1) / S))
block = (xx >= X0) & (xx <= x_in) & (yy >= e0) & (yy <= e1) & (nonwhite | (xx >= xe))
# 엔드피스 아래로 비쳐 보이는 다리의 시작 부분은 뺀다: 렌즈 안쪽(x > xe)에서는 블록의 위아래 가장자리(어두운 줄) 사이만
# 브리지 막대: 가운데 세로줄에서 금속이 있는 줄, 렌즈 코 쪽 위 모서리의 나사 자리까지
cm = np.where(nonwhite[:, int(cxm) - 2:int(cxm) + 3].any(1))[0]
cm = cm[cm < cyl]
b0, b1 = cm.min(), cm.max()
xn = cxL + (-g['cont'][:, 0]).max()                             # 렌즈의 코 쪽 끝
bar = (yy >= b0 - 4) & (yy <= b1 + 5) & (xx >= xn - 27) & (xx <= cxm + 1) & (L < 188)
bar = sl.biggest(bar | ((yy >= b0) & (yy <= b1) & (np.abs(xx - cxm) <= 2)))
print('bar rows', b0, b1, 'x from', int(xn - 27), 'lens nasal edge %.1f' % xn)
keep = block | bar
keep[:, int(np.ceil(cxm)) + 1:] = False
keep = ndi.binary_fill_holes(keep)
keep = cv2.medianBlur(keep.astype(np.uint8) * 255, 3) > 127
c2 = int(round(2 * cxm))
full_keep = keep.copy(); imf = im.copy()
xs_l = np.arange(0, int(np.floor(cxm)) + 1); xs_r = c2 - xs_l; ok = xs_r < w
full_keep[:, xs_r[ok]] = keep[:, xs_l[ok]]
imf[:, xs_r[ok]] = im[:, xs_l[ok]]
Lf = cv2.cvtColor(imf, cv2.COLOR_BGR2GRAY).astype(np.float32)
alpha = sl.soft_alpha(full_keep)
F = sl.decontaminate(imf, full_keep & (Lf > 215), bg, np.clip((255.0 - Lf) / 60.0, 0.5, 1.0), reach=1.6)
end = [(cxm - X0) / S, ((e0 + e1) / 2.0 - cyl) / S]
temple = np.median(im[(xx >= X0 + 18) & (xx <= int(xe) - 2) & (yy >= e0 + 4) & (yy <= e1 - 4)], 0)[::-1]
lens_rgb = np.median(im[mL], 0)[::-1]
print('temple colour', temple.round().tolist(), 'lens colour', lens_rgb.round().tolist())
ky, kx = np.where(full_keep)
# 그림에는 렌즈 구멍을 뚫지 않는다(브리지와 엔드피스가 렌즈 위에 겹쳐 있다): pack 에 넘기는 구멍 모양은 치수용, 그림용 구멍은 0
meta = sl.pack('g3', F, alpha, g, S, out, end, (e1 - e0 + 1) / S, temple, TOTAL, nohole=True,
               extra={'templeH': 6.0, 'lens_rgb': [int(v) for v in lens_rgb], 'bg_rgb': [255, 255, 255],
                      'src_box': [int(X0), int(bL[2]) - 2, int(X1), int(bL[3]) + 2], 'src_centre': [float(cxm), float(cyl)]})
vis = im.copy()
cs, _ = cv2.findContours(full_keep.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
cv2.drawContours(vis, cs, -1, (0, 0, 255), 1)
for side in (-1, 1):
    pts = np.stack([cxm + side * g['half'] + side * g['cont'][:, 0], cyl + g['cont'][:, 1]], 1)
    cv2.polylines(vis, [np.round(pts).astype(np.int32)], True, (0, 160, 0), 1)
cv2.imwrite(f'{out}/chk_3.png', cv2.resize(vis[95:270, 210:790], None, fx=2.7, fy=2.7, interpolation=cv2.INTER_CUBIC))
