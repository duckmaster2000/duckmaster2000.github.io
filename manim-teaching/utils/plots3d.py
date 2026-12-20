"""A tiny hand-rolled 3-D engine (orthographic projection onto the 2-D scene) with live surfaces, scatter plots, boxes and data windows."""

import numpy as np
from manim import *
from utils.animation import SetAlpha, _base_alpha
from utils.style import BLUE, FAINT, FG, GOLD, MINT, MUTED, T
from utils.text import MK


# --------------------------------------------------------------------------------------
# A tiny hand-rolled 3-D (orthographic projection onto the 2-D scene)
#
# The lecture is a MovingCameraScene, which cannot be a ThreeDScene, so 3-D pictures are
# projected by hand.  A ``Stage3D`` owns the view (azimuth / elevation trackers that may be
# SHARED between stages so two surfaces rotate in sync, plus centre and scale trackers).
# Parts expose ``update3d()``; a ``Rig3D`` calls it on every part once per frame.  The parts
# keep their identity and only their POINTS change, which is what Scene.play() needs (see
# Dyn.refresh).  Fade them with ``SetAlpha(..., introducer=True)`` -- never FadeIn/FadeOut --
# because Surface3D re-colours its faces every frame.
# --------------------------------------------------------------------------------------
class Stage3D:
    def __init__(self, az, el, cx, cy, k, half=(2.4, 2.4, 2.1)):
        self.az, self.el = az, el
        self.cx, self.cy, self.k = ValueTracker(cx), ValueTracker(cy), ValueTracker(k)
        self.zs = ValueTracker(1.0)                 # vertical stretch of the whole box
        self.half = np.array(half, dtype=float)

    def project(self, P):
        """Normalised box coords in [-1, 1]^3 (x right, y away, z up) -> (sx, sy, depth)."""
        P = np.asarray(P, dtype=float)
        a, e = self.az.get_value(), self.el.get_value()
        ca, sa, ce, se = np.cos(a), np.sin(a), np.cos(e), np.sin(e)
        x, y, z = (P[..., i] * self.half[i] for i in range(3))
        z = z * self.zs.get_value()
        xr = x * ca - y * sa
        yr = x * sa + y * ca
        k = self.k.get_value()
        return (self.cx.get_value() + k * xr,
                self.cy.get_value() + k * (z * ce + yr * se),
                yr * ce - z * se)               # bigger = further from the viewer

    def pt(self, P):
        sx, sy, _ = self.project(P)
        return np.array([float(sx), float(sy), 0.0])


class ProjPath(VMobject):
    """A polyline through 3-D points (``pts_fn() -> (N, 3)``), re-projected every frame."""

    def __init__(self, stage, pts_fn, color=MUTED, width=2.0, opacity=1.0):
        super().__init__()
        self.stage, self.pts_fn = stage, pts_fn
        self.set_stroke(color, width, opacity=opacity)
        self.set_fill(opacity=0)
        self.update3d()

    def update3d(self):
        P = np.asarray(self.pts_fn(), dtype=float).reshape(-1, 3)
        if len(P) < 2:
            P = np.vstack([P, P]) if len(P) else np.zeros((2, 3))
        sx, sy, _ = self.stage.project(P)
        self.set_points_as_corners(np.column_stack([sx, sy, np.zeros(len(sx))]))


class ProjPoly(VMobject):
    """A flat translucent polygon through 3-D points (``pts_fn() -> (N, 3)``), re-projected every frame."""

    def __init__(self, stage, pts_fn, color=GOLD, fill=0.25, edge=0.9, width=2.0):
        super().__init__()
        self.stage, self.pts_fn = stage, pts_fn
        self.set_fill(color, fill)
        self.set_stroke(color, width, opacity=edge)
        self.update3d()

    def update3d(self):
        P = np.asarray(self.pts_fn(), dtype=float).reshape(-1, 3)
        sx, sy, _ = self.stage.project(P)
        corners = np.column_stack([sx, sy, np.zeros(len(sx))])
        self.set_points_as_corners(np.vstack([corners, corners[:1]]))


class Tag3D(VGroup):
    """A 2-D mobject (label, dot) pinned to a 3-D anchor point."""

    def __init__(self, stage, mob, anchor_fn, offset=(0.0, 0.0)):
        super().__init__(mob)
        self.stage, self.mob, self.anchor_fn = stage, mob, anchor_fn
        self.offset = np.array([offset[0], offset[1], 0.0])
        self.update3d()

    def update3d(self):
        self.mob.move_to(self.stage.pt(self.anchor_fn()) + self.offset)


