"""A fisheye timeline: events on a non-linear year -> x map (``TimeScale``) and the labelled dots and pictures that sit on it (``Milestone``)."""

import numpy as np
from manim import *
from utils.animation import SetAlpha, ShiftBy, set_vis
from utils.style import FG, GOLD, MUTED, T, fit_width


# --------------------------------------------------------------------------------------
# Timeline geometry: a monotone, non-linear ("fisheye") year -> world-x mapping.
# --------------------------------------------------------------------------------------
class TimeScale:

    USABLE = 11.4    # INKED width (labels included) -> ~1.41 units of margin per side
    DOT_GAP = 0.44   # smallest gap we ever allow between two neighbouring dots
    PAD = 0.26       # breathing room between two labels that share a side

    def __init__(self):
        self.pos = {}
        self.s = 0.0

    @staticmethod
    def _needs(hw, sgn):
        """Per-gap minimum widths, from the half-widths of the labels on show.

        Two labels can only collide if they sit on the SAME side of the axis.  For every
        such pair we require the gaps between them to sum to at least the centre-to-centre
        distance the two labels need, by asking each intervening gap for an equal share.
        This is what keeps 2017 and 2015 apart, and it also covers 1886 / 1847, which are
        adjacent AND both on the same side.  The constraint relaxes automatically the
        moment a title is hidden.
        """
        n = len(hw)
        need = [TimeScale.DOT_GAP] * max(n - 1, 0)
        for i in range(n - 1):
            for j in range(i + 1, n):
                if sgn[i] != sgn[j]:
                    continue
                req = (hw[i] + hw[j] + TimeScale.PAD) / (j - i)
                for g in range(i, j):
                    need[g] = max(need[g], req)
        return need

    @staticmethod
    def _solve(d, need, span, s_max):
        """Largest s <= s_max with sum(max(need_i, s * d_i)) <= span."""
        def total(s):
            return sum(max(nd, s * dy) for dy, nd in zip(d, need))
        if total(s_max) <= span:
            return s_max
        lo, hi = 0.0, s_max
        for _ in range(60):
            mid = 0.5 * (lo + hi)
            if total(mid) <= span:
                lo = mid
            else:
                hi = mid
        return lo

    def layout(self, items, s_max, centre_years=None, fit=True, span=None):
        """items: [(year, label_half_width, side_sign)] newest first.  Returns {year: x}.

        The band available to the DOTS is the usable INKED width minus the half-widths of the
        two end labels, so the oldest / newest label can never be clipped by the screen edge.
        """
        years = [it[0] for it in items]
        hw = [it[1] for it in items]
        if len(years) < 2:
            self.pos = {years[0]: 0.0} if years else {}
            return dict(self.pos)

        d = [years[i] - years[i + 1] for i in range(len(years) - 1)]
        need = self._needs(hw, [it[2] for it in items])
        usable = max((self.USABLE if span is None else span) - hw[0] - hw[-1], 1.0)
        if fit:
            if sum(need) > usable:                   # desperately crowded: shrink evenly
                f = usable / sum(need)
                need = [v * f for v in need]
            s = self._solve(d, need, usable, s_max)
        else:
            s = s_max

        gaps = [max(need[i], s * d[i]) for i in range(len(d))]
        xs = [0.0]
        for g in gaps:
            xs.append(xs[-1] - g)
        if centre_years:
            idx = [years.index(y) for y in centre_years]
            off = -sum(xs[i] for i in idx) / len(idx)
        else:                                        # centre the INKED extent, labels included
            off = -0.5 * ((xs[-1] - hw[-1]) + (xs[0] + hw[0]))
        self.pos = {y: x + off for y, x in zip(years, xs)}
        self.s = s                                   # the line scale actually used (units / year)
        return dict(self.pos)


