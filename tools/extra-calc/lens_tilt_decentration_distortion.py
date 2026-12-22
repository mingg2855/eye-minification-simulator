#!/usr/bin/env python3
# Claude Science — the python cells of one conversation, exported 2026-12-22 06:54 UTC
# assembled by Claude Science from its record of each cell (the cell's code as read back after it ran) — the code that RAN, nothing re-derived but for ACCOUNT-ID-REMOVED, which stands for an account's folder in a path, and for a cell marked kept, which stands indented inside try/except and ends with the statement that failed; run it top to bottom in one interpreter

# ── cell 1 · run_67yaeww6csyfedgkc88bpb3rbb · succeeded ─────────────────────────────────────────────
import numpy as np, json, os

# ---------------------------------------------------------------------------
# 안경 렌즈 너머로 본 눈의 겉보기 크기를 정밀 광선추적(스넬 법칙, 3차원)으로 구한다.
# 좌표(mm): 원점 = 홍채(눈동자) 중심, +z = 카메라 쪽, +y = 위, +x = 가로.
# 렌즈 좌표: 원점 = 렌즈 후면 정점, w = 광축(앞쪽 +), u·v = 렌즈면의 가로·세로.
#   후면: w = -sag(R2, r) + kb r^4      전면: w = t - sag(R1, r) - kf r^4
#   (두께 = t + sag(R2) - sag(R1) - (kf + kb) r^4 : 데모 앱 optics.js 의 thicknessAt 과 같은 꼴)
# ---------------------------------------------------------------------------

class Lens:
    def __init__(self, n, t, R1, R2, kf=0.0, kb=0.0):
        self.n, self.t, self.R1, self.R2, self.kf, self.kb = n, t, R1, R2, kf, kb
    def front(self, u, v):
        r2 = u*u + v*v; root = np.sqrt(self.R1**2 - r2)
        return (self.t - r2/(self.R1 + root) - self.kf*r2*r2,
                -u/root - 4*self.kf*r2*u, -v/root - 4*self.kf*r2*v)
    def back(self, u, v):
        r2 = u*u + v*v; root = np.sqrt(self.R2**2 - r2)
        return (-r2/(self.R2 + root) + self.kb*r2*r2,
                -u/root + 4*self.kb*r2*u, -v/root + 4*self.kb*r2*v)

def _hit(surf, P, D, w0):
    s = (w0 - P[2]) / D[2]
    for _ in range(60):
        Q = P + s*D
        w, fu, fv = surf(Q[0], Q[1])
        ds = (Q[2] - w) / (D[2] - fu*D[0] - fv*D[1])
        s -= ds
        if abs(ds) < 1e-13: break
    Q = P + s*D
    w, fu, fv = surf(Q[0], Q[1])
    N = np.array([-fu, -fv, 1.0]); N /= np.linalg.norm(N)
    return Q, N

def _refract(D, N, n1, n2):
    c = -float(N @ D)
    if c < 0: N, c = -N, -c
    eta = n1/n2
    k = 1 - eta*eta*(1 - c*c)
    if k < 0: raise ValueError('total internal reflection')
    return eta*D + (eta*c - np.sqrt(k))*N

def rot_x(deg):   # 전경각: 가로축 둘레로 기울임(렌즈 위쪽이 앞으로, 아래쪽이 볼 쪽으로)
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def rot_y(deg):   # 안면각: 세로축 둘레로 돌림
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])

