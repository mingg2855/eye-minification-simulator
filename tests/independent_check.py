"""독립 검증: 화면이 쓰는 광학 계산(app/js/optics.js)을 다른 방법으로 다시 계산해 대조한다.

  1) 근축 배율: 광선 전달 행렬 + 후면 굴절력을 수치로 풀어서 계산 (5,400개 조합 x 주경선 2개)
  2) 정방향 정밀 광선추적(눈 -> 렌즈 -> 관찰자, 스넬 법칙)과 화면의 반대 방향 광선추적 비교
  3) 가장자리 두께, 부피(수치 적분), 무게
  4) 난시 배율 행렬의 고윳값, 축 방향, 역행렬
  5) 굴절률별 축소율 표와 렌즈~눈 거리 민감도

실행 순서
    node tests/dump_reference.js > tests/js_reference.json   # 화면 쪽 계산값 저장(이미 들어 있으면 건너뛰어도 됨)
    python tests/independent_check.py   # numpy, scipy 필요
"""
import json, math, os
import numpy as np
from scipy.optimize import brentq
from scipy import integrate

p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'js_reference.json')
ref = json.load(open(p))
LENSES = {L['key']: L for L in ref['lenses']}
print('cases', len(ref['cases']), 'geom', len(ref['geom']), 'matrix', len(ref['matrix']), 'distortion', len(ref['distortion']))

TOOL = 1.530
PLANO_CT = 2.0
YREF = 25.0

def T(x): return np.array([[1.0, x], [0.0, 1.0]])      # translation by a reduced distance (m)
def R(F): return np.array([[1.0, 0.0], [-F, 1.0]])     # refraction by a surface of power F (D)

def tab(pts, x):                                         # piecewise-linear table, clamped at both ends
    xs = [c[0] for c in pts][::-1]; ys = [c[1] for c in pts][::-1]
    return float(np.interp(x, xs, ys))

def form_py(L, S, C):
    """Lens form from the data table; back-surface powers solved numerically from the definition of
    back vertex power with ray-transfer matrices (not from the closed formula the app uses)."""
    se = S + C / 2.0
    bc = tab(L['curve'], se)
    t = L['ct'] + (PLANO_CT - L['ct']) * min(max(1 - abs(se) / 1.25, 0.0), 1.0)
    n = L['n']
    R1 = 1000.0 * (TOOL - 1) / bc
    F1 = (n - 1) / (R1 / 1000.0)
    tau = (t / 1000.0) / n
    def bvp(F2):
        m = R(F2) @ T(tau) @ R(F1)
        return -m[1, 0] / m[0, 0]
    F2a = brentq(lambda f: bvp(f) - S, -60, 20, xtol=1e-14, rtol=1e-14)
    F2p = brentq(lambda f: bvp(f) - (S + C), -60, 20, xtol=1e-14, rtol=1e-14)
    k4 = tab(L['asph'], se) * 1e-7 if L.get('asph') else 0.0
    return dict(n=n, t=t, bc=bc, R1=R1, F1=F1, F2a=F2a, F2p=F2p, tau=tau, k4=k4,
                Ra=1000 * (n - 1) / abs(F2a), Rp=1000 * (n - 1) / abs(F2p))

def sag(Rr, r): return Rr - math.sqrt(Rr * Rr - r * r)

def edge(f, Rb, r):                                      # thickness at radius r along a meridian with back radius Rb
    return f['t'] + sag(Rb, r) - sag(f['R1'], r) - f['k4'] * r ** 4

def vertex_offset(f, beta):
    """Back vertex position measured from the bevel (frame groove), positive away from the eye."""
    return beta * 0.5 * (edge(f, f['Ra'], YREF) + edge(f, f['Rp'], YREF)) + sag(f['R1'], YREF) - f['t']

def mag_matrix_method(F1, F2, tau, t_mm, d_mm, D_mm):
    d = d_mm / 1000.0
    Sm = R(F1) @ T(tau) @ R(F2) @ T(d)
    if D_mm is None:
        return 1.0 / Sm[1, 1]
    D = D_mm / 1000.0
    full = T(D) @ Sm
    return (D + t_mm / 1000.0 + d) / full[0, 1]

