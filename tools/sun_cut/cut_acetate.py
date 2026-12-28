# 뿔테 선글라스 두 장(1 오벌, 2 캣아이): 검은 테, 어두운 렌즈, 밝은 단색 바탕
#   cut_acetate.py <사진 폴더> <번호> <결과 폴더>
import sys, numpy as np, cv2
from scipy import ndimage as ndi
sys.path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
import sunlib as sl
src, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
CFG = {
    1: dict(rows=(60, 300), total=141.0, lens_thr=40, key='g1', templeH=4.2),     # 사진 아래쪽(착용 사진)은 쓰지 않는다: 위의 제품 사진만
    2: dict(rows=(0, 699), total=148.0, lens_thr=45, key='g2', templeH=7.0),
}[n]
im = cv2.imread(f'{src}/u{n}', cv2.IMREAD_UNCHANGED)[..., :3]
im = im[CFG['rows'][0]:CFG['rows'][1]]
L = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
bg = np.median(np.concatenate([im[:4].reshape(-1, 3), im[-4:].reshape(-1, 3)]), 0)
bgL = float(np.median(np.r_[L[:4].ravel(), L[-4:].ravel()]))

# 1. 바깥 윤곽. 바닥 그림자는 테의 맨 아래보다 아래에 있어서, 어두운 화소(테)가 끝나는 줄 아래는 잘라 낸다
dark = sl.biggest(L < 80)
ybot = int(np.where(dark.any(1))[0].max())
hard = (bgL - L) > 60
hard[ybot + 1:] = False
solid = ndi.binary_fill_holes(sl.biggest(hard))
for x in np.where(solid.any(0))[0]:
    col = np.where(solid[:, x])[0]; d = np.where(dark[:, x])[0]
    if len(d) and col.max() > d.max() + 1: solid[d.max() + 2:, x] = False
solid = ndi.binary_fill_holes(sl.biggest(solid))
ys, xs = np.where(solid)
X0, X1, Y0, Y1 = xs.min(), xs.max(), ys.min(), ys.max()
S = (X1 - X0 + 1) / CFG['total']

# 2. 렌즈 구멍: 테(검정)보다 밝고 바탕보다 어두운 큰 덩어리 둘의 볼록 껍질, 좌우 평균
lens = solid & (L > CFG['lens_thr']) & (L < bgL - 40)
lens = cv2.morphologyEx(lens.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
g = sl.lens_geometry(lens)
print('L/R diff mean %.2f max %.2f px' % g['diff'], '| centre x %.1f (윤곽 가운데 %.1f)' % (g['cxm'], (X0 + X1) / 2))

# 3. 알파와 색: 가장자리 화소에 섞인 밝은 바탕색을 뺀다(검은 테라서 밝기로 덮인 정도를 어림)
alpha = sl.soft_alpha(solid)
F = sl.decontaminate(im, solid, bg, (bgL - L) / (bgL - 25.0))

# 4. 엔드피스 끝(다리가 시작되는 곳): 윤곽이 가장 바깥까지 나간 줄들의 가운데
rows = np.where(solid[:, X1 - 2:X1 + 1].any(1))[0]
end = [(X1 - g['cxm']) / S, ((rows.min() + rows.max()) / 2.0 - g['cyl']) / S]
core = solid & (cv2.distanceTransform(solid.astype(np.uint8), cv2.DIST_L2, 3) > 3) & (L < 60)
temple = np.median(im[core], 0)[::-1]
# 렌즈 색(사진 속): 구멍 안쪽의 중앙값
hm = sl.hole_mask(L.shape, g) > 0.99
lens_rgb = np.median(im[hm & (np.abs(L - np.median(L[hm])) < 12)], 0)[::-1]
print('lens colour (RGB)', lens_rgb.round().tolist(), 'bg (RGB)', bg[::-1].tolist())
sl.pack(CFG['key'], F, alpha, g, S, out, end, CFG['templeH'], temple, CFG['total'],
        extra={'templeH': CFG['templeH'], 'lens_rgb': [int(v) for v in lens_rgb], 'bg_rgb': [int(v) for v in bg[::-1]],
               'src_box': [int(X0), int(Y0 + CFG['rows'][0]), int(X1), int(Y1 + CFG['rows'][0])], 'src_centre': [float(g['cxm']), float(g['cyl'] + CFG['rows'][0])]})
