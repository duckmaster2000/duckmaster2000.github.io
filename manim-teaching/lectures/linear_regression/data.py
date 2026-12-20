"""Every dataset the Linear Regression lecture draws, plus the haikus."""

import itertools
import numpy as np
from manim import *


class OverfitData:
    """Everything beats 13-15 share: seven training points (a nudged 5th-degree polynomial), seven test
    points, the polynomial fits of degree 1-5 and 7, and the 14 'degree 8' interpolants of beat 15."""

    def __init__(self):
        def poly5(t):
            t = np.asarray(t, dtype=float)
            return 1.5 * (16 * t ** 5 - 20 * t ** 3 + 5 * t) + 2.4 * t + 1.3 * t ** 2

        self.basis = lambda t, d: np.vander(np.asarray(t, dtype=float), d + 1, increasing=True)
        basis = self.basis
        self.t_tr = np.array([-0.96, -0.74, -0.40, -0.05, 0.28, 0.62, 0.95])
        self.t_te = np.array([-0.85, -0.60, -0.22, 0.12, 0.45, 0.8, 0.9])
        self.X_TR, self.X_TE = 3.0 * self.t_tr, 3.0 * self.t_te
        y_tr = 5.7 + poly5(self.t_tr)
        self.Y_TE = 5.7 + poly5(self.t_te) + np.random.default_rng(2).normal(0.0, 0.3, 7) + 0.1
        r_null = np.linalg.svd(basis(self.t_tr, 5).T)[2][-1]
        self.Y_P = y_tr + 0.5 * np.sqrt(7.0) * r_null
        self.degs = (1, 2, 3, 4, 5, 7)
        self.coef = {d: np.linalg.lstsq(basis(self.t_tr, d), self.Y_P, rcond=None)[0] for d in self.degs}
        self.fx = {d: (lambda x, c=self.coef[d], d=d: basis(np.asarray(x) / 3.0, d) @ c) for d in self.degs}
        self.tr = {d: float(np.mean((self.fx[d](self.X_TR) - self.Y_P) ** 2)) for d in self.degs}
        self.te = {d: float(np.mean((self.fx[d](self.X_TE) - self.Y_TE) ** 2)) for d in self.degs}

        # ---- beat 15: the 5th-degree data (before the nudge) and every 8th-degree curve through it ------------
        self.Y_TR = y_tr
        self.coef7_clean = np.linalg.lstsq(basis(self.t_tr, 7), y_tr, rcond=None)[0]
        self.fx7_clean = lambda x: basis(np.asarray(x) / 3.0, 7) @ self.coef7_clean
        # 9 coefficients, 9 conditions = the 7 points + a start value L at t = T_L and an end value R at
        # t = T_R (R follows L along a line).  The line passes through the interpolant with the smallest
        # sum |w| (weights of 1, x, x^2, ... with x = 2t); the test points are the usual ones, so the
        # same interpolant also has (about) the lowest test loss and both grow as the fits get wilder.
        self.T_L, self.T_R = -1.08, 1.0
        ts = np.concatenate([self.t_tr, [self.T_L, self.T_R]])
        Minv = np.linalg.inv(basis(ts, 8))
        self.WSC = 2.0 ** -np.arange(9)
        R_OF = lambda L: 11.0 + 0.5 * L
        grid = np.linspace(-14.0, 14.0, 561)
        l1g = [np.abs((Minv @ np.concatenate([y_tr, [g, R_OF(g)]])) * self.WSC).sum() for g in grid]
        L_c = float(grid[int(np.argmin(l1g))])
        L_top, L_bot = 14.0, -14.0
        nodes = [L_c + (7 - k) * (L_top - L_c) / 7 for k in range(0, 8)] + \
                [L_c - (k - 7) * (L_c - L_bot) / 6 for k in range(8, 14)]       # 14 curves, node 7 is the centre
        self.fam_L = [nodes[0], nodes[13]] + nodes[1:13]                        # upper-left, lower-left, the rest
        self.fam_ctr = 2 + 6                                                    # index of the centre curve
        self.fam_R = [R_OF(L) for L in self.fam_L]
        self.fam_c = [Minv @ np.concatenate([y_tr, [L, R]]) for L, R in zip(self.fam_L, self.fam_R)]
        self.fam_w = [c * self.WSC for c in self.fam_c]
        self.fam_fx = [(lambda x, c=c: basis(np.asarray(x) / 3.0, 8) @ c) for c in self.fam_c]
        self.fam_te = [float(np.mean((f(self.X_TE) - self.Y_TE) ** 2)) for f in self.fam_fx]
        self.fam_l1 = [float(np.abs(np.round(w, 2)).sum()) for w in self.fam_w]

        # ---- beat 16: degree against loss out to degree 14, without and with the penalty ------------------------
        # (the same 7 nudged points as beat 14; plain fits are minimum-norm least squares, the regularized ones
        # are ridge fits, both in the t = x / 3 basis, so degrees 1-5 and 7 agree with beat 14 exactly)
        self.LAM = 0.02
        self.degs_all = tuple(range(1, 15))
        self.tr_u, self.te_u, self.te_r = [], [], []
        for d in self.degs_all:
            P, Pt = basis(self.t_tr, d), basis(self.t_te, d)
            wu = np.linalg.lstsq(P, self.Y_P, rcond=None)[0]
            self.tr_u.append(float(np.mean((P @ wu - self.Y_P) ** 2)))
            self.te_u.append(float(np.mean((Pt @ wu - self.Y_TE) ** 2)))
            wr = np.linalg.solve(P.T @ P + self.LAM * np.eye(d + 1), P.T @ self.Y_P)
            self.te_r.append(float(np.mean((Pt @ wr - self.Y_TE) ** 2)))


