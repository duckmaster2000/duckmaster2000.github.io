"""Custom animations (``SetAlpha``, ``ShiftBy``, ``StretchLine``) and instant visibility control."""

import numpy as np
from manim import *


# --------------------------------------------------------------------------------------
# Small animation helpers (opacity / scale / position that never fight each other)
#
# NOTE: in Manim CE, Animation.interpolate() does NOT apply the rate function -- it is applied
# inside get_sub_alpha(), which a custom interpolate_mobject() bypasses.  So each helper below
# calls self.rate_func(alpha) itself (otherwise it would move linearly and stop dead).
# NOTE: the position-only animations pass introducer=True so that Scene.play() does not
# silently re-add a group we have deliberately pruned out of the scene.
# --------------------------------------------------------------------------------------
def _base_alpha(m):
    if not hasattr(m, "_base_alpha"):
        if isinstance(m, VMobject):
            m._base_alpha = (float(m.get_fill_opacity()), float(m.get_stroke_opacity()))
        else:
            m._base_alpha = (1.0, 1.0)
    return m._base_alpha


def _apply_vis(m, v):
    f, s = _base_alpha(m)
    if isinstance(m, VMobject):
        m.set_fill(opacity=f * v, family=False)
        m.set_stroke(opacity=s * v, family=False)
    elif isinstance(m, ImageMobject):
        m.set_opacity(v)
    m._vis = v


def set_vis(mob, v):
    """Instantly set the visibility multiplier (0..1) of a whole family."""
    for m in mob.get_family():
        _apply_vis(m, v)
    return mob


class SetAlpha(Animation):
    """Fade a mobject family to visibility ``target`` (0 = invisible, 1 = original opacity)."""

    def __init__(self, mobject, target, **kwargs):
        self.target_vis = float(target)
        super().__init__(mobject, **kwargs)

    def begin(self):
        self.fam = list(self.mobject.get_family())
        for m in self.fam:
            _base_alpha(m)
        self.start_vis = [getattr(m, "_vis", 1.0) for m in self.fam]
        super().begin()

    def interpolate_mobject(self, alpha):
        alpha = self.rate_func(alpha)
        for m, s in zip(self.fam, self.start_vis):
            _apply_vis(m, s + (self.target_vis - s) * alpha)


class ShiftBy(Animation):
    """Translate a mobject by a vector (positions only; opacity is left alone).

    Absolute interpolation from a captured start state, so no error accumulates and the
    motion is exactly as smooth as the frame rate allows.
    """

    def __init__(self, mobject, vec, hook=None, **kwargs):
        self.vec = np.array(vec, dtype=float)
        self.hook = hook                      # optional f(eased_alpha), run after the shift
        kwargs.setdefault("introducer", True)
        super().__init__(mobject, **kwargs)

    def begin(self):
        self.fam = [m for m in self.mobject.get_family() if len(m.points) > 0]
        self.start_pts = [m.points.copy() for m in self.fam]
        super().begin()

    def interpolate_mobject(self, alpha):
        alpha = self.rate_func(alpha)
        for m, p in zip(self.fam, self.start_pts):
            m.points = p + self.vec * alpha
        if self.hook is not None:
            self.hook(alpha)


class StretchLine(Animation):
    """Animate a horizontal line's end-points (positions only)."""

    def __init__(self, line, x0, x1, y=0.0, **kwargs):
        self.x0, self.x1, self.y = float(x0), float(x1), float(y)
        kwargs.setdefault("introducer", True)
        super().__init__(line, **kwargs)

    def begin(self):
        self.a0 = np.array(self.mobject.get_start(), dtype=float)
        self.b0 = np.array(self.mobject.get_end(), dtype=float)
        super().begin()

    def interpolate_mobject(self, alpha):
        alpha = self.rate_func(alpha)
        s = self.a0 + (np.array([self.x0, self.y, 0.0]) - self.a0) * alpha
        e = self.b0 + (np.array([self.x1, self.y, 0.0]) - self.b0) * alpha
        if abs(e[0] - s[0]) > 1e-6:
            self.mobject.put_start_and_end_on(s, e)