class Setup:
    """lens: Lens 또는 None(렌즈 없음). Rm: 렌즈축(열벡터)→전체 좌표 회전. p0: 후면 정점의 전체 좌표. zc: 카메라 z."""
    def __init__(self, lens, Rm, p0, zc):
        self.lens, self.Rm, self.p0, self.C = lens, np.asarray(Rm, float), np.asarray(p0, float), np.array([0.0, 0.0, zc])
    def T(self, xy):
        """카메라에서 '홍채면(z=0)의 xy 지점' 방향으로 나간 광선이 렌즈를 지나 홍채면의 어디에 닿는가."""
        X = np.array([xy[0], xy[1], 0.0])
        D = X - self.C; D /= np.linalg.norm(D)
        if self.lens is None:
            return X[:2].copy()
        P = self.Rm.T @ (self.C - self.p0); Dl = self.Rm.T @ D
        P1, N1 = _hit(self.lens.front, P, Dl, self.lens.t)
        D1 = _refract(Dl, N1, 1.0, self.lens.n)
        P2, N2 = _hit(self.lens.back, P1, D1, 0.0)
        D2 = _refract(D1, N2, self.lens.n, 1.0)
        Pg = self.p0 + self.Rm @ P2; Dg = self.Rm @ D2
        return (Pg + (0.0 - Pg[2])/Dg[2]*Dg)[:2]
    def J(self, xy, h=1e-3):
        xy = np.asarray(xy, float); J = np.zeros((2, 2))
        for k in range(2):
            e = np.zeros(2); e[k] = h
            J[:, k] = (self.T(xy + e) - self.T(xy - e)) / (2*h)
        return J
    def apparent(self, Q):
        """홍채면의 실제 점 Q 가 사진에서 어디에 보이는가(홍채면 축척의 mm). T(x) = Q 를 푼다."""
        Q = np.asarray(Q, float); x = Q.copy()
        for _ in range(60):
            dx = np.linalg.solve(self.J(x), self.T(x) - Q)
            x = x - dx
            if np.linalg.norm(dx) < 1e-12: break
        return x
    def local_mag(self, Q=(0.0, 0.0)):
        """Q 주변의 겉보기 배율 행렬(2x2)과 Q 의 겉보기 위치."""
        x = self.apparent(Q)
        return np.linalg.inv(self.J(x)), x
    def iris(self, r=5.85):
        """홍채(지름 11.7 mm)의 겉보기 가로·세로 지름 비와 중심의 겉보기 이동(mm)."""
        a, b = self.apparent((r, 0)), self.apparent((-r, 0))
        c, d = self.apparent((0, r)), self.apparent((0, -r))
        ctr = self.apparent((0, 0))
        return np.linalg.norm(a - b)/(2*r), np.linalg.norm(c - d)/(2*r), ctr

def paraxial_M(Fv, F1, n, t, d, D):
    """앱 optics.js 의 meridianMag 와 같은 근축(버전스) 식. d: 후면 정점→홍채면, D: 전면 정점→카메라 (mm)."""
    tau = (t/1000)/n; dm = d/1000
    F2 = Fv - F1/(1 - tau*F1)
    L1 = -1/dm; L1p = L1 + F2; L2 = L1p/(1 - tau*L1p); L2p = L2 + F1
    m = (L1/L1p)*(L2/L2p); q = -1/L2p
    return m*(D/1000 + t/1000 + dm)/(D/1000 + q)

# 렌즈 형상: 데모 앱(optics.js lensForm)이 쓰는 값 그대로. 1.60·1.67·1.74 는 ZEISS ClearView 사양서 기반, k4 는 r^4 두께 보정항(mm^-3)
FORMS = {
 '1.60 -2': dict(n=1.60, S=-2, t=1.2, F1=2.28396, R1=262.701, R2=139.929, k4=1.86e-7),
 '1.60 -4': dict(n=1.60, S=-4, t=1.2, F1=1.78585, R1=335.975, R2=103.658, k4=2.6525e-7),
 '1.60 -6': dict(n=1.60, S=-6, t=1.2, F1=1.28774, R1=465.934, R2=82.316, k4=3.61125e-7),
 '1.60 -8': dict(n=1.60, S=-8, t=1.2, F1=1.13208, R1=530.000, R2=65.696, k4=3.72e-7),
 '1.74 -4': dict(n=1.74, S=-4, t=1.2, F1=1.45208, R1=509.615, R2=135.692, k4=2.77625e-7),
 '1.74 -8': dict(n=1.74, S=-8, t=1.2, F1=1.20075, R1=616.279, R2=80.419, k4=3.22e-7),
}
VD, EYE = 12.0, 3.0            # 각막 정점→렌즈 후면 정점, 각막 정점→홍채면
D_BACK = VD + EYE              # 후면 정점→홍채면 15 mm
CAM = 1000.0                   # 각막 정점→카메라 1 m (데모 기본값)
CROT = np.array([0.0, 0.0, EYE - 13.5])   # 안구 회전 중심: 각막 정점 뒤 13.5 mm

def make(form, asph='none', Rm=np.eye(3), p0=None):
    f = FORMS[form]
    kf = f['k4'] if asph == 'front' else 0.0
    kb = f['k4'] if asph == 'back' else 0.0
    L = Lens(f['n'], f['t'], f['R1'], f['R2'], kf, kb)
    if p0 is None: p0 = np.array([0.0, 0.0, D_BACK])
    return Setup(L, Rm, p0, EYE + CAM)

# --- 점검 1: 렌즈가 없으면 그대로 ---
none = Setup(None, np.eye(3), [0, 0, D_BACK], EYE + CAM)
print('no lens: T(3,-2) =', none.T((3.0, -2.0)))

