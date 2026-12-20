"""Recap-slide geometry: shrink a picture and its two sentences into a numbered slot."""

import numpy as np
from manim import *
from utils.style import FG
from utils.text import MK


class Comp:
    """A picture that is shrunk / moved as ONE thing: 2-D parts plus any 3-D stages.
    (Everything in ``parts`` must already be on screen when the first move is played.)"""

    def __init__(self, parts, stages=(), center=None, height=None):
        self.m = parts
        self.stages = list(stages)
        self.c = np.array(center if center is not None else parts.get_center(), dtype=float)
        self.h = float(height if height is not None else parts.height)

    def to(self, height, center):
        center = np.array(center, dtype=float)
        s = height / self.h
        anims = [self.m.animate.scale(s, about_point=self.c).shift(center - self.c)]
        for st in self.stages:
            anims += [st.cx.animate.set_value(center[0] + s * (st.cx.get_value() - self.c[0])),
                      st.cy.animate.set_value(center[1] + s * (st.cy.get_value() - self.c[1])),
                      st.k.animate.set_value(st.k.get_value() * s)]
        self.c, self.h = center, height
        return anims


def rtext(lines1, lines2, size=None):
    """The two sentences of a recap block (hand-wrapped), at their FINAL slot size."""
    size = size or REC_TEXT_SIZE
    p1, p2 = MK("\n".join(lines1), size, FG), MK("\n".join(lines2), size, FG)
    p2.next_to(p1, DOWN, buff=0.14, aligned_edge=LEFT)
    g = VGroup(p1, p2)
    g.p1, g.p2 = p1, p2
    return g


# the recap slide: four stacked rows; each holds a thumbnail (left third) and two lines of text
REC_ROW_Y = [2.0, 0.31, -1.38, -3.07]
REC_PLOT_CX, REC_PLOT_H = -4.5, 1.4
REC_TEXT_X, REC_TEXT_SIZE, REC_FULL = -1.75, 18, 1.45          # REC_FULL: footer text scale