class SineData:
    """Beat 17: noisy samples of a sum of sines and cosines, the polynomial fits that fail on it, and the
    sine / cosine basis expansions that do not."""

    def __init__(self):
        rng = np.random.default_rng(7)
        self.f = lambda x: (0.3 + 1.7 * np.sin(x) - 1.0 * np.cos(x) + 1.1 * np.sin(2 * x) + 0.8 * np.cos(2 * x)
                            - 0.7 * np.sin(3 * x) + 0.4 * np.cos(3 * x))
        n = 26
        self.xs = np.sort(np.round(np.linspace(-3.0, 3.0, n) + rng.uniform(-0.1, 0.1, n), 2))
        self.ys = self.f(self.xs) + rng.normal(0.0, 0.18, n)
        # new points, far outside the range the models were fitted on
        xt = np.concatenate([np.linspace(-9.6, -3.7, 8), np.linspace(3.7, 9.6, 8)]) + rng.uniform(-0.25, 0.25, 16)
        self.xt = np.round(xt, 2)
        self.yt = self.f(self.xt) + rng.normal(0.0, 0.18, 16)
        self.LAM = 0.5
        vp = lambda x, d: np.vander(np.asarray(x, dtype=float) / 3.0, d + 1, increasing=True)

        def poly(d, lam):
            P = vp(self.xs, d)
            w = np.linalg.solve(P.T @ P + lam * np.eye(d + 1), P.T @ self.ys)
            return lambda x: vp(x, d) @ w

        self.poly = {"d1": poly(1, 0.0), "d3": poly(3, 0.0), "d9": poly(9, 1e-9), "d9r": poly(9, self.LAM)}

        def sb(x, k=3):
            x = np.asarray(x, dtype=float)
            cols = [np.ones_like(x)]
            for j in range(1, k + 1):
                cols += [np.sin(j * x), np.cos(j * x)]
            return np.stack(cols, axis=-1)

        self.sine_sets = [[0, 1], [0, 1, 2], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4, 5, 6]]
        self.sine_fx = []
        for cs in self.sine_sets:
            w = np.linalg.lstsq(sb(self.xs)[:, cs], self.ys, rcond=None)[0]
            self.sine_fx.append(lambda x, w=w, cs=cs: sb(x)[..., cs] @ w)
        # a second data set: 1, x^3, 1/x, cos x and e^x
        rng2 = np.random.default_rng(3)
        self.g = lambda x: 1.2 + 0.11 * x ** 3 - 1.4 / x + 1.5 * np.cos(x) + 0.09 * np.exp(x)
        self.x2 = np.sort(np.round(np.linspace(0.45, 3.5, 22) + rng2.uniform(-0.05, 0.05, 22), 2))
        self.y2 = self.g(self.x2) + rng2.normal(0.0, 0.15, 22)

        def b2(x):
            x = np.asarray(x, dtype=float)
            return np.stack([np.ones_like(x), x ** 3, 1.0 / x, np.cos(x), np.exp(x)], axis=-1)

        w2 = np.linalg.lstsq(b2(self.x2), self.y2, rcond=None)[0]
        self.fx2 = lambda x: b2(x) @ w2
        self.mse2 = float(np.mean((self.fx2(self.x2) - self.y2) ** 2))
        self.mse_sine = [float(np.mean((f(self.xs) - self.ys) ** 2)) for f in self.sine_fx]