class AxisLabel3D(VGroup):
    """A label written ALONG a 3-D axis: it is rotated to the axis' on-screen direction (always
    kept upright) and sits just outside the box, on the side away from the box centre."""

    def __init__(self, stage, mob, p0, p1, dist=0.38):
        super().__init__(mob)
        self.stage, self.mob, self.dist = stage, mob, dist
        self.p0, self.p1 = np.array(p0, dtype=float), np.array(p1, dtype=float)
        self.ang = 0.0
        self.update3d()

    def update3d(self):
        a, b = self.stage.pt(self.p0), self.stage.pt(self.p1)
        d = b - a
        mid = 0.5 * (a + b)
        ln = float(np.hypot(d[0], d[1]))
        if ln < 1e-4:
            self.mob.move_to(mid)
            return
        ang = float(np.arctan2(d[1], d[0]))
        if ang > PI / 2 + 1e-6:
            ang -= PI
        elif ang <= -PI / 2 + 1e-6:
            ang += PI
        self.mob.rotate(ang - self.ang, about_point=self.mob.get_center())
        self.ang = ang
        n = np.array([-d[1], d[0], 0.0]) / ln
        side = float(np.tanh(float(np.dot(mid - self.stage.pt([0.0, 0.0, 0.0]), n)) / 0.35))
        self.mob.move_to(mid + n * side * self.dist)


class EndLabel3D(VGroup):
    """An upright label parked just beyond the far end of a 3-D line (``ends_fn() -> (p0, p1)``), so
    it sits right next to the line it names."""

    def __init__(self, stage, mob, ends_fn, gap=0.14):
        super().__init__(mob)
        self.stage, self.mob, self.ends_fn, self.gap = stage, mob, ends_fn, gap
        self.update3d()

    def update3d(self):
        p0, p1 = self.ends_fn()
        a, b = self.stage.pt(p0), self.stage.pt(p1)
        d = b - a
        ln = float(np.hypot(d[0], d[1]))
        u = d / ln if ln > 1e-4 else np.array([1.0, 0.0, 0.0])
        ext = 0.5 * (abs(u[0]) * self.mob.width + abs(u[1]) * self.mob.height)
        self.mob.move_to(b + u * (self.gap + ext))


class Surface3D(VGroup):
    """A shaded quad mesh z = f(x, y) over x in [-1, 1], y in [-grow, grow] (normalised).

    ``zfun(X, Y)`` returns heights in [-1, 1].  Faces are painter-sorted every frame by
    handing quad number q to face number rank(q), so the faces themselves never move in the
    scene graph."""

    def __init__(self, stage, zfun, grow, n=18, lo="#1d3a6b", hi="#7fc0ff", edge="#d6e8ff",
                 alpha=0.93, edge_alpha=0.30, yrange=None):
        faces = []
        for _ in range(n * n):
            f = VMobject()
            f.set_fill(lo, alpha)
            f.set_stroke(edge, 0.6, opacity=edge_alpha)
            f._key = None
            faces.append(f)
        super().__init__(*faces)
        self.stage, self.zfun, self.grow, self.n = stage, zfun, grow, n
        self.yrange = yrange        # None: symmetric about y = 0;  (y0, y1): grows from y0 towards y1
        self.lut = color_gradient([lo, hi], 28)
        self.edge = edge
        self.update3d()

    def update3d(self):
        n = self.n
        g = max(float(self.grow.get_value()), 1e-3)
        t = np.linspace(-1.0, 1.0, n + 1)
        ys = g * t if self.yrange is None else self.yrange[0] + (self.yrange[1] - self.yrange[0]) * g * (t + 1) / 2
        X, Y = np.meshgrid(t, ys, indexing="ij")
        Z = self.zfun(X, Y)
        sx, sy, dp = self.stage.project(np.stack([X, Y, Z], axis=-1))
        cs = [(slice(a, a + n), slice(b, b + n)) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))]
        qx = np.stack([sx[c] for c in cs], -1).reshape(-1, 4)
        qy = np.stack([sy[c] for c in cs], -1).reshape(-1, 4)
        qd = np.mean([dp[c] for c in cs], axis=0).reshape(-1)
        qz = np.mean([Z[c] for c in cs], axis=0).reshape(-1)
        P = np.stack([qx, qy, np.zeros_like(qx)], -1)                      # (N, 4, 3)
        A, B = P, np.roll(P, -1, axis=1)
        pts = np.stack([A, A + (B - A) / 3, A + 2 * (B - A) / 3, B], axis=2).reshape(-1, 16, 3)
        order = np.argsort(-qd)                                           # far faces first
        L = len(self.lut)
        ci = np.clip(np.rint((qz + 1) / 2 * (L - 1)).astype(int), 0, L - 1)
        for rank, q in enumerate(order):
            f = self.submobjects[rank]
            f.points = pts[q]
            vis = round(float(getattr(f, "_vis", 1.0)), 3)
            key = (int(ci[q]), vis)
            if f._key != key:
                f._key = key
                fb, sb = _base_alpha(f)
                f.set_fill(self.lut[key[0]], opacity=fb * vis)
                f.set_stroke(self.edge, 0.6, opacity=sb * vis)


