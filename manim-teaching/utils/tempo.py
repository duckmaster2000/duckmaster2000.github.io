"""Global animation tempo and easing: one place to make a whole lecture snappier or slower."""

from manim import *


# Manim's stock ``smooth`` is a steep sigmoid: its tails are so flat that the last ~10% of
# the run-time moves by less than a pixel, so a move seems to creep towards its end point
# and never arrive.  Use a quadratic ease instead (brisk, and it actually lands)
# for everything in this file, and re-time Manim's own default-smooth animations to match
# (see LinearRegressionLecture.compile_animations).
_MANIM_SMOOTH = smooth


def smooth(t):
    """Quadratic ease-in-out with a slightly abrupt landing: 15% of an ease-in curve is mixed in,
    so the motion still arrives at full(ish) speed instead of slowing to a crawl at the end."""
    return 0.85 * rate_functions.ease_in_out_quad(t) + 0.15 * rate_functions.ease_in_quad(t)

# Global tempo.  Every animation's run_time is divided by this (waits are left alone, so the
# looping backprop slide keeps its exact cycle).  1.0 = as written; raise it for snappier.
SPEED = 1.4 * 1.1                    # 10% snappier than the previous tempo
MIN_RUN = 0.25


def _retime(anim):
    """Swap Manim's sigmoid ``smooth`` for ours, on an animation and any it contains."""
    if getattr(anim, "rate_func", None) is _MANIM_SMOOTH:
        anim.rate_func = smooth
    for sub in getattr(anim, "animations", ()):
        _retime(sub)
