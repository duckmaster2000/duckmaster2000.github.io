"""Palette and tiny helpers shared by every lecture (colours, ``T`` = Text, ``fit_width``)."""

from manim import *


# --------------------------------------------------------------------------------------
# Palette & constants
# --------------------------------------------------------------------------------------
BG = "#0e1320"
FG = "#F1F3F8"
MUTED = "#8b95ab"
FAINT = "#2b3347"
BLUE = "#5aa9ff"        # the least-squares (MSE) line, and m / b
ORANGE = "#ffa24d"      # the least-absolute-deviation (MAE) line
RED = "#ff6b6b"
MINT = "#5eead4"
GOLD = "#f5c75d"
PURPLE = "#b69cff"

BASE_W = config.frame_width          # width of the default camera frame (~14.22)


def T(s, size=28, color=FG, **kw):
    """Shorthand for Text."""
    return Text(s, font_size=size, color=color, **kw)


def fit_width(mob, w):
    if mob.width > w:
        mob.scale_to_fit_width(w)
    return mob
