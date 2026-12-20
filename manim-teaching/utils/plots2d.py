"""2-D plotting: a framed scatter-plot canvas (``Plot``) and live stacked bars (``StackBar``)."""

import numpy as np
from manim import *
from utils.style import BLUE, FAINT, MINT, MUTED, T


# --------------------------------------------------------------------------------------
# A tiny plotting helper (no LaTeX, no Axes numbers)
# --------------------------------------------------------------------------------------
def box_clip(xr, yr, p, d):
    """Clip the line p + t d to the box xr x yr.  Returns (p0, p1) in data coords or None."""
    tmin, tmax = -1e9, 1e9
    for pi, di, lo, hi in ((p[0], d[0], xr[0], xr[1]), (p[1], d[1], yr[0], yr[1])):
        if abs(di) < 1e-9:
            if pi < lo or pi > hi:
                return None
        else:
            t1, t2 = (lo - pi) / di, (hi - pi) / di
            tmin = max(tmin, min(t1, t2))
            tmax = min(tmax, max(t1, t2))
    if tmax <= tmin:
        return None
    p = np.array(p, dtype=float)
    d = np.array(d, dtype=float)
    return p + tmin * d, p + tmax * d


class Plot:
    """A framed scatter-plot canvas with tick labels.  ``group`` holds the decoration."""

    def __init__(self, xr, yr, w, h, xticks, yticks, xlabel="", ylabel="",
                 tick_font=18, label_font=22):
        self.xr, self.yr = tuple(xr), tuple(yr)
        self.frame = Rectangle(width=w, height=h, color=MUTED, stroke_width=2)
        parts = [self.frame]
        grid = VGroup()
        for x in xticks:
            grid.add(Line(self.c2p(x, yr[0]), self.c2p(x, yr[1]), stroke_width=1, color=FAINT))
        for y in yticks:
            grid.add(Line(self.c2p(xr[0], y), self.c2p(xr[1], y), stroke_width=1, color=FAINT))
        parts.append(grid)
        if xr[0] < 0 < xr[1]:
            parts.append(Line(self.c2p(0, yr[0]), self.c2p(0, yr[1]), stroke_width=1.6, color=MUTED))
        if yr[0] < 0 < yr[1]:
            parts.append(Line(self.c2p(xr[0], 0), self.c2p(xr[1], 0), stroke_width=1.6, color=MUTED))
        ticks = VGroup()
        for x in xticks:
            ticks.add(T(str(x), tick_font, MUTED).next_to(self.c2p(x, yr[0]), DOWN, buff=0.1))
        for y in yticks:
            ticks.add(T(str(y), tick_font, MUTED).next_to(self.c2p(xr[0], y), LEFT, buff=0.12))
        parts.append(ticks)
        if xlabel:
            parts.append(T(xlabel, label_font, MUTED).next_to(self.frame, DOWN, buff=0.5))
        if ylabel:
            yl = T(ylabel, label_font, MUTED).rotate(PI / 2)
            parts.append(yl.next_to(self.frame, LEFT, buff=0.55))
        self.group = VGroup(*parts)
        self.data = VGroup()

    def c2p(self, x, y):
        dl, dr, ul = (self.frame.get_corner(c) for c in (DL, DR, UL))
        u = (x - self.xr[0]) / (self.xr[1] - self.xr[0])
        v = (y - self.yr[0]) / (self.yr[1] - self.yr[0])
        return dl + u * (dr - dl) + v * (ul - dl)

    def dots(self, pts, color=MINT, radius=0.06):
        return VGroup(*[Dot(self.c2p(x, y), radius=radius, color=color) for x, y in pts])

    def line_pd(self, p, d, color=BLUE, width=4.5):
        r = box_clip(self.xr, self.yr, p, d)
        if r is None:
            a = self.c2p(self.xr[0], self.yr[0])
            return Line(a, a + RIGHT * 1e-3, color=color, stroke_width=width).set_stroke(opacity=0)
        return Line(self.c2p(*r[0]), self.c2p(*r[1]), color=color, stroke_width=width)

    def line_mb(self, m, b, color=BLUE, width=4.5):
        return self.line_pd((self.xr[0], m * self.xr[0] + b), (1.0, m), color, width)

    def everything(self):
        return VGroup(self.group, self.data)


class StackBar(VGroup):
    """A bar made of one slab per data point (slab i is ``vals_fn()[i] * scale_fn()`` tall).

    The slabs keep their identity and only their points change, so the bar can follow live
    trackers (``live=True``) without the ghosting that rebuilt bars suffer from."""

    def __init__(self, vals_fn, scale_fn, x_fn, y0, width, colors, live=True, fill=0.9):
        n = len(vals_fn())
        slabs = []
        for i in range(n):
            r = Rectangle(width=width, height=0.01, stroke_width=0)
            r.set_fill(colors[i % 2], 1.0)           # opaque + overlapping: no seams, no gaps
            slabs.append(r)
        super().__init__(*slabs)
        self.vals_fn, self.scale_fn, self.x_fn = vals_fn, scale_fn, x_fn
        self.y0, self.width_ = y0, width
        self.upd()
        if live:
            self.add_updater(lambda m: m.upd())

    def upd(self):
        vals = np.asarray(self.vals_fn(), dtype=float) * float(self.scale_fn())
        edges = self.y0 + np.concatenate([[0.0], np.cumsum(vals)])
        x, hw = float(self.x_fn()), self.width_ / 2
        for i, s in enumerate(self.submobjects):
            a, b = edges[i], max(edges[i + 1], edges[i] + 1e-3)
            if i > 0:
                a -= 0.012                      # tuck under the slab below so no hairline shows
            s.set_points_as_corners([[x - hw, a, 0], [x + hw, a, 0], [x + hw, b, 0],
                                     [x - hw, b, 0], [x - hw, a, 0]])

    @property
    def height_now(self):
        return float(np.sum(np.asarray(self.vals_fn()) * float(self.scale_fn())))
