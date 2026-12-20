"""
Gradient Descent in Three Steps
===============================

A short lecture that doubles as a test of the website's render pipeline.

Render  : python render.py gradient_descent_intro -q l
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:                 # lets manim find the utils/ package
    sys.path.insert(0, str(ROOT))

from manim import *

from utils.slides import BeatLecture
from utils.style import BLUE, FG, GOLD, MINT, MUTED, ORANGE, T, fit_width


def loss(x):
    return 0.18 * (x - 1.2) ** 2 + 0.4


def slope(x):
    return 0.36 * (x - 1.2)


class GradientDescentIntroLecture(BeatLecture):
    def main(self):
        self.beat("Title", self.beat_0_title)
        self.beat("The loss curve", self.beat_1_curve)
        self.beat("Walking downhill", self.beat_2_steps)

    def beat_0_title(self):
        title = fit_width(T("Gradient Descent in Three Steps", 46, FG, weight=BOLD), 12)
        sub = T("follow the slope down", 30, MUTED)
        group = VGroup(title, sub).arrange(DOWN, buff=0.35)
        self.play(FadeIn(title, shift=UP * 0.2), run_time=1.0)
        self.play(FadeIn(sub), run_time=0.6)
        self.next_slide()
        self.play(FadeOut(group), run_time=0.6)

    def _axes(self):
        axes = Axes(x_range=[-4, 6, 1], y_range=[0, 6, 1], x_length=10, y_length=5.2,
                    axis_config={"color": MUTED, "include_ticks": False}).shift(DOWN * 0.4)
        xl = T("weight  w", 24, MUTED).next_to(axes.x_axis, DOWN, buff=0.2).align_to(axes.x_axis, RIGHT)
        yl = T("loss", 24, MUTED).next_to(axes.y_axis, UP, buff=0.15)
        return axes, VGroup(xl, yl)

    def beat_1_curve(self):
        axes, labels = self._axes()
        curve = axes.plot(loss, x_range=[-3.6, 5.8], color=BLUE, stroke_width=5)
        self.play(Create(axes), FadeIn(labels), run_time=1.0)
        self.play(Create(curve), run_time=1.4)
        self.next_slide()
        x0 = -3.0
        dot = Dot(axes.c2p(x0, loss(x0)), color=GOLD, radius=0.11)
        tangent = always_redraw(lambda: self._tangent(axes, axes.p2c(dot.get_center())[0]))
        note = T("the slope says which way is uphill", 28, FG).to_edge(UP, buff=0.5)
        self.play(FadeIn(dot, scale=0.5), Create(tangent), FadeIn(note), run_time=1.0)
        self.next_slide()
        self.shared.update(axes=axes, labels=labels, curve=curve, dot=dot, tangent=tangent, note=note)

    def _tangent(self, axes, x):
        y, m = loss(x), slope(x)
        a, b = x - 1.1, x + 1.1
        return Line(axes.c2p(a, y + m * (a - x)), axes.c2p(b, y + m * (b - x)), color=ORANGE, stroke_width=4)

    def beat_2_steps(self):
        s = self.shared
        axes, dot, note = s["axes"], s["dot"], s["note"]
        rule = T("w  ←  w  −  η · slope", 32, MINT).to_edge(UP, buff=0.5)
        self.play(FadeTransform(note, rule), run_time=0.8)
        x, rate = -3.0, 1.6
        for k in range(6):
            x_new = x - rate * slope(x)
            self.play(dot.animate.move_to(axes.c2p(x_new, loss(x_new))), run_time=0.7)
            x = x_new
            if k == 1:
                self.next_slide()
        done = T("the steps shrink near the bottom, where the slope does", 28, FG).to_edge(UP, buff=0.5)
        self.play(FadeTransform(rule, done), run_time=0.8)
        self.next_slide()
        self.play(*[FadeOut(m) for m in (axes, s["labels"], s["curve"], dot, s["tangent"], done)], run_time=0.8)
