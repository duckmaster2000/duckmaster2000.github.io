"""Vector pictures used on the timeline (replaced by files in assets/ if present)."""

import numpy as np
from manim import *
from utils.images import image_or
from utils.plots2d import Plot
from utils.style import (BG, BLUE, FAINT, FG, GOLD, MINT, MUTED, ORANGE, PURPLE, RED, T, fit_width)


def pic_now():
    """The opening quote, sitting just above the "Now" dot."""
    return VGroup(
        T("Greatness is never a single idea —", 21, FG, slant=ITALIC),
        T("it is a thousand small ones,", 21, FG, slant=ITALIC),
        T("patiently stacked until they touch the sky.", 21, FG, slant=ITALIC),
    ).arrange(DOWN, buff=0.12)


def pic_openai():
    def b():
        flower = VGroup()
        for k in range(6):
            c = RoundedRectangle(width=0.62, height=0.26, corner_radius=0.13, color=MINT, stroke_width=3.5)
            c.move_to(RIGHT * 0.3).rotate(k * PI / 3, about_point=ORIGIN)
            flower.add(c)
        flower.rotate(PI / 6)
        label = T("OpenAI · ChatGPT", 15, MUTED).next_to(flower, DOWN, buff=0.12)
        return VGroup(flower, label)
    return image_or("openai.png", b, 1.4)


def pic_attention():
    words = ["the", "robot", "learned", "to", "walk"]
    xs = np.linspace(-1.45, 1.45, 5)                          # wide spacing: "robot" / "learned" must not touch
    cols = [BLUE, MINT, GOLD, PURPLE, ORANGE]
    dots = VGroup(*[Dot([x, 0, 0], radius=0.1, color=c) for x, c in zip(xs, cols)])
    labels = VGroup(*[T(w, 15, MUTED).next_to(d, DOWN, buff=0.12) for w, d in zip(words, dots)])
    arcs = VGroup()
    for i, j, w in [(0, 1, 0.5), (1, 4, 1.0), (1, 2, 0.8), (2, 4, 0.7), (3, 4, 0.4), (2, 3, 0.35), (0, 2, 0.25)]:
        a = ArcBetweenPoints(dots[i].get_center() + UP * 0.1, dots[j].get_center() + UP * 0.1,
                             angle=-PI / 2.2)
        a.set_stroke(GOLD, width=1 + 4 * w, opacity=0.35 + 0.6 * w).set_fill(opacity=0)
        arcs.add(a)
    return VGroup(arcs, dots, labels)


def pic_resnet():
    def box(txt):
        r = RoundedRectangle(width=0.62, height=0.4, corner_radius=0.07, color=BLUE,
                             stroke_width=2).set_fill(BLUE, 0.2)
        return VGroup(r, T(txt, 13, FG).move_to(r))
    x_in = T("x", 18, FG)
    b1, b2 = box("layer"), box("layer")
    plus = VGroup(Circle(radius=0.16, color=GOLD, stroke_width=2.5), T("+", 18, GOLD))
    row = VGroup(x_in, b1, b2, plus).arrange(RIGHT, buff=0.38)
    arrows = VGroup(*[Arrow(a.get_right(), b.get_left(), buff=0.04, stroke_width=2, tip_length=0.1,
                            max_tip_length_to_length_ratio=0.5, color=MUTED)
                      for a, b in zip(row[:-1], row[1:])])
    skip = ArcBetweenPoints(x_in.get_top() + UP * 0.05, plus.get_top() + UP * 0.05,
                            angle=-PI / 2.5).set_stroke(GOLD, 2.5).set_fill(opacity=0)
    skip_lbl = T("skip", 13, GOLD).next_to(skip, UP, buff=0.04)
    out = T("F(x) + x", 14, MUTED).next_to(plus, DOWN, buff=0.15)
    return VGroup(row, arrows, skip, skip_lbl, out)