class Rig3D(VGroup):
    """The parts of one 3-D picture; a single updater re-projects all of them each frame."""

    def __init__(self, *parts):
        super().__init__(*parts)
        self.add_updater(lambda m: m.refresh3d())
        self.refresh3d()

    def refresh3d(self):
        for p in self.submobjects:
            if hasattr(p, "update3d"):
                p.update3d()


class Box3D(Rig3D):
    """Floor / wall grids, three axes and their labels.  Add a surface with insert_surface()."""
    TS = (-1.0, -0.5, 0.0, 0.5, 1.0)

    def __init__(self, stage, zlabel="MSE", label_color=FG, xlab=None, ylab=None, zlab=None,
                 along=False):
        # each label spec: (text, anchor in box coords, screen offset, font size, slant)
        # with along=True the specs are (text, distance from the axis, font size) and the
        # labels are written along the three axes instead (AxisLabel3D)
        if not along:
            xlab = xlab or ("m", (1, -1, -1), (0.38, -0.02), 32, ITALIC)
            ylab = ylab or ("b", (-1, 1, -1), (0.34, -0.12), 32, ITALIC)
            zlab = zlab or (zlabel, (-1, -1, 1), (0.0, 0.4), 30, NORMAL)

        def path(pts, color, width):
            arr = np.array(pts, dtype=float)
            return ProjPath(stage, lambda: arr, color, width)

        ts = self.TS
        back = [path([[t, 1, -1], [t, 1, 1]], FAINT, 1.3) for t in ts] + \
               [path([[-1, 1, t], [1, 1, t]], FAINT, 1.3) for t in ts]
        side = [path([[-1, t, -1], [-1, t, 1]], FAINT, 1.3) for t in ts] + \
               [path([[-1, -1, t], [-1, 1, t]], FAINT, 1.3) for t in ts]
        floor = [path([[t, -1, -1], [t, 1, -1]], FAINT, 1.3) for t in ts] + \
                [path([[-1, t, -1], [1, t, -1]], FAINT, 1.3) for t in ts]
        ax_z = path([[-1, -1, -1], [-1, -1, 1]], MUTED, 2.6)
        ax_m = path([[-1, -1, -1], [1, -1, -1]], MUTED, 2.6)
        ax_b = path([[-1, -1, -1], [-1, 1, -1]], MUTED, 2.6)

        def label(s, anchor, off, size=32, slant=ITALIC):
            return Tag3D(stage, T(s, size, label_color, slant=slant),
                         lambda a=np.array(anchor, dtype=float): a, off)

        if along:
            O = (-1, -1, -1)

            def alab(spec, end):
                mk = MK if "<" in spec[0] else T                  # markup labels: real subscripts
                return AxisLabel3D(stage, mk(spec[0], spec[2], label_color), O, end, spec[1])

            lab_m, lab_b = alab(xlab, (1, -1, -1)), alab(ylab, (-1, 1, -1))
            lab_z = alab(zlab, (-1, -1, 1))
        else:
            lab_m = label(xlab[0], xlab[1], xlab[2], size=xlab[3], slant=xlab[4])
            lab_b = label(ylab[0], ylab[1], ylab[2], size=ylab[3], slant=ylab[4])
            lab_z = label(zlab[0], zlab[1], zlab[2], size=zlab[3], slant=zlab[4])
        base = back + side + floor + [ax_z, ax_m, ax_b]
        super().__init__(*base)
        self.n_base = len(base)
        self.add(lab_m, lab_b, lab_z)
        self.now = back + [ax_z, ax_m, lab_m]          # what a plain 2-D plot would show
        self.later = side + floor + [ax_b, lab_b]      # what the extra dimension adds
        self.lab_z, self.lab_m, self.lab_b = lab_z, lab_m, lab_b

    def insert_surface(self, surf, over_labels=False):
        """over_labels=True also puts the surface ABOVE the three axis labels, so they are
        hidden (not seen through it) wherever the surface covers them."""
        self.add(surf)
        self.submobjects.remove(surf)
        self.submobjects.insert(self.n_base + (3 if over_labels else 0), surf)
        surf.update3d()