# ---- 1) paraxial magnification with the bevel-dependent lens position, all cases ----------------
worst = 0.0; worst_case = None; worst_shift = 0.0; n_cases = 0
for c in ref['cases']:
    L = LENSES[c['key']]
    f = form_py(L, c['S'], c['C']); fr = form_py(LENSES['160'], c['S'], c['C'])
    shift = vertex_offset(f, c['bevel']) - vertex_offset(fr, c['bevel'])
    vd_eff = c['vd'] + shift
    d = vd_eff + 3.0
    D = None if c['cam'] is None else c['cam'] - vd_eff - f['t']
    Ma = mag_matrix_method(f['F1'], f['F2a'], f['tau'], f['t'], d, D)
    Mp = mag_matrix_method(f['F1'], f['F2p'], f['tau'], f['t'], d, D)
    for mine, js in ((Ma, c['Ma']), (Mp, c['Mp'])):
        rel = abs(mine - js) / js
        if rel > worst: worst, worst_case = rel, (c['key'], c['S'], c['C'], c['vd'], c['cam'], round(c['bevel'], 3), mine, js)
    worst_shift = max(worst_shift, abs(shift - c['shift']))
    n_cases += 1
print(f'[1] paraxial: {n_cases} cases x 2 meridians, worst relative difference vs app = {worst:.3e}')
print('    worst case:', worst_case)
print(f'    worst |position shift difference| = {worst_shift:.3e} mm')

# ---- 2) exact forward ray trace (eye -> lens -> observer) --------------------------------------
def hit_circle(P, v, zc, Rr):
    px, py = P[0] - zc, P[1]
    b = px * v[0] + py * v[1]
    cq = px * px + py * py - Rr * Rr
    disc = b * b - cq
    if disc < 0: return None
    cands = []
    for s in (-b - math.sqrt(disc), -b + math.sqrt(disc)):
        Q = (P[0] + s * v[0], P[1] + s * v[1])
        if Q[0] < zc and s > 1e-9: cands.append((s, Q))
    if not cands: return None
    return min(cands)[1]

def refract(v, N, n1, n2):
    dot = v[0] * N[0] + v[1] * N[1]
    if dot > 0: N = (-N[0], -N[1]); dot = -dot
    cosi = -dot; k = n1 / n2
    s2 = k * k * (1 - cosi * cosi)
    if s2 > 1: return None
    cost = math.sqrt(1 - s2)
    return (k * v[0] + (k * cosi - cost) * N[0], k * v[1] + (k * cosi - cost) * N[1])

def forward(y0, theta, n, t, R1, R2, d):
    P = (t + d, y0); v = (-math.cos(theta), math.sin(theta))
    Q2 = hit_circle(P, v, t + R2, R2)
    if Q2 is None: return None
    v2 = refract(v, ((Q2[0] - (t + R2)) / R2, Q2[1] / R2), 1.0, n)
    if v2 is None: return None
    Q1 = hit_circle(Q2, v2, R1, R1)
    if Q1 is None: return None
    v1 = refract(v2, ((Q1[0] - R1) / R1, Q1[1] / R1), n, 1.0)
    if v1 is None: return None
    return Q1, v1

def solve_theta(g):
    grid = np.linspace(-0.9, 0.9, 721); vals = []
    for th in grid:
        try: val = g(th)
        except TypeError: val = None
        vals.append(val)
    best = None
    for i in range(len(grid) - 1):
        a, b = vals[i], vals[i + 1]
        if a is None or b is None: continue
        if a == 0: return grid[i]
        if (a < 0) != (b < 0):
            mid = abs(0.5 * (grid[i] + grid[i + 1]))
            if best is None or mid < best[0]: best = (mid, grid[i], grid[i + 1])
    if best is None: raise RuntimeError('no sign change')
    return brentq(g, best[1], best[2], xtol=1e-15, rtol=1e-15)

def apparent_height(y0, n, t, R1, R2, d, D):
    if D is None:
        th = solve_theta(lambda th: forward(y0, th, n, t, R1, R2, d)[1][1])
        return forward(y0, th, n, t, R1, R2, d)[0][1]
    def g(th):
        Q1, v1 = forward(y0, th, n, t, R1, R2, d)
        return Q1[1] + ((-D - Q1[0]) / v1[0]) * v1[1]
    th = solve_theta(g)
    Q1, v1 = forward(y0, th, n, t, R1, R2, d)
    return (v1[1] / v1[0]) * (D + t + d)

worst_d = 0.0; worst_par = 0.0
for dd in ref['distortion']:
    n, t, R1, d, D = dd['n'], dd['t'], dd['R1'], dd['d'], dd['D']
    R2 = 1000.0 * (n - 1) / abs(dd['F2'])
    for pr in dd['prof']:
        ya = abs(apparent_height(pr['src'], n, t, R1, R2, d, D))
        worst_d = max(worst_d, abs(ya - pr['r']) / pr['r'])
    Mfwd = abs(apparent_height(0.01, n, t, R1, R2, d, D)) / 0.01
    Mpar = mag_matrix_method(dd['F1'], dd['F2'], (t / 1000) / n, t, d, D)
    worst_par = max(worst_par, abs(Mfwd - Mpar) / Mpar)