def pic_vision():
    def b():
        img = Rectangle(width=1.9, height=1.5, color=MUTED, stroke_width=2).set_fill("#1c2438", 1)
        face = Circle(radius=0.36, color="#d9b38c", stroke_width=0).set_fill("#d9b38c", 1)
        ears = VGroup(*[Polygon(ORIGIN, RIGHT * 0.2, UP * 0.3, color="#d9b38c").set_fill("#d9b38c", 1)
                        for _ in range(2)])
        ears[0].move_to(face.get_center() + LEFT * 0.24 + UP * 0.33)
        ears[1].move_to(face.get_center() + RIGHT * 0.24 + UP * 0.33).flip(UP, about_point=ears[1].get_center())
        eyes = VGroup(Dot(face.get_center() + LEFT * 0.13 + UP * 0.05, radius=0.04, color=BG),
                      Dot(face.get_center() + RIGHT * 0.13 + UP * 0.05, radius=0.04, color=BG))
        nose = Triangle(color=RED).scale(0.04).move_to(face.get_center() + DOWN * 0.07).rotate(PI)
        whisk = VGroup(*[Line(face.get_center() + s * RIGHT * 0.1 + DOWN * (0.08 + 0.04 * k),
                              face.get_center() + s * RIGHT * 0.42 + DOWN * (0.04 + 0.1 * k - 0.02))
                         for s in (-1, 1) for k in (0, 1)]).set_stroke(FG, 1.2)
        cat = VGroup(ears, face, eyes, nose, whisk).move_to(img)
        bbox = SurroundingRectangle(cat, color=MINT, buff=0.1, stroke_width=2.5)   # hugs the ears too
        tag = T("cat 0.97", 13, MINT).next_to(bbox, UP, buff=0.02).shift(RIGHT * 0.12)
        cap = T("ImageNet 2012", 14, MUTED).next_to(img, DOWN, buff=0.1)
        return VGroup(img, cat, bbox, tag, cap)
    return image_or("vision.png", b, 1.9)


def pic_chess():
    def b():
        n, s = 5, 0.27
        board = VGroup()
        for i in range(n):
            for j in range(n):
                sq = Square(side_length=s, stroke_width=0)
                sq.set_fill("#b58863" if (i + j) % 2 else "#f0d9b5", 1).move_to([(i - 2) * s, (j - 2) * s, 0])
                board.add(sq)
        def pawn(color, i, j):
            head = Circle(radius=0.045, stroke_width=0).set_fill(color, 1)
            body = Polygon([-0.06, -0.06, 0], [0.06, -0.06, 0], [0.025, 0.02, 0], [-0.025, 0.02, 0],
                           stroke_width=0).set_fill(color, 1)
            p = VGroup(head.shift(UP * 0.07), body)
            return p.move_to([(i - 2) * s, (j - 2) * s, 0])
        pieces = VGroup(pawn("#ffffff", 1, 1), pawn("#ffffff", 3, 1), pawn("#222222", 2, 3),
                        pawn("#222222", 0, 3), pawn("#ffffff", 4, 2))
        cap = T("Deep Blue vs. Kasparov", 14, MUTED).next_to(board, DOWN, buff=0.1)
        return VGroup(board, pieces, cap)
    return image_or("deepblue.png", b, 1.5)