class LiveLine(VMobject):
    """A straight line between two points given by ``pts_fn()``, refreshed every frame."""

    def __init__(self, pts_fn, color=GOLD, width=2.5, opacity=0.75):
        super().__init__()
        self.pts_fn = pts_fn
        self.set_stroke(color, width, opacity=opacity)
        self.set_fill(opacity=0)
        self.add_updater(lambda m: m.refresh())
        self.refresh()

    def refresh(self):
        self.set_points_as_corners(self.pts_fn())


class Scatter3D(VGroup):
    """Dots pinned to 3-D points (``pos_fn() -> (N, 3)`` in box coordinates)."""

    def __init__(self, stage, pos_fn, color=MINT, radius=0.055):
        n = len(pos_fn())
        super().__init__(*[Dot(radius=radius, color=color) for _ in range(n)])
        self.stage, self.pos_fn = stage, pos_fn
        self.update3d()

    def update3d(self):
        sx, sy, _ = self.stage.project(np.asarray(self.pos_fn(), dtype=float))
        for d, x, y in zip(self.submobjects, sx, sy):
            d.move_to([x, y, 0.0])


class Residuals3D(VGroup):
    """One straight segment per data point between ``a_fn()`` and ``b_fn()`` (both (N, 3))."""

    def __init__(self, stage, a_fn, b_fn, color=BLUE, width=2.0, opacity=0.9):
        n = len(a_fn())
        lines = []
        for _ in range(n):
            m = VMobject()
            m.set_stroke(color, width, opacity=opacity)
            m.set_fill(opacity=0)
            lines.append(m)
        super().__init__(*lines)
        self.stage, self.a_fn, self.b_fn = stage, a_fn, b_fn
        self.update3d()

    def update3d(self):
        ax, ay, _ = self.stage.project(np.asarray(self.a_fn(), dtype=float))
        bx, by, _ = self.stage.project(np.asarray(self.b_fn(), dtype=float))
        for i, m in enumerate(self.submobjects):
            m.set_points_as_corners([[ax[i], ay[i], 0.0], [bx[i], by[i], 0.0]])


def fade3d(parts, v):
    """Fade parts of a live 3-D rig WITHOUT freezing its updaters (see SetAlpha / Rig3D)."""
    return [SetAlpha(p, v, introducer=True, suspend_mobject_updating=False) for p in parts]


class Win:
    """Data -> box coordinates for the hand-rolled 3-D plots, with the view window on trackers.
    Box coordinates live in [-1, 1]^3 (x right, d = depth / new axis, y up); sliding the window
    slides the data against the (fixed) box, which is how 'shift the points and the axes' is done."""

    def __init__(self, x0, y0, d0, hx, hy, hd):
        self.x0, self.y0, self.d0 = ValueTracker(x0), ValueTracker(y0), ValueTracker(d0)
        self.hx, self.hy, self.hd = ValueTracker(hx), ValueTracker(hy), ValueTracker(hd)

    def n(self, x, d, y):
        x, d, y = np.broadcast_arrays(np.asarray(x, dtype=float), np.asarray(d, dtype=float),
                                      np.asarray(y, dtype=float))
        return np.stack([(x - self.x0.get_value()) / self.hx.get_value(),
                         (d - self.d0.get_value()) / self.hd.get_value(),
                         (y - self.y0.get_value()) / self.hy.get_value()], axis=-1)

    def axis(self, which):
        """end points of the line through the data origin along x, y or d (collapsed if off-box)"""
        x0, y0, d0 = self.x0.get_value(), self.y0.get_value(), self.d0.get_value()
        hx, hy, hd = self.hx.get_value(), self.hy.get_value(), self.hd.get_value()
        if which == "x":
            P = self.n([x0 - hx, x0 + hx], 0.0, 0.0)
        elif which == "y":
            P = self.n(0.0, 0.0, [y0 - hy, y0 + hy])
        else:
            P = self.n(0.0, [d0 - hd, d0 + hd], 0.0)
        if np.abs(P).max() > 1.0 + 1e-9:
            P = np.clip(P, -1.0, 1.0)
        return P


