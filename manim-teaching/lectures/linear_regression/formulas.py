"""Formulas used throughout the Linear Regression lecture."""

from manim import *
from utils.style import BLUE, FG, MINT
from utils.text import MK, sym


WCOL = "#7fe0ff"            # the weights: a light, cyan-leaning blue (b keeps BLUE)


def model_eq(vals=None, size=38):
    """ŷ = w₁x₁ + w₂x₂ + b, one mobject per term (9 pieces) so terms can morph one by one.
    ``vals`` = (w1, w2, b) shows numbers instead of symbols."""
    if vals is None:
        w1, w2, b = sym("w", 1, WCOL, size), sym("w", 2, WCOL, size), sym("b", None, BLUE, size)
    else:
        w1 = MK(f'<span foreground="{WCOL}">{vals[0]:.2f}</span>'.replace("-", "−"), size, WCOL)
        w2 = MK(f'<span foreground="{WCOL}">{vals[1]:.2f}</span>'.replace("-", "−"), size, WCOL)
        b = MK(f'<span foreground="{BLUE}">{vals[2]:.2f}</span>'.replace("-", "−"), size, BLUE)
    g = VGroup(MK("ŷ", size, FG), MK("=", size, FG), w1, sym("x", 1, MINT, size), MK("+", size, FG),
               w2, sym("x", 2, MINT, size), MK("+", size, FG), b)
    return g.arrange(RIGHT, buff=0.14)