# --- 점검 2: 가운데·기울임 없음일 때 광선추적 배율 = 근축 식 ---
print('\ncentred, untilted, spherical surfaces: ray-traced local M at iris centre vs paraxial formula')
for name, f in FORMS.items():
    s = make(name)
    M, x = s.local_mag()
    Mp = paraxial_M(f['S'], f['F1'], f['n'], f['t'], D_BACK, CAM - VD - f['t'])
    Hd, Vd, ctr = s.iris()
    print(f"  {name}: traced {M[0,0]:.7f} / {M[1,1]:.7f} (off-diag {M[0,1]:.1e})  paraxial {Mp:.7f}  diff {M[0,0]-Mp:+.2e} | whole iris (11.7 mm) H {Hd:.7f} V {Vd:.7f}")

# ── cell 2 · run_nctc8e403qh4k39ar8jhkgcn5g · succeeded ─────────────────────────────────────────────
import csv
rows = []
def pct(x): return 100.0*x

def report(tag, form, s, base):
    Hd, Vd, ctr = s.iris()
    M, x = s.local_mag()
    bH, bV = base
    r = dict(case=tag, lens=form, M_h=Hd, M_v=Vd, dH_pp=pct(Hd - bH), dV_pp=pct(Vd - bV),
             dMean_pp=pct(np.sqrt(Hd*Vd) - np.sqrt(bH*bV)), shift_x_mm=ctr[0], shift_y_mm=ctr[1],
             Mloc_xx=M[0, 0], Mloc_yy=M[1, 1], Mloc_xy=M[0, 1])
    rows.append(r)
    return r

p_untilted = np.array([0.0, 0.0, D_BACK])
print('apparent iris size (ray-traced, whole 11.7 mm iris), change vs centred untilted lens, in %p of eye size')
print('  negative = looks smaller. shift = where the iris centre appears (mm at the eye; + = up / +x).')
for form in ['1.60 -4', '1.60 -8']:
    for asph in ['none', 'back']:
        b = make(form, asph)
        bH, bV, _ = b.iris()
        print(f"\n== {form} D, surfaces: {'spherical' if asph=='none' else 'aspheric term on back'} | baseline H {bH:.5f} V {bV:.5f} (minification {pct(1-np.sqrt(bH*bV)):.3f} %)")
        # (1) 전경각: (a) 광학 중심이 눈동자 앞에 그대로 있고 렌즈만 기울어짐  (b) 안구 회전 중심 둘레로 기울임 = 광학 중심을 표준 규칙만큼 내림
        for th in [5, 10, 15]:
            R = rot_x(th)
            r1 = report(f'panto {th} deg, OC at pupil', f'{form} {asph}', make(form, asph, R, p_untilted), (bH, bV))
            p_b = CROT + R @ (p_untilted - CROT)
            r2 = report(f'panto {th} deg, OC lowered ({-p_b[1]:.1f} mm)', f'{form} {asph}', make(form, asph, R, p_b), (bH, bV))
            print(f"  panto {th:2d} deg | OC at pupil: H {r1['dH_pp']:+.3f} V {r1['dV_pp']:+.3f} mean {r1['dMean_pp']:+.3f} %p, shift y {r1['shift_y_mm']:+.3f} mm"
                  f" | OC lowered {-p_b[1]:.1f} mm: H {r2['dH_pp']:+.3f} V {r2['dV_pp']:+.3f} mean {r2['dMean_pp']:+.3f} %p, shift y {r2['shift_y_mm']:+.3f} mm")
        # (2) 안면각(테가 얼굴을 감싸는 각)
        for ph in [5, 10]:
            r1 = report(f'wrap {ph} deg, OC at pupil', f'{form} {asph}', make(form, asph, rot_y(ph), p_untilted), (bH, bV))
            print(f"  wrap  {ph:2d} deg | OC at pupil: H {r1['dH_pp']:+.3f} V {r1['dV_pp']:+.3f} mean {r1['dMean_pp']:+.3f} %p, shift x {r1['shift_x_mm']:+.3f} mm")
        # 흔한 조합: 전경각 10° + 안면각 5°
        R = rot_y(5) @ rot_x(10)
        r1 = report('panto 10 + wrap 5 deg, OC at pupil', f'{form} {asph}', make(form, asph, R, p_untilted), (bH, bV))
        print(f"  panto 10 + wrap 5 | H {r1['dH_pp']:+.3f} V {r1['dV_pp']:+.3f} mean {r1['dMean_pp']:+.3f} %p, shift ({r1['shift_x_mm']:+.3f}, {r1['shift_y_mm']:+.3f}) mm")
        # (3) 광학 중심 편심(기울임 없음)
        for c in [1, 2, 3, 5]:
            r1 = report(f'decentre x {c} mm', f'{form} {asph}', make(form, asph, np.eye(3), p_untilted + np.array([c, 0, 0.0])), (bH, bV))
            print(f"  decentre {c} mm sideways | H {r1['dH_pp']:+.3f} V {r1['dV_pp']:+.3f} mean {r1['dMean_pp']:+.3f} %p, iris appears shifted {r1['shift_x_mm']:+.3f} mm (toward the optical centre if +)")