# --------------------------------------------------------------------------------------
# Timeline milestone: dot (or a capsule, for a collapsed range) + year + centred title on
# one side of the axis, picture on the other.  The text never changes size.
# --------------------------------------------------------------------------------------
class Milestone:
    PARTS = ("dot", "lab", "name", "stem", "pic")

    def __init__(self, key, year, label, title, side, pic=None, stem=0.85,
                 pic_w=3.2, name_w=2.1, lab_w=1.9, band=0.0, span_years=0.0):
        self.key, self.year = key, year
        self.span_years = span_years                  # years a capsule stands for
        self.x = 0.0                                  # current world-x, set by the layout
        self.sgn = sgn = 1 if side == "up" else -1
        self.band_hw = 0.5 * band
        self.band_w = band
        if band:                                      # a collapsed span, not a single moment
            cap = RoundedRectangle(width=band, height=0.20, corner_radius=0.10, color=GOLD,
                                   stroke_width=2).set_fill(GOLD, 0.22)
            ends = VGroup(*[Line([s * band / 2, -0.17, 0], [s * band / 2, 0.17, 0],
                                 color=GOLD, stroke_width=2.5) for s in (-1, 1)])
            self.dot = VGroup(cap, ends)
        else:
            self.dot = Dot(radius=0.075, color=GOLD)
        self.lab = fit_width(T(label, 26, GOLD, weight=BOLD), lab_w)
        self.lab.next_to(self.dot, -sgn * UP, buff=0.16)
        parts = [self.dot, self.lab]
        self.name = None
        if title:
            self.name = VGroup(*[T(t, 20, FG) for t in title.split("\n")]).arrange(DOWN, buff=0.08)
            fit_width(self.name, name_w)
            self.name.next_to(self.lab, -sgn * UP, buff=0.1)
            parts.append(self.name)
        self.txt = VGroup(*parts)
        self.stem = self.pic = None
        self.pic_grp = Group()
        if pic is not None:
            fit_width(pic, pic_w)
            self.stem = Line(ORIGIN, UP * sgn * stem, color=MUTED, stroke_width=2)
            pic.move_to(UP * sgn * (stem + pic.height / 2 + 0.08))
            self.pic = pic
            self.pic_grp = Group(self.stem, self.pic)
        self.group = Group(self.txt, self.pic_grp)
        self.appeared = False
        self.vis = {p: 0.0 for p in self.PARTS}
        set_vis(self.group, 0)

    # --- what the layout needs to know ---------------------------------------------
    def half_width(self):
        """Half the width of the widest thing currently on show (pictures do not count)."""
        w = 0.34
        if self.vis["lab"] > 0.02:
            w = max(w, self.lab.width)
        if self.name is not None and self.vis["name"] > 0.02:
            w = max(w, self.name.width)
        return max(0.5 * w, self.band_hw)

    def move_to_x(self, x, band=None):
        self.group.shift(RIGHT * (x - self.x))
        self.x = x
        if self.band_w and band is not None:
            self.set_band_width(band)
            self.band_w, self.band_hw = band, 0.5 * band

    # --- the capsule of a collapsed span: its width tracks the line scale ----------------
    BAND_MIN = 0.45          # never thinner than this (the end-caps would collide)
    BAND_MAX = 2.4           # ... nor wider than this (a wide capsule would squeeze the layout)

    def set_band_width(self, w):
        """Re-draw the capsule at width ``w``, keeping its centre (and style) where it is."""
        cap, ends = self.dot[0], self.dot[1]
        c = cap.get_center()
        new = RoundedRectangle(width=w, height=0.20, corner_radius=0.10).move_to(c)
        cap.points = new.points.copy()
        for s, ln in zip((-1, 1), ends):
            ln.put_start_and_end_on(c + np.array([s * w / 2, -0.17, 0]),
                                    c + np.array([s * w / 2, 0.17, 0]))

    def band_target(self, scale):
        """Width the capsule should have at line scale ``scale`` (None: not a capsule)."""
        if not self.band_w:
            return None
        return min(self.BAND_MAX, max(self.BAND_MIN, self.span_years * scale))

    def move_anim(self, x, band=None, dy=0.0):
        dx = x - self.x
        self.x = x
        hook = None
        if self.band_w and band is not None and abs(band - self.band_w) > 1e-3:
            w0, w1 = self.band_w, band
            self.band_w, self.band_hw = w1, 0.5 * w1
            hook = lambda a, w0=w0, w1=w1: self.set_band_width(w0 + (w1 - w0) * a)
        if abs(dx) < 1e-4 and abs(dy) < 1e-4 and hook is None:
            return []
        return [ShiftBy(self.group, RIGHT * dx + UP * dy, hook=hook)]

    # --- visibility handling -------------------------------------------------------
    def fade(self, names, v):
        out = []
        for n in names:
            mob = getattr(self, n, None)
            if mob is None:
                continue
            out.append(SetAlpha(mob, v))
            self.vis[n] = v
        return out

    def appear(self, names=PARTS):
        return self.fade(names, 1.0)

    def snapshot(self):
        return dict(self.vis)

    def restore(self, snap):
        out = []
        for n, v in snap.items():
            mob = getattr(self, n, None)
            if mob is not None:
                out.append(SetAlpha(mob, v))
        self.vis = dict(snap)
        return out
