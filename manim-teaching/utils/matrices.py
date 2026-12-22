"""Bracketed vectors and matrices, ellipsis dots and labelled rectangles."""

from manim import *
from utils.alignment import Mobject, align_baselines
from utils.style import FAINT, FG, MUTED
from utils.text import MK


def make_vec(entries, col=True, gap=None):
    """A bracketed vector.  ``entries`` are mobjects; same structure for the column and row
    layouts, so Transform(col, row, path_arc=...) turns one into the other."""
    ents = VGroup(*entries)
    if col:
        ents.arrange(DOWN, buff=gap if gap is not None else 0.3)
    else:
        ents.arrange(RIGHT, buff=gap if gap is not None else 0.5)
    pad, arm = 0.2, 0.15
    lft, rgt = ents.get_left()[0] - pad, ents.get_right()[0] + pad
    bot, top = ents.get_bottom()[1] - 0.12, ents.get_top()[1] + 0.12
    lb = VMobject().set_points_as_corners([[lft + arm, top, 0], [lft, top, 0], [lft, bot, 0], [lft + arm, bot, 0]])
    rb = VMobject().set_points_as_corners([[rgt - arm, top, 0], [rgt, top, 0], [rgt, bot, 0], [rgt - arm, bot, 0]])
    for b in (lb, rb):
        b.set_stroke(FG, 3.0).set_fill(opacity=0)
    return VGroup(ents, lb, rb)


def hdots(n=3, r=0.032, gap=0.1, color=MUTED):
    return VGroup(*[Dot(radius=r, color=color) for _ in range(n)]).arrange(RIGHT, buff=gap)


def vdots(n=3, r=0.032, gap=0.1, color=MUTED):
    return VGroup(*[Dot(radius=r, color=color) for _ in range(n)]).arrange(DOWN, buff=gap)


def ddots(n=3, r=0.032, gap=0.1, color=MUTED):
    g = VGroup(*[Dot(radius=r, color=color) for _ in range(n)])
    for i, d in enumerate(g):
        d.move_to([i * gap, -i * gap, 0])
    return g.move_to(ORIGIN)


class Mat(VGroup):
    """A bracketed matrix of mobjects (``grid`` is a list of rows).  Structure is always
    VGroup(entries, left bracket, right bracket), same as make_vec."""

    def __init__(self, grid, hgap=0.3, vgap=0.2, pad=0.2, arm=0.14, color=FG, stroke=3.0, minh=0.3):
        rows, cols = len(grid), len(grid[0])
        cw = [max(grid[r][c].width for r in range(rows)) for c in range(cols)]
        rh = [max(max(grid[r][c].height for c in range(cols)), minh) for r in range(rows)]
        ents = VGroup()
        y = 0.0
        for r in range(rows):
            x = 0.0
            yc = y - rh[r] / 2
            for c in range(cols):
                grid[r][c].move_to([x + cw[c] / 2, yc, 0])
                ents.add(grid[r][c])
                x += cw[c] + hgap
            align_baselines([grid[r][c] for c in range(cols)])      # 1, x, x² ... share one baseline
            y -= rh[r] + vgap
        ents.move_to(ORIGIN)
        lft, rgt = ents.get_left()[0] - pad, ents.get_right()[0] + pad
        bot, top = ents.get_bottom()[1] - 0.12, ents.get_top()[1] + 0.12
        lb = VMobject().set_points_as_corners([[lft + arm, top, 0], [lft, top, 0], [lft, bot, 0], [lft + arm, bot, 0]])
        rb = VMobject().set_points_as_corners([[rgt - arm, top, 0], [rgt, top, 0], [rgt, bot, 0], [rgt - arm, bot, 0]])
        for b in (lb, rb):
            b.set_stroke(color, stroke).set_fill(opacity=0)
        super().__init__(ents, lb, rb)
        self.ents = ents


def bracket_pair(g, pad=0.2, arm=0.14, color=FG, stroke=3.0):
    """Square brackets hugging the bounding box of ``g``: (left, right)."""
    lft, rgt = g.get_left()[0] - pad, g.get_right()[0] + pad
    bot, top = g.get_bottom()[1] - 0.12, g.get_top()[1] + 0.12
    lb = VMobject().set_points_as_corners([[lft + arm, top, 0], [lft, top, 0], [lft, bot, 0], [lft + arm, bot, 0]])
    rb = VMobject().set_points_as_corners([[rgt - arm, top, 0], [rgt, top, 0], [rgt, bot, 0], [rgt - arm, bot, 0]])
    for b in (lb, rb):
        b.set_stroke(color, stroke).set_fill(opacity=0)
    return lb, rb


def lab_rect(w, h, label=None, color=FAINT, size=24, fill=0.9, stroke=MUTED, text_color=FG):
    """A solid rectangle with a label in its centre: VGroup(rect, label)."""
    r = Rectangle(width=w, height=h, stroke_color=stroke, stroke_width=2.2)
    r.set_fill(color, fill)
    parts = [r]
    if label is not None:
        parts.append(label if isinstance(label, Mobject) else MK(label, size, text_color))
        parts[1].move_to(r.get_center())
    return VGroup(*parts)