QB = 5.0                                           # the bias that beat 12 removes and beat 13 puts back


def quad_data():
    """twelve samples of a quadratic WITHOUT bias:  y = 0.7 x^2 + 0.5 x + noise"""
    rng = np.random.default_rng(12)
    xs = np.round(np.linspace(-3.0, 3.0, 12) + rng.uniform(-0.12, 0.12, 12), 2)
    return xs, 0.7 * xs ** 2 + 0.5 * xs + rng.normal(0.0, 0.35, 12)


# --------------------------------------------------------------------------------------
# Data used in beats 3-4
# --------------------------------------------------------------------------------------
def galton_data(n=100, seed=1886):
    """Synthetic stand-in for Galton's parent/child heights (inches from the average)."""
    rng = np.random.default_rng(seed)
    x = np.clip(rng.normal(0, 1.75, n), -5.0, 5.0)
    y = np.clip(0.9 + 0.65 * x + rng.normal(0, 1.25, n), -5.6, 5.6)
    return np.round(np.stack([x, y], 1), 2)


S_XS = np.arange(1, 9)
S_E = np.array([3, -2, -3, -1, 1, 2, 3, -3])     # 4 up / 4 down, orthogonal to [1, x]  ->  LS line unchanged
LINE_M, LINE_B = 2, -1                           # the "true" line of the toy data:  y = 2x - 1
S_Y_LINE = LINE_M * S_XS + LINE_B                # all eight points start exactly on it
S_YS = S_Y_LINE + S_E

# which points are shown first (x = 1, 3, 5, 7) and which fill in between (x = 2, 4, 6, 8)
S_FIRST = [0, 2, 4, 6]
S_REST = [1, 3, 5, 7]


def l1_fit(xs, ys):
    """Least-absolute-deviation line (it always passes through two data points)."""
    best = None
    for i, j in itertools.combinations(range(len(xs)), 2):
        m = (ys[j] - ys[i]) / (xs[j] - xs[i])
        b = ys[i] - m * xs[i]
        v = np.abs(ys - (m * xs + b)).sum()
        if best is None or v < best[0] - 1e-9:
            best = (v, m, b)
    return best[1], best[2]