print(f'[2] forward exact trace vs app reverse trace, 11 heights x 4 lenses: worst relative difference = {worst_d:.3e};'
      f' paraxial vs forward trace near the axis: {worst_par:.2e}')

# ---- 3) edge thickness, volume and mass of a 50 mm round lens (with the aspheric r^4 term) -------
def biconic_sag(Ra, Rp, u, v):
    cu, cv = 1 / Ra, 1 / Rp
    return (cu * u * u + cv * v * v) / (1 + math.sqrt(1 - cu * cu * u * u - cv * cv * v * v))

worst_et = 0.0; worst_vol = 0.0; worst_mass = 0.0
for g in ref['geom']:
    L = LENSES[g['key']]; f = form_py(L, g['S'], g['C'])
    et_axis, et_perp = edge(f, f['Ra'], 25), edge(f, f['Rp'], 25)
    worst_et = max(worst_et, abs(max(et_axis, et_perp) - g['etMax']), abs(min(et_axis, et_perp) - g['etMin']))
    fn = lambda r, a: (f['t'] + biconic_sag(f['Ra'], f['Rp'], r * math.cos(a), r * math.sin(a)) - sag(f['R1'], r) - f['k4'] * r ** 4) * r
    vol, err = integrate.dblquad(fn, 0, 2 * math.pi, 0, 25, epsabs=1e-6, epsrel=1e-9)
    worst_vol = max(worst_vol, abs(vol - g['volume']) / vol)
    worst_mass = max(worst_mass, abs(vol * L['density'] / 1000 - g['mass']))
print(f'[3] round lens r=25 mm, {len(ref["geom"])} lenses: worst |edge thickness difference| = {worst_et:.3e} mm;'
      f' worst volume rel. difference = {worst_vol:.3e}; worst mass difference = {worst_mass:.3f} g')

# ---- 4) astigmatism matrix ----------------------------------------------------------------------
worst_m = 0.0
for mm in ref['matrix']:
    th = math.radians(mm['ax'])
    if mm['mir']: th = math.pi - th
    a = np.array([math.cos(th), -math.sin(th)])
    r = mm['roll']; Rot = np.array([[math.cos(r), -math.sin(r)], [math.sin(r), math.cos(r)]])
    u = Rot @ a
    m = np.array(mm['m']).reshape(2, 2); inv = np.array(mm['inv']).reshape(2, 2)
    ev, evec = np.linalg.eigh(m)
    k = int(np.argmin(abs(ev - mm['Ma'])))
    err = max(abs(sorted(ev)[0] - min(mm['Ma'], mm['Mp'])), abs(sorted(ev)[1] - max(mm['Ma'], mm['Mp'])),
              abs(abs(evec[:, k] @ u) - 1), np.abs(m @ inv - np.eye(2)).max())
    worst_m = max(worst_m, err)
print(f'[4] astigmatism matrix: eigenvalues, axis direction and inverse, worst error = {worst_m:.3e}')

# ---- 5) index comparison table (far observer, vertex distance 12 mm for the 1.60 lens, half-width 25 mm) ----
def minif(L, S, vd=12.0, cam=None, beta=1/3):
    f = form_py(L, S, 0.0); fr = form_py(LENSES['160'], S, 0.0)
    shift = vertex_offset(f, beta) - vertex_offset(fr, beta)
    d = vd + shift + 3.0
    D = None if cam is None else cam - (vd + shift) - f['t']
    return (1 - mag_matrix_method(f['F1'], f['F2a'], f['tau'], f['t'], d, D)) * 100, shift

keys = ['156', '160', '167', '174', '180']
print()
print('Minification of the eye in %, far observer, 12 mm vertex distance for the 1.60 lens, pupil plane 3 mm behind the cornea')
print('S(D)  bevel  thin-lens  ' + '  '.join('%-9s' % LENSES[k]['label'] for k in keys) + ' 1.56-1.74(%p)')
for S in (-2, -4, -6, -8, -10):
    thin = (1 - 1 / (1 - 0.015 * S)) * 100
    for beta in (0.0, 1/3, 0.5):
        vals = [minif(LENSES[k], S, beta=beta)[0] for k in keys]
        print('%5.1f  %.2f   %7.3f   %s   %+.3f' % (S, beta, thin, '  '.join('%9.3f' % v for v in vals), vals[0] - vals[3]))
print()
print('Sensitivity to the lens-eye distance (1.60 lens, far observer): change in minification per 1 mm closer')
for S in (-2, -4, -6, -8):
    a = minif(LENSES['160'], S, vd=12.0)[0]; b = minif(LENSES['160'], S, vd=11.0)[0]
    print('  %5.1f D: %.3f %% at 12 mm, %.3f %% at 11 mm, difference %.3f %%p' % (S, a, b, a - b))