# 얇은 렌즈 기울임 공식(Martin)과의 대조: 구면 굴절력 F(1 + sin^2/(2n)), 기울임 축 직각 방향에 원주 F_s tan^2
print('\ncross-check with the thin-lens tilt formula (Martin): predicted change of M for the two meridians, d = 15 mm, camera 1 m')
def thin_M(F, d=D_BACK, D=CAM):
    dm = d/1000; Dm = D/1000; de = dm*Dm/(Dm + dm)
    return 1/(1 - de*F)
for S, n in [(-4, 1.60), (-8, 1.60)]:
    for th in [5, 10, 15]:
        a = np.radians(th)
        Fs = S*(1 + np.sin(a)**2/(2*n)); Fc = Fs*np.tan(a)**2
        print(f"  {S} D tilt {th:2d} deg: along tilt axis {pct(thin_M(Fs) - thin_M(S)):+.3f} %p, across tilt axis {pct(thin_M(Fs + Fc) - thin_M(S)):+.3f} %p")

os.makedirs('eye-minification-extra', exist_ok=True)
with open('eye-minification-extra/tilt_decentration_effects.csv', 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys())); w.writeheader()
    for r in rows: w.writerow({k: (f'{v:.6f}' if isinstance(v, float) else v) for k, v in r.items()})
print('\nrows written:', len(rows))

# ── cell 3 · run_kqv0rkxfxqegrcrx9n8wx35ps6 · succeeded ─────────────────────────────────────────────
rows2 = []
hs = [2.5, 5.0, 5.85, 10.0, 15.0, 20.0, 25.0]
print('point at height h from the optical centre, at the depth of the iris plane, seen through a centred untilted lens (camera 1 m)')
print('  uniform model = what the demo draws: h_app = M0 * h with the central (paraxial) M0.  err = true apparent position - uniform model (mm; + = farther from centre = less shrunk)')
for form in ['1.60 -4', '1.60 -8', '1.74 -8']:
    f = FORMS[form]
    M0 = paraxial_M(f['S'], f['F1'], f['n'], f['t'], D_BACK, CAM - VD - f['t'])
    print(f"\n== {form} D   M0 = {M0:.5f}   k4 = {f['k4']:.3e} mm^-3")
    print('    h(mm) | spherical: h_app  err(mm)  radial M  tangential M | asph on back: err(mm) radial M | asph on front: err(mm) radial M')
    for h in hs:
        out = {}
        for asph in ['none', 'back', 'front']:
            s = make(form, asph)
            M, x = s.local_mag((h, 0.0))
            out[asph] = (x[0], x[0] - M0*h, M[0, 0], M[1, 1])
            rows2.append(dict(lens=form, surfaces=asph, h_mm=h, h_apparent_mm=x[0], err_vs_uniform_mm=x[0] - M0*h,
                              radial_M=M[0, 0], tangential_M=M[1, 1], M0=M0))
        a, b, c = out['none'], out['back'], out['front']
        print(f"    {h:5.2f} | {a[0]:7.3f}  {a[1]:+.3f}   {a[2]:.4f}   {a[3]:.4f}      | {b[1]:+.3f}  {b[2]:.4f}        | {c[1]:+.3f}  {c[2]:.4f}")

with open('eye-minification-extra/edge_distortion.csv', 'w', newline='', encoding='utf-8') as fh:
    w = csv.DictWriter(fh, fieldnames=list(rows2[0].keys())); w.writeheader()
    for r in rows2: w.writerow({k: (f'{v:.6f}' if isinstance(v, float) else v) for k, v in r.items()})

# 홍채 전체(지름 11.7 mm)의 겉보기 크기: 구면 대 비구면
print('\nwhole iris (11.7 mm): apparent size ratio, spherical vs aspheric term, and vs central M0 (in %p)')
for form in ['1.60 -2', '1.60 -4', '1.60 -6', '1.60 -8', '1.74 -4', '1.74 -8']:
    f = FORMS[form]
    M0 = paraxial_M(f['S'], f['F1'], f['n'], f['t'], D_BACK, CAM - VD - f['t'])
    v = {a: make(form, a).iris()[0] for a in ['none', 'back', 'front']}
    print(f"  {form}: M0 {M0:.5f} | spherical {v['none']:.5f} ({pct(v['none']-M0):+.3f} %p) | asph back {v['back']:.5f} ({pct(v['back']-M0):+.3f} %p) | asph front {v['front']:.5f} ({pct(v['front']-M0):+.3f} %p)")
print('rows written:', len(rows2))