# --------------------------------------------------------------------------------------
# Data used in beat 5 (loss surfaces)
#
# Five more points whose errors are orthogonal to [1, x] (they sum to zero and so does
# x * error), so the least-squares line through all 13 points is STILL y = x + 1.
# --------------------------------------------------------------------------------------
S5_X_NEW = np.array([0.5, 2.5, 4.5, 6.5, 8.5])
S5_E_NEW = np.array([2.0, -3.0, 2.0, -3.0, 2.0])
S5_Y_NEW = LINE_M * S5_X_NEW + LINE_B + S5_E_NEW
X13 = np.concatenate([S_XS, S5_X_NEW]).astype(float)
Y13 = np.concatenate([S_YS, S5_Y_NEW]).astype(float)
assert np.allclose(np.polyfit(X13, Y13, 1), [LINE_M, LINE_B]), "13-point LS fit should still be the true line"
M_OPT, B_OPT = float(LINE_M), float(LINE_B)   # least-squares optimum (MSE)
M_MAE, B_MAE = l1_fit(X13, Y13)          # least-absolute-error optimum (MAE)
# Half-widths of the (m, b) window drawn around an optimum.  The window is centred EXACTLY on
# the optimum of all 13 points.  Because m and b are correlated (mean x = 4.5), the valley of
# the loss runs diagonally -- a drop of 0.5 in m is compensated by a rise of ~2.25 in b -- so DB
# is wide enough for that valley to cross the window corner to corner, which reads as centred.
DM, DB = 0.5, 2.0


def loss_grid(kind, M, B):
    """Mean squared / absolute error of the line y = M x + B over all 13 points (any shape)."""
    M, B = np.broadcast_arrays(np.asarray(M, dtype=float), np.asarray(B, dtype=float))
    shape = (-1,) + (1,) * M.ndim
    e = Y13.reshape(shape) - M[None] * X13.reshape(shape) - B[None]
    return (e ** 2).mean(0) if kind == "mse" else np.abs(e).mean(0)


def _zmax(kind, mc, bc, step=0.5):
    g = np.linspace(-1, 1, 41)
    X, Y = np.meshgrid(g, g, indexing="ij")
    top = loss_grid(kind, mc + DM * X, bc + DB * Y).max() * 1.06
    return float(np.ceil(top / step) * step)


ZMAX_MSE = _zmax("mse", M_OPT, B_OPT)
ZMAX_MAE = _zmax("mae", M_MAE, B_MAE)


def zf_mse(X, Y):
    return 2.0 * loss_grid("mse", M_OPT + DM * np.asarray(X), B_OPT + DB * np.asarray(Y)) / ZMAX_MSE - 1.0


def zf_mae(X, Y):
    return 2.0 * loss_grid("mae", M_MAE + DM * np.asarray(X), B_MAE + DB * np.asarray(Y)) / ZMAX_MAE - 1.0


# --------------------------------------------------------------------------------------
# Data for beats 7 / 8 (two inputs).  The first column is the Galton data of beat 3 (the
# "mother's height"); the rest is a facsimile: a second input and a child height that
# depends on both, with a few big positive outliers so MSE and MAE disagree a little.
# --------------------------------------------------------------------------------------
GXN, GZN = 6.0, 7.5                       # data units per half-box in x1 / x2, and in y


def galton3d(seed=11):
    base = galton_data()
    rng = np.random.default_rng(seed)
    n = len(base)
    x1, y0 = base[:, 0], base[:, 1]
    x2 = np.round(np.clip(rng.normal(0.0, 1.75, n), -5.0, 5.0), 2)
    noise = rng.normal(0.0, 0.7, n)
    out = rng.random(n) < 0.12
    noise[out] += rng.uniform(2.5, 5.5, int(out.sum()))
    y3 = np.round(np.clip(0.9 + 0.45 * x1 + 0.35 * x2 + noise, -6.8, 6.8), 2)
    return x1, x2, y0, y3


G_X1, G_X2, G_Y0, G_Y3 = galton3d()
G_N = len(G_X1)
G_A = np.column_stack([G_X1, G_X2, np.ones(G_N)])
W_LS = np.linalg.lstsq(G_A, G_Y3, rcond=None)[0]          # (w1, w2, b) minimising squared error