def win_curve(win, f, lo, hi, draw=None, d_fn=None, n=500):
    """pts_fn for a ProjPath: the graph y = f(x) over [lo, hi] (drawn up to the fraction ``draw``),
    cut exactly where it leaves the box (the end point is interpolated onto the box edge, so a
    curve crossing the edge cannot flicker from one sample to the next)."""
    tol = 1.0 + 1e-9

    def edge(out, inn):
        t = 1.0
        for c in (0, 2):
            if abs(out[c]) > 1.0:
                t = min(t, (np.sign(out[c]) - inn[c]) / (out[c] - inn[c]))
        return inn + max(t, 0.0) * (out - inn)

    def fn():
        frac = 1.0 if draw is None else max(float(draw.get_value()), 1e-3)
        xs = np.linspace(lo, lo + (hi - lo) * frac, n)
        P = win.n(xs, 0.0 if d_fn is None else d_fn(xs), f(xs))
        ok = (np.abs(P[:, 2]) <= tol) & (np.abs(P[:, 0]) <= tol)
        idx = np.flatnonzero(ok)
        if len(idx) < 2:
            return np.full((2, 3), -1.0)
        run = max(np.split(idx, np.flatnonzero(np.diff(idx) > 1) + 1), key=len)
        a, b = int(run[0]), int(run[-1])
        out = P[a:b + 1]
        if a > 0:
            out = np.vstack([edge(P[a - 1], P[a]), out])
        if b < len(P) - 1:
            out = np.vstack([out, edge(P[b + 1], P[b])])
        return out
    return fn


class Dash3D(VGroup):
    """A dashed / dotted line along ``pts_fn() -> (M, 3)`` (a dense polyline, in box coordinates), made of
    short separate strokes so it can be revealed dash by dash and follows the window while it moves."""

    def __init__(self, stage, pts_fn, n=28, frac=0.5, color=FG, width=3.0, dots=False):
        dashes = []
        for _ in range(n):
            m = VMobject()
            m.set_stroke(color, width)
            m.set_fill(opacity=0)
            if dots:
                m.set_cap_style(CapStyleType.ROUND)
            dashes.append(m)
        super().__init__(*dashes)
        self.stage, self.pts_fn, self.frac = stage, pts_fn, frac
        self.update3d()

    def update3d(self):
        P = np.asarray(self.pts_fn(), dtype=float).reshape(-1, 3)
        sx, sy, _ = self.stage.project(P)
        n, span = len(self.submobjects), (len(P) - 1) / len(self.submobjects)
        for i, m in enumerate(self.submobjects):
            a = int(round(i * span))
            b = max(a + 1, int(round(i * span + span * self.frac)))
            m.set_points_as_corners(np.column_stack([sx[a:b + 1], sy[a:b + 1], np.zeros(b + 1 - a)]))


def dense_line(win, x0, y0, x1, y1, m=161):
    """pts_fn for a Dash3D: the straight segment (x0, y0) -> (x1, y1) in data coordinates."""
    ts = np.linspace(0.0, 1.0, m)
    return lambda: win.n(x0 + (x1 - x0) * ts, 0.0, y0 + (y1 - y0) * ts)


def dense_curve(win, f, x0, x1, m=161):
    xs = np.linspace(x0, x1, m)
    return lambda: win.n(xs, 0.0, f(xs))


def vis_curve(win, f, draw=None, n=700):
    """pts_fn for a ProjPath: y = f(x) over exactly the x range the window shows right now (so the line
    follows a zooming window), drawn up to the fraction ``draw`` of it."""
    def fn():
        xl = win.x0.get_value() - win.hx.get_value()
        xr = win.x0.get_value() + win.hx.get_value()
        return win_curve(win, f, xl, xr, draw, n=n)()
    return fn