def pic_backprop():
    sizes = [3, 4, 2]
    xs = [-0.8, 0.0, 0.8]
    layers, gaps = [], []
    positions = []
    for x, n in zip(xs, sizes):
        ys = np.linspace(-(n - 1) * 0.2, (n - 1) * 0.2, n)
        positions.append([np.array([x, y, 0]) for y in ys])
    for a, b in zip(positions[:-1], positions[1:]):
        gaps.append(VGroup(*[Line(p, q, stroke_width=1.2, color=FAINT) for p in a for q in b]))
    for pos in positions:
        layers.append(VGroup(*[Circle(radius=0.085, stroke_width=2.2, color=MUTED).set_fill(MUTED, 0.25).move_to(p)
                               for p in pos]))
    lbl = T("forward  →   ←  gradients", 13, MUTED).move_to([0, -1.0, 0])
    pic = VGroup(*gaps, *layers, lbl)
    st = {"on": False, "t": 0.0}
    pic.anim_state = st
    pic.anim_period = 3.6
    nL = len(layers)

    def upd(_m, dt):
        if not st["on"]:
            return
        st["t"] += dt
        ph = (st["t"] % 3.6) / 3.6
        for L in layers:
            L.set_color(MUTED)
        for G in gaps:
            G.set_color(FAINT).set_stroke(width=1.2)
        if ph < 0.42:
            pos = ph / 0.42 * nL
            for l, L in enumerate(layers):
                if l < pos:
                    L.set_color(BLUE)
            for g, G in enumerate(gaps):
                if g + 1 < pos:
                    G.set_color(BLUE).set_stroke(width=1.8)
        elif ph < 0.52:
            layers[-1].set_color(GOLD)
        else:
            pos = (ph - 0.52) / 0.48 * nL
            for g, G in enumerate(gaps):
                if (nL - 2 - g) < pos - 0.1:
                    G.set_color(RED).set_stroke(width=2.4)
            for l, L in enumerate(layers):
                if (nL - 1 - l) < pos:
                    L.set_color(RED)

    pic.add_updater(upd)
    return pic


def pic_perceptron():
    ins = VGroup(*[Circle(radius=0.09, color=MUTED, stroke_width=2) for _ in range(3)]).arrange(DOWN, buff=0.22)
    ins.move_to(LEFT * 0.9)
    labels = VGroup(*[T(f"x{i+1}", 13, MUTED).next_to(c, LEFT, buff=0.08) for i, c in enumerate(ins)])
    sigma = VGroup(Circle(radius=0.24, color=MINT, stroke_width=2.5), T("Σ", 20, MINT))
    sigma.move_to(RIGHT * 0.25)
    wires = VGroup(*[Line(c.get_right(), sigma[0].get_left(), stroke_width=1.8, color=BLUE) for c in ins])
    out = Arrow(sigma.get_right(), sigma.get_right() + RIGHT * 0.45, buff=0.02, stroke_width=2.5,
                tip_length=0.12, color=MINT)
    yl = T("0 / 1", 13, MINT).next_to(out, RIGHT, buff=0.05)
    return VGroup(wires, ins, labels, sigma, out, yl)


def pic_gd():
    """A STATIC trace of gradient descent: where the ball lands on each step.

    The slope is bumpy (a parabola plus a sine), and the step positions are the real
    iterates of x <- x - lr * f'(x), so the shrinking strides are honest rather than drawn.
    """
    f = lambda t: 0.24 * t * t + 0.16 * np.sin(3.0 * t)
    df = lambda t: 0.48 * t + 0.48 * np.cos(3.0 * t)
    curve = ParametricFunction(lambda t: np.array([t, f(t), 0]), t_range=[-1.75, 1.40],
                               color=PURPLE, stroke_width=3.5)
    ts, t, lr = [], -1.45, 0.35
    for _ in range(6):
        ts.append(t)
        t = t - lr * df(t)
    balls = VGroup()
    for i, tv in enumerate(ts):
        a = 0.28 + 0.72 * i / (len(ts) - 1)
        balls.add(Dot([tv, f(tv) + 0.1, 0], radius=0.085, color=GOLD).set_opacity(a))
    hops = VGroup()
    for a, b in zip(balls[:-1], balls[1:]):
        hops.add(DashedLine(a.get_center(), b.get_center(), dash_length=0.05,
                            stroke_width=1.4, color=GOLD).set_stroke(opacity=0.35))
    cap = T("loss", 14, MUTED).next_to(curve, DOWN, buff=0.08)
    return VGroup(curve, hops, balls, cap)


def pic_bestfit():
    plot = Plot((0, 4), (0, 4), 2.1, 1.5, [], [], tick_font=10)
    pts = [(0.4, 0.7), (0.9, 1.3), (1.5, 1.3), (2.0, 2.2), (2.6, 2.2), (3.2, 3.0), (3.6, 3.2)]
    dots = plot.dots(pts, MINT, 0.045)
    line = plot.line_mb(0.8, 0.35, BLUE, 3)
    return VGroup(plot.group, dots, line)