def lad_fit(A, y):
    """Least-absolute-deviation fit by linear programming."""
    from scipy.optimize import linprog
    n, p = A.shape
    c = np.concatenate([np.zeros(p), np.ones(n)])
    A_ub = np.block([[A, -np.eye(n)], [-A, -np.eye(n)]])
    b_ub = np.concatenate([y, -y])
    res = linprog(c, A_ub=A_ub, b_ub=b_ub, bounds=[(None, None)] * p + [(0, None)] * n, method="highs")
    return res.x[:p]


W_LAD = lad_fit(G_A, G_Y3)                                 # (w1, w2, b) minimising absolute error


def g_err(w):
    return G_Y3 - G_A @ np.asarray(w, dtype=float)


L_MSE_LS, L_MAE_LS = float(np.mean(g_err(W_LS) ** 2)), float(np.mean(np.abs(g_err(W_LS))))
L_MSE_LAD, L_MAE_LAD = float(np.mean(g_err(W_LAD) ** 2)), float(np.mean(np.abs(g_err(W_LAD))))


def plane_fn(w1t, w2t, bt):
    """z(X, Y) in box coordinates for the plane  y = w1 x1 + w2 x2 + b  (live trackers)."""
    def f(X, Y):
        return np.clip((w1t.get_value() * GXN * np.asarray(X) + w2t.get_value() * GXN * np.asarray(Y)
                        + bt.get_value()) / GZN, -1.0, 1.0)
    return f


# --------------------------------------------------------------------------------------
# Beat 1.4 -- twenty-five haikus on the value of a straight line.  All 5-7-5.
# --------------------------------------------------------------------------------------
HAIKUS = [
    ("A cloud of wild points,", "one patient line asks them all:", "where do you agree?"),
    ("Two numbers suffice —", "a slope and a place to stand.", "The rest is just noise."),
    ("Galton's children grew", "to the mean, and in that drift", "a whole science woke."),
    ("Draw the line, then look", "at what it failed to explain:", "that is where truth hides."),
    ("Not the best answer —", "the first honest one, and so", "the floor for the rest."),
    ("Squared error: a bowl.", "Each stone rolls down to one place.", "That is why it won."),
    ("Curves can be bent straight:", "change what you call x, and lines", "will cover the world."),
    ("Deep nets end the same —", "a thousand layers, and then", "one last straight line out."),
    ("Cheap, old, and clear-eyed:", "it tells you when it is wrong,", "which the big ones won't."),
    ("Fit a line to stars,", "to wheat, to wages, to rain —", "the same quiet math."),
    ("Hand a ruler to", "the scattered stars and ask them", "to stand in a row."),
    ("Errors fall both ways,", "above and below the line,", "and balance at last."),
    ("Ask the data twice:", "once for the pattern it holds,", "once for what it hides."),
    ("Slope tells how much change", "the world offers for one step.", "Simple, and enough."),
    ("Outliers shout loud,", "and squares let them cast the vote;", "absolutes stay calm."),
    ("Before the big nets,", "there was a ruler, some ink,", "and a patient mind."),
    ("Two centuries on,", "we still draw the same straight line", "through a larger cloud."),
    ("Small enough to hold", "in one hand: two numbers, then", "a forecast appears."),
    ("A bad fit still speaks:", "it tells you the shape is wrong,", "and where to look next."),
    ("Predict, then compare.", "The gap between guess and truth", "is where learning lives."),
    ("Add a new column,", "square it, cube it, take its log —", "the line still holds fast."),
    ("Parents tall, and yet", "their children stand a bit less:", "regression is born."),
    ("Minimise the pain:", "walk downhill until the slope", "beneath you goes flat."),
    ("No cloud is perfect,", "yet most will lend you a line", "good enough to use."),
    ("Start with the simple.", "Then, when it fails, you will know", "just what to add next."),
]


NOW = 2026                           # the "Now" dot on the timeline