def pic_calculus():
    return VGroup(
        T("d/dx  xⁿ = n·xⁿ⁻¹", 20, FG),
        T("f′(x) = lim  [f(x+h) − f(x)] / h", 17, FG),
        T("∫ f′(x) dx = f(x) + C", 20, FG),
    ).arrange(DOWN, buff=0.15)


def pic_newton():
    """Newton's portrait.  Save the Kneller portrait as assets/newton.png to use the real thing."""
    def b():
        frame = RoundedRectangle(width=2.1, height=2.6, corner_radius=0.08, color=GOLD,
                                 stroke_width=3).set_fill("#241c10", 1)
        wig = VGroup(*[Circle(radius=0.2, stroke_width=0).set_fill("#d8d2c4", 1)
                       .move_to([0.62 * np.cos(a), 0.62 * np.sin(a) + 0.15, 0])
                       for a in np.linspace(PI * 0.1, PI * 1.9, 11)])
        wig_big = VGroup(*[Circle(radius=0.22, stroke_width=0).set_fill("#cfc8b8", 1)
                           .move_to([0.5 * np.cos(a), 0.5 * np.sin(a) - 0.45, 0])
                           for a in np.linspace(PI * 1.1, PI * 1.9, 4)])
        face = Ellipse(width=0.8, height=1.0, stroke_width=0).set_fill("#e3bd96", 1).shift(UP * 0.1)
        eyes = VGroup(Dot(face.get_center() + LEFT * 0.14 + UP * 0.12, radius=0.04, color="#2a2118"),
                      Dot(face.get_center() + RIGHT * 0.14 + UP * 0.12, radius=0.04, color="#2a2118"))
        brows = VGroup(Line(LEFT * 0.2, LEFT * 0.07), Line(RIGHT * 0.07, RIGHT * 0.2)).set_stroke("#6b5a46", 2)
        brows.move_to(face.get_center() + UP * 0.22)
        nose = Line(UP * 0.06, DOWN * 0.1).set_stroke("#b98f6a", 2).move_to(face.get_center() + DOWN * 0.0)
        mouth = Arc(radius=0.12, start_angle=PI * 1.2, angle=PI * 0.6, color="#8a5a4a",
                    stroke_width=2).move_to(face.get_center() + DOWN * 0.28)
        collar = Polygon([-0.6, -1.3, 0], [0.6, -1.3, 0], [0.3, -0.62, 0], [-0.3, -0.62, 0],
                         stroke_width=0).set_fill("#f4efe3", 1)
        return VGroup(frame, collar, wig, wig_big, face, eyes, brows, nose, mouth)
    return image_or("newton.png", b, 2.4)


def pic_galton_paper():
    def b():
        page = Rectangle(width=2.4, height=3.1, color="#d6cdb8", stroke_width=2).set_fill("#ece4d0", 1)
        title = VGroup(T("REGRESSION TOWARDS", 14, "#3a342a", weight=BOLD),
                       T("MEDIOCRITY IN", 14, "#3a342a", weight=BOLD),
                       T("HEREDITARY STATURE", 14, "#3a342a", weight=BOLD)).arrange(DOWN, buff=0.07)
        fit_width(title, 2.05)
        by = T("By Francis Galton, F.R.S.", 11, "#5a5242", slant=ITALIC)
        head = VGroup(title, by).arrange(DOWN, buff=0.12).move_to(page.get_top() + DOWN * 0.7)
        lines = VGroup(*[Line(LEFT * 0.95, RIGHT * (0.95 - 0.4 * (k % 3 == 2)), stroke_width=1.3, color="#8f8670")
                         for k in range(10)]).arrange(DOWN, buff=0.1).move_to(page.get_center() + DOWN * 0.6)
        cap = T("Journal of the Anthropological Institute, 1886", 11, "#5a5242")
        cap.move_to(page.get_bottom() + UP * 0.18)
        cap = fit_width(cap, 2.2)
        return VGroup(page, head, lines, cap)
    return image_or("galton_paper.png", b, 2.4)
