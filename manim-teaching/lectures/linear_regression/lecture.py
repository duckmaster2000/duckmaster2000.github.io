"""
Linear Regression and Basis Expansion  (Manim Slides)
=====================================================
Author : Cooper Sigrist

Render  : python render.py linear_regression -q h        (-q l draft, -q m medium, -q h final)
Present : python -m app                                   (pick the lecture in the launcher)

Layout of this lecture
----------------------
    lecture.py     this file: ``LinearRegressionLecture.main()`` lists the beats, one method per beat
    data.py        every dataset and the haikus
    pictures.py    the small vector pictures on the timeline
    formulas.py    the model equation used all over the talk
    assets/        optional image files (newton.png, openai.png, ...); used automatically if present
    script/        the written script and the prompts it was built from

Design notes
------------
* Every beat is its own method, listed (with the title shown in the beat menu) in ``main()``.  To add a
  beat write ``def beat_20_something(self)`` and add one ``self.beat(...)`` line to ``main()``.  Beats only
  talk to each other through ``self.shared`` (a plain dict) and each beat leaves the screen empty when it
  ends, so inserting / removing / reordering beats does not disturb the others.
* Debugging: ``set LECTURE_BEATS=2,3`` (indices of the ``self.beat`` calls) renders only those beats.
* No LaTeX is required: all math is typeset with ``Text`` (unicode), so it renders on any machine.
* Live (per-frame) mobjects use ``Dyn``, never ``always_redraw`` (see ``utils.live``).  Anything that must
  leave the screen for good goes through ``hard_remove``.  Live 3-D rigs are faded with ``fade3d``.

Beat 2 (the timeline)
---------------------
The camera does NOT move during beat 2.  "Zooming out" rescales THE LINE: ``TimeScale`` lays the events
out on a monotone, non-linear ("fisheye") year -> x map where each gap gets room proportional to the years
it spans but never less than the room its labels actually MEASURE (see ``utils.timeline``).  To add a
milestone: one line in ``build_milestones`` and one ``add_event`` call.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:                 # lets ``python -m manim lectures/<slug>/lecture.py`` find utils/
    sys.path.insert(0, str(ROOT))

import numpy as np
from manim import *

from lectures.linear_regression.data import (B_OPT, DM, GXN, GZN, G_N, G_X1, G_X2, G_Y0, G_Y3, HAIKUS, LINE_B, LINE_M, L_MAE_LS, L_MSE_LAD, M_OPT, NOW, OverfitData, QB, S5_X_NEW, S5_Y_NEW, S_FIRST, S_REST, S_XS, S_YS, S_Y_LINE, SineData, W_LAD, W_LS, X13, Y13, ZMAX_MSE, g_err, galton_data, l1_fit, plane_fn, quad_data, zf_mae, zf_mse)
from lectures.linear_regression.formulas import (WCOL, model_eq)
from lectures.linear_regression.pictures import (pic_attention, pic_backprop, pic_bestfit, pic_calculus, pic_chess, pic_galton_paper, pic_gd, pic_newton, pic_now, pic_openai, pic_perceptron, pic_resnet, pic_vision)
from utils.animation import (SetAlpha, ShiftBy, StretchLine, set_vis)
from utils.live import (Dyn, hard_remove, static_copy)
from utils.matrices import (Mat, bracket_pair, ddots, hdots, make_vec, vdots)
from utils.plots2d import (Plot, StackBar, box_clip)
from utils.plots3d import (AxisLabel3D, Box3D, Dash3D, EndLabel3D, LiveLine, ProjPath, ProjPoly, Residuals3D, Scatter3D, Stage3D, Surface3D, Tag3D, Win, dense_curve, dense_line, fade3d, vis_curve, win_curve)
from utils.recap import (Comp, REC_FULL, REC_PLOT_CX, REC_PLOT_H, REC_ROW_Y, REC_TEXT_X, rtext)
from utils.style import (BASE_W, BG, BLUE, FAINT, FG, GOLD, MINT, MUTED, ORANGE, PURPLE, RED, T, fit_width)
from utils.tempo import smooth
from utils.text import (MK, TM, diff_morph, make_frac, place_left, sym)
from utils.timeline import (Milestone, TimeScale)
from utils.images import set_asset_dir
from utils.slides import BeatLecture

set_asset_dir(Path(__file__).resolve().parent / "assets")


# ======================================================================================
#                                      THE LECTURE
# ======================================================================================
class LinearRegressionLecture(BeatLecture):
    def main(self):
        """The whole talk, in order.  One ``self.beat`` per beat: (title for the beat menu, method)."""
        self.beat("Title", self.beat_0_title)
        self.beat("Quotes", self.beat_1_quotes)
        self.beat("Timeline", self.beat_2_timeline)
        self.beat("Linear regression intro", self.beat_3_linear_regression_intro)
        self.beat("Simple linear regression", self.beat_4_simple_linear_regression)
        self.beat("Loss surfaces", self.beat_5_loss_surfaces)
        self.beat("Closed form", self.beat_6_closed_form)
        self.beat("Multi-input fit", self.beat_7_multi_fit)
        self.beat("Multi-input optimization", self.beat_8_multi_optimization)
        self.beat("Recap", self.beat_9_recap)
        self.beat("Implicit bias", self.beat_10_implicit_bias)
        self.beat("Bias visualization", self.beat_11_bias_visualization)
        self.beat("Quadratic fit", self.beat_12_quadratic_fit)
        self.beat("High-degree fit", self.beat_13_high_degree_fit)
        self.beat("Overfitting", self.beat_14_overfitting)
        self.beat("Regularization intro", self.beat_15_regularization_intro)
        self.beat("Regularized derivation", self.beat_16_regularized_derivation)
        self.beat("Other bases", self.beat_17_other_bases)
        self.beat("Final recap", self.beat_18_final_recap)
        self.beat("Thank you", self.beat_19_thanks)

    # ==================================================================================
    # Beat 0 - title
    # ==================================================================================
    def beat_0_title(self):
        title = fit_width(T("Linear Regression and Basis Expansion", 44, FG, weight=BOLD), 12.5)
        rule = Line(LEFT * 4.2, RIGHT * 4.2, color=BLUE, stroke_width=3)
        name = T("Cooper Sigrist", 34, MINT)
        group = VGroup(title, rule, name).arrange(DOWN, buff=0.4)
        self.play(FadeIn(title, shift=UP * 0.2), run_time=1.0)
        self.play(FadeIn(rule), FadeIn(name, shift=UP * 0.1), run_time=0.9)
        self.next_slide()
        self.play(FadeOut(group), run_time=0.7)

    # ==================================================================================
    # Beat 1 - quote, haiku, anagram haiku, the haiku wall
    # ==================================================================================
    def beat_1_quotes(self):
        self.b1_quote()
        self.b1_haiku()
        self.b1_anagram_haiku()
        self.b1_haiku_wall()

    # 1.1 -------------------------------------------------------------------------
    def b1_quote(self):
        q = VGroup(
            T("Greatness is never a single idea —", 40, FG, slant=ITALIC),
            T("it is a thousand small ones,", 40, FG, slant=ITALIC),
            T("patiently stacked until they touch the sky.", 40, FG, slant=ITALIC),
        ).arrange(DOWN, buff=0.35)
        fit_width(q, 12.4)
        self.play(FadeIn(q, shift=UP * 0.15), run_time=1.4)
        self.next_slide()
        self.play(FadeOut(q), run_time=0.7)

    # 1.2 -------------------------------------------------------------------------
    def b1_haiku(self):
        h = VGroup(
            T("Small stones, laid in rows,", 40, MINT),
            T("become a cathedral's arch —", 40, MINT),
            T("no stone knew the whole.", 40, MINT),
        ).arrange(DOWN, buff=0.35)
        self.play(LaggedStart(*[FadeIn(l, shift=UP * 0.1) for l in h], lag_ratio=0.45), run_time=2.2)
        self.next_slide()
        self.play(FadeOut(h), run_time=0.7)

    # 1.3 -------------------------------------------------------------------------
    def b1_anagram_haiku(self):
        """Three lines, same fourteen letters.  The colours and the sort do the explaining:
        no caption, no title, no box."""
        lines = ["start lines go up", "sprouting tales", "trusting a slope"]
        key = lambda s: sorted(c for c in s if c.isalpha())
        assert key(lines[0]) == key(lines[1]) == key(lines[2]), "lines are not anagrams!"
        letters = sorted(set(key(lines[0])))
        palette = dict(zip(letters, color_gradient([BLUE, MINT, GOLD, ORANGE, RED, PURPLE], len(letters))))

        rows = VGroup(*[T(s, 54, FG) for s in lines]).arrange(DOWN, buff=0.55)
        for row, s in zip(rows, lines):
            assert len(row.submobjects) == len(s.replace(" ", "")), "glyph count mismatch"

        self.play(LaggedStart(*[FadeIn(r, shift=UP * 0.1) for r in rows], lag_ratio=0.5), run_time=2.4)
        self.next_slide()

        recolor = []
        for row, s in zip(rows, lines):
            for g, ch in zip(row.submobjects, s.replace(" ", "")):
                recolor.append(g.animate.set_color(palette[ch]))
        self.play(*recolor, run_time=1.0)
        self.next_slide()

        # Slide every letter into alphabetical order: all three rows become the same string.
        # Straight-line moves (no path_arc, no shape morph) with a tiny stagger -- much
        # smoother and about twice as fast as arcing each glyph about its own centre.
        sorted_str = "".join(key(lines[0]))
        moves = []
        for row, s in zip(rows, lines):
            tgt = T(sorted_str, 54, FG).move_to(row.get_center())
            chars = list(s.replace(" ", ""))
            order = sorted(range(len(chars)), key=lambda i: (chars[i], i))
            for rank, i in enumerate(order):
                g = row.submobjects[i]
                moves.append(g.animate.move_to(tgt.submobjects[rank].get_center()))
        self.play(LaggedStart(*moves, lag_ratio=0.004), run_time=1.6, rate_func=smooth)
        self.next_slide()
        self.play(FadeOut(rows), run_time=0.8)

    # 1.4 -------------------------------------------------------------------------
    def b1_haiku_wall(self):
        """Twenty-five haikus on why a straight line is worth caring about, in a 5 x 5 wall,
        all fading in together.  Plain Text only; one colour each, no commentary."""
        cols = color_gradient([BLUE, MINT, GOLD, ORANGE, PURPLE, RED], len(HAIKUS))
        cards = VGroup()
        for (l1, l2, l3), col in zip(HAIKUS, cols):
            card = VGroup(T(l1, 17, col), T(l2, 17, col), T(l3, 17, col)).arrange(DOWN, buff=0.07)
            cards.add(card)
        k = min(1.0, 2.6 / max(c.width for c in cards))
        for card in cards:                      # one common scale, so every haiku is the same size
            card.scale(k)
        cards.arrange_in_grid(rows=5, cols=5, buff=(0.4, 0.42))
        fit_width(cards, 13.2)
        if cards.height > 7.0:
            cards.scale_to_fit_height(7.0)
        cards.move_to(ORIGIN)

        self.play(FadeIn(cards), run_time=1.6)
        self.next_slide()
        self.play(FadeOut(cards), run_time=0.9)

    # ==================================================================================
    # Beat 2 - the timeline
    # ==================================================================================
    MODERN_KEYS = ["now", "gpt", "attn", "res", "cnn", "chess"]

    def build_milestones(self):
        ms = {}

        def add(key, year, label, title, side, pic=None, **kw):
            ms[key] = Milestone(key, year, label, title, side, pic, **kw)

        add("now",   NOW,  "Now", "", "up", pic_now(), stem=0.5, pic_w=6.6)
        add("gpt",   2022, "2022", "ChatGPT\nreleased",         "down", pic_openai())
        add("attn",  2017, "2017", "Attention &\ntransformers",  "up",   pic_attention())
        add("res",   2015, "2015", "Residual\nconnections",      "down", pic_resnet())
        add("cnn",   2012, "2012", "Convolutional\nneural nets", "up",   pic_vision())
        add("chess", 1997, "1997", "Deep Blue beats\nKasparov",  "down", pic_chess())
        add("bp",    1986, "1986", "Backpropagation",            "up",   pic_backprop())
        add("perc",  1958, "1958", "The Perceptron",             "down", pic_perceptron())
        add("gd",    1847, "1847", "Gradient\ndescent",          "up",   pic_gd())
        add("lsq",   1805, "1805", "Lines of\nbest fit",         "down", pic_bestfit())
        add("calc",  1687, "1684 / 1687", "Calculus",            "up",   pic_calculus())
        # one line, capitalised; drop the quote marks by using "Linear Regression"
        add("lin",   1886, "1886", "“Linear Regression”",        "up",   None, name_w=2.7)
        # the collapsed 1997-2026 cluster, drawn as a capsule spanning the range
        add("modern", 2012, "1997 – 2026", "Modern AI",          "down", None, band=1.7,
            span_years=NOW - 1997)
        return ms

    def appear(self, key, names=Milestone.PARTS):
        """Reveal a milestone.  The next relayout places it directly at its final x."""
        m = self.tl[key]
        m.appeared = True
        self._fresh.add(key)
        return m.appear(names)

    def _prune(self):
        """Take anything fully faded OUT of the scene, rather than leaving it at opacity 0.

        Faint ghosts were showing through on the dimmed clusters: antialiasing and the
        updater-driven pictures can both leave a trace at alpha 0.  Removing is absolute.
        """
        for m in self.tl.values():
            for n in Milestone.PARTS:
                mob = getattr(m, n, None)
                if mob is None:
                    continue
                if (not m.appeared) or m.vis[n] <= 0.02:
                    self.remove(mob)

    def relayout(self, s_max=0.9, focus=None, fit=True, extra=(), run_time=1.8,
                 span=None, jump=(), jump_axis=False, dy=0.0):
        """Re-draw the timeline at a new LINE scale.  Label sizes never change.

        dy         : ALSO slide the whole timeline vertically by this much, in the same move

        focus      : key (or tuple of keys) to centre on; None centres the whole band
        fit        : True = compress to fit the screen; False = use s_max verbatim (zoom in)
        jump       : keys to place instantly instead of animating (use for invisible items)
        jump_axis  : place the axis instantly instead of animating its end-points
        """
        ms = sorted([m for m in self.tl.values() if m.appeared], key=lambda m: -m.year)
        if not ms:
            return
        items = [(m.year, m.half_width(), m.sgn) for m in ms]
        if focus is None:
            centre = None
        elif isinstance(focus, str):
            centre = [self.tl[focus].year]
        else:
            centre = [self.tl[k].year for k in focus]
        pos = self.tscale.layout(items, s_max, centre_years=centre, fit=fit, span=span)

        jump = set(jump) | self._fresh
        self._fresh = set()
        anims = list(extra)
        self.ty += dy
        for m in ms:
            band = m.band_target(self.tscale.s)   # a capsule shrinks / grows with the line scale
            if m.key in jump:
                m.move_to_x(pos[m.year], band)    # fades in already at its destination
                if dy:
                    m.group.shift(UP * dy)
            else:
                anims += m.move_anim(pos[m.year], band, dy)
        if len(pos) > 1:
            x0, x1 = min(pos.values()) - 0.6, max(pos.values()) + 0.6
            if jump_axis:
                self.axis.put_start_and_end_on([x0, self.ty, 0], [x1, self.ty, 0])
            else:
                anims.append(StretchLine(self.axis, x0, x1, y=self.ty))
        if anims:
            self.play(*anims, run_time=run_time, rate_func=smooth)
        else:
            self.wait(0.4)
        self._prune()

    def shift_timeline(self, dy, extra=(), run_time=1.2):
        """Slide the whole timeline up/down, to free screen space above it."""
        anims = list(extra)
        for m in self.tl.values():
            if m.appeared:
                anims.append(ShiftBy(m.group, UP * dy))
        anims.append(ShiftBy(self.axis, UP * dy))
        self.ty += dy
        self.play(*anims, run_time=run_time, rate_func=smooth)
        self._prune()

    def beat_2_timeline(self):
        cam = self.camera.frame
        self.tl = self.build_milestones()
        self.tscale = TimeScale()
        self._fresh = set()
        self.ty = 0.0
        n = self.tl
        # milestone parts are NOT pre-added: SetAlpha introduces them, _prune retires them
        self.axis = axis = Line([-6.5, 0, 0], [0.5, 0, 0], color=MUTED, stroke_width=2.2)
        set_vis(axis, 0)
        self.add(axis)

        S_NEAR = 0.22        # units per year while we are focused on a single event

        # Only the newest event keeps its illustration: at constant text size the pictures
        # would collide long before the labels do.
        pics_on = []

        def pic_only(keys):
            keys = [k for k in keys if self.tl[k].pic is not None]
            out = []
            for k in list(pics_on):
                if k not in keys:
                    out += self.tl[k].fade(["stem", "pic"], 0.0)
                    pics_on.remove(k)
            for k in keys:
                if k not in pics_on:
                    out += self.tl[k].fade(["stem", "pic"], 1.0)
                    pics_on.append(k)
            return out

        # ---- 2.1  just "Now", then the quote --------------------------------------
        cam.move_to([0, 0.35, 0]).set(width=BASE_W)     # the camera never moves again
        now = n["now"]
        now.appeared = True
        now.move_to_x(0.0)
        self.tscale.pos = {NOW: 0.0}
        self.play(*now.appear(("dot", "lab")), run_time=1.0)
        self.next_slide()
        self.play(*now.fade(["stem", "pic"], 1.0), run_time=1.3)
        pics_on.append("now")
        self.next_slide()

        # ---- 2.2  the line rescales, one item at a time ---------------------------
        def add_event(key, pics=None, extra_fades=(), s_max=0.9, run_time=1.8):
            extra = list(self.appear(key, ("dot", "lab", "name")))
            extra += pic_only([key] if pics is None else pics)
            extra += list(extra_fades)
            if key == "gpt":
                extra.append(SetAlpha(axis, 1.0))
            self.relayout(s_max=s_max, extra=extra, run_time=run_time)

        add_event("gpt", pics=["now", "gpt"])    # the opening quote survives one more beat
        self.next_slide()
        add_event("attn")                        # ... and bows out here
        self.next_slide()
        add_event("res")
        self.next_slide()
        add_event("cnn")
        self.next_slide()
        add_event("chess")
        # Backpropagation: the little animation is already running as the item arrives and
        # keeps looping on the next slide.  The arrival slide auto-advances into the loop, so
        # ONE press of "next" moves on to the perceptron.
        self.next_slide(auto_next=True)
        n["bp"].pic.anim_state["on"] = True
        add_event("bp")
        self.next_slide(loop=True)
        self.wait(3.6)                           # exactly one cycle -> seamless loop
        self.next_slide()

        # perceptron (1958): the modern cluster gives up its titles to stay readable
        cluster_titles = []
        for k in ["gpt", "attn", "res", "cnn"]:
            cluster_titles += n[k].fade(["name"], 0.0)
        add_event("perc", extra_fades=cluster_titles)
        n["bp"].pic.anim_state["on"] = False     # pauses now that 1958 is up
        self.next_slide()

        # ---- 2.3  collapse 1997-2026 into one "Modern AI" capsule, and add 1847 -----
        # Folding the dense modern cluster into a single span lets the solver run at a
        # near-linear ~0.028 units/year for everything older: a far more honest scale.
        collapse = []
        for k in self.MODERN_KEYS:
            collapse += n[k].fade(Milestone.PARTS, 0.0)
            if k in pics_on:
                pics_on.remove(k)
        collapse += list(self.appear("modern", ("dot", "lab", "name")))
        collapse += list(self.appear("gd", ("dot", "lab", "name"))) + pic_only(["gd"])
        for k in self.MODERN_KEYS:
            n[k].appeared = False                # out of the layout entirely
        self.relayout(extra=collapse, run_time=2.2)
        self.next_slide()

        add_event("lsq", run_time=1.8)
        self.next_slide()
        add_event("calc", run_time=1.8)
        self.next_slide()

        # ---- 2.4  focus on calculus: everything else fades -------------------------
        # Fade, then move.  Fading and teleporting in one play would show the labels jump.
        snapshot = {k: m.snapshot() for k, m in n.items() if m.appeared}
        fade_all = [SetAlpha(axis, 0.0)]
        for key, m in n.items():
            if not m.appeared:
                continue
            fade_all += m.fade(["stem", "pic"], 0.0) if key == "calc" \
                else m.fade(Milestone.PARTS, 0.0)
        pics_on[:] = []
        self.play(*fade_all, run_time=0.9)
        self._prune()
        self.relayout(s_max=3.0, focus="calc", fit=False, run_time=1.1,
                      jump=[k for k in n if k != "calc"], jump_axis=True)
        self.next_slide()

        # The timeline drops to the bottom of the screen (as it does later for Galton) and
        # Newton arrives in the space that frees up, so he and his quote can be much bigger.
        newton = pic_newton().scale_to_fit_height(3.3).move_to([-4.6, 2.15, 0])
        newton_lbl = T("Isaac Newton", 27, GOLD).next_to(newton, DOWN, buff=0.16)
        self.shift_timeline(-2.15, extra=[FadeIn(newton), FadeIn(newton_lbl)], run_time=1.4)
        self.next_slide()
        nq = VGroup(T("“If I have seen further, it is", 36, FG, slant=ITALIC),
                    T("by standing on the shoulders of giants.”", 36, FG, slant=ITALIC)
                    ).arrange(DOWN, buff=0.22)
        nq_c = T("— Isaac Newton, 1675", 26, MINT)
        nq_all = VGroup(nq, nq_c).arrange(DOWN, buff=0.36)
        fit_width(nq_all, 8.2)
        nq_all.move_to([2.6, 2.15, 0])
        self.play(FadeIn(nq_all, shift=UP * 0.1), run_time=1.2)
        self.next_slide()

        # ---- 2.5  Newton out, the timeline back in ----------------------------------
        # NOTE: with a fit-to-screen timeline the fitted layout already IS the widest view,
        # so the old "zoom out moderately" step has nothing left to reveal and is folded in
        # here.  Want it back as its own slide?  Give this call span=9.0 and add a second
        # self.relayout(run_time=1.6) after the next_slide().
        # The timeline stays low here; it rises again as we pan in to the line of best fit.
        self.play(FadeOut(newton), FadeOut(newton_lbl), FadeOut(nq_all), run_time=1.0)
        restore = [SetAlpha(axis, 1.0)]
        for key, m in n.items():
            if m.appeared:
                restore += m.restore(snapshot[key])
        pics_on[:] = ["calc"]
        self.relayout(extra=restore, run_time=1.6,
                      jump=[k for k in n if k != "calc"], jump_axis=True)
        self.next_slide()

        # ---- 2.6  in on the line of best fit (and back up to the middle of the screen) ----
        self.relayout(s_max=S_NEAR, focus="lsq", fit=False, dy=2.15,
                      extra=pic_only(["lsq"]), run_time=1.8)
        self.next_slide()

        # ---- 2.7  1886 joins the line where it belongs, THEN we travel right to it ---
        # Two steps on purpose.  If 1886 were introduced by the panning relayout it would
        # fade in at the centre of the screen (its post-pan home) while the rest of the
        # line slid underneath it -- which reads as the dot appearing in mid-air.  Here it
        # enters at its true position (off-screen right, 81 years * 0.22 ~= 17.8 units from
        # 1805) and then simply rides in with everything else.
        enter = list(self.appear("lin", ("dot", "lab", "name"))) + pic_only(["lsq"])
        self.relayout(s_max=S_NEAR, focus="lsq", fit=False, extra=enter, run_time=0.6)
        self.relayout(s_max=S_NEAR, focus="lin", fit=False, run_time=1.8)
        self.next_slide()

        # ---- 2.8  drop the timeline low, then the paper and the data side by side ----
        self.shift_timeline(-2.15, extra=pic_only([]), run_time=1.1)
        paper = pic_galton_paper()
        paper.scale_to_fit_width(3.0).move_to([-3.4, 1.25, 0])
        paper_lbl = T("Galton, 1886", 19, GOLD).next_to(paper, DOWN, buff=0.14)
        self.play(FadeIn(paper), FadeIn(paper_lbl), run_time=1.2)
        self.next_slide()

        plot, data = self.make_galton_plot()
        s_p = 0.62
        block = plot.everything()
        block.scale(s_p).move_to(np.array([3.3, 1.25, 0]))
        self.play(FadeIn(block), run_time=1.4)
        self.next_slide()

        # ---- (*)  zoom into the scatter; the timeline is left behind ----------------
        timeline_fade = [SetAlpha(axis, 0.0), FadeOut(paper), FadeOut(paper_lbl)]
        for key, m in n.items():
            if m.appeared:
                timeline_fade += m.fade(Milestone.PARTS, 0.0)
        W_final = BASE_W * s_p
        self.play(cam.animate.move_to(block.get_center()).set(width=W_final), *timeline_fade,
                  run_time=2.4, rate_func=smooth)
        # swap the camera back to the default frame without any visible jump
        centre = block.get_center()
        for m in self.tl.values():
            for nm in Milestone.PARTS:
                mob = getattr(m, nm, None)
                if mob is not None:
                    hard_remove(self, mob)
        hard_remove(self, axis)
        cam.set(width=BASE_W).move_to(ORIGIN)
        block.scale(1.0 / s_p, about_point=centre).shift(-centre)
        self.shared["plot"], self.shared["galton"] = plot, data
        self.tl = {}
        self.next_slide()

    def make_galton_plot(self):
        pts = galton_data()
        plot = Plot((-6, 6), (-6, 6), 5.8, 5.8, [-6, -4, -2, 0, 2, 4, 6], [-6, -4, -2, 0, 2, 4, 6],
                    "parent height (inches from average)", "child height (inches from average)",
                    tick_font=17, label_font=21)
        plot.data = plot.dots([tuple(p) for p in pts], MINT, 0.055)
        return plot, pts

    # ==================================================================================
    # Beat 3 - linear regression intro
    # ==================================================================================
    def make_eq(self, mt="m", bt="b", size=46, sign="+"):
        s = f"ŷ = {mt}x {sign} {bt}"
        a, b = 4, 4 + len(mt)
        c, d = b + 4, b + 4 + len(bt)
        return Text(s, font_size=size, color=FG, t2c={f"[{a}:{b}]": BLUE, f"[{c}:{d}]": BLUE})

    def beat_3_linear_regression_intro(self):
        if "plot" in self.shared:
            plot, pts = self.shared["plot"], self.shared["galton"]
            block = plot.everything()
        else:                                    # standalone (debug) entry point
            plot, pts = self.make_galton_plot()
            block = plot.everything().move_to(ORIGIN)
            self.play(FadeIn(block), run_time=1.0)
            self.next_slide()
        xs, ys = pts[:, 0], pts[:, 1]
        m0, b0 = np.polyfit(xs, ys, 1)
        xbar, ybar = float(xs.mean()), float(ys.mean())

        # 3.1  draw the least-squares line through the data -------------------------------
        theta = ValueTracker(np.arctan(m0))
        boff = ValueTracker(0.0)

        def current_line():
            th, off = theta.get_value(), boff.get_value()
            # the line pivots about its y-intercept (0, b), so spinning it changes m and ONLY m
            return VGroup(plot.line_pd((0.0, b0 + off), (np.cos(th), np.sin(th)), BLUE, 5))

        first = current_line()
        self.play(FadeIn(first), run_time=1.4)
        hard_remove(self, first)
        fit = Dyn(current_line)
        self.add(fit)
        self.next_slide()

        # 3.2  make room for text: shift the plot left, show  ŷ = mx + b -----------------------
        anchor = np.array([1.5, 1.4, 0.0])
        eq = self.make_eq().move_to(anchor, aligned_edge=LEFT)
        self.play(block.animate.shift(LEFT * 2.9), FadeIn(eq), run_time=1.4)
        self.next_slide()

        # 3.3  swap m and b for the MSE-minimising numbers --------------------------------------
        def fmt_m(m):
            return ("∞" if m > 0 else "−∞") if abs(m) >= 50 else f"{m:.2f}".replace("-", "−")

        def fmt_b(b):
            return ("∞" if b > 0 else "−∞") if abs(b) >= 500 else f"{b:.1f}".replace("-", "−")

        def eq_now():
            th, off = theta.get_value(), boff.get_value()
            m = np.tan(th)
            b = b0 + off
            return VGroup(self.make_eq(fmt_m(m), fmt_b(b)).move_to(anchor, aligned_edge=LEFT))

        eq_num = eq_now()
        self.play(Transform(eq, eq_num[0]), run_time=1.0)
        hard_remove(self, eq)
        live_eq = Dyn(eq_now)
        self.add(live_eq)
        self.next_slide()

        # 3.4  spin the slope once round, pivoting on the y-intercept, and land back on the fit ----
        th0 = float(np.arctan(m0))
        # A line only needs to turn through PI (half a revolution) to visit every slope once.
        self.play(theta.animate.set_value(th0 + PI), run_time=2.6, rate_func=smooth)
        theta.set_value(th0)
        self.next_slide()

        # 3.5  slide the intercept up, then down past zero, then home (a third of the old range) ----
        self.play(boff.animate.set_value(0.8), run_time=0.5)
        self.play(boff.animate.set_value(-1.07), run_time=0.9)
        self.play(boff.animate.set_value(0.0), run_time=0.5)
        self.next_slide()

        # 3.6  back to symbols, highlight, call them "parameters" -----------------------------------
        ghost = static_copy(live_eq)
        live_eq.kill(self)
        self.add(ghost)
        eq = self.make_eq().move_to(anchor, aligned_edge=LEFT)
        self.play(Transform(ghost, VGroup(eq)), run_time=1.0)
        hard_remove(self, ghost)
        self.add(eq)
        boxes = VGroup(SurroundingRectangle(eq[2], color=GOLD, buff=0.1, stroke_width=3),
                       SurroundingRectangle(eq[5], color=GOLD, buff=0.1, stroke_width=3))
        label = T("parameters", 36, GOLD).next_to(eq, DOWN, buff=1.0).shift(RIGHT * 0.3)
        arrows = VGroup(Arrow(label.get_top() + LEFT * 0.4, boxes[0].get_bottom(), buff=0.08, color=GOLD, stroke_width=4),
                        Arrow(label.get_top() + RIGHT * 0.4, boxes[1].get_bottom(), buff=0.08, color=GOLD, stroke_width=4))
        self.play(FadeIn(boxes), FadeIn(label), FadeIn(arrows), run_time=1.2)
        self.next_slide()

        # 3.7  "How do we choose m and b?" -- two centred lines, clear of the plot ------------------
        # aligned_edge=DOWN sits every word on a common baseline.  Centre-aligning instead
        # (the default) floats "m" high, because it has neither ascender nor descender.
        self.play(FadeOut(VGroup(boxes, label, arrows)), run_time=0.8)
        q_top = T("How do we choose", 40, FG)
        q_b = VGroup(T("b", 40, BLUE), T("?", 40, FG)).arrange(RIGHT, buff=0.04, aligned_edge=DOWN)
        q_bot = VGroup(T("m", 40, BLUE), T("and", 40, FG), q_b).arrange(RIGHT, buff=0.22, aligned_edge=DOWN)
        q = VGroup(q_top, q_bot).arrange(DOWN, buff=0.28)
        fit_width(q, 4.8)
        q.next_to(eq, DOWN, buff=0.9).set_x(3.5)
        self.play(FadeIn(q, shift=UP * 0.12), run_time=1.0)
        self.next_slide()

        line_ghost = static_copy(fit)
        fit.kill(self)
        self.add(line_ghost)
        self.play(FadeOut(VGroup(block, eq, q)), FadeOut(line_ghost), run_time=1.0)
        hard_remove(self, line_ghost)
        self.shared.pop("plot", None)
        self.shared.pop("galton", None)

    # ==================================================================================
    # Beat 4 - simple linear regression (MSE vs MAE).  No header: the plot owns the slide.
    # ==================================================================================
    def beat_4_simple_linear_regression(self):
        assert np.allclose(np.polyfit(S_XS, S_YS, 1), [LINE_M, LINE_B]), "LS fit should be the true line"
        m_ls, b_ls = float(LINE_M), float(LINE_B)
        m_l1, b_l1 = l1_fit(S_XS, S_YS)          # y = 3x - 5
        assert abs(m_l1 - m_ls) > 0.5

        # ---- geometry: every right-hand x is derived, nothing is eyeballed -----------
        plot = Plot((0, 9), (-4, 20), 6.3, 6.2, [0, 2, 4, 6, 8], [0, 4, 8, 12, 16, 20],
                    "x", "y", tick_font=18, label_font=24)
        plot.group.shift(np.array([-2.60, 0.25, 0]) - plot.frame.get_center())
        EDGE = 7.0
        x_plot_r = plot.frame.get_right()[0]              # 0.55
        pt = lambda i, y=None: plot.c2p(S_XS[i], S_Y_LINE[i] if y is None else y)

        y0, bar_w = -2.85, 1.0                            # bar baseline = plot floor
        x_ls_bar, x_l1_bar = 1.45, 2.95
        cx_right = 0.5 * (x_plot_r + EDGE)                # 3.775 - centre of the right-hand gap
        cx_eq_1 = 0.5 * (x_ls_bar + bar_w / 2 + EDGE)     # formula: blue bar -> edge
        cx_eq_2 = 0.5 * (x_l1_bar + bar_w / 2 + EDGE)     # ... and again once orange lands
        y_title = 3.25

        # 4.1  four well-spaced points that lie exactly on a line ----------------------
        dots = VGroup(*[Dot(pt(i), radius=0.095, color=MINT) for i in range(8)])
        labels = VGroup(*[T(f"({S_XS[i]}, {S_Y_LINE[i]})", 24, FG).next_to(dots[i], UL, buff=0.1)
                          for i in S_FIRST])
        self.play(FadeIn(plot.group), run_time=1.0)
        self.play(FadeIn(VGroup(*[dots[i] for i in S_FIRST])), run_time=0.9)
        self.next_slide()
        self.play(FadeIn(labels), run_time=0.9)
        self.next_slide()

        # 4.2  the line, then (after a beat) its slope and intercept -------------------
        ls_line = plot.line_mb(m_ls, b_ls, BLUE, 5)
        self.play(FadeIn(ls_line), run_time=1.0)
        self.next_slide()
        # first the general form (only m and b in blue) ...
        eq = self.make_eq("m", "b", 48).move_to([cx_right, 1.9, 0])
        self.play(FadeIn(eq), run_time=1.0)
        self.next_slide()
        # ... then m and b morph into their true values ...
        sgn = "−" if LINE_B < 0 else "+"
        eq_vals = self.make_eq(str(LINE_M), str(abs(LINE_B)), 48, sign=sgn).move_to(eq.get_center())
        self.play(Transform(eq, eq_vals), run_time=1.2)
        self.next_slide()
        # ... and only then the plain-language reading
        slope_note = T(f"slope = {LINE_M},  intercept = {str(LINE_B).replace('-', '−')}", 25, MUTED
                       ).next_to(eq, DOWN, buff=0.3)
        self.play(FadeIn(slope_note), run_time=0.9)
        self.next_slide()

        # 4.3  fill in the points between, then scatter them around the line -----------
        self.play(FadeOut(VGroup(eq, slope_note, labels)), run_time=0.8)
        self.play(FadeIn(VGroup(*[dots[i] for i in S_REST])), run_time=0.9)
        self.next_slide()
        self.play(*[dots[i].animate.move_to(pt(i, S_YS[i])) for i in range(8)],
                  run_time=2.2, rate_func=smooth)
        self.next_slide()

        # 4.4  a clearly bad line, then the least-absolute-error line ------------------
        bad = plot.line_mb(-0.8, 15.0, RED, 5)
        self.play(FadeIn(bad), run_time=1.0)
        self.next_slide()
        self.play(FadeOut(bad), run_time=0.7)
        l1_line = plot.line_mb(m_l1, b_l1, ORANGE, 5)
        self.play(FadeIn(l1_line), run_time=1.1)
        self.next_slide()

        # 4.5  error bars to the MSE line; gray the other out --------------------------
        def errors(m, b, color):
            return VGroup(*[
                Line(plot.c2p(x, y), plot.c2p(x, m * x + b + (1e-3 if abs(y - (m * x + b)) < 1e-6 else 0)),
                     color=color, stroke_width=4.5)
                for x, y in zip(S_XS, S_YS)])

        err_ls = errors(m_ls, b_ls, BLUE)
        self.play(l1_line.animate.set_color(MUTED).set_stroke(opacity=0.45), FadeIn(err_ls), run_time=1.2)
        self.next_slide()

        # ---- two ways to assemble a stacked bar out of the error bars ----------------
        def stack(vals, x_center, scale, color_pair, fill=0.9):
            segs, y = VGroup(), y0
            for i, e in enumerate(vals):
                h = max(e * scale, 1e-3)
                seg = Rectangle(width=bar_w, height=h, stroke_color=WHITE, stroke_width=2)
                seg.set_fill(color_pair[i % 2], fill).move_to([x_center, y + h / 2, 0])
                segs.add(seg)
                y += h
            return segs

        def build_edge_fill(errs, segs, color, lag=0.07, rt=1.9):
            """Each error bar becomes the LEFT EDGE of its slab; the slab then fills right."""
            edges = VGroup()
            for s in segs:
                a, b = s.get_corner(DL), s.get_corner(UL)
                if np.linalg.norm(b - a) < 1e-3:
                    b = a + UP * 1e-3
                edges.add(Line(a, b, color=color, stroke_width=5.5))
            flyers = VGroup(*[errs[i].copy() for i in range(len(segs))])
            self.add(flyers)
            self.play(LaggedStart(*[Transform(flyers[i], edges[i]) for i in range(len(segs))],
                                  lag_ratio=lag), run_time=rt, rate_func=smooth)
            hard_remove(self, flyers)
            self.add(edges)

            def sliver(s):
                full = s.copy()
                s.stretch(0.004, 0).move_to(full.get_left(), aligned_edge=LEFT)
                return Transform(s, full)

            self.play(LaggedStart(*[sliver(s) for s in segs], lag_ratio=lag),
                      run_time=rt * 0.85, rate_func=smooth)
            hard_remove(self, edges)              # scaffolding goes, now that the slabs exist
            self.remove(*segs)
            self.add(segs)

        def build_perimeter(errs, segs, rt=2.2):
            """The other look: each error bar morphs into the outline of its slab."""
            self.play(*[TransformFromCopy(errs[i], segs[i]) for i in range(len(segs))],
                      run_time=rt, rate_func=smooth)
            self.remove(*segs)                    # TransformFromCopy leaves them loose
            self.add(segs)

        # 4.6  stack the absolute errors ------------------------------------------------
        scale_ae = 0.27
        shades = ["#4b92e8", "#3a78c4"]
        abs_ls = np.abs(S_YS - (m_ls * S_XS + b_ls))          # sums to 18
        abs_l1 = np.abs(S_YS - (m_l1 * S_XS + b_l1))          # sums to 16
        bar_ls = stack(abs_ls, x_ls_bar, scale_ae, shades)
        build_edge_fill(err_ls, bar_ls, BLUE)
        self.next_slide()

        # 4.7  title centred in the right-hand gap; formula centred beside the bar ------
        ae_title = T("Absolute Error", 38, FG).move_to([cx_right, y_title, 0])
        ae_under = Line(ae_title.get_corner(DL) + DOWN * 0.1, ae_title.get_corner(DR) + DOWN * 0.1,
                        color=FG, stroke_width=2.5)
        ae_eq = T("Σ | y − ŷ |", 46, FG)
        ae_hint = T("Sum the vertical gaps", 23, MUTED).next_to(ae_eq, DOWN, buff=0.32)
        ae_form = VGroup(ae_eq, ae_hint).move_to([cx_eq_1, 0.35, 0])
        self.play(FadeIn(ae_title), FadeIn(ae_under), FadeIn(ae_form), run_time=1.3)
        self.next_slide()

        # 4.8  wiggle the line; the bar follows -----------------------------------------
        mt, bt = ValueTracker(m_ls), ValueTracker(b_ls)
        hard_remove(self, ls_line, err_ls, bar_ls)
        ls_dyn = Dyn(lambda: VGroup(plot.line_mb(mt.get_value(), bt.get_value(), BLUE, 5)))
        err_dyn = Dyn(lambda: errors(mt.get_value(), bt.get_value(), BLUE))
        bar_dyn = Dyn(lambda: stack(np.abs(S_YS - (mt.get_value() * S_XS + bt.get_value())),
                                    x_ls_bar, scale_ae, shades))
        self.add(ls_dyn, err_dyn, bar_dyn)
        for m_, b_ in [(2.10, -1.2), (1.92, -0.8), (2.06, -0.9), (m_ls, b_ls)]:          # b stays within +-0.2
            self.play(mt.animate.set_value(m_), bt.animate.set_value(b_), run_time=0.6, rate_func=smooth)
        self.next_slide()

        # 4.9  the MAE-fit line: its own bar, numbers, and the formula slides right ------
        err_l1 = errors(m_l1, b_l1, ORANGE)
        bar_l1 = stack(abs_l1, x_l1_bar, scale_ae, ["#ffa24d", "#e88a30"])
        self.play(l1_line.animate.set_color(ORANGE).set_stroke(opacity=1.0),
                  FadeIn(err_l1), ae_form.animate.move_to([cx_eq_2, 0.35, 0]), run_time=1.2)
        build_edge_fill(err_l1, bar_l1, ORANGE)
        num_ls = T(f"{abs_ls.sum():.0f}", 34, BLUE, weight=BOLD).move_to([x_ls_bar, y0 - 0.42, 0])
        num_l1 = T(f"{abs_l1.sum():.0f}", 34, ORANGE, weight=BOLD).move_to([x_l1_bar, y0 - 0.42, 0])
        rect = SurroundingRectangle(num_l1, color=GOLD, buff=0.14, stroke_width=3)
        self.play(FadeIn(num_ls), FadeIn(num_l1), run_time=0.9)
        self.play(FadeIn(rect), run_time=0.7)
        self.next_slide()

        # 4.10  Squared Error: formula, then the name, then build the bar ----------------
        # The live blue stack is a Dyn: snapshot it, KILL it (updater off + container
        # emptied), and fade the lifeless copy.  FadeOut on the Dyn itself would be a
        # no-op -- that is exactly why the absolute-error stacks were surviving.
        bar_ghost = static_copy(bar_dyn)
        bar_dyn.kill(self)
        self.add(bar_ghost)
        sq_ls = (S_YS - (m_ls * S_XS + b_ls)) ** 2            # sums to 46
        sq_l1 = (S_YS - (m_l1 * S_XS + b_l1)) ** 2            # sums to 90
        scale_se = 0.055
        se_shades = ["#6f86ff", "#5a70e6"]
        self.play(FadeOut(bar_ghost),
                  FadeOut(err_l1), FadeOut(bar_l1), FadeOut(num_l1), FadeOut(rect), FadeOut(num_ls),
                  FadeOut(ae_title), FadeOut(ae_under), FadeOut(ae_form),
                  l1_line.animate.set_color(MUTED).set_stroke(opacity=0.45), run_time=1.2)
        hard_remove(self, bar_ghost, err_l1, bar_l1, num_l1, rect, num_ls,
                    ae_title, ae_under, ae_form)

        se_eq = T("Σ ( y − ŷ )²", 46, FG).move_to([cx_eq_1, 0.35, 0])
        self.play(FadeIn(se_eq), run_time=0.9)
        se_title = T("Squared Error", 38, FG).move_to([cx_right, y_title, 0])
        se_under = Line(se_title.get_corner(DL) + DOWN * 0.1, se_title.get_corner(DR) + DOWN * 0.1,
                        color=FG, stroke_width=2.5)
        self.play(FadeIn(se_title), FadeIn(se_under), run_time=0.9)
        self.next_slide()
        # the transition: every error bar becomes the side of a square (that is what "squared" means) ...
        bar_sq_ls = stack(sq_ls, x_ls_bar, scale_se, se_shades)
        err_now = errors(m_ls, b_ls, BLUE)
        squares = VGroup()
        for x_, y_ in zip(S_XS, S_YS):
            yh_ = m_ls * x_ + b_ls
            pa, pb = plot.c2p(x_, y_), plot.c2p(x_, yh_)
            side = max(abs(pa[1] - pb[1]), 1e-3)
            sqr = Square(side, stroke_color=BLUE, stroke_width=3).set_fill(BLUE, 0.28)
            squares.add(sqr.move_to([pa[0] + side / 2, 0.5 * (pa[1] + pb[1]), 0]))
        self.play(*[TransformFromCopy(err_now[i], squares[i]) for i in range(len(squares))],
                  run_time=1.3, rate_func=smooth)
        self.next_slide()
        # ... and the squares are what we stack into the bar
        self.play(*[TransformFromCopy(squares[i], bar_sq_ls[i]) for i in range(len(squares))],
                  FadeOut(squares), run_time=1.8, rate_func=smooth)
        self.remove(*bar_sq_ls)
        self.add(bar_sq_ls)
        hard_remove(self, squares)
        self.next_slide()

        # 4.11  wiggle again, then the orange squared-error bar: blue wins ---------------
        hard_remove(self, bar_sq_ls)
        sq_dyn = Dyn(lambda: stack((S_YS - (mt.get_value() * S_XS + bt.get_value())) ** 2,
                                   x_ls_bar, scale_se, se_shades))
        self.add(sq_dyn)
        for m_, b_ in [(2.12, -1.2), (1.9, -0.8), (2.07, -0.9), (m_ls, b_ls)]:
            self.play(mt.animate.set_value(m_), bt.animate.set_value(b_), run_time=0.6, rate_func=smooth)
        self.next_slide()

        err_l1b = errors(m_l1, b_l1, ORANGE)
        bar_sq_l1 = stack(sq_l1, x_l1_bar, scale_se, ["#ffa24d", "#e88a30"])
        self.play(l1_line.animate.set_color(ORANGE).set_stroke(opacity=1.0),
                  FadeIn(err_l1b), se_eq.animate.move_to([cx_eq_2, 0.35, 0]), run_time=1.2)
        build_perimeter(err_l1b, bar_sq_l1)
        nsq_ls = T(f"{sq_ls.sum():.0f}", 34, BLUE, weight=BOLD).move_to([x_ls_bar, y0 - 0.42, 0])
        nsq_l1 = T(f"{sq_l1.sum():.0f}", 34, ORANGE, weight=BOLD).move_to([x_l1_bar, y0 - 0.42, 0])
        rect2 = SurroundingRectangle(nsq_ls, color=GOLD, buff=0.14, stroke_width=3)
        self.play(FadeIn(nsq_ls), FadeIn(nsq_l1), run_time=0.9)
        self.play(FadeIn(rect2), run_time=0.7)
        self.next_slide()

        # 4.12  only now, with blue shown to be the winner, say why ----------------------
        se_hint = T("big gaps count more", 23, MUTED).next_to(se_eq, DOWN, buff=0.32)
        self.play(FadeIn(se_hint), run_time=0.8)
        self.next_slide()

        # clean up ---------------------------------------------------------------------
        ls_ghost, err_ghost, sq_ghost = (static_copy(ls_dyn), static_copy(err_dyn), static_copy(sq_dyn))
        for d in (ls_dyn, err_dyn, sq_dyn):
            d.kill(self)
        self.add(ls_ghost, err_ghost, sq_ghost)
        tail = VGroup(plot.group, dots, ls_ghost, err_ghost, sq_ghost, err_l1b, bar_sq_l1,
                      l1_line, se_title, se_under, se_eq, se_hint, nsq_ls, nsq_l1, rect2)
        self.play(FadeOut(tail), run_time=1.0)
        hard_remove(self, tail, ls_ghost, err_ghost, sq_ghost)

    # ==================================================================================
    # Beat 5 - loss functions: the definition, then MSE as a bar, a curve and a surface
    # ==================================================================================
    def beat_5_loss_surfaces(self):
        # ---- 5.1  a traditional slide: title, definition, three bullets ---------------
        header = T("Loss functions", 52, FG, weight=BOLD).to_edge(UP, buff=0.55)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.22)
        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule), run_time=1.0)
        self.next_slide()

        intro = Text("A Loss Function is a mathematically quantifiable\n"
                     "measure of how poorly our model performs.\n"
                     "We will be minimizing this.",
                     font_size=32, color=FG, t2w={"Loss Function": BOLD},
                     t2c={"Loss Function": GOLD}, line_spacing=0.9)

        def bullet(s):
            dot = Dot(radius=0.075, color=GOLD)
            txt = Text(s, font_size=28, color=FG, line_spacing=0.9)
            row = VGroup(dot, txt).arrange(RIGHT, buff=0.32, aligned_edge=UP)
            dot.shift(DOWN * 0.16)
            return row

        bullets = VGroup(
            bullet("Loss functions are generally differentiable and\nsmooth everywhere."),
            bullet("They act as an approximation of the “True” metric\nwe want to minimize."),
            bullet("Our choice of loss function will dramatically impact\n"
                   "the final setting of our parameters."),
        ).arrange(DOWN, aligned_edge=LEFT, buff=0.4)
        body = VGroup(intro, bullets).arrange(DOWN, aligned_edge=LEFT, buff=0.55)
        bullets.shift(RIGHT * 0.45)
        fit_width(body, 12.0)
        if body.height > 5.5:
            body.scale_to_fit_height(5.5)
        body.next_to(rule, DOWN, buff=0.55).to_edge(LEFT, buff=0.95)

        self.play(FadeIn(intro, shift=UP * 0.1), run_time=1.0)
        self.next_slide()
        for row in bullets:
            self.play(FadeIn(row, shift=RIGHT * 0.2), run_time=0.9)
            self.next_slide()

        # ---- 5.2  new slide: the toy data, the MSE line -------------------------------
        slide_one = VGroup(header, rule, intro, bullets)
        self.play(FadeOut(slide_one), run_time=0.9)
        hard_remove(self, slide_one)

        plot = Plot((0, 9), (-4, 20), 6.3, 6.2, [0, 2, 4, 6, 8], [0, 4, 8, 12, 16, 20],
                    "x", "y", tick_font=18, label_font=24)
        plot.group.shift(np.array([-2.60, 0.25, 0]) - plot.frame.get_center())
        pt = plot.c2p
        cx_right = 0.5 * (plot.frame.get_right()[0] + 7.0)      # centre of the right-hand column
        y0, bar_w = -2.85, 1.0                                    # bar baseline = plot floor
        HZ, STAGE_H = 2.1, 2.7                                    # 3-D box half-height / on-screen half-height
        K0 = STAGE_H / HZ
        MSE_SCALE = 2 * STAGE_H / ZMAX_MSE                        # the bar and the loss plot share this scale

        dots8 = VGroup(*[Dot(pt(x, y), radius=0.095, color=MINT) for x, y in zip(S_XS, S_YS)])
        line = plot.line_mb(M_OPT, B_OPT, BLUE, 5)
        errs8 = VGroup(*[Line(pt(x, y), pt(x, M_OPT * x + B_OPT), color=BLUE, stroke_width=4.5)
                         for x, y in zip(S_XS, S_YS)])
        dots_new = VGroup(*[Dot(pt(x, y), radius=0.095, color=PURPLE)
                            for x, y in zip(S5_X_NEW, S5_Y_NEW)])
        errs_new = VGroup(*[Line(pt(x, y), pt(x, M_OPT * x + B_OPT), color=PURPLE, stroke_width=4.5)
                            for x, y in zip(S5_X_NEW, S5_Y_NEW)])
        self.play(FadeIn(plot.group), run_time=1.0)
        self.play(FadeIn(dots8), FadeIn(line), run_time=1.0)
        self.next_slide()

        # ---- 5.3  header, formula, then the bar --------------------------------------
        se_title = T("Squared Error", 38, FG).move_to([cx_right, 3.25, 0])
        se_under = Line(se_title.get_corner(DL) + DOWN * 0.1, se_title.get_corner(DR) + DOWN * 0.1,
                        color=FG, stroke_width=2.5)
        se_eq = T("Σ ( y − ŷ )²", 46, FG).move_to([cx_right, 2.05, 0])
        self.play(FadeIn(se_title), FadeIn(se_under), run_time=0.9)
        self.play(FadeIn(se_eq), run_time=0.9)
        self.next_slide()

        # The bar is ONE live object: it stacks one slab per data point from these trackers.
        kt = ValueTracker(8.0)          # how many points the bar counts (fractional = arriving)
        sweep = ValueTracker(0.5)       # 0..1 across the slope window; 0.5 = the optimal slope
        bx = ValueTracker(cx_right)     # bar centre x
        cnew = ValueTracker(0.0)        # 0 = new slabs purple, 1 = blue
        hs = ValueTracker(1.0)          # grow-from-the-floor factor
        mode = {"mean": False, "scale": 0.05}
        blue_sh, pur_sh = ["#6f86ff", "#5a70e6"], ["#c9b6ff", "#a98cf5"]

        def cur_m():
            return M_OPT + DM * (2.0 * sweep.get_value() - 1.0)

        def bar_geo():
            w = np.clip(kt.get_value() - np.arange(13), 0.0, 1.0)
            sq = (Y13 - (cur_m() * X13 + B_OPT)) ** 2
            denom = max(float(w.sum()), 1.0) if mode["mean"] else 1.0
            hts = sq * w / denom * mode["scale"] * hs.get_value()
            segs, y = VGroup(), y0
            for i in range(13):
                h = float(hts[i])
                if i < 8:
                    col = blue_sh[i % 2]
                else:
                    col = interpolate_color(ManimColor(pur_sh[i % 2]), ManimColor(blue_sh[i % 2]),
                                            cnew.get_value())
                seg = Rectangle(width=bar_w, height=max(h, 1e-3), stroke_color=WHITE, stroke_width=2)
                if h < 2e-3:
                    seg.set_fill(col, 0).set_stroke(opacity=0)
                else:
                    seg.set_fill(col, 0.9)
                seg.move_to([bx.get_value(), y + max(h, 1e-3) / 2, 0])
                segs.add(seg)
                y += h
            return segs

        self.play(FadeIn(errs8), run_time=0.9)
        static = bar_geo()
        self.play(*[TransformFromCopy(errs8[i], static[i]) for i in range(8)],
                  run_time=2.0, rate_func=smooth)
        hard_remove(self, static)                 # swap in the live bar: identical geometry
        bar = Dyn(bar_geo)
        self.add(bar)
        self.next_slide()

        # ---- 5.4  new points arrive one at a time; the bar grows with each -----------
        for j in range(5):
            self.play(FadeIn(dots_new[j], scale=1.6), run_time=0.45)
            self.play(FadeIn(errs_new[j]), kt.animate.set_value(9.0 + j), run_time=0.6)
        self.next_slide()

        # ---- 5.5  drop the bar and the new points; the sum becomes a MEAN ------------
        bar_ghost = static_copy(bar)
        bar.kill(self)
        self.add(bar_ghost)
        self.play(FadeOut(bar_ghost), FadeOut(dots_new), FadeOut(errs_new), run_time=0.9)
        hard_remove(self, bar_ghost, dots_new, errs_new)

        frac = make_frac(T("1", 40, FG), T("n", 40, FG))
        mse_eq = VGroup(frac, T("Σ ( y − ŷ )²", 46, FG)).arrange(RIGHT, buff=0.22)
        mse_eq.move_to([cx_right, 2.05, 0])
        mse_title = T("Mean Squared Error", 38, FG).move_to([cx_right, 3.25, 0])
        mse_under = Line(mse_title.get_corner(DL) + DOWN * 0.1, mse_title.get_corner(DR) + DOWN * 0.1,
                         color=FG, stroke_width=2.5)
        self.play(se_eq.animate.move_to(mse_eq[1].get_center()), FadeIn(frac),
                  Transform(se_title, mse_title), Transform(se_under, mse_under),
                  run_time=1.3)
        self.next_slide()

        # ---- 5.6  redraw the (now mean) bar, bring the points back -------------------
        mode.update(mean=True, scale=MSE_SCALE)
        kt.set_value(8.0)
        hs.set_value(0.0)
        bar = Dyn(bar_geo)
        self.add(bar)
        self.play(hs.animate.set_value(1.0), run_time=1.0)
        for j in range(5):
            self.play(FadeIn(dots_new[j], scale=1.6), FadeIn(errs_new[j]),
                      kt.animate.set_value(9.0 + j), run_time=0.7)
        self.next_slide()
        self.play(*[d.animate.set_color(MINT) for d in dots_new],
                  *[e.animate.set_color(BLUE) for e in errs_new],
                  cnew.animate.set_value(1.0), run_time=1.1)
        self.next_slide()

        # ---- 5.7  the bar moves left; a plot of MSE against the slope m appears ------
        # The plot is a 3-D box seen head-on (az = el = 0), so it IS an ordinary 2-D plot
        # until we rotate it.  Its floor sits on the bar's baseline and it uses the bar's
        # scale: the height of the bar and the height of the curve are the same thing.
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=1.9, cy=y0 + STAGE_H, k=K0)
        box = Box3D(st, "MSE")
        reach = ValueTracker(0.0)

        def x_n():
            return 2.0 * sweep.get_value() - 1.0

        def curve_pts():
            r = reach.get_value()
            xs = np.linspace(-1.0, -1.0 + 2.0 * r, max(int(70 * r), 2) + 1)
            ys = np.zeros_like(xs)
            return np.column_stack([xs, ys, zf_mse(xs, ys)])

        def marker_pt():
            return st.pt([x_n(), 0.0, float(zf_mse(x_n(), 0.0))])

        curve = ProjPath(st, curve_pts, BLUE, 5.5)
        marker = Tag3D(st, Dot(radius=0.11, color=GOLD),
                       lambda: np.array([x_n(), 0.0, float(zf_mse(x_n(), 0.0))]))
        box.add(curve, marker)
        link = LiveLine(lambda: [np.array([bx.get_value() + bar_w / 2, marker_pt()[1], 0.0]),
                                 marker_pt()])
        set_vis(box, 0)
        set_vis(link, 0)
        self.add(box, link)

        def fade_parts(parts, v):
            # suspend_mobject_updating=False: a Rig3D (or anything holding a live surface) must
            # keep re-projecting while it fades, or its growth / rotation freezes meanwhile.
            return [SetAlpha(p, v, introducer=True, suspend_mobject_updating=False) for p in parts]

        # The data plot does not vanish: it shrinks into the upper-left quadrant, and its line
        # then FOLLOWS the slope m that the loss plot is sweeping (m is its x axis).
        S_MINI, C_MINI = 0.54, np.array([-4.6, 1.86, 0.0])   # centred above the bar (x = -4.6)
        P0 = plot.frame.get_center()
        shr = ValueTracker(0.0)             # 0 = full-size plot, 1 = shrunk into the corner
        # The live line / errors must be built from the FULL-SIZE plot geometry (captured now,
        # before the plot starts shrinking) and then scaled by `shr`; plot.c2p follows the
        # shrinking frame, which would shrink them twice.
        FDL, FDR, FUL = (plot.frame.get_corner(c).copy() for c in (DL, DR, UL))

        def pt0(x, y):
            u = (x - plot.xr[0]) / (plot.xr[1] - plot.xr[0])
            v = (y - plot.yr[0]) / (plot.yr[1] - plot.yr[0])
            return FDL + u * (FDR - FDL) + v * (FUL - FDL)

        def mini_xf(mob):
            a = shr.get_value()
            mob.scale(1.0 + (S_MINI - 1.0) * a, about_point=P0).shift((C_MINI - P0) * a)
            return mob

        def mini_line():
            r = box_clip(plot.xr, plot.yr, (plot.xr[0], cur_m() * plot.xr[0] + B_OPT), (1.0, cur_m()))
            L = Line(pt0(*r[0]), pt0(*r[1]), color=BLUE, stroke_width=5)
            mini_xf(L)
            L.set_stroke(width=5.0 * (1.0 - 0.3 * shr.get_value()))
            return VGroup(L)

        def mini_errs():
            g = VGroup(*[Line(pt0(x, y), pt0(x, cur_m() * x + B_OPT), color=BLUE, stroke_width=4.5)
                         for x, y in zip(X13, Y13)])
            mini_xf(g)
            g.set_stroke(width=4.5 * (1.0 - 0.3 * shr.get_value()))
            return g

        errs_dyn, line_dyn = Dyn(mini_errs), Dyn(mini_line)
        hard_remove(self, line, errs8, errs_new)
        self.add(errs_dyn, line_dyn)
        self.remove(dots8, dots_new)
        self.add(dots8, dots_new)           # keep the points on top of the error bars

        old = [se_title, se_under, se_eq, frac]
        shrink = dict(about_point=P0)
        self.play(*[FadeOut(m) for m in old], bx.animate.set_value(-4.6),
                  plot.group.animate.scale(S_MINI, **shrink).shift(C_MINI - P0),
                  dots8.animate.scale(S_MINI, **shrink).shift(C_MINI - P0),
                  dots_new.animate.scale(S_MINI, **shrink).shift(C_MINI - P0),
                  shr.animate.set_value(1.0),
                  sweep.animate.set_value(0.0),             # the slope starts at the left of its range
                  *fade_parts(box.now + [curve, marker], 1.0), *fade_parts([link], 1.0),
                  run_time=1.6)
        hard_remove(self, *old)
        self.next_slide()

        # ---- 5.8  sweep the slope across a symmetric window, drawing the curve -------
        self.play(sweep.animate.set_value(1.0), reach.animate.set_value(1.0), run_time=4.0)
        self.play(sweep.animate.set_value(0.5), run_time=1.0)
        self.next_slide()

        # ---- 5.9  zoom into the plot; everything else goes; y axis gets its label ---
        bar_ghost = static_copy(bar)
        bar.kill(self)
        line_ghost, errs_ghost = static_copy(line_dyn), static_copy(errs_dyn)
        line_dyn.kill(self)
        errs_dyn.kill(self)
        self.add(bar_ghost, line_ghost, errs_ghost)
        self.play(FadeOut(bar_ghost), FadeOut(line_ghost), FadeOut(errs_ghost),
                  FadeOut(plot.group), FadeOut(dots8), FadeOut(dots_new),
                  *fade_parts([link, marker], 0.0),
                  st.cx.animate.set_value(0.0), st.cy.animate.set_value(-0.15),
                  st.k.animate.set_value(1.55), *fade_parts([box.lab_z], 1.0),
                  run_time=1.6)
        hard_remove(self, bar_ghost, line_ghost, errs_ghost, plot.group, dots8, dots_new, link)
        # (marker stays inside the rig, just invisible)
        self.next_slide()

        # ---- 5.10  rotate: a second dimension (the intercept b) appears --------------
        self.play(az.animate.set_value(-0.62), el.animate.set_value(0.40),
                  st.k.animate.set_value(0.95), st.cy.animate.set_value(-0.45),
                  *fade_parts(box.later, 1.0), run_time=2.8)
        self.next_slide()

        # ---- 5.11  grow the curve along b into a surface -----------------------------
        grow = ValueTracker(0.001)
        surf = Surface3D(st, zf_mse, grow, n=18, lo="#1b3563", hi="#86c5ff")
        box.insert_surface(surf, over_labels=True)
        self.play(grow.animate.set_value(1.0), run_time=3.0)
        self.next_slide()

        def title_for(s):
            t = T(s, 44, FG, weight=BOLD)
            u = Line(t.get_corner(DL) + DOWN * 0.1, t.get_corner(DR) + DOWN * 0.1,
                     color=FG, stroke_width=2.5)
            return VGroup(t, u)

        t1 = title_for("MSE loss surface").move_to([0, 3.5, 0])
        self.play(FadeIn(t1, shift=DOWN * 0.1), run_time=0.9)
        self.next_slide()

        # ---- 5.12  MSE slides to the left half; a matching MAE surface joins it -----
        self.play(st.cx.animate.set_value(-3.5), st.cy.animate.set_value(0.0),
                  st.k.animate.set_value(0.62),
                  t1.animate.scale(0.7).move_to([-3.5, 3.0, 0]), run_time=1.5)
        st2 = Stage3D(az, el, cx=3.5, cy=0.0, k=0.62)         # shares az / el: rotates in sync
        box2 = Box3D(st2, "MAE")
        grow2 = ValueTracker(0.001)
        surf2 = Surface3D(st2, zf_mae, grow2, n=18, lo="#5b3210", hi="#ffc58a", edge="#ffe6cc")
        box2.insert_surface(surf2, over_labels=True)
        set_vis(box2, 0)
        self.add(box2)
        t2 = title_for("MAE loss surface").scale(0.7).move_to([3.5, 3.0, 0])
        # (updating must NOT be suspended while the rig fades in, or the surface never grows)
        self.play(*fade_parts([box2], 1.0), grow2.animate.set_value(1.0),
                  FadeIn(t2, shift=DOWN * 0.1), run_time=2.4)
        self.next_slide()

        # one full, seamless turn, looping until the presenter moves on
        az0 = az.get_value()
        self.next_slide(loop=True)
        self.play(az.animate.set_value(az0 + TAU), run_time=15.0, rate_func=linear)
        az.set_value(az0)
        self.next_slide()

        # ---- 5.13  stop, rise, and say what they have in common ----------------------
        # first pull the camera back so the whole shape of both surfaces is visible ...
        self.play(st.k.animate.set_value(0.5), st2.k.animate.set_value(0.5),
                  st.cy.animate.set_value(0.35), st2.cy.animate.set_value(0.35),
                  t1.animate.move_to([-3.5, 2.55, 0]), t2.animate.move_to([3.5, 2.55, 0]),
                  run_time=1.5)
        self.next_slide()

        # ... and only then the caption
        convex = T("Convex surfaces", 52, FG, weight=BOLD).move_to([0, -3.1, 0])
        self.play(FadeIn(convex, shift=UP * 0.1), run_time=0.9)
        self.next_slide()

        # ---- 5.14  an arrow to each minimum -----------------------------------------
        p1 = st.pt([0.0, 0.0, float(zf_mse(0.0, 0.0))])
        p2 = st2.pt([0.0, 0.0, float(zf_mae(0.0, 0.0))])
        mins = VGroup(Dot(p1, radius=0.1, color=GOLD), Dot(p2, radius=0.1, color=GOLD))
        arrows = VGroup(Arrow(convex.get_top() + LEFT * 0.9, p1 + DOWN * 0.1, buff=0.12,
                              color=GOLD, stroke_width=5),
                        Arrow(convex.get_top() + RIGHT * 0.9, p2 + DOWN * 0.1, buff=0.12,
                              color=GOLD, stroke_width=5))
        self.play(FadeIn(arrows), FadeIn(mins), run_time=1.1)
        self.next_slide()

        # ---- 5.15  text gone; back to the MSE surface alone --------------------------
        self.play(FadeOut(convex), FadeOut(arrows), FadeOut(mins), FadeOut(t2),
                  *fade_parts([box2], 0.0),
                  st.cx.animate.set_value(0.0), st.cy.animate.set_value(-0.45),
                  st.k.animate.set_value(0.95),
                  t1.animate.scale(1 / 0.7).move_to([0, 3.5, 0]), run_time=1.8)
        hard_remove(self, convex, arrows, mins, t2, box2)
        self.next_slide()

        # leave the screen empty for the next beat
        self.play(*fade_parts([box], 0.0), FadeOut(t1), run_time=1.0)
        hard_remove(self, box, t1)

    # ==================================================================================
    # Beat 6 - closed-form optimisation of w and b
    # ==================================================================================
    def beat_6_closed_form(self):
        W_COL = "#7fe0ff"                 # w: a lighter, cyan-leaning blue, distinct from b's blue
        W_ = f'<span foreground="{W_COL}">w</span>'
        B_ = '<span foreground="#5aa9ff">b</span>'

        def ol(s):
            return f'<span overline="single">{s}</span>'

        XI, YI = "x<sub>i</sub>", "y<sub>i</sub>"
        XB, YB = ol("x"), ol("y")

        def fr(num, den, size=26):
            return make_frac(T(num, size, FG), T(den, size, FG))

        def row(*parts, buff=0.14, width=6.5):
            g = VGroup(*parts).arrange(RIGHT, buff=buff)
            return fit_width(g, width)

        # ---- 6.1  title ----------------------------------------------------------------
        header = T("Optimizing our parameters", 50, FG, weight=BOLD).to_edge(UP, buff=0.5)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.2)
        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule), run_time=1.0)
        self.next_slide()

        # ---- 6.2  the model -------------------------------------------------------------
        eq = self.make_eq("m", "b", 50).move_to([0, 2.0, 0])
        self.play(FadeIn(eq, shift=UP * 0.1), run_time=1.0)
        self.next_slide()

        # ---- 6.3  m becomes w, highlighted ----------------------------------------------
        eq_w = self.make_eq("w", "b", 50).move_to(eq.get_center())
        self.play(Transform(eq, eq_w), run_time=1.0)
        box = SurroundingRectangle(eq[2], color=W_COL, buff=0.1, stroke_width=3)
        # the highlight box draws itself and immediately un-draws again
        self.play(eq[2].animate.set_color(W_COL), Create(box), run_time=0.5)
        self.play(Uncreate(box), run_time=0.4)
        hard_remove(self, box)
        self.next_slide()

        # ---- 6.4  the loss, beside it (the highlight box has done its job and goes) ------
        # model over the left column, loss over the right one, so the columns below line up under them
        CL, CR = -3.4, 3.4
        loss = VGroup(T("Loss(y, ŷ) =", 40, FG), fr("1", "n", 30),
                      T("Σ ( ŷ − y )²", 40, FG)).arrange(RIGHT, buff=0.2)
        fit_width(loss, 5.8).move_to([CR, 2.0, 0])
        self.play(eq.animate.move_to([CL, 2.0, 0]), FadeIn(loss, shift=LEFT * 0.2), run_time=1.2)
        self.next_slide()

        # ---- 6.5  set the partial derivatives to zero -----------------------------------
        def partial(var_markup):
            return VGroup(make_frac(T("∂Loss", 32, FG), MK(f"∂{var_markup}", 32, FG)),
                          T("= 0", 36, FG)).arrange(RIGHT, buff=0.25)

        y_p = 0.6
        p_b = partial(B_).move_to([CL, y_p, 0])
        p_w = partial(W_).move_to([CR, y_p, 0])
        self.play(FadeIn(p_b, shift=UP * 0.1), FadeIn(p_w, shift=UP * 0.1), run_time=1.1)
        self.next_slide()

        # ---- 6.6  the derivation, in big chunks: all of b's working, then all of w's -----------
        def chunk(*placed):
            for mob, cx, y in placed:
                mob.move_to([cx, y, 0])
            self.play(*[FadeIn(m, shift=DOWN * 0.12) for m, _, _ in placed], run_time=1.1)
            self.next_slide()

        # b: differentiate; dividing by n turns the sums into averages, so b = ybar - w xbar
        l1 = row(fr("2", "n"), MK(f"Σ ({W_}{XI} + {B_} − {YI}) = 0", 30))
        l3 = MK(f"{B_} = {YB} − {W_} {XB}", 34)
        # w: differentiate, put in b, centre the data
        r1 = row(fr("2", "n"), MK(f"Σ {XI}({W_}{XI} + {B_} − {YI}) = 0", 30))
        r3 = fit_width(MK(f"{W_} Σ {XI}({XI} − {XB}) = Σ {XI}({YI} − {YB})", 30), 6.5)
        r4 = VGroup(MK(f"{W_}* =", 36),
                    make_frac(MK(f"Σ ({XI} − {XB})({YI} − {YB})", 30),
                              MK(f"Σ ({XI} − {XB})²", 30))).arrange(RIGHT, buff=0.25)
        l4 = MK(f"{B_}* = {YB} − {W_}* {XB}", 36)

        chunk((l1, CL, -0.35), (l3, CL, -1.3))                 # everything up to the formula for b
        chunk((r1, CR, -0.35), (r3, CR, -1.3))                 # everything but the formula for w*

        # ---- 6.7  the optimal parameters, boxed (w* first, then b*), set apart from the working -------
        FY = -3.0
        r4.move_to([CR, FY, 0])
        l4.move_to([CL, FY, 0])
        box_w = SurroundingRectangle(r4, color=GOLD, buff=0.2, stroke_width=3)
        box_b = SurroundingRectangle(l4, color=GOLD, buff=0.2, stroke_width=3)
        self.play(FadeIn(r4, shift=DOWN * 0.12), FadeIn(box_w), run_time=1.0)
        self.next_slide()
        self.play(FadeIn(l4, shift=DOWN * 0.12), FadeIn(box_b), run_time=1.0)
        self.next_slide()

        everything = VGroup(header, rule, eq, loss, p_b, p_w, l1, l3, r1, r3, r4, l4, box_w, box_b)
        self.play(FadeOut(everything), run_time=1.0)
        hard_remove(self, everything)

    # ==================================================================================
    # Beat 7 - two inputs: a plane of best fit, then the vector form of the model
    # ==================================================================================
    def beat_7_multi_fit(self):
        # layout of the right-hand side: the model sits at EQY0 from the moment it appears and
        # never moves up again here (Beat 8 lifts it only to make room for the loss bars)
        EQL, X_R, TOPY, EQY0, VY, Y2 = 0.3, 2.7, 1.7, 1.7, -0.95, 0.55
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=0.0, cy=-0.1, k=1.42)
        w1t, w2t, bt = (ValueTracker(float(v)) for v in W_LS)
        spread = ValueTracker(0.0)               # 0: every point lies in the original 2-D plot

        def pos():
            s = spread.get_value()
            return np.column_stack([G_X1 / GXN, s * G_X2 / GXN, (G_Y0 + s * (G_Y3 - G_Y0)) / GZN])

        box = Box3D(st, along=True,
                    xlab=("parent height", 0.42, 25),
                    ylab=("father’s height", 0.42, 25),
                    zlab=("child height", 0.42, 25))
        lab_mother = AxisLabel3D(st, T("mother’s height", 25, FG), (-1, -1, -1), (1, -1, -1), 0.42)
        pts = Scatter3D(st, pos, MINT, 0.055)
        box.add(lab_mother, pts)
        set_vis(box, 0)
        self.add(box)

        # ---- 7.1  the original Galton data, taking up (nearly) the whole slide ----------
        self.play(*fade3d(box.now + [box.lab_z, pts], 1.0), run_time=1.4)
        self.next_slide()

        # ---- 7.2  a new axis along the floor; the old one is renamed ---------------------
        self.play(az.animate.set_value(-0.62), el.animate.set_value(0.40),
                  st.k.animate.set_value(1.0), st.cy.animate.set_value(-0.4),
                  *fade3d([p for p in box.later if p is not box.lab_b], 1.0),
                  run_time=2.8)
        self.next_slide()

        # ---- 7.3  rename the axes just before the points move; then spread them out -------
        self.play(*fade3d([box.lab_m], 0.0), *fade3d([lab_mother, box.lab_b], 1.0), run_time=1.0)
        self.next_slide()                                        # pause: explain how the points will move
        self.play(spread.animate.set_value(1.0), run_time=3.6)
        self.next_slide()

        # ---- 7.4  the plane of best fit (it minimises the squared error) ----------------
        plane = Surface3D(st, plane_fn(w1t, w2t, bt), ValueTracker(1.0), n=8,
                          lo="#1b3563", hi="#9ad1ff", alpha=0.5, edge_alpha=0.45)
        box.insert_surface(plane)
        set_vis(plane, 0)
        self.play(*fade3d([plane], 1.0), run_time=1.6)
        self.next_slide()

        # ---- 7.5  shift and shrink; the plane's equation appears on the right -----------
        eq = place_left(model_eq(), EQL, EQY0)
        self.play(st.cx.animate.set_value(-3.0), st.cy.animate.set_value(0.15),
                  st.k.animate.set_value(0.74), FadeIn(eq, shift=LEFT * 0.2), run_time=1.8)
        self.next_slide()

        # ---- 7.6  the true numbers; jiggle each one; back to the symbols ---------------
        def eq_now():
            vals = (w1t.get_value(), w2t.get_value(), bt.get_value())
            return VGroup(place_left(model_eq(vals), EQL, EQY0))

        eq_num = place_left(model_eq(tuple(W_LS)), EQL, EQY0)
        self.play(Transform(eq, eq_num), run_time=1.3)
        hard_remove(self, eq)
        live = Dyn(eq_now)
        self.add(live)
        self.next_slide()

        def gyrate(trs, amps, cycles, rt):
            """The plane gyrates: each number swings both ways at its own rate (w1 once, w2 twice,
            b three times round), so the slope tilts in both directions while the plane bobs up and
            down, and everything is back at its starting values at the end."""
            base = [t.get_value() for t in trs]

            def at(a):
                return [UpdateFromAlphaFunc(t, lambda m, al, b0=b0, A=A, c=c: m.set_value(
                    b0 + A * np.sin(TAU * c * al)), rate_func=smooth)
                        for t, b0, A, c in zip(trs, base, amps, cycles)]
            self.play(*at(0), run_time=rt)

        gyrate([w1t, w2t, bt], [0.1, 0.1, 0.275], [1, 2, 3], 2.8)        # half the speed, same duration
        self.next_slide()

        ghost = static_copy(live)
        live.kill(self)
        self.add(ghost)
        eq = place_left(model_eq(), EQL, EQY0)
        self.play(Transform(ghost, VGroup(eq)), run_time=1.2)
        hard_remove(self, ghost)
        self.add(eq)
        self.next_slide()

        # ---- 7.7  the equation moves up; two vectors appear beneath it -------------------
        def ent(letter, i, color):
            return sym(letter, i, color, 34)

        def vec_w(col):
            return make_vec([ent("w", 1, WCOL), ent("w", 2, WCOL)], col=col)

        def vec_x(col):
            return make_vec([ent("x", 1, MINT), ent("x", 2, MINT)], col=col)

        def pair(a, b):
            VGroup(a, b).arrange(RIGHT, buff=0.32).move_to([X_R, VY, 0])

        x_left = eq[2].get_left()[0]
        vw, vx = vec_w(True), vec_x(True)
        pair(vw, vx)
        self.play(FadeIn(vw, shift=UP * 0.15), FadeIn(vx, shift=UP * 0.15), run_time=1.1)
        self.next_slide()

        # ---- 7.8  "=": the same thing written as a product of vectors -----------------------
        l2_eq = eq[1].copy().shift(DOWN * (TOPY - Y2))
        vw_r, vx_c = vec_w(False), vec_x(True)
        pair(vw_r, vx_c)
        self.play(FadeIn(l2_eq), run_time=0.8)
        self.play(Transform(vw, vw_r, path_arc=-PI / 2), vx.animate.move_to(vx_c.get_center()),
                  run_time=1.4)
        self.next_slide()

        # the matched terms multiply out and write the original equation ...
        rhs = VGroup(*[p.copy().shift(DOWN * (TOPY - Y2)) for p in eq.submobjects[2:]])
        self.play(LaggedStart(
            AnimationGroup(TransformFromCopy(vw[0][0], rhs[0]), TransformFromCopy(vx[0][0], rhs[1])),
            FadeIn(rhs[2]),
            AnimationGroup(TransformFromCopy(vw[0][1], rhs[3]), TransformFromCopy(vx[0][1], rhs[4])),
            FadeIn(rhs[5]), FadeIn(rhs[6]), lag_ratio=0.45), run_time=2.8)
        self.remove(*rhs.submobjects)
        self.add(rhs)
        self.next_slide()

        # ... which then collapses into  wᵀx + b
        def expr(first, second):
            """(letter, colour, transposed) pairs -> the group  first second + b"""
            def term(letter, colour, tr):
                s = f"{letter}<sup>T</sup>" if tr else letter
                return MK(f'<span foreground="{colour}">{s}</span>', 38, colour)
            g = VGroup(term(*first), term(*second), MK("+", 38, FG), sym("b", None, BLUE, 38))
            return g.arrange(RIGHT, buff=0.14)

        wtx = place_left(expr(("w", WCOL, True), ("x", MINT, False)), x_left, Y2)
        self.play(Transform(rhs, wtx), run_time=1.3)
        self.next_slide()

        # ---- 7.9  swap the vectors: now it is xᵀw + b ---------------------------------------
        vx_r, vw_c = vec_x(False), vec_w(True)
        pair(vx_r, vw_c)
        xtw = place_left(expr(("x", MINT, True), ("w", WCOL, False)), x_left, Y2)
        self.play(Transform(vx, vx_r, path_arc=PI * 0.7), Transform(vw, vw_c, path_arc=PI * 0.7),
                  Transform(rhs, xtw), run_time=2.0)
        self.next_slide()

        # ---- 7.10  that expression replaces the original; the vectors get names ------------
        def definition(letter, colour, col):
            lab = MK(f'<span foreground="{colour}">{letter}</span> =', 36, FG)
            v = make_vec([ent(letter, 1, colour), ent(letter, 2, colour)], col=col)
            return VGroup(lab, v).arrange(RIGHT, buff=0.28)

        DY = -0.35
        dx = definition("x", MINT, True).move_to([0.7, DY, 0], aligned_edge=LEFT)
        dw = definition("w", WCOL, True).move_to([4.5, DY, 0], aligned_edge=LEFT)
        old_rhs = VGroup(*eq.submobjects[2:])
        self.play(LaggedStart(AnimationGroup(FadeOut(old_rhs), FadeOut(l2_eq)),
                              rhs.animate.shift(UP * (TOPY - Y2)), lag_ratio=0.6),
                  Transform(vx, dx[1], path_arc=-PI / 2), Transform(vw, dw[1]),
                  FadeIn(dx[0]), FadeIn(dw[0]), run_time=2.2)
        hard_remove(self, old_rhs, l2_eq)
        self.next_slide()

        # ---- 7.11  x is a row vector: rotate it in its definition ---------------------------
        lab_xt = MK('<span foreground="%s">x<sup>T</sup></span> =' % MINT, 36, FG)
        vx_row = vec_x(False)
        grp = VGroup(lab_xt, vx_row).arrange(RIGHT, buff=0.28).move_to([0.7, DY, 0], aligned_edge=LEFT)
        self.play(Transform(vx, vx_row, path_arc=PI / 2), Transform(dx[0], lab_xt), run_time=1.5)
        self.next_slide()

        # ---- 7.12  so xᵀ is just x: the expression loses its transpose -----------------------
        lab_x = MK('<span foreground="%s">x</span> =' % MINT, 36, FG).move_to(lab_xt.get_left(), aligned_edge=LEFT)
        xw = place_left(expr(("x", MINT, False), ("w", WCOL, False)), x_left, TOPY)
        self.play(Transform(rhs, xw), Transform(dx[0], lab_x), run_time=1.3)
        self.next_slide()

        self.shared["b7"] = dict(st=st, az=az, el=el, box=box, pts=pts, plane=plane,
                                 w1t=w1t, w2t=w2t, bt=bt, head=[eq[0], eq[1]], expr=rhs,
                                 defs=[dx[0], vx, dw[0], vw], EQL=EQL, TOPY=TOPY)

    # ==================================================================================
    # Beat 8 - optimising the two-input model: MSE vs MAE planes, then the derivation
    # ==================================================================================
    def beat_8_multi_optimization(self):
        if "b7" not in self.shared:
            self.beat_7_multi_fit()
        S = self.shared.pop("b7")
        st, az, el, box = S["st"], S["az"], S["el"], S["box"]
        w1t, w2t, bt = S["w1t"], S["w2t"], S["bt"]
        XC = 3.3                              # centre of the right-hand section (beside the plot)
        n = G_N
        mod_parts = VGroup(*S["head"], S["expr"])
        my = ValueTracker(S["TOPY"])          # height of the model: centred in the room above the bars
        TOP_Y = 3.95

        def lift_to(y_new):
            """animations that move the model (still static symbols) to height y_new"""
            d = y_new - my.get_value()
            my.set_value(y_new)
            return [mod_parts.animate.shift(UP * d)]

        # ---- 8.1  only the model definition stays on the right; it centres in that space -----------
        self.play(*[FadeOut(m) for m in S["defs"]],
                  mod_parts.animate.shift(RIGHT * (XC - mod_parts.get_center()[0])), run_time=1.0)
        hard_remove(self, *S["defs"])
        self.next_slide()

        # ---- 8.2  vertical errors from every point to the plane (the plot holds still) -------------
        P_data = np.column_stack([G_X1 / GXN, G_X2 / GXN, G_Y3 / GZN])

        def plane_pts():
            z = (w1t.get_value() * G_X1 + w2t.get_value() * G_X2 + bt.get_value()) / GZN
            return np.column_stack([G_X1 / GXN, G_X2 / GXN, np.clip(z, -1.0, 1.0)])

        resid = Residuals3D(st, lambda: P_data, plane_pts, color="#8fc4ff", width=2.0)
        box.add(resid)
        set_vis(resid, 0)
        self.add(az)
        self.play(*fade3d([resid], 1.0), run_time=1.6)
        self.next_slide()

        # ---- 8.3  the errors fill up two solid loss bars -------------------------------------
        Y0B, BW = -2.3, 0.8
        XA, XE = XC - 0.9, XC + 0.9               # MAE / MSE bar positions
        PAIR = 0.45                               # half the spacing when the orange bars join
        x_mae, x_mse = ValueTracker(XA), ValueTracker(XE)
        sc_start, sc_final = 3.0 / L_MAE_LS, 4.4 / L_MSE_LAD
        sc = ValueTracker(sc_start)
        BLUE_MAE, BLUE_MSE = ["#4b92e8"] * 2, ["#6f86ff"] * 2        # one colour: the slabs read as a solid bar

        def e_blue():
            return G_Y3 - (w1t.get_value() * G_X1 + w2t.get_value() * G_X2 + bt.get_value())

        bar_mae = StackBar(lambda: np.abs(e_blue()) / n, lambda: sc.get_value(),
                           lambda: x_mae.get_value(), Y0B, BW, BLUE_MAE)
        bar_mse = StackBar(lambda: e_blue() ** 2 / n, lambda: sc.get_value(),
                           lambda: x_mse.get_value(), Y0B, BW, BLUE_MSE)
        lab_mae = T("MAE", 30, FG, weight=BOLD).move_to([XA, Y0B - 0.45, 0])
        lab_mse = T("MSE", 30, FG, weight=BOLD).move_to([XE, Y0B - 0.45, 0])

        tmp = [s.copy() for s in bar_mae.submobjects]
        # the model rises to the middle of the room that is left above the bars
        top1 = Y0B + sc_start * L_MAE_LS
        lift = lift_to(0.5 * (top1 + TOP_Y))
        self.play(*[TransformFromCopy(resid.submobjects[i], tmp[i]) for i in range(n)],
                  FadeIn(lab_mae), *lift, run_time=2.4)
        self.remove(*tmp)
        self.add(bar_mae)
        self.next_slide()

        sc.set_value(sc_final)                    # where the MSE slabs will end up ...
        bar_mse.upd()
        bar_mae.upd()
        tmp2 = [s.copy() for s in bar_mse.submobjects]
        top2 = max(bar_mae.get_top()[1], bar_mse.get_top()[1])
        sc.set_value(sc_start)                    # ... but the shared scale shrinks only DURING the build
        self.play(*[TransformFromCopy(resid.submobjects[i], tmp2[i]) for i in range(n)],
                  sc.animate.set_value(sc_final), FadeIn(lab_mse), *lift_to(0.5 * (top2 + TOP_Y)),
                  run_time=2.8)
        self.remove(*tmp2)
        self.add(bar_mse)
        self.next_slide()

        # ---- 8.5  numbers in the model; slide to the MAE fit; the orange plane --------------
        parts = list(S["head"]) + list(S["expr"].submobjects)       # ŷ  =  x  w  +  b

        def f2(v):
            return f"{v:.2f}".replace("-", "−")

        def model_group(vals=None):
            if vals is None:
                w, b = sym("w", None, WCOL, 38), sym("b", None, BLUE, 38)
            else:
                w = make_vec([MK(f'<span foreground="{WCOL}">{f2(vals[0])}</span>', 28, WCOL),
                              MK(f'<span foreground="{WCOL}">{f2(vals[1])}</span>', 28, WCOL)],
                             col=True, gap=0.12)
                b = MK(f'<span foreground="{BLUE}">{f2(vals[2])}</span>', 38, BLUE)
            g = VGroup(MK("ŷ", 38, FG), MK("=", 38, FG), sym("x", None, MINT, 38), w,
                       MK("+", 38, FG), b)
            return g.arrange(RIGHT, buff=0.16)

        model = VGroup(*parts)
        # the plot swings to about 45 degrees (a short move, no lap) while the vertical axis stretches,
        # so the differences between the planes are easy to see
        a_now = az.get_value()
        a_end = a_now - 0.13
        self.play(Transform(model, model_group(tuple(W_LS)).move_to([XC, my.get_value(), 0])),
                  az.animate.set_value(a_end), el.animate.set_value(0.44),
                  st.zs.animate.set_value(1.7), run_time=3.4)
        hard_remove(self, model)

        def model_now():
            vals = (w1t.get_value(), w2t.get_value(), bt.get_value())
            return VGroup(model_group(vals).move_to([XC, my.get_value(), 0]))

        live_model = Dyn(model_now)
        self.add(live_model)
        self.next_slide()

        self.play(w1t.animate.set_value(float(W_LAD[0])), w2t.animate.set_value(float(W_LAD[1])),
                  bt.animate.set_value(float(W_LAD[2])), run_time=2.4)
        self.next_slide()

        w1o, w2o, bo = (ValueTracker(float(v)) for v in W_LAD)
        plane_o = Surface3D(st, plane_fn(w1o, w2o, bo), ValueTracker(1.0), n=8,
                            lo="#5b3210", hi="#ffc58a", edge="#ffe6cc", alpha=0.5, edge_alpha=0.45)
        box.insert_surface(plane_o)
        set_vis(plane_o, 0)
        e_o = g_err(W_LAD)
        orange = ["#ffa24d"] * 2
        bar_mae_o = StackBar(lambda: np.abs(e_o) / n, lambda: sc_final, lambda: XA + PAIR,
                             Y0B, BW, orange, live=False)
        bar_mse_o = StackBar(lambda: e_o ** 2 / n, lambda: sc_final, lambda: XE + PAIR,
                             Y0B, BW, orange, live=False)
        set_vis(bar_mae_o, 0)
        set_vis(bar_mse_o, 0)
        self.add(bar_mae_o, bar_mse_o)
        key_b = VGroup(Square(0.18, fill_color=BLUE, fill_opacity=1, stroke_width=0),
                       T("MSE-optimal plane", 20, FG)).arrange(RIGHT, buff=0.15)
        key_o = VGroup(Square(0.18, fill_color=ORANGE, fill_opacity=1, stroke_width=0),
                       T("MAE-optimal plane", 20, FG)).arrange(RIGHT, buff=0.15)
        key = VGroup(key_b, key_o).arrange(RIGHT, buff=0.5).move_to([XC, Y0B - 1.0, 0])
        top3 = max(top2, bar_mae_o.get_top()[1], bar_mse_o.get_top()[1])
        y3 = 0.5 * (top3 + TOP_Y)
        self.play(*fade3d([plane_o, bar_mae_o, bar_mse_o], 1.0), FadeIn(key),
                  x_mae.animate.set_value(XA - PAIR), x_mse.animate.set_value(XE - PAIR),
                  my.animate.set_value(y3), run_time=1.8)
        self.next_slide()

        self.play(w1t.animate.set_value(float(W_LS[0])), w2t.animate.set_value(float(W_LS[1])),
                  bt.animate.set_value(float(W_LS[2])), run_time=2.4)
        self.next_slide()

        # ---- 8.6  everything goes ------------------------------------------------------------
        m_ghost = static_copy(live_model)
        live_model.kill(self)
        self.add(m_ghost)
        bars = [bar_mae, bar_mse, bar_mae_o, bar_mse_o]
        self.play(*fade3d([box], 0.0), *fade3d(bars, 0.0),
                  *[FadeOut(m) for m in (m_ghost, lab_mae, lab_mse, key)], run_time=1.4)
        az.clear_updaters()
        hard_remove(self, box, m_ghost, lab_mae, lab_mse, key, *bars, az)
        self.next_slide()

        # ================= the derivation, now with two weights =================
        def f_(num, den, size=26):
            return make_frac(MK(num, size, FG), MK(den, size, FG))

        def row(*ps, buff=0.14, width=4.2):
            return fit_width(VGroup(*ps).arrange(RIGHT, buff=buff), width)

        def ol(s):
            return f'<span overline="single">{s}</span>'

        W1 = f'<span foreground="{WCOL}">w<sub>1</sub></span>'
        W2 = f'<span foreground="{WCOL}">w<sub>2</sub></span>'
        B_ = f'<span foreground="{BLUE}">b</span>'
        X1I, X2I = "x<sub>1i</sub>", "x<sub>2i</sub>"
        U1I, U2I, VI, YI = "u<sub>1i</sub>", "u<sub>2i</sub>", "v<sub>i</sub>", "y<sub>i</sub>"
        X1B, X2B, YB = ol("x") + "<sub>1</sub>", ol("x") + "<sub>2</sub>", ol("y")
        S11, S12, S22 = "S<sub>11</sub>", "S<sub>12</sub>", "S<sub>22</sub>"
        S1Y, S2Y = "S<sub>1y</sub>", "S<sub>2y</sub>"

        header = T("Optimizing a two-input model", 46, FG, weight=BOLD).to_edge(UP, buff=0.45)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.18)
        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule), run_time=1.0)
        self.next_slide()

        mod = VGroup(MK("ŷ", 38, FG), MK("=", 38, FG), sym("x", 1, MINT, 38), sym("w", 1, WCOL, 38),
                     MK("+", 38, FG), sym("x", 2, MINT, 38), sym("w", 2, WCOL, 38),
                     MK("+", 38, FG), sym("b", None, BLUE, 38)).arrange(RIGHT, buff=0.12)
        place_left(mod, -6.7, 2.1)
        self.play(FadeIn(mod, shift=UP * 0.1), run_time=1.0)
        self.next_slide()

        loss = VGroup(T("Loss(y, ŷ) =", 34, FG), make_frac(T("1", 26, FG), T("n", 26, FG)),
                      T("Σ ( ŷ − y )²", 34, FG)).arrange(RIGHT, buff=0.18).move_to([3.5, 2.1, 0])
        self.play(FadeIn(loss, shift=LEFT * 0.2), run_time=1.0)
        self.next_slide()

        def partial(var_markup):
            return VGroup(make_frac(T("∂Loss", 30, FG), MK(f"∂{var_markup}", 30, FG)),
                          T("= 0", 34, FG)).arrange(RIGHT, buff=0.22)

        cl, cm, cr, y_p = -4.5, 0.0, 4.5, 0.6          # three evenly spaced columns, one per parameter
        p_b, p_1, p_2 = (partial(B_).move_to([cl, y_p, 0]), partial(W1).move_to([cm, y_p, 0]),
                         partial(W2).move_to([cr, y_p, 0]))
        self.play(*[FadeIn(p, shift=UP * 0.1) for p in (p_b, p_1, p_2)], run_time=1.1)
        self.next_slide()

        shown = []

        def chunk(*placed):
            """a whole stage of the derivation arrives at once"""
            for mob, cx, y in placed:
                mob.move_to([cx, y, 0])
                shown.append(mob)
            self.play(*[FadeIn(m, shift=DOWN * 0.12) for m, _, _ in placed], run_time=1.1)
            self.next_slide()

        # b: the sums become averages
        l1 = row(f_("2", "n"), MK(f"Σ ({W1}{X1I} + {W2}{X2I} + {B_} − {YI}) = 0", 26))
        l3 = fit_width(MK(f"{B_} = {YB} − {W1}{X1B} − {W2}{X2B}", 30), 4.2)
        # w1, w2: differentiate, put in b, centre the data (u = x - xbar, v = y - ybar)
        m1 = row(f_("2", "n"), MK(f"Σ {X1I}({W1}{X1I} + {W2}{X2I} + {B_} − {YI}) = 0", 26))
        m3 = fit_width(MK(f"{W1}{S11} + {W2}{S12} = {S1Y}", 28), 4.2)
        n1 = row(f_("2", "n"), MK(f"Σ {X2I}({W1}{X1I} + {W2}{X2I} + {B_} − {YI}) = 0", 26))
        n3 = fit_width(MK(f"{W1}{S12} + {W2}{S22} = {S2Y}", 28), 4.2)
        note_s = fit_width(MK("u = x − " + ol("x") + ",   v = y − " + ol("y") +
                              ",   S<sub>jk</sub> = Σ u<sub>ji</sub>u<sub>ki</sub>,   S<sub>jy</sub> = Σ u<sub>ji</sub>v<sub>i</sub>",
                              24, FG), 8.4)
        chunk((l1, cl, -0.3), (l3, cl, -1.2))                              # everything up to the formula for b
        chunk((m1, cm, -0.3), (m3, cm, -1.2), (n1, cr, -0.3), (n3, cr, -1.2),
              (note_s, 0.5 * (cm + cr), -2.0))                              # everything but the w* formulas

        # the answers
        den = f"{S11}{S22} − {S12}<sup>2</sup>"
        r1 = VGroup(MK(f"{W1}* =", 30), make_frac(MK(f"{S1Y}{S22} − {S2Y}{S12}", 26), MK(den, 26))
                    ).arrange(RIGHT, buff=0.2)
        r2 = VGroup(MK(f"{W2}* =", 30), make_frac(MK(f"{S2Y}{S11} − {S1Y}{S12}", 26), MK(den, 26))
                    ).arrange(RIGHT, buff=0.2)
        r1, r2 = fit_width(r1, 4.2), fit_width(r2, 4.2)
        l4 = fit_width(MK(f"{B_}* = {YB} − {W1}*{X1B} − {W2}*{X2B}", 30), 4.2)
        FY = -3.15
        r1.move_to([cm, FY, 0])
        r2.move_to([cr, FY, 0])
        l4.move_to([cl, FY, 0])
        bx1, bx2, bx3 = (SurroundingRectangle(m, color=GOLD, buff=0.15, stroke_width=3) for m in (r1, r2, l4))
        shown += [r1, r2, l4]
        self.play(FadeIn(VGroup(r1, r2), shift=DOWN * 0.12), FadeIn(VGroup(bx1, bx2)), run_time=1.1)
        self.next_slide()
        self.play(FadeIn(l4, shift=DOWN * 0.12), FadeIn(bx3), run_time=1.1)
        self.next_slide()

        # ---- 8.7  and the same result in vector form -----------------------------------------
        mod_v = place_left(VGroup(MK("ŷ", 38, FG), MK("=", 38, FG), sym("x", None, MINT, 38),
                                  sym("w", None, WCOL, 38), MK("+", 38, FG), sym("b", None, BLUE, 38)
                                  ).arrange(RIGHT, buff=0.14), -6.7, 2.1)
        loss_v = VGroup(T("Loss(y, ŷ) =", 34, FG), make_frac(T("1", 26, FG), T("n", 26, FG)),
                        MK("(ŷ − y)<sup>T</sup>(ŷ − y)", 34, FG)).arrange(RIGHT, buff=0.18).move_to([3.5, 2.1, 0])
        self.play(Transform(mod, mod_v), Transform(loss, loss_v), run_time=1.4)
        self.next_slide()

        W_ = f'<span foreground="{WCOL}">w</span>'
        w_vec = fit_width(VGroup(MK(f"{W_}* =", 30),
                                 MK("(X<sub>c</sub><sup>T</sup>X<sub>c</sub>)<sup>−1</sup> X<sub>c</sub><sup>T</sup> y<sub>c</sub>", 30)
                                 ).arrange(RIGHT, buff=0.2), 4.9).move_to([2.4, -3.15, 0])
        b_vec = fit_width(MK(f"{B_}* = {YB} − {ol('x')} {W_}*", 30), 4.4).move_to([cl, -3.15, 0])
        box_w = SurroundingRectangle(w_vec, color=GOLD, buff=0.15, stroke_width=3)
        box_b = SurroundingRectangle(b_vec, color=GOLD, buff=0.15, stroke_width=3)
        self.play(Transform(VGroup(r1, r2), w_vec), Transform(VGroup(bx1, bx2), box_w),
                  Transform(l4, b_vec), Transform(bx3, box_b), run_time=1.8)
        self.next_slide()

        # ================= the same derivation again, with matrix derivatives =================
        # ---- 8.8  clear the scalar working; the model is now written for the whole data set -----
        old_work = VGroup(p_b, p_1, p_2, *shown, bx1, bx2, bx3)
        XS = f'<span foreground="{MINT}">X</span>'
        ONE = "<b>1</b>"
        XC_ = "X<sub>c</sub>"
        XB, YC = ol("x"), "y<sub>c</sub>"
        mod_X = place_left(VGroup(MK("ŷ", 38, FG), MK("=", 38, FG), MK(XS, 38, MINT),
                                  sym("w", None, WCOL, 38), MK("+", 38, FG), sym("b", None, BLUE, 38),
                                  MK(f'<span foreground="{BLUE}">{ONE}</span>', 38, BLUE)
                                  ).arrange(RIGHT, buff=0.14), -6.7, 2.1)
        self.play(FadeOut(old_work), Transform(mod, mod_X), run_time=1.5)
        hard_remove(self, old_work)
        self.next_slide()

        cl2, cr2 = -3.4, 3.4
        pm_b, pm_w = partial(B_).move_to([cl2, y_p, 0]), partial(W_).move_to([cr2, y_p, 0])
        self.play(FadeIn(pm_b, shift=UP * 0.1), FadeIn(pm_w, shift=UP * 0.1), run_time=1.1)
        self.next_slide()

        shown2 = []

        def chunk2(*placed):
            for mob, cx, y in placed:
                mob.move_to([cx, y, 0])
                shown2.append(mob)
            self.play(*[FadeIn(m, shift=DOWN * 0.12) for m, _, _ in placed], run_time=1.1)
            self.next_slide()

        def ROW(*ps):
            return row(*ps, width=6.4)

        # b: differentiate; 1ᵀ1 = n turns the sums into averages
        a1 = ROW(f_("2", "n", 28), MK(f"{ONE}<sup>T</sup>({XS}{W_} + {B_}{ONE} − y) = 0", 30))
        a3 = MK(f"{B_} = {YB} − {XB} {W_}", 34)
        # w: differentiate, put in b, centre the data
        c1 = ROW(f_("2", "n", 28), MK(f"{XS}<sup>T</sup>({XS}{W_} + {B_}{ONE} − y) = 0", 30))
        c3 = MK(f"{XC_}<sup>T</sup>{XC_}{W_} = {XC_}<sup>T</sup>{YC}", 32)
        dxc = fit_width(MK(f"{XC_} = {XS} − {ONE}{XB},   {YC} = y − {YB}{ONE}", 24, FG), 6.4)
        chunk2((a1, cl2, -0.3), (a3, cl2, -1.2))
        chunk2((c1, cr2, -0.3), (c3, cr2, -1.2), (dxc, cr2, -2.0))

        # the same answers as before
        c4 = fit_width(VGroup(MK(f"{W_}* =", 34),
                              MK(f"({XC_}<sup>T</sup>{XC_})<sup>−1</sup> {XC_}<sup>T</sup> {YC}", 34)
                              ).arrange(RIGHT, buff=0.22), 6.0).move_to([cr2, -3.1, 0])
        a4 = MK(f"{B_}* = {YB} − {XB} {W_}*", 36).move_to([cl2, -3.1, 0])
        shown2 += [c4, a4]
        box_c4 = SurroundingRectangle(c4, color=GOLD, buff=0.2, stroke_width=3)
        box_a4 = SurroundingRectangle(a4, color=GOLD, buff=0.2, stroke_width=3)
        self.play(FadeIn(c4, shift=DOWN * 0.12), FadeIn(box_c4), run_time=1.0)
        self.next_slide()
        self.play(FadeIn(a4, shift=DOWN * 0.12), FadeIn(box_a4), run_time=1.0)
        self.next_slide()

        everything = VGroup(header, rule, mod, loss, pm_b, pm_w, *shown2, box_c4, box_a4)
        self.play(FadeOut(everything), run_time=1.0)
        hard_remove(self, everything)

    # ==================================================================================
    # Beat 9 - recap (four pieces filled in one at a time) and the two extension problems
    # ==================================================================================
    def beat_9_recap(self):
        W_ = f'<span foreground="{WCOL}">w</span>'
        B_ = f'<span foreground="{BLUE}">b</span>'

        # ---- 9.1  the recap scaffold: a title and four empty slots -----------------------
        header = T("Recap", 46, FG, weight=BOLD).to_edge(UP, buff=0.35)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.15)
        seps = VGroup(*[Line([-6.8, 0.5 * (REC_ROW_Y[i] + REC_ROW_Y[i + 1]), 0],
                             [6.8, 0.5 * (REC_ROW_Y[i] + REC_ROW_Y[i + 1]), 0],
                             color=FAINT, stroke_width=1.5) for i in range(3)])
        names = ["A parameterized model of our data", "A loss function to minimize",
                 "The loss surface of the parameters", "The optimal parameters"]
        phs = []
        for k, s in enumerate(names):
            badge = VGroup(Circle(radius=0.27, color=BLUE, stroke_width=3), T(str(k + 1), 26, BLUE))
            badge[1].move_to(badge[0])
            row = VGroup(badge, T(s, 30, MUTED)).arrange(RIGHT, buff=0.35)
            phs.append(row.move_to([-6.6, REC_ROW_Y[k], 0], aligned_edge=LEFT))
        filled = []                                   # finished slots (thumbnail + text)

        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule),
                  LaggedStart(*[FadeIn(p, shift=RIGHT * 0.15) for p in phs], lag_ratio=0.25),
                  FadeIn(seps), run_time=2.0)
        self.next_slide()

        # ---- shared machinery for the four blocks -------------------------------------------
        FULL_C = np.array([0.0, 0.1, 0.0])
        # picture on top with room above it, the two sentences below, evenly spread
        STAGE = {"l1": (3.9, np.array([0.0, 1.5, 0.0])), "l2": (3.9, np.array([0.0, 1.5, 0.0]))}
        GAPS = {"l1": 0.6, "l2": 0.6, "fin": 0.9}
        LINE_GAP = 0.5                                    # room between the two sentences

        def leave_recap(k):
            return FadeOut(VGroup(header, rule, seps, *phs[k:], *filled))

        def come_back(k):
            return FadeIn(VGroup(header, rule, seps, *phs[k + 1:], *filled))

        def text_spots(txt, stage):
            h, c = STAGE[stage]
            top1 = c[1] - h / 2 - GAPS[stage]
            x0 = -txt.width / 2
            c1 = np.array([x0 + txt.p1.width / 2, top1 - txt.p1.height / 2, 0.0])
            top2 = top1 - txt.p1.height - LINE_GAP
            c2 = np.array([x0 + txt.p2.width / 2, top2 - txt.p2.height / 2, 0.0])
            return c1, c2

        def footer_one(comp, txt):
            c1, _ = text_spots(txt, "l1")
            txt.p1.move_to(c1)
            self.play(*comp.to(*STAGE["l1"]), FadeIn(txt.p1, shift=UP * 0.1), run_time=1.6)
            self.next_slide()

        def footer_two(comp, txt):
            c1, c2 = text_spots(txt, "l2")
            txt.p2.move_to(c2)
            self.play(*comp.to(*STAGE["l2"]), txt.p1.animate.move_to(c1),
                      FadeIn(txt.p2, shift=UP * 0.1), run_time=1.6)
            self.next_slide()

        def slot_moves(k, comp, txt):
            anims = comp.to(REC_PLOT_H, [REC_PLOT_CX, REC_ROW_Y[k], 0])
            w = txt.width / REC_FULL
            anims.append(txt.animate.scale(1 / REC_FULL).move_to([REC_TEXT_X + w / 2, REC_ROW_Y[k], 0]))
            return anims

        # ======================= block 1: the parameterized model ============================
        pts = galton_data()
        P1 = Plot((-6, 6), (-6, 6), 10.2, 5.5, [-6, -4, -2, 0, 2, 4, 6], [-6, -4, -2, 0, 2, 4, 6],
                  "parent height (inches from average)", "child height (inches from average)",
                  tick_font=18, label_font=22)
        P1.group.shift(FULL_C - P1.group.get_center())
        d1 = P1.dots([tuple(p) for p in pts], MINT, 0.07)
        m0, b0 = np.polyfit(pts[:, 0], pts[:, 1], 1)
        ln1 = P1.line_mb(m0, b0, BLUE, 5)
        txt = rtext(["We create a <i>parameterized</i> model to match our given data"],
                    [f"Here we use a linear model, ŷ = {W_} x + {B_},", f"with {W_} and {B_} as our parameters"]
                    ).scale(REC_FULL)
        self.play(leave_recap(0), FadeIn(P1.group), FadeIn(d1), run_time=1.4)
        self.play(Create(ln1), run_time=1.2)
        self.next_slide()
        comp = Comp(VGroup(P1.group, d1, ln1))
        footer_one(comp, txt)
        footer_two(comp, txt)
        self.play(*slot_moves(0, comp, txt), come_back(0), run_time=2.0)
        filled.append(VGroup(comp.m, txt))
        self.next_slide()

        # ======================= block 2: the loss function ==================================
        P2 = Plot((0, 9), (-4, 20), 7.2, 4.9, [0, 2, 4, 6, 8], [0, 4, 8, 12, 16, 20], "x", "y",
                  tick_font=18, label_font=22)
        P2.group.shift(np.array([-2.5, 0.35, 0]) - P2.frame.get_center())
        pt = P2.c2p
        d2 = VGroup(*[Dot(pt(x, y), radius=0.085, color=MINT) for x, y in zip(S_XS, S_YS)])
        m_l1, b_l1 = l1_fit(S_XS.astype(float), S_YS.astype(float))
        ls_line = P2.line_mb(M_OPT, B_OPT, BLUE, 5)
        l1_line = P2.line_mb(m_l1, b_l1, ORANGE, 5)

        def errs(m, b, color):
            return VGroup(*[Line(pt(x, y), pt(x, m * x + b + (1e-3 if abs(y - (m * x + b)) < 1e-6 else 0)),
                                 color=color, stroke_width=4.5) for x, y in zip(S_XS, S_YS)])

        e_ls, e_l1 = errs(M_OPT, B_OPT, BLUE), errs(m_l1, b_l1, ORANGE)
        r_ls, r_l1 = S_YS - (M_OPT * S_XS + B_OPT), S_YS - (m_l1 * S_XS + b_l1)
        n8 = float(len(S_XS))
        y0b, BW = P2.frame.get_bottom()[1], 0.7
        k_mae, k_mse = 3.2 / (np.abs(r_ls).sum() / n8), 3.9 / ((r_l1 ** 2).sum() / n8)
        xa, xs_ = 2.55, 5.15                         # centres of the MAE pair and of the MSE pair

        def bar(vals, k, x, colors):
            return StackBar(lambda: vals / n8, lambda: k, lambda: x, y0b, BW, colors, live=False)

        CB, CO = ["#4b92e8"] * 2, ["#ffa24d"] * 2          # solid bars: one colour per bar
        bars = {"mae": [bar(np.abs(r_ls), k_mae, xa - 0.42, CB), bar(np.abs(r_l1), k_mae, xa + 0.42, CO)],
                "mse": [bar(r_ls ** 2, k_mse, xs_ - 0.42, CB), bar(r_l1 ** 2, k_mse, xs_ + 0.42, CO)]}
        lab = {"mae": T("MAE", 30, FG, weight=BOLD).move_to([xa, y0b - 0.42, 0]),
               "mse": T("MSE", 30, FG, weight=BOLD).move_to([xs_, y0b - 0.42, 0])}
        txt = rtext(["We create a Loss function, which acts as a <i>minimization</i> goal —",
                     "estimating how badly our model fits the data."],
                    ["There is a tradeoff in what each loss function captures.",
                     "For example, MSE punishes outliers more."]).scale(REC_FULL)

        self.play(leave_recap(1), FadeIn(P2.group), FadeIn(d2), FadeIn(ls_line), FadeIn(l1_line), run_time=1.6)
        self.next_slide()
        self.play(FadeIn(e_ls), run_time=0.9)
        self.play(FadeIn(e_l1), run_time=0.9)
        self.next_slide()
        for kind, (eb, eo) in (("mae", (e_ls, e_l1)), ("mse", (e_ls, e_l1))):
            pair = bars[kind]
            flyers = []
            for src, bb in ((eb, pair[0]), (eo, pair[1])):
                for i in range(len(S_XS)):
                    flyers.append(TransformFromCopy(src[i], bb[i].copy()))
            tmp = [f.mobject for f in flyers]
            self.play(*flyers, FadeIn(lab[kind]), run_time=2.0, rate_func=smooth)
            self.remove(*tmp)
            self.add(*pair)
            self.next_slide()
        comp = Comp(VGroup(P2.group, d2, ls_line, l1_line, e_ls, e_l1, *bars["mae"], *bars["mse"],
                           lab["mae"], lab["mse"]))
        footer_one(comp, txt)
        footer_two(comp, txt)
        self.play(*slot_moves(1, comp, txt), come_back(1), run_time=2.0)
        filled.append(VGroup(comp.m, txt))
        self.next_slide()

        # ======================= block 3: the two loss surfaces ===============================
        az, el = ValueTracker(-0.62), ValueTracker(0.40)
        st1 = Stage3D(az, el, cx=-3.55, cy=-0.4, k=0.88)
        st2 = Stage3D(az, el, cx=3.55, cy=-0.4, k=0.88)
        bx1, bx2 = Box3D(st1, "MSE"), Box3D(st2, "MAE")
        sf1 = Surface3D(st1, zf_mse, ValueTracker(1.0), n=18, lo="#1b3563", hi="#86c5ff")
        sf2 = Surface3D(st2, zf_mae, ValueTracker(1.0), n=18, lo="#5b3210", hi="#ffc58a", edge="#ffe6cc")
        bx1.insert_surface(sf1, over_labels=True)
        bx2.insert_surface(sf2, over_labels=True)
        bx1.remove(bx1.lab_b)          # the b label would show through the translucent surface
        bx2.remove(bx2.lab_b)
        set_vis(bx1, 0)
        set_vis(bx2, 0)
        self.add(bx1, bx2)

        def surf_title(name, mid, cx):
            return VGroup(T(f"{name}  =", 34, FG, weight=BOLD),
                          make_frac(T("1", 24, FG), T("n", 24, FG)),
                          T("Σ ( y − ŷ )²" if mid else "Σ | y − ŷ |", 34, FG)
                          ).arrange(RIGHT, buff=0.18).move_to([cx, 3.15, 0])

        ttl = VGroup(surf_title("MSE", True, -3.55), surf_title("MAE", False, 3.55))
        txt = rtext(["We can map how the changing of our parameters affect the loss",
                     "function — creating a loss surface (or landscape)"],
                    ["We notice that both MSE and MAE of a linear model are convex"]).scale(REC_FULL)
        self.play(leave_recap(2), FadeIn(ttl, shift=DOWN * 0.1),
                  *fade3d([bx1, bx2], 1.0), run_time=1.8)
        self.next_slide()
        comp = Comp(ttl, [st1, st2], center=[0.0, 0.05, 0.0], height=7.0)
        footer_one(comp, txt)
        footer_two(comp, txt)
        labs = [bx.lab_m for bx in (bx1, bx2)] + [bx.lab_b for bx in (bx1, bx2)] + \
               [bx.lab_z for bx in (bx1, bx2)]
        self.play(*slot_moves(2, comp, txt), *fade3d(labs, 0.0), come_back(2), run_time=2.0)
        c1, c2 = static_copy(bx1), static_copy(bx2)
        hard_remove(self, bx1, bx2)
        self.add(c1, c2)
        filled.append(VGroup(ttl, c1, c2, txt))
        self.next_slide()

        # ======================= block 4: the optimal parameters ==============================
        def ol(s):
            return f'<span overline="single">{s}</span>'

        XS_ = f'<span foreground="{MINT}">X</span>'
        ONE = "<b>1</b>"
        XC_, XB, YB, YC = "X<sub>c</sub>", ol("x"), ol("y"), "y<sub>c</sub>"

        def fr(a, b, size=24):
            return make_frac(T(a, size, FG), T(b, size, FG))

        def partial(var):
            return VGroup(make_frac(T("∂Loss", 28, FG), MK(f"∂{var}", 28, FG)),
                          T("= 0", 32, FG)).arrange(RIGHT, buff=0.22)

        model = MK(f"ŷ = {XS_}{W_} + {B_}{ONE}", 36).move_to([-3.4, 2.35, 0])
        loss = VGroup(T("Loss =", 32, FG), fr("1", "n"), MK("(ŷ − y)<sup>T</sup>(ŷ − y)", 32)
                      ).arrange(RIGHT, buff=0.18).move_to([3.4, 2.35, 0])
        p_b, p_w = partial(B_).move_to([-3.4, 0.9, 0]), partial(W_).move_to([3.4, 0.9, 0])
        s_b = MK(f"{B_} = {YB} − {XB} {W_}", 34).move_to([-3.4, -0.5, 0])
        s_w = MK(f"{XC_}<sup>T</sup>{XC_}{W_} = {XC_}<sup>T</sup>{YC}", 32).move_to([3.4, -0.5, 0])
        b_star = MK(f"{B_}* = {YB} − {XB} {W_}*", 36).move_to([-3.4, -2.0, 0])
        w_star = VGroup(MK(f"{W_}* =", 36),
                        MK(f"({XC_}<sup>T</sup>{XC_})<sup>−1</sup> {XC_}<sup>T</sup> {YC}", 36)
                        ).arrange(RIGHT, buff=0.2).move_to([3.4, -2.0, 0])
        txt = rtext(["We then can calculate the optimal parameters, " + f"{W_}* and {B_}*, by finding",
                     "where the derivative of loss is equal to 0"],
                    ["This can be done for any convex loss surface."]).scale(REC_FULL)

        self.play(leave_recap(3), FadeIn(model, shift=UP * 0.1), FadeIn(loss, shift=LEFT * 0.15), run_time=1.4)
        self.next_slide()
        self.play(FadeIn(p_b, shift=UP * 0.1), FadeIn(p_w, shift=UP * 0.1), run_time=1.0)
        self.next_slide()
        self.play(FadeIn(s_b, shift=DOWN * 0.1), FadeIn(s_w, shift=DOWN * 0.1), run_time=1.0)
        self.next_slide()
        self.play(FadeIn(b_star, shift=DOWN * 0.1), FadeIn(w_star, shift=DOWN * 0.1), run_time=1.0)
        self.next_slide()
        rest = VGroup(model, loss, p_b, p_w, s_b, s_w)
        # the working condenses to just the two results (stacked, centred) ...
        fin_big = VGroup(b_star.copy(), w_star.copy()).arrange(DOWN, buff=0.45, aligned_edge=LEFT)
        fin_big.scale(1.25).move_to([0.0, 0.9, 0.0])
        self.play(FadeOut(rest), Transform(b_star, fin_big[0]), Transform(w_star, fin_big[1]), run_time=1.6)
        hard_remove(self, rest)
        self.next_slide()
        # ... and only then do the two sentences appear underneath
        STAGE["fin"] = (fin_big.height, np.array([0.0, 0.9, 0.0]))
        c1, c2 = text_spots(txt, "fin")
        txt.p1.move_to(c1)
        self.play(FadeIn(txt.p1, shift=UP * 0.1), run_time=1.0)
        self.next_slide()
        txt.p2.move_to(c2)
        self.play(FadeIn(txt.p2, shift=UP * 0.1), run_time=1.0)
        self.next_slide()
        # the two results are the thumbnail
        fin = VGroup(fin_big[0].copy(), fin_big[1].copy()).arrange(DOWN, buff=0.25, aligned_edge=LEFT)
        fin.scale(min(4.3 / fin.width, 1.45 / fin.height)).move_to([REC_PLOT_CX, REC_ROW_Y[3], 0])
        w = txt.width / REC_FULL
        self.play(Transform(b_star, fin[0]), Transform(w_star, fin[1]),
                  txt.animate.scale(1 / REC_FULL).move_to([REC_TEXT_X + w / 2, REC_ROW_Y[3], 0]),
                  come_back(3), run_time=1.4)
        filled.append(VGroup(b_star, w_star, txt))
        self.next_slide()

        # ---- 9.6  the extensions slide: bold title, colon, plain explanation ------------------
        self.play(FadeOut(VGroup(header, rule, seps, *filled)), run_time=1.0)
        hard_remove(self, *filled)
        ext_h = T("Extensions", 52, FG, weight=BOLD).to_edge(UP, buff=0.45)
        ext_rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(ext_h, DOWN, buff=0.2)
        self.play(FadeIn(ext_h, shift=DOWN * 0.1), FadeIn(ext_rule), run_time=1.0)
        self.next_slide()

        LX, SZ = -6.6, 25
        t1, e1a, e1b, math = self.ext_top(LX, SZ)
        self.play(FadeIn(t1, shift=RIGHT * 0.15), run_time=0.9)
        self.next_slide()
        self.play(FadeIn(e1a, shift=RIGHT * 0.15), FadeIn(e1b, shift=RIGHT * 0.15), FadeIn(math, shift=UP * 0.1),
                  run_time=1.2)
        self.next_slide()

        t2 = MK("<b>Polynomial Regression:</b>", SZ).move_to([LX, -0.1, 0], aligned_edge=LEFT)
        e2a = T("How could we find the coefficients for a polynomial", SZ, FG)
        e2a.next_to(t2, RIGHT, buff=0.22)
        e2a.shift(UP * (t2.get_center()[1] - e2a.get_center()[1]))
        e2b = T("function such that it optimally fits our data to minimize MSE.", SZ, FG
                ).move_to([LX, -0.55, 0], aligned_edge=LEFT)
        self.play(FadeIn(t2, shift=RIGHT * 0.15), run_time=0.9)
        self.next_slide()
        self.play(FadeIn(e2a, shift=RIGHT * 0.15), FadeIn(e2b, shift=RIGHT * 0.15), run_time=1.1)
        self.next_slide()

        # a centred picture: a high-degree trend, a straight-line fit that misses it, a polynomial fit
        P3 = Plot((-3.4, 3.4), (-1.8, 3.8), 6.8, 2.5, [], [], "", "")
        P3.group.shift(np.array([0.0, -2.4, 0.0]) - P3.frame.get_center())
        rng = np.random.default_rng(5)
        xs_p = np.linspace(-3, 3, 21)
        ys_p = 0.08 * xs_p ** 5 - xs_p ** 3 + 2.4 * xs_p + 1 + rng.normal(0, 0.2, len(xs_p))
        d3 = P3.dots(list(zip(xs_p, ys_p)), MINT, 0.07)
        ml, bl = np.polyfit(xs_p, ys_p, 1)
        lin = P3.line_mb(ml, bl, BLUE, 4.5)
        cf = np.polyfit(xs_p, ys_p, 5)
        gx = np.linspace(-3.05, 3.05, 90)
        poly = VMobject().set_points_smoothly([P3.c2p(x, np.polyval(cf, x)) for x in gx])
        poly.set_stroke(GOLD, 4.5).set_fill(opacity=0)
        k_lin = T("linear fit", 20, BLUE)
        k_pol = T("degree-5 polynomial fit", 20, GOLD)
        k_pol.move_to([6.4 - k_pol.width / 2, -2.65, 0])
        k_lin.move_to([6.4 - k_lin.width / 2, -2.15, 0])
        self.play(FadeIn(P3.group), FadeIn(d3), run_time=1.2)
        self.next_slide()
        self.play(Create(lin), FadeIn(k_lin), run_time=1.2)
        self.next_slide()
        self.play(Create(poly), FadeIn(k_pol), run_time=1.8)
        self.next_slide()
        self.shared["b9"] = dict(
            t1=t1, e1a=e1a, e1b=e1b, math=math,
            rest=VGroup(ext_h, ext_rule, t2, e2a, e2b, P3.group, d3, lin, poly, k_lin, k_pol))

    def ext_top(self, LX=-6.6, SZ=25):
        """The first extension block: bold title, explanation (two lines) and the centred equation."""
        t1 = MK("<b>Simplified Linear Model:</b>", SZ).move_to([LX, 2.3, 0], aligned_edge=LEFT)
        e1a = TM("Consider how to construct a new weight matrix, W~, and", SZ)
        e1a.next_to(t1, RIGHT, buff=0.22)
        e1a.shift(UP * (t1.get_center()[1] - e1a[0].get_center()[1]))
        e1b = TM("new input matrix X~ such that:", SZ).move_to([LX, 1.8, 0], aligned_edge=LEFT)
        math = self.ext_math(42).move_to([0, 0.95, 0])
        return t1, e1a, e1b, math

    def ext_math(self, size=42):
        """X W + b = X~ W~   (tildes are drawn by hand: the unicode combining tilde renders badly)."""
        X = MK(f'<span foreground="{MINT}">X</span>', size, MINT)
        W = MK(f'<span foreground="{WCOL}">W</span>', size, WCOL)
        b = MK(f'<span foreground="{BLUE}">b</span>', size, BLUE)
        rhs = VGroup(TM(f'<span foreground="{MINT}">X~</span>', size, MINT),
                     TM(f'<span foreground="{WCOL}">W~</span>', size, WCOL)).arrange(RIGHT, buff=0.2)
        row = VGroup(X, W, MK("+", size, FG), b, MK("=", size, FG), rhs).arrange(RIGHT, buff=0.26)
        return row

    # ==================================================================================
    # Beat 10 - implicit bias: the bias is just one more column of X and one more row of W
    # ==================================================================================
    def beat_10_implicit_bias(self):
        if "b9" not in self.shared:               # standalone entry point: rebuild the end of beat 9
            t1_, e1a_, e1b_, math_ = self.ext_top()
            self.add(t1_, e1a_, e1b_, math_)
            self.shared["b9"] = dict(t1=t1_, e1a=e1a_, e1b=e1b_, math=math_, rest=VGroup())
        d = self.shared.pop("b9")
        t1, e1a, e1b, math, rest = d["t1"], d["e1a"], d["e1b"], d["math"], d["rest"]

        SYM, ENT = 38, 24
        EX, EYC = -6.6, -1.05                    # left edge / height of the working equation

        def xs_(i, j=None):
            sub = "" if j is None else f"<sub>{j}</sub>"
            return f'<span foreground="{MINT}">X<sup>({i})</sup>{sub}</span>'

        def ws_(sub=""):
            return f'<span foreground="{WCOL}">W{f"<sub>{sub}</sub>" if sub != "" else ""}</span>'

        def bs_(sub=""):
            return f'<span foreground="{BLUE}">b{f"<sub>{sub}</sub>" if sub != "" else ""}</span>'

        def E(markup, size=ENT):
            return MK(markup, size, FG)

        def cvec(*cells, vgap=0.2):
            return Mat([[c] for c in cells], vgap=vgap)

        def sym_(letter, color):
            return MK(f'<span foreground="{color}">{letter}</span>', SYM, color)

        def op(s):
            return MK(s, SYM, FG)

        def grid3(a, b_, c, d, size=ENT, hgap=0.34):
            """a ⋯ b / ⋮ ⋱ ⋮ / c ⋯ d  as a bracketed 3 x 3 matrix"""
            return Mat([[E(a, size), hdots(), E(b_, size)], [vdots(), ddots(), vdots()],
                        [E(c, size), hdots(), E(d, size)]], hgap=hgap, vgap=0.2)

        # ---- the explicit states of the equation (each builds fresh mobjects) ------------
        lin = lambda i: f"{xs_(i, 1)}{ws_(1)} + … + {xs_(i, 'M')}{ws_('M')} + {bs_()}"
        vec = lambda i: f"{xs_(i)}{ws_()} + {bs_()}"
        ssum = lambda i, l: f"Σ<sub>j</sub> {xs_(i, 'j')}{ws_('j' + l)} + {bs_(l)}"

        def state(name):
            S = dict(X=sym_("X", MINT), W=sym_("W", WCOL), plus=op("+"), b=sym_("b", BLUE), eq=op("="))
            if name == "A":
                return S
            S["X"] = cvec(E(xs_(1)), vdots(), E(xs_("N")))
            S["out"] = cvec(E(vec(1)), vdots(), E(vec("N")))
            if name == "B":
                return S
            S["b"] = cvec(E(bs_()), vdots(), E(bs_()))
            if name == "B2":
                return S
            S["X"] = grid3(xs_(1, 1), xs_(1, "M"), xs_("N", 1), xs_("N", "M"))
            S["W"] = cvec(E(ws_(1)), vdots(), E(ws_("M")))
            S["out"] = cvec(E(lin(1)), vdots(), E(lin("N")))
            if name == "C1":
                return S
            S["out"] = cvec(E(vec(1)), vdots(), E(vec("N")))
            if name == "C2":
                return S
            S["W"] = grid3(ws_("11"), ws_("1k"), ws_("M1"), ws_("Mk"))
            S["b"] = grid3(bs_(1), bs_("k"), bs_(1), bs_("k"))
            S["out"] = grid3(ssum(1, "1"), ssum(1, "k"), ssum("N", "1"), ssum("N", "k"), size=19, hgap=0.3)
            if name == "D1":
                return S
            S["out"] = cvec(E(vec(1)), vdots(), E(vec("N")))
            return S                                                     # D2

        ORDER = ["X", "W", "plus", "b", "eq", "out"]

        def row_targets(S, y=EYC, with_rhs=None):
            """Lay the parts out left to right, anchored at EX; returns the dict of placed targets."""
            parts = [S[k] for k in ORDER if k in S]
            if with_rhs is not None:
                parts.append(with_rhs)
            g = VGroup(*parts).arrange(RIGHT, buff=0.3)
            if g.width > 13.3:
                g.scale(13.3 / g.width)
            g.move_to([0.0, y, 0])                      # centred: grows to both sides
            return S

        cur = dict(X=math[0], W=math[1], plus=math[2], b=math[3], eq=math[4])
        rhs = math[5]

        def morph(name, y=EYC, run=1.5, extra=()):
            new = state(name)
            row_targets(new, y)
            anims, swap = [], {}
            for k, m in new.items():
                if k not in cur:
                    cur[k] = m
                    anims.append(FadeIn(m, shift=LEFT * 0.15))
                elif k in ("plus", "eq"):
                    anims.append(Transform(cur[k], m))               # just a symbol sliding along
                else:                                                # cross-fade: no scrambled glyphs
                    anims.append(FadeTransform(cur[k], m, stretch=False))
                    swap[k] = m
            self.play(*anims, *extra, run_time=run)
            cur.update(swap)

        # ---- 10.1  title 1 / explanation 1 move to the top; the equation settles lower left ----
        ttl = MK("<b>Simplified Linear Model</b>", 46).move_to([0, 3.4, 0])
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).move_to([0, 2.95, 0])
        ne = VGroup(TM("Consider how to construct a new weight matrix, W~, and", 28),
                    TM("new input matrix X~ such that:", 28)).arrange(DOWN, buff=0.14).move_to([0, 2.15, 0])
        S0 = state("A")
        tgt = VGroup(*[S0[k] for k in ORDER if k in S0], rhs.copy()).arrange(RIGHT, buff=0.3)
        tgt.move_to([0.0, EYC, 0])
        self.play(Transform(t1, ttl), Transform(VGroup(e1a, e1b), ne), FadeIn(rule),
                  FadeOut(rest),
                  *[Transform(cur[k], S0[k]) for k in cur], rhs.animate.move_to(tgt[-1].get_center()),
                  run_time=2.0)
        hard_remove(self, rest)
        self.next_slide()

        # ---- 10.2  the right-hand side goes ---------------------------------------------------
        self.play(FadeOut(rhs), run_time=0.8)
        hard_remove(self, rhs)
        self.next_slide()

        # ---- 10.3  X becomes a column of N inputs; the output vector appears -----------------------
        morph("B", run=1.6)
        self.next_slide()

        # ---- 10.4  b becomes a vector of N copies ----------------------------------------------
        morph("B2", run=1.3)
        self.next_slide()

        # ---- 10.5  N rows, M columns; the outputs as linear combinations, then vectorised -----------
        morph("C1", run=1.8)
        self.next_slide()
        morph("C2", run=1.5)
        self.next_slide()

        # ---- 10.6  several outputs: W and b grow columns -----------------------------------------
        morph("D1", run=1.8)
        self.next_slide()
        morph("D2", run=1.5)
        self.next_slide()

        # ---- 10.7  only the equation stays; it settles at the centre left -------------------------
        eq_all = VGroup(*[cur[k] for k in ORDER])
        self.play(FadeOut(t1), FadeOut(e1a), FadeOut(e1b), FadeOut(rule),
                  eq_all.animate.shift(UP * (0.0 - EYC)), run_time=1.6)
        hard_remove(self, t1, e1a, e1b, rule)
        self.next_slide()

        # ---- 10.8  the right-hand side and the bias term go ---------------------------------------
        gone = VGroup(cur["out"], cur["eq"], cur["plus"], cur["b"])
        self.play(FadeOut(gone), run_time=1.0)
        hard_remove(self, gone)
        self.next_slide()

        # ============== from here on the matrices are drawn as blocks ===============================
        GRAY, XW_, XH, GAPR = "#3b4660", 0.62, 2.4, 0.16
        DARK = BG
        COLORS = ["#ff86c8", "#a3e635", "#ff8a65"]            # pink, lime, coral: unused so far

        def blk(label, w, h, fill=GRAY, tc=FG, size=22):
            r = Rectangle(width=w, height=h, stroke_color=MUTED, stroke_width=2).set_fill(fill, 0.95)
            lab = MK(label, size, tc).move_to(r.get_center())
            return VGroup(r, lab)

        def xcols():
            ents = VGroup(blk("x<sub>1</sub>", XW_, XH), blk("x<sub>2</sub>", XW_, XH), hdots(),
                          blk("x<sub>M</sub>", XW_, XH)).arrange(RIGHT, buff=GAPR)
            lb, rb = bracket_pair(ents)
            return VGroup(ents, lb, rb)

        def wrows():
            ents = VGroup(blk("W<sub>1</sub>", 2.0, 0.6), blk("W<sub>2</sub>", 2.0, 0.6), vdots(),
                          blk("W<sub>M</sub>", 2.0, 0.6)).arrange(DOWN, buff=0.17)
            lb, rb = bracket_pair(ents)
            return VGroup(ents, lb, rb)

        def at(m, x, y=0.0):
            return m.move_to([x, y, 0])

        # ---- 10.9  X becomes columns, then W rows ---------------------------------------------------
        xg, wg = xcols(), wrows()
        eqs = op("=")
        gap = 0.3
        dxc = XW_ + GAPR                                       # X grows to the right by this much (10.12)
        # the widest layout (10.11, with the bias block on the left) is centred on the screen ...
        total = xg.width + gap + wg.width + gap + op("+").width + gap + 2.0 + gap + eqs.width + gap + 1.5
        EX = -total / 2
        # ... and the final layout (10.12) is narrower, so it is re-centred as it forms
        fin_total = xg.width + dxc + gap + wg.width + gap + eqs.width + gap + 1.5
        DELTA = -fin_total / 2 - EX
        x = EX
        at(xg, x + xg.width / 2)
        x += xg.width + gap
        at(wg, x + wg.width / 2)
        self.play(FadeTransform(cur["X"], xg, stretch=False),
                  cur["W"].animate.move_to([wg.get_left()[0] + cur["W"].width / 2, wg.get_center()[1], 0]),
                  run_time=1.6)                                   # W glides out of X's way
        self.next_slide()
        self.play(FadeTransform(cur["W"], wg, stretch=False), run_time=1.6)
        self.next_slide()
        x_ents, w_ents = xg[0], wg[0]
        wX0, wW = xg.width, wg.width

        # equals sign and the (still empty) column of products on the right
        PW, PH = 1.5, 1.0                                       # chunky, closer to square
        PY = [2.7, 1.35, 0.0, -1.35, -2.7]

        def p_item(i, label, color):
            r = Rectangle(width=PW, height=PH, stroke_color=MUTED, stroke_width=2).set_fill(color, 0.95)
            return VGroup(r, MK(label, 22, DARK).move_to(r.get_center()))

        def plus_at(y, sx):
            return MK("+", 24, MUTED).move_to([sx, y, 0])

        def L1():
            x = EX + wX0 + gap + wW + gap
            e_x = x + eqs.width / 2
            return dict(eq=e_x, sx=e_x + eqs.width / 2 + gap + PW / 2)

        pos = L1()
        eqs.move_to([pos["eq"], 0, 0])
        sx = pos["sx"]

        # ---- 10.10  pair up column i of X with row i of W and add their product ------------------------
        prods, pluses = {}, {}
        for n, (idx, lab, ci) in enumerate([(0, "1", 0), (1, "2", 1), (3, "M", 2)]):
            col = COLORS[ci]
            xr, wr = x_ents[idx], w_ents[idx]
            item = p_item(n, f"x<sub>{lab}</sub>W<sub>{lab}</sub>", col)
            item.move_to([sx, PY[idx], 0])
            anims = [xr[0].animate.set_fill(col, 0.95), wr[0].animate.set_fill(col, 0.95),
                     xr[1].animate.set_color(DARK), wr[1].animate.set_color(DARK)]
            self.play(*anims, run_time=0.8)
            tmps = [TransformFromCopy(xr[0], item[0].copy()), TransformFromCopy(wr[0], item[0].copy())]
            extra = []
            if n == 0:
                extra.append(FadeIn(eqs))
            if idx == 3:
                dots = vdots().move_to([sx, PY[2], 0])
                extra.append(FadeIn(dots))
                prods["dots"] = dots
            elif idx == 1:
                pl1 = plus_at(0.5 * (PY[0] + PY[1]), sx)
                extra.append(FadeIn(pl1))
                pluses["1"] = pl1
            self.play(*tmps, FadeIn(item[1]), *extra, run_time=1.2)
            self.remove(*[t.mobject for t in tmps])
            self.add(item)
            prods[idx] = item
            self.next_slide()

        # ---- 10.11  the bias matrix returns: first on the left, then in the column -----------------------
        BW_, BH_ = 2.0, XH
        b_lhs = VGroup(Rectangle(width=BW_, height=BH_, stroke_color=MUTED, stroke_width=2
                                 ).set_fill("#3b6fb0", 0.95), MK("B", 30, FG))
        plus_l = op("+")
        x = EX + wX0 + gap + wW + gap
        plus_l.move_to([x + plus_l.width / 2, 0, 0])
        x += plus_l.width + gap
        b_lhs.move_to([x + BW_ / 2, 0, 0])
        x += BW_ + gap
        dx2 = (x + eqs.width / 2) - eqs.get_center()[0]
        right_side = VGroup(eqs, *prods.values(), pluses["1"])
        self.play(right_side.animate.shift(RIGHT * dx2), FadeIn(plus_l), FadeIn(b_lhs), run_time=1.5)
        sx += dx2
        pb_item = p_item(4, "B", "#3b6fb0")
        pb_item[1].set_color(FG)
        pb_item.move_to([sx, PY[4], 0])
        pl4 = plus_at(0.5 * (PY[3] + PY[4]), sx)
        tmp = TransformFromCopy(b_lhs[0], pb_item[0].copy())
        self.play(tmp, FadeIn(pb_item[1]), FadeIn(pl4), run_time=1.2)
        self.remove(tmp.mobject)
        self.add(pb_item)
        self.next_slide()

        # ---- 10.12  the bias block splits into a column for X and a row for W ---------------------------
        q_col = blk("?", XW_, XH, GRAY, FG, 28)
        q_row = blk("?", 2.0, 0.6, GRAY, FG, 28)
        dxc = XW_ + GAPR                                       # X grows to the right by this much
        dyr = 0.6 + 0.17                                       # W grows downwards by this much
        q_col.move_to([x_ents[3].get_center()[0] + XW_ + GAPR + DELTA, 0, 0])
        # new W: every row moves up by half the growth, plus the extra row at the bottom
        w_new_rows = [r.copy().shift(RIGHT * (dxc + DELTA) + UP * dyr / 2) for r in w_ents]
        q_row.move_to([w_new_rows[3].get_center()[0], w_new_rows[3].get_bottom()[1] - 0.17 - 0.3, 0])
        lbn, rbn = bracket_pair(VGroup(*w_new_rows, q_row))
        # the equals sign and the products slide left now that the bias no longer sits on the left
        eq_x3 = EX + DELTA + wX0 + dxc + gap + wW + gap + eqs.width / 2
        dx3 = eq_x3 - eqs.get_center()[0]
        w_extra = q_row
        copy_row = TransformFromCopy(b_lhs, q_row)
        right_all = VGroup(eqs, *prods.values(), pluses["1"], pb_item, pl4)
        self.play(ReplacementTransform(b_lhs, q_col), copy_row, FadeOut(plus_l),
                  xg[0].animate.shift(RIGHT * DELTA), xg[1].animate.shift(RIGHT * DELTA),
                  xg[2].animate.shift(RIGHT * (dxc + DELTA)),
                  *[r.animate.shift(RIGHT * (dxc + DELTA) + UP * dyr / 2) for r in w_ents],
                  Transform(wg[1], lbn), Transform(wg[2], rbn),
                  right_all.animate.shift(RIGHT * dx3), run_time=2.0)
        self.remove(copy_row.mobject)
        self.add(q_row)
        hard_remove(self, plus_l)
        x_extra = q_col
        sx += dx3
        self.next_slide()

        # ---- 10.13  the two mystery vectors and the bias block come to the front -----------------------
        overlay = Rectangle(width=16, height=9, stroke_width=0).set_fill(DARK, 0.0)
        self.add(overlay)
        bq_c = blk("?", 0.9, 2.2, GRAY, FG, 34)
        bq_r = blk("?", 2.2, 0.9, GRAY, FG, 34)
        bq_b = blk("B", 2.2, 2.2, "#3b6fb0", FG, 34)
        bq_e = op("=")
        VGroup(bq_c, bq_r, bq_e, bq_b).arrange(RIGHT, buff=0.75).move_to(ORIGIN)
        flyers = [TransformFromCopy(x_extra, bq_c), TransformFromCopy(w_extra, bq_r),
                  TransformFromCopy(pb_item, bq_b)]
        self.play(overlay.animate.set_fill(DARK, 0.9), *flyers, FadeIn(bq_e), run_time=1.8)
        self.remove(*[f.mobject for f in flyers])
        self.add(bq_c, bq_r, bq_b)
        self.next_slide()

        # ---- 10.13b  B fades to its true values: every row is the same row of biases ---------------------
        b_true = grid3(bs_(1), bs_("k"), bs_(1), bs_("k"), size=30, hgap=0.5).move_to(bq_b.get_center())
        self.play(FadeTransform(bq_b, b_true, stretch=False), run_time=1.3)
        bq_b = b_true
        self.next_slide()

        # ---- 10.14  the mystery vectors are a column of ones and one row of the bias ---------------------
        BFILL = "#3b6fb0"

        def solid(content, w, h, fill):
            r = Rectangle(width=w, height=h, stroke_color=MUTED, stroke_width=2).set_fill(fill, 0.95)
            return VGroup(r, content.move_to(r.get_center()))

        def ones_blk(w, h, size, vgap):
            return solid(cvec(MK("1", size, FG), vdots(), MK("1", size, FG), vgap=vgap).ents, w, h, GRAY)

        def brow_blk(w, h, size, hgap):
            ents = Mat([[MK("b<sub>1</sub>", size, FG), hdots(), MK("b<sub>k</sub>", size, FG)]], hgap=hgap).ents
            return solid(ents, w, h, BFILL)

        ones = ones_blk(0.9, 2.2, 36, 0.4).move_to(bq_c.get_center())
        brow = brow_blk(2.2, 0.9, 34, 0.4).move_to(bq_r.get_center())
        self.play(FadeTransform(bq_c, ones, stretch=False), FadeTransform(bq_r, brow, stretch=False), run_time=1.5)
        bq_c, bq_r = ones, brow
        self.next_slide()

        # ---- 10.15  they return to X and W; everything else fades back in -----------------------------
        ones_slot = ones_blk(XW_, XH, 28, 0.5).move_to(x_extra.get_center())
        brow_slot = brow_blk(2.0, 0.6, 26, 0.32).move_to(w_extra.get_center())
        back_b = pb_item.copy()
        self.play(FadeOut(overlay), FadeOut(bq_e), FadeOut(x_extra), FadeOut(w_extra),
                  FadeTransform(bq_c, ones_slot, stretch=False), FadeTransform(bq_r, brow_slot, stretch=False),
                  Transform(bq_b, back_b), run_time=1.8)
        bq_c, bq_r = ones_slot, brow_slot
        self.remove(bq_b)
        hard_remove(self, overlay, bq_e, x_extra, w_extra)
        self.next_slide()

        # ---- 10.16  X and W get their tildes ----------------------------------------------------------
        lab_x = TM("X~", 46, MINT)
        lab_w = TM("W~", 46, WCOL)
        xs_box = VGroup(xg, bq_c)
        ws_box = VGroup(wg, bq_r)
        lab_x.move_to([0.5 * (xg.get_left()[0] + bq_c.get_right()[0] + 0.2), xs_box.get_top()[1] + 0.55, 0])
        lab_w.move_to([wg.get_center()[0], ws_box.get_top()[1] + 0.55, 0])
        self.play(FadeIn(lab_x, shift=DOWN * 0.1), FadeIn(lab_w, shift=DOWN * 0.1), run_time=1.2)
        self.next_slide()

        # ---- leave a clean screen for beat 11 ------------------------------------------------------
        self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=1.0)
        self.clear()

    # ==================================================================================
    # Beat 11 - the same idea in pictures: a plane through the origin that fits a line with an intercept
    # ==================================================================================
    def beat_11_bias_visualization(self):
        # data: a line that clearly does NOT pass through the origin
        XD = np.array([1.0, 1.8, 2.5, 3.2, 4.0, 4.8, 5.5, 6.3, 7.0, 7.8, 8.5, 9.3])
        rng = np.random.default_rng(3)
        YD = 0.62 * XD + 3.1 + rng.normal(0.0, 0.28, len(XD))
        W0 = float((XD * YD).sum() / (XD ** 2).sum())           # best slope for a line through the origin
        W1S, W2S = (float(v) for v in np.polyfit(XD, YD, 1))    # best (slope, intercept)
        SLOPE0 = 1.5                                            # the first guess

        # box coordinates: x in [0, 10] -> [-1, 1];  the new axis x2 in [0, 2] -> [-1, 1];  y in [0, 10] -> [-1, 1]
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=0.0, cy=-0.45, k=1.25)
        w1t, w2t, x2t, grow = ValueTracker(SLOPE0), ValueTracker(0.0), ValueTracker(0.0), ValueTracker(0.001)

        def pos():
            return np.column_stack([XD / 5 - 1, np.full(len(XD), x2t.get_value() - 1), YD / 5 - 1])

        def front_line():
            """the model while it is still a line: y = w1 x on the x2 = 0 face"""
            w1 = max(w1t.get_value(), 1e-3)
            xs = np.array([0.0, min(10.0, 10.0 / w1)])
            return np.column_stack([xs / 5 - 1, np.full(2, -1.0), w1 * xs / 5 - 1])

        def plane_z(X, Y):
            x, x2 = (np.asarray(X) + 1) * 5, np.asarray(Y) + 1
            return np.clip((w1t.get_value() * x + w2t.get_value() * x2) / 5 - 1, -1.0, 1.0)

        def cut_line():
            """where the model plane crosses the plane x2 = 1"""
            xs = np.linspace(0.0, 10.0, 80)
            z = (w1t.get_value() * xs + w2t.get_value()) / 5 - 1
            ok = np.abs(z) <= 1.0
            if ok.sum() < 2:
                return np.array([[-1.0, 0.0, -1.0], [-1.0, 0.0, -1.0]])
            return np.column_stack([xs[ok] / 5 - 1, np.zeros(ok.sum()), z[ok]])

        box = Box3D(st, along=True, xlab=("x", 0.42, 28), ylab=("x<sub>2</sub>", 0.42, 28), zlab=("y", 0.42, 28))
        lab_x1 = AxisLabel3D(st, MK("x<sub>1</sub>", 28, FG), (-1, -1, -1), (1, -1, -1), 0.42)
        box.add(lab_x1)                                  # replaces "x" once the second dimension appears
        pts = Scatter3D(st, pos, MINT, 0.07)
        line0 = ProjPath(st, front_line, BLUE, 5.5)
        sheet = Surface3D(st, plane_z, grow, n=10, lo="#1b3563", hi="#9ad1ff", alpha=0.5, edge_alpha=0.45,
                          yrange=(-1.0, 1.0))
        vplane = ProjPoly(st, lambda: np.array([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], dtype=float),
                          PURPLE, 0.22, 0.9, 2.0)
        cut_glow = ProjPath(st, cut_line, GOLD, 13, opacity=0.25)
        cut = ProjPath(st, cut_line, GOLD, 5.5)
        box.add(pts, line0)
        box.insert_surface(sheet)
        box.insert_surface(vplane)
        box.add(cut_glow, cut)
        set_vis(box, 0)
        self.add(box)

        # ---- the model equation across the top (left edge fixed, so nothing jumps) ---------------------
        EQX, EQY, ES = -3.1, 3.3, 36
        one = lambda: MK("<b>1</b>", ES, FG)

        def num(v):
            return MK(f"{v:.2f}".replace("-", "−"), ES, WCOL)

        def Xs():
            return MK(f'<span foreground="{MINT}">X</span>', ES, MINT)

        def Ws(sub=""):
            return MK(f'<span foreground="{WCOL}">W{f"<sub>{sub}</sub>" if sub else ""}</span>', ES, WCOL)

        def eq_group(mode, w1=0.0, w2=0.0):
            head = MK("ŷ =", ES, FG)
            if mode == "sym":
                parts = [head, Xs(), Ws()]
            elif mode == "num":
                parts = [head, Xs(), num(w1)]
            elif mode == "row_num":
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), num(w1)]
            elif mode == "row_vec":
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), Mat([[Ws(1)], [Ws(2)]], vgap=0.12)]
            else:                                                       # "row_live"
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), Mat([[num(w1)], [num(w2)]], vgap=0.12)]
            g = VGroup(*parts).arrange(RIGHT, buff=0.22)
            return g.move_to([0.0, EQY, 0.0])               # always centred above the plot

        # ---- 11.1  one centred plot of data that obviously needs an intercept ---------------------------
        self.play(*fade3d(box.now + [box.lab_z, pts], 1.0), run_time=1.6)
        self.next_slide()

        # ---- 11.2  a line through the origin, and the model it describes ---------------------------
        self.play(*fade3d([line0], 1.0), run_time=1.2)
        eq = eq_group("sym")
        self.play(FadeIn(eq, shift=DOWN * 0.1), run_time=1.0)
        self.next_slide()

        # ---- 11.3  W takes the slope of the line; the slope wiggles, then settles on the best fit ------------
        self.play(Transform(eq, eq_group("num", SLOPE0)), run_time=1.1)
        hard_remove(self, eq)
        live = Dyn(lambda: VGroup(eq_group("num", w1t.get_value())))
        self.add(live)
        self.next_slide()
        for target, rt in ((W0 + 0.55, 1.1), (W0 - 0.4, 1.6), (W0 + 0.15, 1.0), (W0, 0.8)):
            self.play(w1t.animate.set_value(target), run_time=rt)
        self.next_slide()

        # ---- 11.4  a third dimension appears underneath the plot ----------------------------------------
        self.play(az.animate.set_value(-0.62), el.animate.set_value(0.40),
                  st.k.animate.set_value(0.93), st.cy.animate.set_value(-0.7),
                  *fade3d([p for p in box.later], 1.0), *fade3d([box.lab_m], 0.0), *fade3d([lab_x1], 1.0),
                  run_time=2.8)
        self.next_slide()

        # ---- 11.5  X becomes [X 1]; the data move onto the plane x2 = 1; W becomes [W1 W2]; a plane ---------
        ghost = static_copy(live)
        live.kill(self)
        self.add(ghost)
        self.play(Transform(ghost, VGroup(eq_group("row_num", W0))), run_time=1.3)
        hard_remove(self, ghost)
        eq = eq_group("row_num", W0)                    # stays on screen while the points move
        self.add(eq)
        self.next_slide()
        self.play(x2t.animate.set_value(1.0), run_time=2.2)
        self.next_slide()
        self.play(Transform(eq, eq_group("row_vec")), run_time=1.3)
        self.next_slide()
        self.play(Transform(eq, eq_group("row_live", W0, 0.0)), run_time=1.0)
        hard_remove(self, eq)
        w1t.set_value(W0)
        live = Dyn(lambda: VGroup(eq_group("row_live", w1t.get_value(), w2t.get_value())))
        self.add(live)
        self.play(*fade3d([line0], 0.0), *fade3d([sheet], 1.0), grow.animate.set_value(1.0), run_time=2.4)
        self.next_slide()

        # ---- 11.6  slide the weights until the plane fits the data --------------------------------------
        self.play(w1t.animate.set_value(W1S), w2t.animate.set_value(W2S), run_time=3.6)
        self.next_slide()

        # ---- 11.7  the plane x2 = 1, and where our plane cuts through it --------------------------------
        self.play(*fade3d([vplane], 1.0), run_time=1.4)
        self.next_slide()
        self.play(*fade3d([cut_glow, cut], 1.0), run_time=1.2)
        self.next_slide()

        # ---- 11.8  look straight down the new axis: the cut is the line of best fit --------------------
        self.play(az.animate.set_value(0.0), el.animate.set_value(0.0),
                  st.k.animate.set_value(1.25), st.cy.animate.set_value(-0.45),
                  *fade3d([sheet] + [p for p in box.later], 0.0), run_time=3.0)
        self.next_slide()

        # ---- 11.9  a new slide: the derivation for X~ and W~ ---------------------------------------------
        live.kill(self)
        self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=1.0)
        self.clear()
        XT = f'<span foreground="{MINT}">X~</span>'
        WT = f'<span foreground="{WCOL}">W~</span>'
        B_ = f'<span foreground="{BLUE}">b</span>'

        header = T("Optimizing the simplified model", 46, FG, weight=BOLD).to_edge(UP, buff=0.45)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.18)
        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule), run_time=1.0)
        self.next_slide()

        model = TM(f"ŷ = {XT} {WT}", 42).move_to([-3.4, 2.1, 0])
        loss = VGroup(T("Loss =", 34, FG), make_frac(T("1", 26, FG), T("n", 26, FG)),
                      TM("(ŷ − y)<sup>T</sup>(ŷ − y)", 34)).arrange(RIGHT, buff=0.18).move_to([3.4, 2.1, 0])
        self.play(FadeIn(model, shift=UP * 0.1), FadeIn(loss, shift=LEFT * 0.15), run_time=1.1)
        self.next_slide()

        part = VGroup(make_frac(T("∂Loss", 32, FG), TM(f"∂{WT}", 32)), T("= 0", 36, FG)
                      ).arrange(RIGHT, buff=0.25).move_to([0, 0.7, 0])
        self.play(FadeIn(part, shift=UP * 0.1), run_time=1.0)
        self.next_slide()

        a1 = VGroup(make_frac(T("2", 26, FG), T("n", 26, FG)),
                    TM(f"{XT}<sup>T</sup>({XT} {WT} − y) = 0", 34)).arrange(RIGHT, buff=0.18).move_to([0, -0.55, 0])
        self.play(FadeIn(a1, shift=DOWN * 0.12), run_time=0.9)
        self.next_slide()
        a2 = TM(f"{XT}<sup>T</sup>{XT} {WT} = {XT}<sup>T</sup>y", 38).move_to([0, -1.65, 0])
        self.play(FadeIn(a2, shift=DOWN * 0.12), run_time=0.9)
        self.next_slide()
        a3 = VGroup(TM(f"{WT}* =", 42), TM(f"({XT}<sup>T</sup>{XT})<sup>−1</sup> {XT}<sup>T</sup> y", 42)
                    ).arrange(RIGHT, buff=0.22).move_to([0, -2.75, 0])
        box3 = SurroundingRectangle(a3, color=GOLD, buff=0.2, stroke_width=3)
        self.play(FadeIn(a3, shift=DOWN * 0.12), run_time=0.9)
        self.play(FadeIn(box3), run_time=0.7)
        self.next_slide()
        cap = TM(f"(the last entry of {WT}* is the bias {B_}*)", 24, MUTED).move_to([0, -3.6, 0])
        self.play(FadeIn(cap), run_time=0.8)
        self.next_slide()

    # ==================================================================================
    # Beat 12 - a quadratic model is still a LINEAR model (in x and x^2)
    # ==================================================================================
    def beat_12_quadratic_fit(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        XQ, Y0 = quad_data()
        PINK, LIME = "#ff86c8", "#a3e635"
        lin_m, lin_b = (float(v) for v in np.polyfit(XQ, Y0 + QB, 1))
        q2, q1, q0 = (float(v) for v in np.polyfit(XQ, Y0 + QB, 2))          # with the bias
        nw1, nw2 = (float(v) for v in np.linalg.lstsq(np.column_stack([XQ, XQ ** 2]), Y0, rcond=None)[0])
        PW1, PW2 = -0.35, 0.15                                                # where the plane starts

        # one window onto the data; sliding it is how the points and axes "shift"
        win = Win(0.0, 6.0, 4.5, 4.6, 7.5, 5.2)
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=0.0, cy=-0.95, k=1.05, half=(4.4, 2.4, 2.15))
        bt, dt = ValueTracker(1.0), ValueTracker(0.0)               # bias present (1 -> 0);  d = x^2 * dt
        qb, qw1, qw2 = ValueTracker(q0), ValueTracker(q1), ValueTracker(q2)    # the quadratic model
        pw1, pw2 = ValueTracker(PW1), ValueTracker(PW2)                         # the plane (no bias)
        d_lin, d_quad, d_curve = (ValueTracker(0.001) for _ in range(3))

        def pos():
            return win.n(XQ, dt.get_value() * XQ ** 2, Y0 + QB * bt.get_value())

        def plane_z(X, Y):
            x = win.x0.get_value() + np.asarray(X) * win.hx.get_value()
            d = win.d0.get_value() + np.asarray(Y) * win.hd.get_value()
            return np.clip((pw1.get_value() * x + pw2.get_value() * d - win.y0.get_value())
                           / win.hy.get_value(), -1.0, 1.0)

        box = Box3D(st, along=True, xlab=("x", 0.42, 28), ylab=("x²", 0.42, 28), zlab=("y", 0.42, 28))
        ax_x = ProjPath(st, lambda: win.axis("x"), MUTED, 2.6)
        ax_y = ProjPath(st, lambda: win.axis("y"), MUTED, 2.6)
        ax_d = ProjPath(st, lambda: win.axis("d"), MUTED, 2.6)
        lin_fn = win_curve(win, lambda x: lin_m * x + lin_b, -4.6, 4.6, d_lin)
        lin_path = ProjPath(st, lin_fn, BLUE, 5.5)
        lin_gray = ProjPath(st, win_curve(win, lambda x: lin_m * x + lin_b, -4.6, 4.6), MUTED, 4.5)
        quad_path = ProjPath(st, win_curve(win, lambda x: qb.get_value() + qw1.get_value() * x
                                           + qw2.get_value() * x ** 2, -4.6, 4.6, d_quad), ORANGE, 5.5)
        curve3 = ProjPath(st, win_curve(win, lambda x: pw1.get_value() * x + pw2.get_value() * x ** 2,
                                        -3.1, 3.1, d_curve, d_fn=lambda x: x ** 2), GOLD, 5.5)
        sheet = Surface3D(st, plane_z, ValueTracker(1.0), n=10, lo="#5b3210", hi="#ffc58a", edge="#ffe6cc",
                          alpha=0.55, edge_alpha=0.45)
        pts = Scatter3D(st, pos, MINT, 0.075)
        # the x and x^2 labels sit right at the ends of the (coloured) lines they name
        lab_x = EndLabel3D(st, T("x", 30, PINK), lambda: tuple(win.axis("x")))
        lab_d = EndLabel3D(st, T("x²", 30, FG), lambda: tuple(win.axis("d")))
        box.add(ax_x, ax_y, ax_d, lin_path, lin_gray, quad_path)
        box.insert_surface(sheet)
        box.add(curve3, pts, lab_x, lab_d)
        set_vis(box, 0)
        self.add(box)

        # ---- the equations (left edges fixed, so nothing jumps) -----------------------------------------
        EQY, LCX, QCX, NB = 2.85, -3.2, 3.2, (-3.0, 2.85)     # both models in one row, mirrored about x = 0

        def f2(v):
            return f"{v:.2f}".replace("-", "−")

        def ent(s, color=ORANGE, size=32):
            return MK(s, size, color)

        def eq_lin(color=BLUE):
            return MK("ŷ = x w + b", 34, color).move_to([LCX, EQY, 0])

        def num_markup(b, w1, w2):
            return f"ŷ = x · {f2(w1)} + x<sup>2</sup> · {f2(w2)} + {f2(b)}"

        NUM_W = MK(num_markup(q0, q1, q2), 34).width            # the numeric form is left-anchored so it
                                                                # never jumps; centred on QCX at the best fit

        def eq_quad(mode, b=0.0, w1=0.0, w2=0.0):
            if mode == "sym":
                g = MK("ŷ = x w<sub>1</sub> + x<sup>2</sup> w<sub>2</sub> + b", 34, ORANGE)
            elif mode == "num":
                g = MK(num_markup(b, w1, w2), 34, ORANGE)
                return place_left(g, QCX - NUM_W / 2, EQY)
            else:
                g = VGroup(MK("ŷ =", 34, ORANGE),
                           Mat([[ent("<b>1</b>"), ent("x"), ent("x<sup>2</sup>")]], hgap=0.3, color=ORANGE),
                           Mat([[ent("b")], [ent("w<sub>1</sub>")], [ent("w<sub>2</sub>")]], vgap=0.1,
                               color=ORANGE)).arrange(RIGHT, buff=0.2)
            return g.move_to([QCX, EQY, 0])

        def eq_nb(mode, w1=0.0, w2=0.0):
            row = Mat([[ent("x"), ent("x<sup>2</sup>")]], hgap=0.3, color=ORANGE)
            if mode == "sym":
                col = Mat([[ent("w<sub>1</sub>")], [ent("w<sub>2</sub>")]], vgap=0.1, color=ORANGE)
            else:
                col = Mat([[ent(f2(w1))], [ent(f2(w2))]], vgap=0.1, color=ORANGE)
            g = VGroup(MK("ŷ =", 34, ORANGE), row, col).arrange(RIGHT, buff=0.2)
            place_left(g, *NB)
            g.xm, g.x2m = row.ents[0], row.ents[1]
            return g

        NB = (-eq_nb("sym").width / 2, EQY)                   # the bias-free model sits centred above the plot

        base = box.now + [box.lab_z, ax_x, ax_y, pts]
        later = [p for p in box.later if p is not box.lab_b] + [ax_d, lab_d]

        # ---- 12.1  data from a quadratic ----------------------------------------------------------------
        self.play(*fade3d(base, 1.0), run_time=1.6)
        self.next_slide()

        # ---- 12.2  the MSE line: terrible -----------------------------------------------------------------
        set_vis(lin_path, 1.0)
        eq_l = eq_lin()
        self.play(d_lin.animate.set_value(1.0), FadeIn(eq_l, shift=DOWN * 0.1), run_time=1.8)
        self.next_slide()

        # ---- 12.3  the quadratic model and its best fit; then its parameters wiggle --------------------------
        set_vis(quad_path, 1.0)
        self.play(d_quad.animate.set_value(1.0), run_time=2.0)
        eq_q = eq_quad("sym")
        self.play(FadeIn(eq_q, shift=DOWN * 0.1), run_time=1.0)
        self.next_slide()
        num_static = eq_quad("num", q0, q1, q2)
        self.play(FadeTransform(eq_q, num_static), run_time=1.2)
        hard_remove(self, eq_q, num_static)
        live = Dyn(lambda: VGroup(eq_quad("num", qb.get_value(), qw1.get_value(), qw2.get_value())))
        self.add(live)
        self.next_slide()
        gray_eq = eq_lin(MUTED)
        for i, (db, d1, d2, rt) in enumerate([(0.9, -0.35, 0.22, 1.3), (-0.8, 0.3, -0.2, 1.8),
                                              (0.5, 0.2, 0.14, 1.4), (0.0, 0.0, 0.0, 1.1)]):
            extra = []
            if i == 0:                                   # the line sinks into the background
                extra = [*fade3d([lin_path], 0.0), *fade3d([lin_gray], 0.85), Transform(eq_l, gray_eq)]
            self.play(qb.animate.set_value(q0 + db), qw1.animate.set_value(q1 + d1),
                      qw2.animate.set_value(q2 + d2), *extra, run_time=rt)
        self.next_slide()
        ghost = static_copy(live)
        live.kill(self)
        self.add(ghost)
        eq_q = eq_quad("sym")
        self.play(FadeTransform(ghost, eq_q), run_time=1.2)
        hard_remove(self, ghost)
        self.next_slide()

        # ---- 12.4  the same model as a matrix product ---------------------------------------------------------
        mat = eq_quad("mat")
        self.play(FadeTransform(eq_q, mat), run_time=1.5)
        eq_q = mat
        self.next_slide()

        # ---- 12.5  the linear model goes; the quadratic model's equation slides to the centre -----------------
        self.play(*fade3d([quad_path, lin_gray], 0.0), FadeOut(eq_l), eq_q.animate.move_to([0.0, EQY, 0.0]),
                  run_time=1.4)
        self.next_slide()

        # ---- 12.5b  the data slide to the origin (the equation stays): no bias -------------------------------
        self.play(bt.animate.set_value(0.0), win.y0.animate.set_value(3.2), win.hy.animate.set_value(5.5),
                  run_time=2.4)
        self.next_slide()

        # ---- 12.6  the 1 leaves the x vector and the bias leaves the w vector ---------------------------------
        eq6 = eq_nb("sym")
        r_o, c_o, r_n, c_n = eq_q[1], eq_q[2], eq6[1], eq6[2]
        self.play(r_o.ents[0].animate.set_opacity(0), c_o.ents[0].animate.set_opacity(0),
                  Transform(eq_q[0], eq6[0]),
                  Transform(r_o.ents[1], r_n.ents[0]), Transform(r_o.ents[2], r_n.ents[1]),
                  Transform(r_o[1], r_n[1]), Transform(r_o[2], r_n[2]),
                  Transform(c_o.ents[1], c_n.ents[0]), Transform(c_o.ents[2], c_n.ents[1]),
                  Transform(c_o[1], c_n[1]), Transform(c_o[2], c_n[2]), run_time=1.5)
        hard_remove(self, eq_q)
        self.add(eq6)
        self.next_slide()

        # ---- 12.7  x in the formula = the x axis ------------------------------------------------------------------
        self.play(eq6.xm.animate.set_color(PINK), ax_x.animate.set_color(PINK),
                  *fade3d([box.lab_m], 0.0), *fade3d([lab_x], 1.0), run_time=0.8)   # label moves to the line
        b1 = SurroundingRectangle(eq6.xm, color=PINK, buff=0.1, stroke_width=3)
        b2 = SurroundingRectangle(lab_x.mob, color=PINK, buff=0.1, stroke_width=3)
        self.play(Create(b1), Create(b2), run_time=0.45)
        self.play(Uncreate(b1), Uncreate(b2), run_time=0.4)
        self.next_slide()

        # ---- 12.8  a third axis: x^2 ------------------------------------------------------------------------------
        self.play(az.animate.set_value(-0.62), el.animate.set_value(0.40), st.k.animate.set_value(0.9),
                  st.cy.animate.set_value(-0.62), *fade3d(later, 1.0), run_time=2.8)
        self.next_slide()
        self.play(eq6.x2m.animate.set_color(LIME), ax_d.animate.set_color(LIME),
                  lab_d.mob.animate.set_color(LIME), run_time=0.8)
        b1 = SurroundingRectangle(eq6.x2m, color=LIME, buff=0.1, stroke_width=3)
        b2 = SurroundingRectangle(lab_d.mob, color=LIME, buff=0.1, stroke_width=3)
        self.play(Create(b1), Create(b2), run_time=0.45)
        self.play(Uncreate(b1), Uncreate(b2), run_time=0.4)
        self.next_slide()

        # ---- 12.9  the points move to x^2 = x * x ----------------------------------------------------------------
        self.play(dt.animate.set_value(1.0), run_time=3.2)
        self.next_slide()

        # ---- 12.10  a plane is the model: slide it onto the best fit, then the curve through the points ---------
        self.play(*fade3d([sheet], 1.0), Transform(eq6, eq_nb("num", PW1, PW2)), run_time=1.4)
        hard_remove(self, eq6)
        live = Dyn(lambda: VGroup(eq_nb("num", pw1.get_value(), pw2.get_value())))
        self.add(live)
        self.next_slide()
        self.play(pw1.animate.set_value(nw1), pw2.animate.set_value(nw2), run_time=3.6)
        self.next_slide()
        set_vis(curve3, 1.0)
        self.play(d_curve.animate.set_value(1.0), run_time=2.4)
        self.next_slide()
        alpha_ = nw1 * win.hx.get_value() / win.hy.get_value()
        beta_ = nw2 * win.hd.get_value() / win.hy.get_value()
        az_e = float(np.arctan2(-beta_ / st.half[1], alpha_ / st.half[0]))
        if az_e > PI / 2:
            az_e -= PI
        elif az_e <= -PI / 2:
            az_e += PI
        self.play(az.animate.set_value(az_e), el.animate.set_value(0.0), st.k.animate.set_value(1.0),
                  st.cy.animate.set_value(-0.9), run_time=3.2)
        self.next_slide()

        # ---- 12.11  swing round to the plain x / y view: the curve we fitted is the parabola ----------------
        self.play(az.animate.set_value(0.0), el.animate.set_value(0.0), st.k.animate.set_value(1.05),
                  st.cy.animate.set_value(-0.95), *fade3d([sheet, ax_d, lab_d], 0.0), run_time=3.0)
        self.next_slide()
        live.kill(self)

    # ==================================================================================
    # Beat 13 - more and more features: under- and over-fitting
    # ==================================================================================
    def beat_13_high_degree_fit(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        XQ, Y0 = quad_data()
        # one cool-to-warm run for degrees 1-5 (a faded line stays readable), a punchy coral for degree 7
        COL = {1: "#5aa9ff", 2: "#7f8cff", 3: "#b684ff", 4: "#e784d6", 5: "#ffb347", 7: "#ff5d7a"}
        TEST = "#3b78f0"

        # ---- seven samples of a 5th-degree polynomial, a nudged copy, and fresh test samples ----------
        def poly5(t):                  # Chebyshev T5 (five proper wiggles) plus a slope and a bend
            t = np.asarray(t, dtype=float)
            return 1.5 * (16 * t ** 5 - 20 * t ** 3 + 5 * t) + 2.4 * t + 1.3 * t ** 2

        t_tr = np.array([-0.96, -0.74, -0.40, -0.05, 0.28, 0.62, 0.95])
        t_te = np.array([-0.85, -0.60, -0.22, 0.12, 0.45, 0.8, 0.9])
        BASE_Y = 5.7
        X_TR, X_TE = 3.0 * t_tr, 3.0 * t_te
        Y_TR = BASE_Y + poly5(t_tr)
        Y_TE = BASE_Y + poly5(t_te) + np.random.default_rng(2).normal(0.0, 0.3, 7) + 0.1

        def basis(t, d):
            return np.vander(np.asarray(t, dtype=float), d + 1, increasing=True)

        r_null = np.linalg.svd(basis(t_tr, 5).T)[2][-1]       # orthogonal to every polynomial of degree <= 5
        Y_P = Y_TR + 0.5 * np.sqrt(7.0) * r_null              # nudged: the degree-5 fit does not change at all
        coef = {d: np.linalg.lstsq(basis(t_tr, d), Y_TR, rcond=None)[0] for d in (1, 2, 3, 4, 5)}
        coef[7] = np.linalg.lstsq(basis(t_tr, 7), Y_P, rcond=None)[0]
        fx = {d: (lambda x, c=coef[d], d=d: basis(np.asarray(x) / 3.0, d) @ c) for d in coef}
        res_tr = {d: Y_P - fx[d](X_TR) for d in (5, 7)}
        res_te = {d: Y_TE - fx[d](X_TE) for d in (5, 7)}
        mse = {("tr", d): float(np.mean(res_tr[d] ** 2)) for d in (5, 7)}
        mse.update({("te", d): float(np.mean(res_te[d] ** 2)) for d in (5, 7)})
        KB = 2.6 / max(mse.values())
        print("[beat 13] MSE", {k: round(v, 3) for k, v in mse.items()})

        # ---- the 12 quadratic points morph onto the 7 polynomial points -----------------------------------
        assign = -np.ones(12, dtype=int)
        used = set()
        for j in np.argsort(X_TR):                              # each target claims its nearest free point
            free = [i for i in np.argsort(np.abs(XQ - X_TR[j])) if i not in used]
            assign[free[0]] = j
            used.add(int(free[0]))
        for i in range(12):
            if assign[i] < 0:
                assign[i] = int(np.argmin(np.abs(X_TR - XQ[i])))
        TX, TY = X_TR[assign], Y_TR[assign]

        win = Win(0.0, 3.2, 0.0, 4.6, 5.5, 1.0)
        sh, mo, pert = ValueTracker(0.0), ValueTracker(0.0), ValueTracker(0.0)

        def pos12():
            s = mo.get_value()
            return win.n((1 - s) * XQ + s * TX, 0.0, (1 - s) * (Y0 + QB * sh.get_value()) + s * TY)

        def ytr_now():
            return Y_TR + pert.get_value() * (Y_P - Y_TR)

        FULL, TOP, BARS = (0.0, -0.1, 1.45), (0.0, -0.6, 1.15), (-2.85, -0.1, 0.9)
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=FULL[0], cy=FULL[1], k=FULL[2], half=(4.0, 2.4, 2.15))

        def go(cfg):
            return [st.cx.animate.set_value(cfg[0]), st.cy.animate.set_value(cfg[1]),
                    st.k.animate.set_value(cfg[2])]

        def corner(cfg):
            return np.array([cfg[0] - cfg[2] * 4.0 + 0.25, cfg[1] + cfg[2] * 2.15 - 0.22, 0.0])

        box = Box3D(st, along=True, xlab=("x", 0.42, 28), ylab=("x²", 0.42, 28), zlab=("y", 0.42, 28))
        ax_x = ProjPath(st, lambda: win.axis("x"), MUTED, 2.6)
        ax_y = ProjPath(st, lambda: win.axis("y"), MUTED, 2.6)
        draws = {d: ValueTracker(0.001) for d in coef}
        paths = {d: ProjPath(st, win_curve(win, fx[d], -2.92, 2.92, draws[d]), COL[d], 5.0) for d in coef}
        err = {d: Residuals3D(st, lambda: win.n(X_TR, 0.0, ytr_now()),
                              lambda d=d: win.n(X_TR, 0.0, fx[d](X_TR)), COL[d], 3.5) for d in (5, 7)}
        err_te = {d: Residuals3D(st, lambda: win.n(X_TE, 0.0, Y_TE),
                                 lambda d=d: win.n(X_TE, 0.0, fx[d](X_TE)), COL[d], 3.5) for d in (5, 7)}
        pts12 = Scatter3D(st, pos12, MINT, 0.075)
        pts7 = Scatter3D(st, lambda: win.n(X_TR, 0.0, ytr_now()), MINT, 0.075)
        pts_te = Scatter3D(st, lambda: win.n(X_TE, 0.0, Y_TE), TEST, 0.075)
        box.add(ax_x, ax_y, *err.values(), *err_te.values(), *paths.values(), pts12, pts7, pts_te)
        set_vis(box, 0)
        self.add(box)

        # ---- the formulas across the top ----------------------------------------------------------------
        TOPY, TSZ = 2.7, 28
        XT_ = f'<span foreground="{MINT}">X~</span>'
        PH_ = f'<span foreground="{MINT}">φ(X)</span>'
        WS_ = f'<span foreground="{WCOL}">W</span>'
        PWR = ["1", "x", "x<sup>2</sup>", "x<sup>3</sup>", "x<sup>4</sup>", "x<sup>5</sup>"]

        def piece(key, kind, deg):
            sym = PH_ if kind == "phi" else XT_
            mk = (lambda s: MK(s, TSZ, FG)) if kind in ("phi", "lin") else (lambda s: TM(s, TSZ, FG))
            if key == "A":
                if kind == "lin":
                    return MK(f'ŷ = x <span foreground="{WCOL}">w</span> + <span foreground="{BLUE}">b</span>',
                              TSZ, FG)
                return mk(f"ŷ = {sym} {WS_}")
            if key == "B":
                return mk(f"{sym} = [{', '.join(PWR[:deg + 1])}]")
            return mk(f"{WS_}* = ({sym}<sup>T</sup>{sym})<sup>−1</sup> {sym}<sup>T</sup> y")

        def top_state(kinds, deg):
            parts = {k: piece(k, kinds[k], deg) for k in kinds}
            g = VGroup(*parts.values()).arrange(RIGHT, buff=0.65)
            fit_width(g, 12.4)
            g.move_to([0.0, TOPY, 0])                             # always centred on the screen
            return parts

        cur = {}

        def morph_top(kinds, deg, changed=(), rt=1.2, extra=()):
            new = top_state(kinds, deg)
            anims, finishers = [], []
            for k, tgt in new.items():
                if k not in cur:
                    anims.append(FadeIn(tgt, shift=DOWN * 0.1))
                elif k in changed:
                    # keep every term that stays; only the terms that change fade out / in
                    a, fin = diff_morph(self, cur[k], tgt)
                    anims += a
                    finishers.append(fin)
                else:
                    anims.append(Transform(cur[k], tgt))
            self.play(*anims, *extra, run_time=rt)
            for fin in finishers:
                fin()
            for k, tgt in new.items():
                if k not in cur or k in changed:
                    cur[k] = tgt

        # ---- the legend: a box that grows downward, one row per fit ---------------------------------------------
        LEG_W, LEG_ROW, LEG_PAD = 1.95, 0.31, 0.12

        def leg_rect(n, a):
            h = LEG_PAD + n * LEG_ROW
            r = Rectangle(width=LEG_W, height=h, stroke_color=MUTED, stroke_width=1.8)
            r.set_fill(BG, 0.88)
            return r.move_to(a + np.array([LEG_W / 2, -h / 2, 0.0]))

        def leg_entry(d, i, a):
            y = a[1] - LEG_PAD / 2 - LEG_ROW * (i + 0.5)
            ln = Line([a[0] + 0.16, y, 0], [a[0] + 0.56, y, 0], color=COL[d], stroke_width=5)
            lb = T(f"degree {d}", 18, FG).move_to([a[0] + 0.7, y, 0], aligned_edge=LEFT)
            return VGroup(ln, lb)

        base = box.now + [box.lab_z, ax_x, ax_y, pts12]

        # ---- 13.1  back to a 2-D plot (the quadratic data, no bias) ----------------------------------------------
        self.play(*fade3d(base, 1.0), run_time=1.6)
        self.next_slide()

        # ---- 13.2  the points move away from the origin; the window follows them ----------------------------
        self.play(sh.animate.set_value(1.0), win.y0.animate.set_value(7.8), run_time=2.4)
        self.next_slide()

        # ---- 13.3  now they are 7 samples of a 5th-degree polynomial -----------------------------------------------
        self.play(mo.animate.set_value(1.0), win.y0.animate.set_value(5.9), win.hy.animate.set_value(5.1),
                  win.hx.animate.set_value(3.6), run_time=3.0)
        set_vis(pts7, 1.0)
        box.remove(pts12)
        self.next_slide()

        # ---- 13.4  make room on top: the plot sinks, the linear model appears ------------------------------------
        self.play(*go(TOP), run_time=1.6)
        morph_top({"A": "lin"}, 1)
        self.next_slide()

        # ---- 13.5  X~ = [1, x];  yhat = X~ W;  the optimal W* -------------------------------------------------------
        morph_top({"A": "lin", "B": "xt"}, 1)
        morph_top({"A": "xt", "B": "xt"}, 1, changed=("A",), rt=1.2)
        self.next_slide()
        morph_top({"A": "xt", "B": "xt", "C": "xt"}, 1)
        self.next_slide()

        # ---- 13.6  the degree-1 fit: clearly wrong -----------------------------------------------------------------------
        set_vis(paths[1], 1.0)
        self.play(draws[1].animate.set_value(1.0), run_time=1.2)
        self.next_slide()

        # ---- 13.7  X~ -> [1, x, x^2];  then X~ -> phi(X) everywhere -------------------------------------------------
        morph_top({"A": "xt", "B": "xt", "C": "xt"}, 2, changed=("B",), rt=0.7)
        self.next_slide()
        morph_top({"A": "xt", "B": "phi", "C": "xt"}, 2, changed=("B",))
        hb = SurroundingRectangle(cur["B"], color=MINT, buff=0.12, stroke_width=3)
        self.play(Create(hb), run_time=0.45)
        self.next_slide()                                     # the box stays ...
        basis_t = T("Basis Expansion", 34, MINT, weight=BOLD).move_to([cur["B"].get_center()[0], 3.5, 0])
        self.play(FadeIn(basis_t, shift=DOWN * 0.1), run_time=0.9)
        self.next_slide()
        self.play(FadeOut(basis_t), Uncreate(hb), run_time=0.5)      # ... and goes with the text
        morph_top({"A": "phi", "B": "phi", "C": "phi"}, 2, changed=("A", "C"))
        self.next_slide()

        # ---- 13.8  the legend, then each higher-degree fit -----------------------------------------------------------
        anchor = corner(TOP)
        rect = leg_rect(1, anchor)
        entries = {1: leg_entry(1, 0, anchor)}
        self.play(FadeIn(rect), FadeIn(entries[1]), run_time=1.0)
        self.next_slide()

        def fit_step(d, rt=1.1):
            ds = [k for k in (1, 2, 3, 4, 5) if k < d]
            n = len(ds) + 1
            entries[d] = leg_entry(d, n - 1, anchor)
            set_vis(paths[d], 1.0)
            fades = [SetAlpha(paths[k], max(0.22, 1.0 - 0.3 * (d - k)), introducer=True,
                              suspend_mobject_updating=False) for k in ds]
            # the legend row grows in and the new curve starts drawing at the same time
            self.play(Transform(rect, leg_rect(n, anchor)), FadeIn(entries[d]),
                      draws[d].animate.set_value(1.0), *fades, run_time=rt)

        fit_step(2)
        self.next_slide()
        for d in (3, 4, 5):
            morph_top({"A": "phi", "B": "phi", "C": "phi"}, d, changed=("B",), rt=0.6)
            fit_step(d)
            self.next_slide()

        # ---- 13.9  keep only the degree-5 model; the plot fills the screen again ----------------------------------
        full_anchor = corner(FULL)
        new_rect = leg_rect(1, full_anchor)
        new_e5 = leg_entry(5, 0, full_anchor)
        self.play(*fade3d([paths[k] for k in (1, 2, 3, 4)], 0.0),
                  *[FadeOut(m) for m in cur.values()],
                  *[FadeOut(entries[k]) for k in (1, 2, 3, 4)],
                  Transform(rect, new_rect), Transform(entries[5], new_e5), *go(FULL), run_time=2.0)
        anchor = full_anchor
        self.next_slide()

        # ---- 13.10  nudge the points: the degree-5 fit stays, but it no longer has zero loss -------------------
        self.play(pert.animate.set_value(1.0), run_time=2.0)
        self.next_slide()

        # ---- 13.11  degree 7 interpolates everything ----------------------------------------------------------------
        entries[7] = leg_entry(7, 1, anchor)
        self.play(Transform(rect, leg_rect(2, anchor)), run_time=0.6)
        self.play(FadeIn(entries[7]), run_time=0.5)
        set_vis(paths[7], 1.0)
        self.play(draws[7].animate.set_value(1.0), win.y0.animate.set_value(5.9), win.hy.animate.set_value(5.3),
                  SetAlpha(paths[5], 0.75, introducer=True, suspend_mobject_updating=False), run_time=2.4)
        self.next_slide()

        # ---- 13.12  error bars (degree 7 has none) --------------------------------------------------------------------
        self.play(*fade3d([err[5]], 1.0), run_time=1.2)
        self.play(*fade3d([err[7]], 1.0), run_time=0.8)
        self.next_slide()

        # ---- 13.13  shift the plot over; the MSE bars ------------------------------------------------------------------
        BX, BW, DX, BASEY = {"tr": 2.95, "te": 5.35}, 0.7, 0.42, -0.9

        def make_bar(res, which, d):
            vals = res ** 2 / len(res)
            return StackBar(lambda v=vals: v, lambda: KB, lambda x=BX[which] + (-DX if d == 5 else DX): x,
                            BASEY, BW, [COL[d]] * 2, live=False)

        def grow_bars(errs, bars, rt=2.0, extra=()):
            flyers = [TransformFromCopy(errs[d][i], bars[d][i].copy()) for d in (5, 7) for i in range(7)]
            tmp = [f.mobject for f in flyers]
            self.play(*flyers, *extra, run_time=rt, rate_func=smooth)
            self.remove(*tmp)
            self.add(*bars.values())

        new_anchor = corner(BARS)
        leg = VGroup(rect, entries[5], entries[7])
        self.play(*go(BARS), ShiftBy(leg, new_anchor - anchor), run_time=1.8)
        anchor = new_anchor
        bars_tr = {d: make_bar(res_tr[d], "tr", d) for d in (5, 7)}
        lab_tr = T("MSE", 26, FG, weight=BOLD).move_to([BX["tr"], BASEY - 0.45, 0])
        grow_bars(err, bars_tr, extra=(FadeIn(lab_tr),))
        self.next_slide()

        # ---- 13.14  fade the error bars; new points from the same distribution -----------------------------------
        self.play(*fade3d([err[5], err[7]], 0.0), *fade3d([pts_te], 1.0), run_time=1.6)
        self.next_slide()

        # ---- 13.15  their error bars and bars; label both groups ---------------------------------------------------
        bars_te = {d: make_bar(res_te[d], "te", d) for d in (5, 7)}
        lab_te = T("Test MSE", 26, FG, weight=BOLD).move_to([BX["te"], BASEY - 0.45, 0])
        self.play(*fade3d([err_te[5], err_te[7]], 1.0), run_time=1.2)
        grow_bars(err_te, bars_te, extra=(FadeIn(lab_te),))
        self.next_slide()
        self.play(Transform(lab_tr, T("Train MSE", 26, FG, weight=BOLD).move_to([BX["tr"], BASEY - 0.45, 0])),
                  run_time=0.9)
        self.next_slide()

        # ---- 13.16  bars down, "overfitting", arrows at the degree-7 losses -----------------------------------------
        allbars = VGroup(*bars_tr.values(), *bars_te.values(), lab_tr, lab_te)
        self.play(ShiftBy(allbars, DOWN * 1.1), run_time=1.4)
        over = T("overfitting", 46, COL[7], weight=BOLD).move_to([4.05, 2.2, 0])
        self.play(FadeIn(over, shift=DOWN * 0.1), run_time=0.9)
        a1 = Arrow(over.get_bottom() + LEFT * 0.7 + DOWN * 0.1, bars_tr[7].get_top() + UP * 0.12, buff=0,
                   color=COL[7], stroke_width=5)
        a2 = Arrow(over.get_bottom() + RIGHT * 0.7 + DOWN * 0.1, bars_te[7].get_top() + UP * 0.12, buff=0,
                   color=COL[7], stroke_width=5)
        self.play(GrowArrow(a1), GrowArrow(a2), run_time=1.0)
        self.next_slide()

        # ---- 13.17  generalization: the degree-5 losses -----------------------------------------------------------------
        gen = T("generalization", 46, COL[5], weight=BOLD).move_to([4.05, 2.2, 0])
        b1 = Arrow(gen.get_bottom() + LEFT * 0.7 + DOWN * 0.1, bars_tr[5].get_top() + UP * 0.12, buff=0,
                   color=COL[5], stroke_width=5)
        b2 = Arrow(gen.get_bottom() + RIGHT * 0.7 + DOWN * 0.1, bars_te[5].get_top() + UP * 0.12, buff=0,
                   color=COL[5], stroke_width=5)
        self.play(FadeOut(over), FadeOut(a1), FadeOut(a2), run_time=0.7)
        self.play(FadeIn(gen, shift=DOWN * 0.1), run_time=0.8)
        self.play(GrowArrow(b1), GrowArrow(b2), run_time=1.0)
        self.next_slide()

    # ==================================================================================
    # Beat 14 - overfitting: training and test loss against the degree of the fit
    # ==================================================================================
    def beat_14_overfitting(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        D = OverfitData()
        COL = {1: "#5aa9ff", 2: "#7f8cff", 3: "#b684ff", 4: "#e784d6", 5: "#ffb347", 7: "#ff5d7a"}
        TEST = "#3b78f0"
        degs = list(D.degs)
        print("[beat 14] train", {d: round(D.tr[d], 3) for d in degs}, "test", {d: round(D.te[d], 3) for d in degs})

        HALF = (4.0, 2.4, 2.15)
        FULL, HEAD = (0.0, 0.2, 1.36), (0.0, -0.05, 1.2)             # (room under the "degree" label)
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        sd = Stage3D(az, el, -3.4, -0.1, 0.76, half=HALF)             # the data, to the side
        sl = Stage3D(az, el, 3.65, -0.1, 0.76, half=HALF)             # loss against degree
        wd = Win(0.0, 5.9, 0.0, 3.6, 5.3, 1.0)
        wl = Win(4.1, 0.95, 0.0, 3.9, 1.1, 1.0)

        # ---- the data plot ----------------------------------------------------------------------------------------
        bd = Box3D(sd, along=True, xlab=("x", 0.42, 28), ylab=("x²", 0.42, 28), zlab=("y", 0.42, 28))
        ax_x = ProjPath(sd, lambda: wd.axis("x"), MUTED, 2.6)
        ax_y = ProjPath(sd, lambda: wd.axis("y"), MUTED, 2.6)
        draws = {d: ValueTracker(0.001) for d in degs}
        paths = {d: ProjPath(sd, win_curve(wd, D.fx[d], -2.92, 2.92, draws[d]), COL[d], 5.0) for d in degs}
        pts_tr = Scatter3D(sd, lambda: wd.n(D.X_TR, 0.0, D.Y_P), MINT, 0.07)
        pts_te = Scatter3D(sd, lambda: wd.n(D.X_TE, 0.0, D.Y_TE), TEST, 0.07)
        bd.add(ax_x, ax_y, *paths.values(), pts_tr, pts_te)
        set_vis(bd, 0)
        self.add(bd)
        base_d = bd.now + [bd.lab_z, ax_x, ax_y, pts_tr, pts_te]

        # ---- the loss plot ------------------------------------------------------------------------------------------
        bl = Box3D(sl, along=True, xlab=("degree", 0.66, 28), ylab=("d", 0.42, 28), zlab=("loss", 0.42, 28))
        prog = ValueTracker(0.0)                                  # how many of the six degrees the lines have reached
        xs_deg = np.array(degs, dtype=float)

        def line_pts(vals):
            def fn():
                p = prog.get_value()
                k = min(int(np.floor(p + 1e-9)), len(xs_deg) - 1)
                fr = p - k
                px, py = list(xs_deg[:k + 1]), list(vals[:k + 1])
                if fr > 1e-6 and k < len(xs_deg) - 1:
                    px.append(xs_deg[k] + fr * (xs_deg[k + 1] - xs_deg[k]))
                    py.append(vals[k] + fr * (vals[k + 1] - vals[k]))
                return wl.n(px, 0.0, py)
            return fn

        line_tr = ProjPath(sl, line_pts([D.tr[d] for d in degs]), MINT, 4.5)
        line_te = ProjPath(sl, line_pts([D.te[d] for d in degs]), TEST, 4.5)
        dots_tr = [Scatter3D(sl, lambda d=d: wl.n([d], 0.0, [D.tr[d]]), MINT, 0.085) for d in degs]
        dots_te = [Scatter3D(sl, lambda d=d: wl.n([d], 0.0, [D.te[d]]), TEST, 0.085) for d in degs]
        ticks = {k: Tag3D(sl, T(str(k), 20, MUTED),
                          lambda k=k: np.array([wl.n(k, 0.0, 0.0)[0], -1.0, -1.0]), (0.0, -0.2))
                 for k in range(1, 11)}

        def leg_item(col, label):
            ln = Line(LEFT * 0.22, RIGHT * 0.22, color=col, stroke_width=5)
            return VGroup(ln, T(label, 20, FG)).arrange(RIGHT, buff=0.14)

        legend = VGroup(leg_item(MINT, "train loss"), leg_item(TEST, "test loss")
                        ).arrange(DOWN, buff=0.12, aligned_edge=LEFT)
        leg_tag = Tag3D(sl, legend, lambda: np.array([-0.58, -1.0, 0.76]))
        bl.add(line_tr, line_te, *dots_tr, *dots_te, *ticks.values(), leg_tag)
        set_vis(bl, 0)
        set_vis(line_tr, 1.0)
        set_vis(line_te, 1.0)
        self.add(bl)
        base_l = bl.now + [bl.lab_z, leg_tag] + [ticks[k] for k in range(1, 8)]

        # ---- 14.1  the data to the side, an empty loss plot beside it ---------------------------------------------
        self.play(*fade3d(base_d, 1.0), *fade3d(base_l, 1.0), run_time=1.0)
        self.next_slide()

        # ---- 14.2  one degree at a time: the fit on the data, a pair of points on the loss plot ----------------
        label = None
        for i, d in enumerate(degs):
            new_lab = T(f"degree {d}", 30, COL[d], weight=BOLD).move_to([-3.4, 1.95, 0])
            set_vis(paths[d], 1.0)
            anims = [draws[d].animate.set_value(1.0), prog.animate.set_value(float(i)),
                     *fade3d([dots_tr[i], dots_te[i]], 1.0)]
            anims += [SetAlpha(paths[k], max(0.22, 1.0 - 0.3 * (i - j)), introducer=True,
                               suspend_mobject_updating=False) for j, k in enumerate(degs[:i])]
            if label is None:
                anims.append(FadeIn(new_lab))
                label = new_lab
            else:
                anims.append(Transform(label, new_lab))
            self.play(*anims, run_time=0.9)
            self.next_slide()

        # ---- 14.3  the data goes away; the loss plot fills the screen -----------------------------------------
        self.play(*fade3d(base_d + list(paths.values()), 0.0), FadeOut(label),
                  sl.cx.animate.set_value(FULL[0]), sl.cy.animate.set_value(FULL[1]),
                  sl.k.animate.set_value(FULL[2]), run_time=2.0)
        hard_remove(self, bd, label)
        self.next_slide()

        # ---- 14.4  a dashed line at degree 5; then headroom and "stop here?" -------------------------------------
        gx = 5.0

        def ys_win():
            return np.linspace(wl.y0.get_value() - wl.hy.get_value(), wl.y0.get_value() + wl.hy.get_value(), 121)

        dash5 = Dash3D(sl, lambda: wl.n(np.full(121, gx), 0.0, ys_win()), n=24, frac=0.55, color=COL[5], width=4.0)
        stop = Tag3D(sl, T("stop here?", 42, COL[5], weight=BOLD),
                     lambda: np.array([wl.n(gx, 0.0, 0.0)[0], -1.0, 1.0]), (0.0, 0.5))
        bl.add(dash5, stop)
        set_vis(dash5, 0)
        set_vis(stop, 0)
        self.play(LaggedStart(*fade3d(list(dash5.submobjects), 1.0), lag_ratio=0.12), run_time=1.6)
        self.next_slide()
        self.play(sl.cx.animate.set_value(HEAD[0]), sl.cy.animate.set_value(HEAD[1]),
                  sl.k.animate.set_value(HEAD[2]), run_time=1.4)
        self.play(*fade3d([stop], 1.0), run_time=0.8)
        self.next_slide()

        # ---- 14.5  zoom out; dotted guesses for both lines (the test loss keeps climbing) -----------------------
        te7, tr7 = D.te[7], D.tr[7]
        slope = (D.te[7] - D.te[5]) / 2.0                      # the size of the last jump, per degree
        est_tr = Dash3D(sl, dense_line(wl, 7.0, tr7, 10.0, tr7), n=30, frac=0.3, color=MINT, width=5.0, dots=True)
        est_up = Dash3D(sl, dense_line(wl, 7.0, te7, 10.0, te7 + 3.0 * slope), n=30, frac=0.3, color=TEST,
                        width=5.0, dots=True)
        bl.add(est_tr, est_up)
        set_vis(est_tr, 0)
        set_vis(est_up, 0)
        self.play(wl.x0.animate.set_value(5.7), wl.hx.animate.set_value(5.4),
                  wl.y0.animate.set_value(1.25), wl.hy.animate.set_value(1.5),
                  *fade3d([ticks[k] for k in (8, 9, 10)], 1.0), run_time=2.0)
        self.play(LaggedStart(*fade3d(list(est_tr.submobjects), 1.0), lag_ratio=0.06),
                  LaggedStart(*fade3d(list(est_up.submobjects), 1.0), lag_ratio=0.06), run_time=2.2)
        self.next_slide()

        # ---- 14.6  ... or does it come back down?  a second guess, and a question mark ------------------------
        def down(x):
            return te7 * np.exp(-0.4 * (np.asarray(x) - 7.0))

        est_dn = Dash3D(sl, dense_curve(wl, down, 7.0, 10.0), n=30, frac=0.3, color=TEST, width=5.0, dots=True)
        mid_y = 0.5 * (te7 + 2.6 * slope + float(down(9.6)))
        qmark = Tag3D(sl, T("?", 84, GOLD, weight=BOLD), lambda: wl.n(9.6, 0.0, mid_y))
        bl.add(est_dn, qmark)
        set_vis(est_dn, 0)
        set_vis(qmark, 0)
        self.play(LaggedStart(*fade3d(list(est_dn.submobjects), 1.0), lag_ratio=0.06), run_time=1.8)
        self.play(*fade3d([qmark], 1.0), run_time=0.8)
        self.next_slide()

    # ==================================================================================
    # Beat 15 - regularisation, the idea: one 7th-degree fit, infinitely many 8th-degree ones
    # ==================================================================================
    def beat_15_regularization_intro(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        D = OverfitData()
        COL7, TEST = "#ff5d7a", "#3b78f0"
        BL_HI, BL_LO = "#6cc3ff", "#4f6cf2"                       # the 8th-degree family: one blue, graded slightly
        HI_C, LO_C, GRAY = "#ff8a3d", GOLD, "#7b859c"
        NF = len(D.fam_c)
        CT = D.fam_ctr                                             # the centre fit: smallest weights, smallest test loss
        print("[beat 15] test MSE", np.round(D.fam_te, 3), "sum|w|", np.round(D.fam_l1, 2), "centre", CT)
        assert int(np.argmin(D.fam_l1)) == CT and abs(int(np.argmin(D.fam_te)) - CT) <= 1, (CT,)
        assert D.fam_l1[0] > 1.2 * D.fam_l1[CT] and D.fam_te[0] > 3 * D.fam_te[CT]

        def yat(f, x):
            return float(f(np.array([x]))[0])

        FULL, SIDE, BARS = (0.0, -0.1, 1.45), (-2.4, -0.1, 1.0), (-2.85, -0.1, 0.9)
        WIDE, CBAR = (0.0, 1.3, 1.5), (-0.8, -0.1, 1.3)
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=FULL[0], cy=FULL[1], k=FULL[2], half=(4.0, 2.4, 2.15))
        XL, XR = 3.0 * D.T_L, 3.0 * D.T_R                        # the fits are drawn from just left of the first point
        win = Win(0.5 * (XL + XR), 5.25, 0.0, 0.5 * (XR - XL) + 0.3, 9.75, 1.0)

        def go(cfg, zs=1.0):
            return [st.cx.animate.set_value(cfg[0]), st.cy.animate.set_value(cfg[1]),
                    st.k.animate.set_value(cfg[2]), st.zs.animate.set_value(zs)]

        # ---- the picture's parts -----------------------------------------------------------------------------------
        box = Box3D(st, along=True, xlab=("x", 0.42, 28), ylab=("x²", 0.42, 28), zlab=("y", 0.42, 28))
        ax_x = ProjPath(st, lambda: win.axis("x"), MUTED, 2.6)
        ax_y = ProjPath(st, lambda: win.axis("y"), MUTED, 2.6)

        def fam_color(L):
            return interpolate_color(ManimColor(BL_LO), ManimColor(BL_HI), (L - min(D.fam_L)) / (max(D.fam_L) - min(D.fam_L)))

        CBS = color_gradient([ManimColor("#4f9dff"), ManimColor("#b57bff"), ManimColor("#ff5260")], 64)
        l1lo, l1hi = min(D.fam_l1), max(D.fam_l1)

        def wcol(i):
            return CBS[int(round((D.fam_l1[i] - l1lo) / (l1hi - l1lo) * 63))]

        d7, d_hi, d_lo = ValueTracker(0.001), ValueTracker(0.001), ValueTracker(0.001)
        dr = [ValueTracker(0.001) for _ in range(NF)]
        dw = [ValueTracker(0.001) for _ in range(NF)]
        p7 = ProjPath(st, win_curve(win, D.fx7_clean, XL, XR, d7), COL7, 5.0)
        gray = [ProjPath(st, win_curve(win, D.fam_fx[i], XL, XR), GRAY, 3.5) for i in range(NF)]
        col = [ProjPath(st, win_curve(win, D.fam_fx[i], XL, XR, dr[i]), fam_color(D.fam_L[i]), 4.0)
               for i in range(NF)]
        hi = ProjPath(st, win_curve(win, D.fam_fx[0], XL, XR, d_hi), HI_C, 5.0)
        lo = ProjPath(st, win_curve(win, D.fam_fx[CT], XL, XR, d_lo), LO_C, 5.0)
        wc = [ProjPath(st, win_curve(win, D.fam_fx[i], XL, XR, dw[i]), wcol(i), 5.5) for i in range(NF)]
        err_hi = Residuals3D(st, lambda: win.n(D.X_TE, 0.0, D.Y_TE),
                             lambda: win.n(D.X_TE, 0.0, D.fam_fx[0](D.X_TE)), HI_C, 3.5)
        err_lo = Residuals3D(st, lambda: win.n(D.X_TE, 0.0, D.Y_TE),
                             lambda: win.n(D.X_TE, 0.0, D.fam_fx[CT](D.X_TE)), LO_C, 3.5)
        pts_tr = Scatter3D(st, lambda: win.n(D.X_TR, 0.0, D.Y_TR), MINT, 0.075)
        pts_te = Scatter3D(st, lambda: win.n(D.X_TE, 0.0, D.Y_TE), TEST, 0.075)
        box.add(ax_x, ax_y, *gray, *col, p7, hi, lo, *wc, err_hi, err_lo, pts_tr, pts_te)
        set_vis(box, 0)
        self.add(box)

        # ---- the legend: bottom right, a box that grows downward ---------------------------------------------------
        LEG_W, LEG_ROW, LEG_PAD = 1.95, 0.31, 0.12

        def corner_r(cfg):
            return np.array([cfg[0] + cfg[2] * 4.0 - 0.25 - LEG_W,
                             cfg[1] - cfg[2] * 2.15 + 0.22 + LEG_PAD + 2 * LEG_ROW, 0.0])

        def leg_rect(n, a):
            h = LEG_PAD + n * LEG_ROW
            r = Rectangle(width=LEG_W, height=h, stroke_color=MUTED, stroke_width=1.8)
            r.set_fill(BG, 0.88)
            return r.move_to(a + np.array([LEG_W / 2, -h / 2, 0.0]))

        def leg_entry(label, color, i, a):
            y = a[1] - LEG_PAD / 2 - LEG_ROW * (i + 0.5)
            ln = Line([a[0] + 0.16, y, 0], [a[0] + 0.56, y, 0], color=color, stroke_width=5)
            return VGroup(ln, T(label, 18, FG).move_to([a[0] + 0.7, y, 0], aligned_edge=LEFT))

        # ---- 15.1  the 5th-degree data again, with no fits ---------------------------------------------------------
        self.play(*fade3d(box.now + [box.lab_z, ax_x, ax_y, pts_tr], 1.0), run_time=1.6)
        self.next_slide()

        # ---- 15.2  the 7th-degree fit; then room on the right: "exactly one" ----------------------------------------
        anchor = corner_r(FULL)
        rect, e7 = leg_rect(1, anchor), leg_entry("degree 7", COL7, 0, anchor)
        set_vis(p7, 1.0)
        self.play(FadeIn(rect), FadeIn(e7), d7.animate.set_value(1.0), run_time=2.2)
        self.next_slide()

        new_anchor = corner_r(SIDE)
        self.play(*go(SIDE), ShiftBy(VGroup(rect, e7), new_anchor - anchor), run_time=1.6)
        anchor = new_anchor
        tx_one = T("exactly one", 40, COL7, weight=BOLD).move_to([4.6, 2.3, 0])
        tip = st.pt(win.n(XR, 0.0, yat(D.fx7_clean, XR))) + RIGHT * 0.07
        arr_one = Arrow(tx_one.get_left() + LEFT * 0.1, tip, buff=0, color=COL7, stroke_width=5)
        self.play(FadeIn(tx_one, shift=LEFT * 0.15), run_time=0.8)
        self.play(GrowArrow(arr_one), run_time=0.8)
        self.next_slide()

        # ---- 15.3  an 8th-degree fit from the upper left, through every point ---------------------------------------
        e8 = leg_entry("degree 8", BL_HI, 1, anchor)
        self.play(Transform(rect, leg_rect(2, anchor)), run_time=0.6)
        self.play(FadeIn(e8), run_time=0.4)
        set_vis(col[0], 1.0)
        self.play(dr[0].animate.set_value(1.0), SetAlpha(p7, 0.7, introducer=True, suspend_mobject_updating=False),
                  run_time=2.6)
        self.next_slide()

        # ---- 15.4  another one, from the bottom left ---------------------------------------------------------------
        set_vis(col[1], 1.0)
        self.play(dr[1].animate.set_value(1.0), run_time=2.4)
        self.next_slide()

        # ---- 15.5  a dozen more, all at once, starting in between ------------------------------------------------
        for i in range(2, NF):
            set_vis(col[i], 1.0)
        self.play(*[dr[i].animate.set_value(1.0) for i in range(2, NF)], run_time=3.0)
        self.next_slide()

        # ---- 15.6  "infinitely many", pointing at some of them ----------------------------------------------------
        tx_inf = T("infinitely many", 40, BL_HI, weight=BOLD).move_to([4.6, -0.1, 0])
        ends = [yat(f, XR) for f in D.fam_fx]
        picks = [int(np.argmin([abs(e - v) for e in ends])) for v in (9.6, 7.4, 5.2)]
        sel = list(zip(picks, (0.28, 0.0, -0.28)))
        arrs = [Arrow(tx_inf.get_left() + LEFT * 0.1 + UP * dy,
                      st.pt(win.n(XR, 0.0, yat(D.fam_fx[i], XR))) + RIGHT * 0.07,
                      buff=0, color=BL_HI, stroke_width=5) for i, dy in sel]
        self.play(FadeIn(tx_inf, shift=LEFT * 0.15), run_time=0.8)
        self.play(*[GrowArrow(a) for a in arrs], run_time=1.0)
        self.next_slide()

        # ---- 15.7  the 7th degree and the labels go; the plot fills the screen; no legend ---------------------------
        self.play(*fade3d([p7], 0.0), FadeOut(tx_one), FadeOut(arr_one), FadeOut(tx_inf),
                  *[FadeOut(a) for a in arrs], FadeOut(rect), FadeOut(e7), FadeOut(e8), *go(FULL), run_time=2.0)
        self.next_slide()

        # ---- 15.8  everything else fades to gray; the first fit is drawn again, in orange (big weights) ----------
        for g in gray:
            set_vis(g, 0.0)
        self.play(*fade3d(col, 0.0), *fade3d(gray, 0.55), run_time=1.2)
        set_vis(hi, 1.0)
        self.play(d_hi.animate.set_value(1.0), run_time=2.0)
        self.next_slide()

        # ---- 15.9  the fit with the lowest test loss, in gold; the orange one stays -----------------------------
        set_vis(lo, 1.0)
        self.play(d_lo.animate.set_value(1.0), run_time=2.0)
        self.next_slide()

        # ---- 15.10  test points; the shift; the test-loss bars -------------------------------------------------
        self.play(*fade3d([pts_te], 1.0), run_time=1.2)
        self.next_slide()

        BX, BW, BASEY = {"hi": 3.7, "lo": 5.1}, 0.7, -1.6
        KB = 3.0 / max(D.fam_te[0], D.fam_te[CT])
        errs, colr = {"hi": err_hi, "lo": err_lo}, {"hi": HI_C, "lo": LO_C}
        res = {"hi": D.Y_TE - D.fam_fx[0](D.X_TE), "lo": D.Y_TE - D.fam_fx[CT](D.X_TE)}
        bars = {k: StackBar(lambda v=res[k] ** 2 / len(res[k]): v, lambda: KB, lambda x=BX[k]: x, BASEY, BW,
                            [colr[k]] * 2, live=False) for k in ("hi", "lo")}
        self.play(*go(BARS), run_time=1.6)
        self.play(*fade3d([err_hi, err_lo], 1.0), run_time=1.0)
        flyers = [TransformFromCopy(errs[k][i], bars[k][i].copy()) for k in ("hi", "lo") for i in range(7)]
        tmp = [f.mobject for f in flyers]
        lab_te = T("Test MSE", 26, FG, weight=BOLD).move_to([0.5 * (BX["hi"] + BX["lo"]), BASEY - 0.45, 0])
        self.play(*flyers, FadeIn(lab_te), run_time=2.0, rate_func=smooth)
        self.remove(*tmp)
        self.add(*bars.values())
        self.next_slide()

        # ---- 15.11  bars away; a wide, short plot; the two formulas ---------------------------------------------
        self.play(FadeOut(VGroup(*bars.values())), FadeOut(lab_te), *fade3d([err_hi, err_lo, pts_te], 0.0),
                  *go(WIDE, 0.6), run_time=1.8)
        self.next_slide()

        def formula(w, color):
            r = [round(float(v), 2) for v in w]

            def term(k):
                pw = "" if k == 0 else ("x" if k == 1 else f"x<sup>{k}</sup>")
                return f"{'−' if r[k] < 0 else '+'} {abs(r[k]):.2f}{pw}"

            row1 = MK(f"ŷ = {abs(r[0]):.2f} " + " ".join(term(k) for k in range(1, 5)), 26, color)
            row2 = MK(" ".join(term(k) for k in range(5, 9)), 26, color)
            row2.next_to(row1, DOWN, buff=0.14, aligned_edge=LEFT).shift(RIGHT * 0.62)
            return VGroup(row1, row2)

        f_lo, f_hi = formula(D.fam_w[CT], LO_C), formula(D.fam_w[0], HI_C)
        x_left = -0.5 * max(f_lo.width, f_hi.width)
        f_lo.move_to([x_left, -2.0, 0], aligned_edge=LEFT)
        f_hi.move_to([x_left, -3.2, 0], aligned_edge=LEFT)
        self.play(FadeIn(f_lo, shift=UP * 0.1), FadeIn(f_hi, shift=UP * 0.1), run_time=1.2)
        self.next_slide()

        # ---- 15.12  room on the right; sum of |weights| for each fit ----------------------------------------------
        shift = -6.7 - x_left
        self.play(ShiftBy(VGroup(f_lo, f_hi), RIGHT * shift), run_time=1.2)
        SX = 1.4

        def sum_eq(color, y):
            return MK("Σ<sub>j</sub> |w<sub>j</sub>| =", 32, color).move_to([SX, y, 0], aligned_edge=LEFT)

        def sum_val(eq, v, color):
            return MK(f"{v:.2f}", 32, color).next_to(eq, RIGHT, buff=0.22)

        s_lo, s_hi = sum_eq(LO_C, -2.0), sum_eq(HI_C, -3.2)
        v_lo, v_hi = sum_val(s_lo, D.fam_l1[CT], LO_C), sum_val(s_hi, D.fam_l1[0], HI_C)
        self.play(FadeIn(s_lo, shift=LEFT * 0.15), run_time=0.9)
        self.next_slide()
        self.play(FadeIn(v_lo, shift=UP * 0.1), run_time=0.8)
        self.next_slide()
        self.play(FadeIn(s_hi, shift=LEFT * 0.15), run_time=0.9)
        self.next_slide()
        self.play(FadeIn(v_hi, shift=UP * 0.1), run_time=0.8)
        self.next_slide()

        # ---- 15.13  working away; the plot resizes; a colour bar for sum |w| ---------------------------------------
        self.play(FadeOut(VGroup(f_lo, f_hi, s_lo, s_hi, v_lo, v_hi)), *go(CBAR, 1.0), run_time=1.6)
        CBX, CBH, CBW, NSEG = 5.5, 4.4, 0.38, 48
        segs = VGroup(*[Rectangle(width=CBW, height=CBH / NSEG + 0.012, stroke_width=0)
                        .set_fill(CBS[int(round(j / (NSEG - 1) * 63))], 1.0)
                        .move_to([CBX, CBAR[1] - CBH / 2 + (j + 0.5) * CBH / NSEG, 0]) for j in range(NSEG)])
        frame = Rectangle(width=CBW, height=CBH, stroke_color=MUTED, stroke_width=2).move_to([CBX, CBAR[1], 0])
        cb_title = MK("Σ<sub>j</sub> |w<sub>j</sub>|", 32, FG).move_to([CBX, CBAR[1] + CBH / 2 + 0.4, 0])
        cb_lo = T(f"{l1lo:.1f}", 20, MUTED).next_to(frame.get_corner(DR), RIGHT, buff=0.12)
        cb_hi = T(f"{l1hi:.1f}", 20, MUTED).next_to(frame.get_corner(UR), RIGHT, buff=0.12)
        cbar = VGroup(segs, frame, cb_title, cb_lo, cb_hi)
        self.play(FadeIn(cbar, shift=LEFT * 0.15), run_time=1.2)
        self.next_slide()

        # ---- 15.14  every 8th-degree fit again, coloured by its weights --------------------------------------------
        for w_ in wc:
            set_vis(w_, 1.0)
        self.play(*[dw[i].animate.set_value(1.0) for i in range(NF)], run_time=3.0)
        self.play(*fade3d(gray + [hi, lo], 0.0), run_time=0.8)
        self.next_slide()

    # ==================================================================================
    # Beat 16 - the regularised loss and the start of its derivation
    # ==================================================================================
    def beat_16_regularized_derivation(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        SZ = 36
        WJ = f'<span foreground="{WCOL}">w<sub>j</sub></span>'
        PH_ = f'<span foreground="{MINT}">φ(X)</span>'

        header = T("Regularized least squares", 50, FG, weight=BOLD).to_edge(UP, buff=0.5)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.2)
        LX, LY = -3.6, 2.0

        order = ["lhs", "frac", "mse", "plus", "lam", "reg"]

        WV = f'<span foreground="{WCOL}">w</span>'
        PHX = f'<span foreground="{MINT}">φ(X)</span>'
        LAMS = f'<span foreground="{PURPLE}">λ</span>'

        def parts(state):
            S, mat = state["sz"], state["mat"]
            mse = f"({PHX}{WV} − y)<sup>T</sup>({PHX}{WV} − y)" if mat else "(ŷ − y)<sup>T</sup>(ŷ − y)"
            p = {"lhs": T("Loss(w) =" if mat else "Loss(y, ŷ) =", S, FG),
                 "frac": make_frac(T("1", 26, FG), T("2n" if state["lam"] == 2 else "n", 26, FG)),
                 "mse": MK(mse, S, FG)}
            if state["reg"]:
                p["plus"] = MK("+", S, FG)
                reg = f"{WV}<sup>T</sup>{WV}" if mat else (f"Σ<sub>j</sub> |{WJ}|" if state["abs"]
                                                           else f"Σ<sub>j</sub> {WJ}<sup>2</sup>")
                p["reg"] = MK(reg, S, FG)
            if state["lam"]:
                lam = MK("λ", S, state["lam_col"])
                p["lam"] = lam if state["lam"] == 1 else make_frac(MK("λ", S - 6, state["lam_col"]), T("2", 26, FG))
            g = VGroup(*[p[k] for k in order if k in p]).arrange(RIGHT, buff=0.2)
            g.move_to([state["lx"], LY, 0], aligned_edge=LEFT)
            return p

        cur = {}

        def morph(state, changed=(), rt=1.2, extra=()):
            new = parts(state)
            anims = []
            for k, tgt in new.items():
                if k not in cur:
                    anims.append(FadeIn(tgt, shift=DOWN * 0.1))
                elif k in changed:
                    anims.append(FadeTransform(cur[k], tgt, stretch=False))
                else:
                    anims.append(Transform(cur[k], tgt))
            self.play(*anims, *extra, run_time=rt)
            for k, tgt in new.items():
                if k not in cur or k in changed:
                    cur[k] = tgt

        st_ = {"reg": False, "abs": True, "lam": 0, "lam_col": FG, "mat": False, "sz": SZ, "lx": LX}

        # ---- 16.1  the model, then the usual MSE loss ---------------------------------------------------------------
        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule), run_time=1.0)
        mod = place_left(VGroup(MK("ŷ", 40, FG), MK("=", 40, FG), MK(PH_, 40, MINT), sym("w", None, WCOL, 40)
                                ).arrange(RIGHT, buff=0.14), -6.7, LY)
        self.play(FadeIn(mod, shift=UP * 0.1), run_time=1.0)
        morph(st_)
        self.next_slide()

        # ---- 16.2  add the sum of the absolute values of the weights --------------------------------------------------
        st_["reg"] = True
        morph(st_)
        self.next_slide()

        # ---- 16.3  a scaling factor lambda in front of it: purple, boxed, "hyperparameter" ---------------------
        st_["lam"] = 1
        morph(st_)
        self.next_slide()
        st_["lam_col"] = PURPLE
        box = SurroundingRectangle(cur["lam"], color=PURPLE, buff=0.1, stroke_width=3)
        hp = T("hyperparameter", 28, PURPLE).move_to([cur["lam"].get_center()[0], 0.7, 0])
        arr = Arrow(hp.get_top() + UP * 0.05, cur["lam"].get_bottom() + DOWN * 0.18, buff=0, color=PURPLE,
                    stroke_width=5)
        self.play(cur["lam"].animate.set_color(PURPLE), Create(box), run_time=0.8)
        self.play(FadeIn(hp, shift=UP * 0.1), GrowArrow(arr), run_time=1.0)
        self.next_slide()

        # ---- 16.4  the text goes; |w| becomes w^2 ---------------------------------------------------------------------
        self.play(FadeOut(hp), FadeOut(arr), Uncreate(box), run_time=0.8)
        hard_remove(self, hp, arr, box)
        st_["abs"] = False
        morph(st_, changed=("reg",), rt=1.2)
        self.next_slide()

        # ---- 16.5  lambda becomes lambda / 2, and 1/n becomes 1/(2n) so the twos cancel in the derivative ---------------
        st_["lam"] = 2
        morph(st_, changed=("lam", "frac"), rt=1.2)
        self.next_slide()

        # ---- 16.6  matrix form: phi(X) w goes in for y-hat, w^T w for the sum; the model line leaves ---------------
        st_.update(mat=True, sz=34, lx=-6.4)
        morph(st_, changed=("lhs", "mse", "reg"), rt=1.6, extra=[FadeOut(mod, shift=UP * 0.1)])
        hard_remove(self, mod)
        self.next_slide()

        # ---- 16.7  the derivation: set the gradient to zero (two lines at once), then the answer -------------------
        RX, DS = -6.4, 34

        def fr(a, b, col=FG):
            return make_frac(MK(a, 26, col), T(b, 26, FG))

        def row(items, y):
            g = VGroup(*[MK(i, DS, FG) if isinstance(i, str) else i for i in items]).arrange(RIGHT, buff=0.14)
            return g.move_to([RX, y, 0], aligned_edge=LEFT)

        # with the 1/(2n) in front of the loss the factors of two cancel and the working is short
        r1 = row([MK(f"d Loss / d {WV}  =", DS, FG), fr("1", "n"),
                  f"{PHX}<sup>T</sup>({PHX}{WV} − y) + {LAMS} {WV}  =  0"], 0.5)
        r2 = row([f"({PHX}<sup>T</sup>{PHX} + n{LAMS} I) {WV}  =  {PHX}<sup>T</sup>y"], -0.75)
        r4 = row([f"{WV}* = ({PHX}<sup>T</sup>{PHX} + {LAMS} I)<sup>−1</sup> {PHX}<sup>T</sup>y"], -2.8)
        n2 = T("absorb n into λ", 24, PURPLE).next_to(r4, RIGHT, buff=0.7)
        self.play(FadeIn(r1, shift=DOWN * 0.1), FadeIn(r2, shift=DOWN * 0.1), run_time=1.2)
        self.next_slide()
        self.play(FadeIn(r4, shift=DOWN * 0.1), FadeIn(n2, shift=LEFT * 0.1), run_time=1.1)
        self.next_slide()
        gbox = SurroundingRectangle(r4, color=GOLD, buff=0.2, stroke_width=3.5)
        self.play(Create(gbox), run_time=0.7)
        self.next_slide()

        # ---- 16.8  back to the degree-against-loss plot -----------------------------------------------------------
        self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
        self.clear()
        D = OverfitData()
        TEST = "#3b78f0"
        degs = [d for d in D.degs_all if d <= 5 or d % 2 == 1]          # no even degrees past 5
        TR_L, TE_L, RE_L = ([v[d - 1] for d in degs] for v in (D.tr_u, D.te_u, D.te_r))
        print("[beat 16] degrees", degs, "\n  train", np.round(TR_L, 3), "\n  test ", np.round(TE_L, 3),
              "\n  ridge", np.round(RE_L, 3))
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        sl = Stage3D(az, el, 0.0, 0.2, 1.36, half=(4.0, 2.4, 2.15))     # (room under the "degree" label)
        wl = Win(4.1, 0.95, 0.0, 3.9, 1.1, 1.0)
        bl = Box3D(sl, along=True, xlab=("degree", 0.66, 28), ylab=("d", 0.42, 28), zlab=("loss", 0.42, 28))
        xs_deg = np.array(degs, dtype=float)

        def line_pts(prog, vals):
            def fn():
                p = prog.get_value()
                k = min(int(np.floor(p + 1e-9)), len(xs_deg) - 1)
                f_ = p - k
                px, py = list(xs_deg[:k + 1]), list(vals[:k + 1])
                if f_ > 1e-6 and k < len(xs_deg) - 1:
                    px.append(xs_deg[k] + f_ * (xs_deg[k + 1] - xs_deg[k]))
                    py.append(vals[k] + f_ * (vals[k + 1] - vals[k]))
                return wl.n(px, 0.0, py)
            return fn

        P7, P10, PEND = float(degs.index(7)), float(degs.index(9)), float(len(degs) - 1)   # indices along the curves
        pr_tr, pr_te, pr_re = ValueTracker(0.0), ValueTracker(0.0), ValueTracker(0.0)
        line_tr = ProjPath(sl, line_pts(pr_tr, TR_L), MINT, 4.5)
        line_te = ProjPath(sl, line_pts(pr_te, TE_L), TEST, 4.5)
        line_re = ProjPath(sl, line_pts(pr_re, RE_L), PURPLE, 4.5)
        dots_tr = [Scatter3D(sl, lambda i=i: wl.n([degs[i]], 0.0, [TR_L[i]]), MINT, 0.085) for i in range(len(degs))]
        dots_te = [Scatter3D(sl, lambda i=i: wl.n([degs[i]], 0.0, [TE_L[i]]), TEST, 0.085) for i in range(len(degs))]
        dots_re = [Scatter3D(sl, lambda i=i: wl.n([degs[i]], 0.0, [RE_L[i]]), PURPLE, 0.085) for i in range(len(degs))]
        ticks = {k: Tag3D(sl, T(str(k), 20, MUTED),
                          lambda k=k: np.array([wl.n(k, 0.0, 0.0)[0], -1.0, -1.0]), (0.0, -0.2))
                 for k in degs}

        def leg_item(col, label):
            ln = Line(LEFT * 0.22, RIGHT * 0.22, color=col, stroke_width=5)
            return VGroup(ln, T(label, 20, FG)).arrange(RIGHT, buff=0.14)

        leg_rows = VGroup(leg_item(MINT, "train loss"), leg_item(TEST, "test loss, unregularized"),
                          leg_item(PURPLE, f"test loss, regularized (λ = {D.LAM})")
                          ).arrange(DOWN, buff=0.12, aligned_edge=LEFT)
        LPAD = 0.13
        lw = leg_rows.width + 2 * LPAD
        leg_rects = []
        for n_ in range(1, 4):                      # the legend box grows downward, one row per curve
            top_, bot_ = leg_rows.get_top()[1] + LPAD, leg_rows[n_ - 1].get_bottom()[1] - LPAD
            r_ = Rectangle(width=lw, height=top_ - bot_, stroke_color=MUTED, stroke_width=1.8)
            r_.set_fill(BG, 0.88)
            leg_rects.append(r_.move_to([leg_rows.get_left()[0] - LPAD + lw / 2, 0.5 * (top_ + bot_), 0]))
        legend = VGroup(*leg_rects, leg_rows)
        leg_tag = Tag3D(sl, legend, lambda: np.array([-0.42, -1.0, 0.74]))

        def ys_win():
            return np.linspace(wl.y0.get_value() - wl.hy.get_value(), wl.y0.get_value() + wl.hy.get_value(), 121)

        dash7 = Dash3D(sl, lambda: wl.n(np.full(121, 7.0), 0.0, ys_win()), n=24, frac=0.55, color=GOLD, width=4.0)
        bl.add(line_tr, line_te, line_re, *dots_tr, *dots_te, *dots_re, *ticks.values(), leg_tag, dash7)
        set_vis(bl, 0)
        set_vis(line_tr, 1.0)
        set_vis(line_te, 1.0)
        set_vis(line_re, 1.0)
        self.add(bl)
        base_l = bl.now + [bl.lab_z] + [ticks[k] for k in degs if k <= 7]
        self.play(*fade3d(base_l, 1.0), run_time=1.6)
        self.next_slide()

        # ---- 16.9  the train loss is drawn out to degree 7 (its legend row appears with it); then the -----------
        # ----        unregularized test loss, with its own legend row ---------------------------------------------
        self.play(pr_tr.animate.set_value(P7), *fade3d([leg_rows[0], leg_rects[0]], 1.0),
                  LaggedStart(*fade3d(dots_tr[:int(P7) + 1], 1.0), lag_ratio=0.6), run_time=2.6)
        self.next_slide()
        self.play(pr_te.animate.set_value(P7), *fade3d([leg_rows[1], leg_rects[1]], 1.0),
                  *fade3d([leg_rects[0]], 0.0),
                  LaggedStart(*fade3d(dots_te[:int(P7) + 1], 1.0), lag_ratio=0.6), run_time=3.2)
        self.next_slide()

        # ---- 16.9b  zoom out, then continue to degree 10 --------------------------------------------------------
        self.play(wl.x0.animate.set_value(5.1), wl.hx.animate.set_value(4.9),
                  wl.y0.animate.set_value(1.75), wl.hy.animate.set_value(2.25),
                  *fade3d([ticks[9]], 1.0), run_time=2.0)
        self.play(pr_tr.animate.set_value(P10), pr_te.animate.set_value(P10),
                  LaggedStart(*fade3d(dots_tr[int(P7) + 1:int(P10) + 1] + dots_te[int(P7) + 1:int(P10) + 1], 1.0),
                              lag_ratio=0.25), run_time=2.6)
        self.next_slide()

        # ---- 16.10  a legend; the regularized test loss out to degree 7, a transition, then on to degree 10 ---
        self.play(pr_re.animate.set_value(P7), *fade3d([leg_rows[2], leg_rects[2]], 1.0),
                  *fade3d([leg_rects[1]], 0.0),
                  LaggedStart(*fade3d(dots_re[:int(P7) + 1], 1.0), lag_ratio=0.6), run_time=3.2)
        self.next_slide()
        self.play(LaggedStart(*fade3d(list(dash7.submobjects), 1.0), lag_ratio=0.12), run_time=1.4)
        self.play(*fade3d(list(dash7.submobjects), 0.0), pr_re.animate.set_value(P10),
                  LaggedStart(*fade3d(dots_re[int(P7) + 1:int(P10) + 1], 1.0), lag_ratio=0.25), run_time=2.6)
        self.next_slide()

        # ---- 16.11  further out: the plain test loss keeps climbing, the regularized one keeps falling -----------
        self.play(wl.x0.animate.set_value(7.1), wl.hx.animate.set_value(6.9),
                  *fade3d([ticks[k] for k in (11, 13)], 1.0), run_time=2.0)
        self.play(pr_tr.animate.set_value(PEND), pr_te.animate.set_value(PEND), pr_re.animate.set_value(PEND),
                  LaggedStart(*fade3d(dots_tr[int(P10) + 1:] + dots_te[int(P10) + 1:] + dots_re[int(P10) + 1:], 1.0),
                              lag_ratio=0.08), run_time=3.0)
        self.next_slide()

    # ==================================================================================
    # Beat 17 - other basis expansions: sines and cosines, then 1, x^3, 1/x, cos x, e^x
    # ==================================================================================
    def beat_17_other_bases(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        S = SineData()
        print("[beat 17] train MSE of the sine fits", np.round(S.mse_sine, 3), "second data set", round(S.mse2, 4))
        COLP = {"d1": "#5aa9ff", "d3": "#b684ff", "d9": "#ff5d7a", "d9r": "#ffb347"}
        SCOL = ["#5aa9ff", "#7f8cff", "#b684ff", "#ffb347"]
        TEST, NEWC = "#3b78f0", GOLD
        FULL, HEAD = (0.0, -0.1, 1.45), (0.0, -0.6, 1.2)
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        sd = Stage3D(az, el, FULL[0], FULL[1], FULL[2], half=(4.0, 2.4, 2.15))
        wd = Win(0.0, -0.2, 0.0, 3.8, 5.5, 1.0)

        # ---- the parts of the picture ---------------------------------------------------------------------------
        box = Box3D(sd, along=True, xlab=("x", 0.42, 28), ylab=("d", 0.42, 28), zlab=("y", 0.42, 28))
        ax_x = ProjPath(sd, lambda: wd.axis("x"), MUTED, 2.6)
        ax_y = ProjPath(sd, lambda: wd.axis("y"), MUTED, 2.6)
        pts_tr = Scatter3D(sd, lambda: wd.n(S.xs, 0.0, S.ys), MINT, 0.07)
        pts_te = Scatter3D(sd, lambda: wd.n(S.xt, 0.0, S.yt), TEST, 0.07)
        pts_2 = Scatter3D(sd, lambda: wd.n(S.x2, 0.0, S.y2), MINT, 0.07)
        pdraw = {k: ValueTracker(0.001) for k in S.poly}
        ppath = {k: ProjPath(sd, vis_curve(wd, S.poly[k], pdraw[k]), COLP[k], 5.0) for k in S.poly}
        sdraw = [ValueTracker(0.001) for _ in S.sine_fx]
        spath = [ProjPath(sd, vis_curve(wd, S.sine_fx[i], sdraw[i]), SCOL[i], 5.5) for i in range(4)]
        d2draw = ValueTracker(0.001)
        path2 = ProjPath(sd, win_curve(wd, S.fx2, 0.38, 3.65, d2draw), NEWC, 5.5)

        labels = {"d1": "degree 1", "d3": "degree 3", "d9": "degree 9", "d9r": f"degree 9, regularized"}
        rows = []
        for k in ("d1", "d3", "d9", "d9r"):
            ln = Line(LEFT * 0.22, RIGHT * 0.22, color=COLP[k], stroke_width=5)
            rows.append(VGroup(ln, T(labels[k], 20, FG)).arrange(RIGHT, buff=0.14))
        stack = VGroup(*rows).arrange(DOWN, buff=0.1, aligned_edge=LEFT)
        PADL = 0.13
        rw = stack.width + 2 * PADL
        rects = []
        for n_ in range(1, 5):                                  # the box grows downward, one row at a time
            top_, bot_ = stack.get_top()[1] + PADL, stack[n_ - 1].get_bottom()[1] - PADL
            r_ = Rectangle(width=rw, height=top_ - bot_, stroke_color=MUTED, stroke_width=1.8)
            r_.set_fill(BG, 0.88)
            rects.append(r_.move_to([stack.get_left()[0] - PADL + rw / 2, 0.5 * (top_ + bot_), 0]))
        legend = VGroup(*rects, stack)
        leg_tag = Tag3D(sd, legend, lambda: np.array([0.62, -1.0, 0.7]))
        box.add(ax_x, ax_y, *ppath.values(), *spath, path2, pts_tr, pts_te, pts_2, leg_tag)
        set_vis(box, 0)
        self.add(box)

        # ---- the formulas that appear above the plot later ------------------------------------------------------
        TOPY, TSZ = 2.7, 28
        PH_ = f'<span foreground="{MINT}">φ(X)</span>'
        WS_ = f'<span foreground="{WCOL}">W</span>'
        cur = {}

        def top_state(items, col):
            a = MK(f"ŷ = {PH_} {WS_}", TSZ, FG)
            b = MK(f"{PH_} =" if not items else
                   f'{PH_} = <span foreground="{col}">[{", ".join(items)}]</span>', TSZ, FG)
            g = VGroup(a, b).arrange(RIGHT, buff=0.65)
            fit_width(g, 12.4)
            g.move_to([0.0, TOPY, 0])                                   # always centred on the screen
            return {"A": a, "B": b}

        def morph_top(items, col, rt=0.8, extra=()):
            new = top_state(items, col)
            anims = []
            for k, tgt in new.items():
                if k not in cur:
                    anims.append(FadeIn(tgt, shift=DOWN * 0.1))
                elif k == "B":
                    anims.append(FadeTransform(cur[k], tgt, stretch=False))
                else:
                    anims.append(Transform(cur[k], tgt))
            self.play(*anims, *extra, run_time=rt)
            for k, tgt in new.items():
                if k not in cur or k == "B":
                    cur[k] = tgt

        # ---- 17.1  a new plot, then the data ----------------------------------------------------------------------
        base = box.now + [box.lab_z, ax_x, ax_y]
        self.play(*fade3d(base, 1.0), run_time=1.6)
        self.next_slide()
        self.play(LaggedStart(*fade3d(list(pts_tr.submobjects), 1.0), lag_ratio=0.07), run_time=2.4)
        self.next_slide()

        # ---- 17.2  polynomial models; the legend grows; the highest degree comes with a regularized twin -----------
        pkeys = ("d1", "d3", "d9", "d9r")
        for i, k in enumerate(pkeys):
            set_vis(ppath[k], 1.0)
            # earlier fits recede (and keep receding) so the newest one reads cleanly
            recede = [SetAlpha(ppath[pkeys[j]], 0.3 / (i - j), introducer=True, suspend_mobject_updating=False)
                      for j in range(i)]
            self.play(pdraw[k].animate.set_value(1.0), *fade3d([stack[i], rects[i]], 1.0),
                      *(fade3d([rects[i - 1]], 0.0) if i else []), *recede, run_time=2.0)
            self.next_slide()

        # ---- 17.3  zoom out: the fits extend with the window --------------------------------------------------------
        self.play(wd.x0.animate.set_value(0.0), wd.hx.animate.set_value(10.4),
                  wd.y0.animate.set_value(0.0), wd.hy.animate.set_value(7.5), run_time=3.0)
        self.next_slide()

        # ---- 17.4  new test points far outside the range: every model is nowhere near them ------------------------
        self.play(LaggedStart(*fade3d(list(pts_te.submobjects), 1.0), lag_ratio=0.1), run_time=2.4)
        self.next_slide()

        # ---- 17.5  the polynomial fits go away ----------------------------------------------------------------------
        self.play(*fade3d(list(ppath.values()) + [leg_tag], 0.0), run_time=1.2)
        self.next_slide()

        # ---- 17.6  headroom, and the formulas  y-hat = phi(X) W  and  phi(X) = -----------------------------------
        self.play(sd.cx.animate.set_value(HEAD[0]), sd.cy.animate.set_value(HEAD[1]),
                  sd.k.animate.set_value(HEAD[2]), run_time=1.6)
        morph_top([], FG, rt=1.0)
        self.next_slide()

        # ---- 17.7  the basis grows one value at a time; each stage draws its best fit --------------------------------
        NAMES = ["1", "sin(x)", "cos(x)", "sin(2x)", "cos(2x)", "sin(3x)", "cos(3x)"]
        have = 0
        for i, cs in enumerate(S.sine_sets):
            morph_top(NAMES[:len(cs)], SCOL[i], rt=1.0)             # both new entries arrive together
            have = len(cs)
            set_vis(spath[i], 1.0)
            anims = [sdraw[i].animate.set_value(1.0)]
            # earlier fits recede a lot (and keep receding) so the newest one reads cleanly
            anims += [SetAlpha(spath[j], 0.3 / (i - j), introducer=True,
                               suspend_mobject_updating=False) for j in range(i)]
            self.play(*anims, run_time=2.2)
            self.next_slide()

        # ---- 17.8  fits and data go; a new data set (1, x^3, 1/x, cos x, e^x) takes their place -------------------
        self.play(*fade3d(spath + [pts_tr, pts_te], 0.0),
                  wd.x0.animate.set_value(2.0), wd.hx.animate.set_value(2.1),
                  wd.y0.animate.set_value(3.4), wd.hy.animate.set_value(4.6), run_time=2.0)
        self.play(LaggedStart(*fade3d(list(pts_2.submobjects), 1.0), lag_ratio=0.07), run_time=2.0)
        self.next_slide()

        # ---- 17.9  change the basis and draw the new best fit ---------------------------------------------------------
        morph_top(["1", "x<sup>3</sup>", "1/x", "cos(x)", "e<sup>x</sup>"], NEWC, rt=1.2)
        set_vis(path2, 1.0)
        self.play(d2draw.animate.set_value(1.0), run_time=2.4)
        self.next_slide()

    # ==================================================================================
    # Beat 18 - recap of the basis-expansion section, then the closing slide
    # ==================================================================================
    def beat_18_final_recap(self):
        if self.mobjects:
            self.play(*[FadeOut(m) for m in list(self.mobjects)], run_time=0.9)
            self.clear()
        W_ = f'<span foreground="{WCOL}">W</span>'
        WL = f'<span foreground="{WCOL}">w</span>'
        PH_ = f'<span foreground="{MINT}">φ(X)</span>'
        LAMS = f'<span foreground="{PURPLE}">λ</span>'
        D = OverfitData()
        TEST = "#3b78f0"
        self.pace = 1.7                                  # the recap revisits old ground: everything runs faster

        # ---- the scaffold: a title and four empty slots -----------------------------------------------------------------
        header = T("Recap", 46, FG, weight=BOLD).to_edge(UP, buff=0.35)
        rule = Line(LEFT * 5.8, RIGHT * 5.8, color=BLUE, stroke_width=3).next_to(header, DOWN, buff=0.15)
        seps = VGroup(*[Line([-6.8, 0.5 * (REC_ROW_Y[i] + REC_ROW_Y[i + 1]), 0],
                             [6.8, 0.5 * (REC_ROW_Y[i] + REC_ROW_Y[i + 1]), 0],
                             color=FAINT, stroke_width=1.5) for i in range(3)])
        names = ["A richer basis for our model", "Test loss to measure generalization",
                 "A regularized loss function", "The optimal regularized weights"]
        phs = []
        for k, s in enumerate(names):
            badge = VGroup(Circle(radius=0.27, color=BLUE, stroke_width=3), T(str(k + 1), 26, BLUE))
            badge[1].move_to(badge[0])
            row = VGroup(badge, T(s, 30, MUTED)).arrange(RIGHT, buff=0.35)
            phs.append(row.move_to([-6.6, REC_ROW_Y[k], 0], aligned_edge=LEFT))
        filled = []

        self.play(FadeIn(header, shift=DOWN * 0.1), FadeIn(rule),
                  LaggedStart(*[FadeIn(p, shift=RIGHT * 0.15) for p in phs], lag_ratio=0.25),
                  FadeIn(seps), run_time=2.0)
        self.next_slide()

        # ---- shared machinery for the four blocks (as in the first recap) ----------------------------------------------
        FULL_C = np.array([0.0, 0.1, 0.0])
        STAGE = {"l1": (3.9, np.array([0.0, 1.5, 0.0])), "l2": (3.9, np.array([0.0, 1.5, 0.0]))}

        def leave_recap(k):
            return FadeOut(VGroup(header, rule, seps, *phs[k:], *filled))

        def come_back(k):
            return FadeIn(VGroup(header, rule, seps, *phs[k + 1:], *filled))

        GAPS = {"l1": 0.6, "l2": 0.6}                    # room between a picture and its text
        LINE_GAP = 0.5                                   # room between the two sentences

        def text_spots(txt, stage):
            h, c = STAGE[stage]
            top1 = c[1] - h / 2 - GAPS[stage]
            x0 = -txt.width / 2
            c1 = np.array([x0 + txt.p1.width / 2, top1 - txt.p1.height / 2, 0.0])
            top2 = top1 - txt.p1.height - LINE_GAP
            c2 = np.array([x0 + txt.p2.width / 2, top2 - txt.p2.height / 2, 0.0])
            return c1, c2

        def footer_one(comp, txt):
            c1, _ = text_spots(txt, "l1")
            txt.p1.move_to(c1)
            self.play(*comp.to(*STAGE["l1"]), FadeIn(txt.p1, shift=UP * 0.1), run_time=1.6)
            self.next_slide()

        def footer_two(comp, txt):
            c1, c2 = text_spots(txt, "l2")
            txt.p2.move_to(c2)
            self.play(*comp.to(*STAGE["l2"]), txt.p1.animate.move_to(c1),
                      FadeIn(txt.p2, shift=UP * 0.1), run_time=1.6)
            self.next_slide()

        def slot_moves(k, comp, txt):
            anims = comp.to(REC_PLOT_H, [REC_PLOT_CX, REC_ROW_Y[k], 0])
            w = txt.width / REC_FULL
            anims.append(txt.animate.scale(1 / REC_FULL).move_to([REC_TEXT_X + w / 2, REC_ROW_Y[k], 0]))
            return anims

        def curve(P, xs, ys, color, width=5):
            m = VMobject().set_points_as_corners([P.c2p(float(x), float(y)) for x, y in zip(xs, ys)])
            m.set_stroke(color, width).set_fill(opacity=0)
            return m

        def clipped(P, xs, ys, color, width=5):
            """the parts of the graph that lie inside the plot's y range, one polyline per run"""
            xs, ys = np.asarray(xs, dtype=float), np.asarray(ys, dtype=float)
            ok = np.flatnonzero((ys >= P.yr[0]) & (ys <= P.yr[1]))
            g = VGroup()
            if len(ok) >= 2:
                for run in np.split(ok, np.flatnonzero(np.diff(ok) > 1) + 1):
                    if len(run) >= 2:
                        m = VMobject().set_points_as_corners([P.c2p(float(xs[i]), float(ys[i])) for i in run])
                        m.set_stroke(color, width).set_fill(opacity=0)
                        g.add(m)
            return g

        # ======================= block 1: a new dimension holds the bias ======================================================
        self.pace = 2.3                                  # (all of block 1 has been seen before)
        GAPS.update({"l1": 0.85, "l2": 0.85})            # the 3-D picture's axis labels hang below it
        XD = np.array([1.0, 1.8, 2.5, 3.2, 4.0, 4.8, 5.5, 6.3, 7.0, 7.8, 8.5, 9.3])
        YD = 0.62 * XD + 3.1 + np.random.default_rng(3).normal(0.0, 0.28, len(XD))
        W0 = float((XD * YD).sum() / (XD ** 2).sum())
        W1S, W2S = (float(v) for v in np.polyfit(XD, YD, 1))
        az, el = ValueTracker(0.0), ValueTracker(0.0)
        st = Stage3D(az, el, cx=0.0, cy=-0.45, k=1.25)
        w1t, w2t, x2t, grow = ValueTracker(1.5), ValueTracker(0.0), ValueTracker(0.0), ValueTracker(0.001)

        def pos():
            return np.column_stack([XD / 5 - 1, np.full(len(XD), x2t.get_value() - 1), YD / 5 - 1])

        def front_line():
            w1 = max(w1t.get_value(), 1e-3)
            xs = np.array([0.0, min(10.0, 10.0 / w1)])
            return np.column_stack([xs / 5 - 1, np.full(2, -1.0), w1 * xs / 5 - 1])

        def plane_z(X, Y):
            x, x2 = (np.asarray(X) + 1) * 5, np.asarray(Y) + 1
            return np.clip((w1t.get_value() * x + w2t.get_value() * x2) / 5 - 1, -1.0, 1.0)

        def cut_line():
            xs = np.linspace(0.0, 10.0, 80)
            z = (w1t.get_value() * xs + w2t.get_value()) / 5 - 1
            ok = np.abs(z) <= 1.0
            if ok.sum() < 2:
                return np.array([[-1.0, 0.0, -1.0], [-1.0, 0.0, -1.0]])
            return np.column_stack([xs[ok] / 5 - 1, np.zeros(ok.sum()), z[ok]])

        box = Box3D(st, along=True, xlab=("x", 0.42, 28), ylab=("x<sub>2</sub>", 0.42, 28), zlab=("y", 0.42, 28))
        lab_x1 = AxisLabel3D(st, MK("x<sub>1</sub>", 28, FG), (-1, -1, -1), (1, -1, -1), 0.42)
        box.add(lab_x1)                                  # replaces "x" once the second dimension appears
        pts = Scatter3D(st, pos, MINT, 0.07)
        line0 = ProjPath(st, front_line, BLUE, 5.5)
        sheet = Surface3D(st, plane_z, grow, n=10, lo="#1b3563", hi="#9ad1ff", alpha=0.5, edge_alpha=0.45,
                          yrange=(-1.0, 1.0))
        vplane = ProjPoly(st, lambda: np.array([[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]], dtype=float),
                          PURPLE, 0.22, 0.9, 2.0)
        cut_glow = ProjPath(st, cut_line, GOLD, 13, opacity=0.25)
        cut = ProjPath(st, cut_line, GOLD, 5.5)
        box.add(pts, line0)
        box.insert_surface(sheet)
        box.insert_surface(vplane)
        box.add(cut_glow, cut)
        set_vis(box, 0)
        self.add(box)

        EQX, EQY = -3.1, 3.2

        def eq_group(mode, w1=0.0, w2=0.0):
            one = lambda: MK("<b>1</b>", 42, FG)
            num = lambda v: MK(f"{v:.2f}".replace("-", "−"), 42, WCOL)
            Xs = lambda: MK(f'<span foreground="{MINT}">X</span>', 42, MINT)
            Ws = lambda sub="": MK(f'<span foreground="{WCOL}">W{f"<sub>{sub}</sub>" if sub else ""}</span>', 42, WCOL)
            head = MK("ŷ =", 42, FG)
            if mode == "sym":
                parts = [head, Xs(), Ws()]
            elif mode == "num":
                parts = [head, Xs(), num(w1)]
            elif mode == "row_num":
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), num(w1)]
            elif mode == "row_vec":
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), Mat([[Ws(1)], [Ws(2)]], vgap=0.12)]
            else:
                parts = [head, Mat([[Xs(), one()]], hgap=0.3), Mat([[num(w1)], [num(w2)]], vgap=0.12)]
            return place_left(VGroup(*parts).arrange(RIGHT, buff=0.22), EQX, EQY)

        txt = rtext(["We add dimensions (bases) to allow linear models to fit complex data"],
                    [f"For our new model, ŷ = {PH_} {W_}, we may choose any function for φ(x)",
                     "that we can compute (e.g. polynomials, trigonometrics, etc)"]).scale(REC_FULL)
        eq = eq_group("sym")
        self.play(leave_recap(0), *fade3d(box.now + [box.lab_z, pts, line0], 1.0), FadeIn(eq, shift=DOWN * 0.1),
                  run_time=1.6)
        self.next_slide()
        self.play(Transform(eq, eq_group("num", 1.5)), run_time=0.9)
        hard_remove(self, eq)
        live = Dyn(lambda: VGroup(eq_group("num", w1t.get_value())))
        self.add(live)
        for target, rt in ((W0 + 0.5, 0.8), (W0 - 0.3, 0.9), (W0, 0.7)):
            self.play(w1t.animate.set_value(target), run_time=rt)
        self.next_slide()
        self.play(az.animate.set_value(-0.62), el.animate.set_value(0.40), st.k.animate.set_value(1.0),
                  st.cy.animate.set_value(-0.6), *fade3d(list(box.later), 1.0),
                  *fade3d([box.lab_m], 0.0), *fade3d([lab_x1], 1.0), run_time=2.0)
        # the new dimension is there: the picture steps back and the first line of text appears
        anchor1 = Dot(radius=0.01).set_opacity(0).move_to([0.0, -0.6, 0.0])
        self.add(anchor1)
        STAGE["l1"] = STAGE["l2"] = (3.6, np.array([0.0, 0.6, 0.0]))     # clear of the equation above
        comp = Comp(VGroup(anchor1), [st], center=[0.0, -0.6, 0.0], height=5.3)
        footer_one(comp, txt)
        ghost = static_copy(live)
        live.kill(self)
        self.add(ghost)
        self.play(Transform(ghost, VGroup(eq_group("row_num", W0))), run_time=1.0)
        hard_remove(self, ghost)
        eq = eq_group("row_num", W0)
        self.add(eq)
        self.play(x2t.animate.set_value(1.0), run_time=1.6)
        self.play(Transform(eq, eq_group("row_vec")), run_time=1.0)
        self.play(Transform(eq, eq_group("row_live", W0, 0.0)), run_time=0.8)
        hard_remove(self, eq)
        w1t.set_value(W0)
        live = Dyn(lambda: VGroup(eq_group("row_live", w1t.get_value(), w2t.get_value())))
        self.add(live)
        self.play(*fade3d([line0], 0.0), *fade3d([sheet], 1.0), grow.animate.set_value(1.0), run_time=1.6)
        self.next_slide()
        self.play(w1t.animate.set_value(W1S), w2t.animate.set_value(W2S), run_time=2.2)
        self.play(*fade3d([vplane], 1.0), run_time=0.9)
        self.play(*fade3d([cut_glow, cut], 1.0), run_time=0.9)
        self.next_slide()
        ghost = static_copy(live)
        live.kill(self)
        self.add(ghost)
        self.play(FadeOut(ghost), run_time=0.6)
        hard_remove(self, ghost)
        footer_two(comp, txt)
        labs = [box.lab_m, lab_x1, box.lab_b, box.lab_z]
        self.play(*slot_moves(0, comp, txt), *fade3d(labs, 0.0), come_back(0), run_time=2.0)
        c1 = static_copy(box)
        hard_remove(self, box)
        self.add(c1)
        filled.append(VGroup(c1, txt))
        STAGE["l1"] = STAGE["l2"] = (3.9, np.array([0.0, 1.5, 0.0]))      # the usual stage for the other blocks
        self.next_slide()

        # ======================= block 2: generalization: a demo, then train and test loss against degree =================
        self.pace = 1.9
        GAPS.update({"l1": 0.6, "l2": 0.6})
        vp = lambda x, d: np.vander(np.asarray(x, dtype=float) / 3.0, d + 1, increasing=True)
        cub = lambda x: 0.15 * x ** 3 - 0.3 * x
        rng2 = np.random.default_rng(3)
        xd = np.array([-2.7, -1.8, -0.9, 0.0, 0.9, 1.8, 2.7]) + rng2.uniform(-0.15, 0.15, 7)
        yd = cub(xd) + rng2.normal(0, 0.4, 7)
        xt2 = np.array([-2.25, -1.35, -0.45, 0.45, 1.35, 2.25]) + rng2.uniform(-0.1, 0.1, 6)
        yt2 = cub(xt2) + rng2.normal(0, 0.25, 6)
        w_lo = np.linalg.lstsq(vp(xd, 3), yd, rcond=None)[0]
        w_hi = np.linalg.lstsq(vp(xd, 7), yd, rcond=None)[0]
        C_LO, C_HI = "#5aa9ff", "#ff5d7a"
        Pd = Plot((-3.4, 3.4), (-5, 5), 10.2, 5.5, [-3, -2, -1, 0, 1, 2, 3], [-4, -2, 0, 2, 4], "x", "y",
                  tick_font=18, label_font=22)
        Pd.group.shift(FULL_C - Pd.group.get_center())
        dd = Pd.dots(list(zip(xd, yd)), MINT, 0.075)
        gxd = np.linspace(-2.95, 2.95, 400)
        c_lo = clipped(Pd, gxd, vp(gxd, 3) @ w_lo, C_LO)
        c_hi = clipped(Pd, gxd, vp(gxd, 7) @ w_hi, C_HI)
        dte = Pd.dots(list(zip(xt2, yt2)), TEST, 0.085)
        e_lo = float(np.mean((vp(xt2, 3) @ w_lo - yt2) ** 2))
        e_hi = float(np.mean((vp(xt2, 7) @ w_hi - yt2) ** 2))
        print("[beat 18] demo: test MSE of the cubic fit", round(e_lo, 3), "and of the degree-7 fit", round(e_hi, 3))
        assert e_hi > 5 * e_lo

        def key_row(col, label):
            return VGroup(Line(LEFT * 0.25, RIGHT * 0.25, color=col, stroke_width=5), T(label, 22, FG)
                          ).arrange(RIGHT, buff=0.15)

        kd = VGroup(key_row(C_LO, "degree 3 model"), key_row(C_HI, "degree 7 model")
                    ).arrange(DOWN, buff=0.14, aligned_edge=LEFT)
        kd.move_to(Pd.c2p(-3.15, 4.3), aligned_edge=LEFT + UP)

        P2 = Plot((0.4, 9.6), (-0.4, 2.6), 10.2, 5.5, [1, 3, 5, 7, 9], [0, 1, 2], "degree", "loss",
                  tick_font=18, label_font=22)
        P2.group.shift(FULL_C - P2.group.get_center())
        degs = [d for d in D.degs_all[:10] if d <= 5 or d % 2 == 1]          # no even degrees past 5
        tr_v, te_v = [D.tr_u[d - 1] for d in degs], [D.te_u[d - 1] for d in degs]
        tr_l = curve(P2, degs, tr_v, MINT)
        te_l = curve(P2, degs, te_v, TEST)
        dt = P2.dots(list(zip(degs, tr_v)), MINT, 0.075)
        de = P2.dots(list(zip(degs, te_v)), TEST, 0.075)
        key = VGroup(key_row(MINT, "train loss"), key_row(TEST, "test loss")
                     ).arrange(DOWN, buff=0.14, aligned_edge=LEFT)
        key.move_to(P2.c2p(2.0, 2.35), aligned_edge=LEFT)
        txt = rtext(["We realize our loss function does not capture our ability to generalize"],
                    ["Too flexible of a model may <i>overfit</i>"]).scale(REC_FULL)
        self.play(leave_recap(1), FadeIn(Pd.group), FadeIn(dd), run_time=1.4)
        self.next_slide()
        self.play(Create(c_lo), FadeIn(kd[0]), run_time=1.6)
        self.next_slide()
        self.play(Create(c_hi), FadeIn(kd[1]), run_time=1.8)
        self.next_slide()
        self.play(LaggedStart(*[FadeIn(m) for m in dte], lag_ratio=0.2), run_time=1.6)
        self.next_slide()
        demo = VGroup(Pd.group, dd, c_lo, c_hi, dte, kd)
        self.play(FadeOut(demo), FadeIn(P2.group), FadeIn(key), run_time=1.2)
        hard_remove(self, demo)
        self.play(Create(tr_l), FadeIn(dt), run_time=1.2)
        # the train loss is drawn: the picture steps back and the first line of text appears;
        # the test loss (not on screen yet, so it is carried along by hand) is drawn after it
        comp = Comp(VGroup(P2.group, key, tr_l, dt), center=VGroup(P2.group, key).get_center(),
                    height=VGroup(P2.group, key).height)
        c_old, h_old = comp.c.copy(), comp.h
        footer_one(comp, txt)
        s_c = comp.h / h_old
        for m_ in (te_l, de):
            m_.scale(s_c, about_point=c_old).shift(comp.c - c_old)
        self.play(Create(te_l), FadeIn(de), run_time=1.4)
        footer_two(comp, txt)
        self.remove(comp.m, te_l, de)                        # one group again, now holding both curves
        comp.m = VGroup(*comp.m, te_l, de)
        self.add(comp.m)
        self.play(*slot_moves(1, comp, txt), come_back(1), run_time=2.0)
        filled.append(VGroup(comp.m, txt))
        self.next_slide()

        # ======================= block 3: the regularized loss ====================================================================
        self.pace = 1.7
        SZ3 = 38
        loss3 = VGroup(T("Loss(w) =", SZ3, FG), make_frac(T("1", 28, FG), T("2n", 28, FG)),
                       MK(f"({PH_}{WL} − y)<sup>T</sup>({PH_}{WL} − y)", SZ3, FG), MK("+", SZ3, FG),
                       make_frac(MK("λ", SZ3 - 6, PURPLE), T("2", 28, FG)), MK(f"{WL}<sup>T</sup>{WL}", SZ3, FG)
                       ).arrange(RIGHT, buff=0.22)
        fit_width(loss3, 12.4)
        loss3.move_to([0.0, 0.4, 0.0])
        lam_box = SurroundingRectangle(loss3[4], color=PURPLE, buff=0.1, stroke_width=3)
        hp = T("hyperparameter", 28, PURPLE).move_to([loss3[4].get_center()[0], -1.0, 0])
        hp_arr = Arrow(hp.get_top() + UP * 0.05, loss3[4].get_bottom() + DOWN * 0.2, buff=0, color=PURPLE,
                       stroke_width=5)
        txt = rtext(["We regularize: a penalty on the weights is added to the loss"],
                    ["This will 'tiebreak' our choice of high degree model"]).scale(REC_FULL)
        Y1, Y2 = -2.1, -3.0
        x0_txt = -txt.width / 2
        txt.p1.move_to([x0_txt + txt.p1.width / 2, Y1, 0])
        txt.p2.move_to([x0_txt + txt.p2.width / 2, Y2, 0])
        self.play(leave_recap(2), FadeIn(loss3, shift=UP * 0.1), run_time=1.4)
        self.next_slide()
        self.play(Create(lam_box), FadeIn(hp, shift=UP * 0.1), GrowArrow(hp_arr), run_time=1.2)
        self.next_slide()

        # the equation sinks to the top, the first line of text appears and stays
        EQ3Y = 3.15
        self.play(FadeOut(hp), FadeOut(hp_arr), Uncreate(lam_box),
                  loss3.animate.scale(0.85).move_to([0.0, EQ3Y, 0.0]), FadeIn(txt.p1, shift=UP * 0.1), run_time=1.5)
        hard_remove(self, hp, hp_arr, lam_box)
        self.next_slide()

        # a plot of low-degree data, then many very-high-degree fits through it
        x3 = np.array([-2.5, -1.5, -0.5, 0.6, 1.6, 2.6])
        y3 = 0.35 * x3 ** 2 - 1.0 + np.random.default_rng(5).normal(0.0, 0.15, 6)
        DEG3 = 9
        A3 = vp(x3, DEG3)
        c_min = np.linalg.lstsq(A3, y3, rcond=None)[0]                       # the minimum-norm interpolant
        null3 = np.linalg.svd(A3)[2][len(x3):].T                              # directions that change no data value
        rng3 = np.random.default_rng(8)
        fam3 = [c_min + null3 @ rng3.normal(0.0, 3.0, null3.shape[1]) for _ in range(16)]
        LAM3 = 1e-3
        c_reg = np.linalg.solve(A3.T @ A3 + LAM3 * np.eye(DEG3 + 1), A3.T @ y3)   # minimizes the regularized loss
        assert all(np.linalg.norm(c_reg) < np.linalg.norm(c) for c in fam3)
        P3 = Plot((-3.3, 3.3), (-3.5, 5.5), 9.6, 3.0, [], [], "x", "y", tick_font=18, label_font=22)
        P3.group.shift(np.array([0.0, 0.65, 0.0]) - P3.frame.get_center())
        d3 = P3.dots(list(zip(x3, y3)), MINT, 0.08)
        gx3 = np.linspace(-3.25, 3.25, 500)
        BL_HI, BL_LO = "#6cc3ff", "#4f6cf2"
        fam_c = [clipped(P3, gx3, vp(gx3, DEG3) @ c, interpolate_color(ManimColor(BL_LO), ManimColor(BL_HI),
                                                                          i / (len(fam3) - 1)), 3.5)
                 for i, c in enumerate(fam3)]
        reg_c = clipped(P3, gx3, vp(gx3, DEG3) @ c_reg, GOLD, 5.5)
        self.play(FadeIn(P3.group), FadeIn(d3), run_time=1.2)
        self.next_slide()
        self.play(LaggedStart(*[Create(g) for g in fam_c], lag_ratio=0.12), run_time=3.0)
        self.next_slide()
        self.play(*[g.animate.set_stroke("#7b859c", width=3.0, opacity=0.55) for g in fam_c], run_time=1.4)
        self.next_slide()
        self.play(Create(reg_c), run_time=1.8)
        self.next_slide()
        self.play(FadeIn(txt.p2, shift=UP * 0.1), run_time=1.0)
        self.next_slide()

        # everything shrinks into slot 3: the plot on the left, a compact form of the loss beside it
        PHS = f'<span foreground="{MINT}">φ</span>'
        eq_s = MK(f"Loss(w) = (1/2n)({PHS}{WL} − y)<sup>T</sup>({PHS}{WL} − y) + ({LAMS}/2) {WL}<sup>T</sup>{WL}",
                  22, FG)
        eq_s.scale(min(4.3 / eq_s.width, 0.42 / eq_s.height)).move_to([REC_PLOT_CX, REC_ROW_Y[2] - 0.56, 0])
        plot3 = VGroup(P3.group, d3, *fam_c, reg_c)
        s3 = min(0.86 / plot3.height, 4.3 / plot3.width)
        w = txt.width / REC_FULL
        self.play(plot3.animate.scale(s3).move_to([REC_PLOT_CX, REC_ROW_Y[2] + 0.3, 0]),
                  FadeOut(loss3), FadeIn(eq_s),
                  txt.animate.scale(1 / REC_FULL).move_to([REC_TEXT_X + w / 2, REC_ROW_Y[2], 0]),
                  come_back(2), run_time=2.0)
        hard_remove(self, loss3)
        filled.append(VGroup(plot3, eq_s, txt))
        self.next_slide()

        # ======================= block 4: the optimal weights ======================================================================
        r1 = MK(f"d Loss / d {WL}  =  0", 36).move_to([0.0, 1.9, 0])
        r2 = MK(f"({PH_}<sup>T</sup>{PH_} + n{LAMS} I) {WL}  =  {PH_}<sup>T</sup>Y", 36).move_to([0.0, 0.5, 0])
        r3 = MK(f"{WL}* = ({PH_}<sup>T</sup>{PH_} + {LAMS} I)<sup>−1</sup> {PH_}<sup>T</sup>Y", 40
                ).move_to([0.0, -1.1, 0])
        gb = SurroundingRectangle(r3, color=GOLD, buff=0.22, stroke_width=3.5)
        txt = rtext(["The regularized loss remains convex"],
                    ["We can find the optimal weights in closed form for any φ(X)."]).scale(REC_FULL)
        self.play(leave_recap(3), FadeIn(r1, shift=UP * 0.1), run_time=1.4)
        self.next_slide()
        self.play(FadeIn(r2, shift=DOWN * 0.1), run_time=1.0)
        self.next_slide()
        self.play(FadeIn(r3, shift=DOWN * 0.1), Create(gb), run_time=1.2)
        self.next_slide()
        grp4 = VGroup(r3, gb)
        rest4 = VGroup(r1, r2)
        STAGE["fin"], GAPS["fin"] = (grp4.height, np.array([0.0, 1.0, 0.0])), 0.9
        c1, c2 = text_spots(txt, "fin")
        txt.p1.move_to(c1)
        self.play(FadeOut(rest4), grp4.animate.move_to([0.0, 1.0, 0.0]), FadeIn(txt.p1, shift=UP * 0.1),
                  run_time=1.6)
        hard_remove(self, rest4)
        self.next_slide()
        txt.p2.move_to(c2)
        self.play(FadeIn(txt.p2, shift=UP * 0.1), run_time=1.0)
        self.next_slide()
        s4 = min(4.3 / grp4.width, 1.4 / grp4.height)
        w = txt.width / REC_FULL
        self.play(grp4.animate.scale(s4).move_to([REC_PLOT_CX, REC_ROW_Y[3], 0]),
                  txt.animate.scale(1 / REC_FULL).move_to([REC_TEXT_X + w / 2, REC_ROW_Y[3], 0]),
                  come_back(3), run_time=2.0)
        filled.append(VGroup(grp4, txt))
        self.next_slide()

        # the finished recap stays on screen: the closing slide fades it out as it brings in the thanks
        self.shared["recap"] = (VGroup(header, rule, seps, *filled), filled)

    # ==================================================================================
    # Beat 19 - thank you
    # ==================================================================================
    def beat_19_thanks(self):
        self.pace = 1.0
        recap, filled = self.shared.pop("recap", (None, []))
        if recap is not None:
            self.play(FadeOut(recap), run_time=1.0)
            hard_remove(self, *filled)
        thanks = T("Thank you!", 84, FG, weight=BOLD).move_to([0.0, 0.9, 0])
        trule = Line(LEFT * 3.4, RIGHT * 3.4, color=BLUE, stroke_width=4).next_to(thanks, DOWN, buff=0.35)
        ques = T("Questions?", 56, MINT).next_to(trule, DOWN, buff=0.5)
        self.play(FadeIn(thanks, shift=UP * 0.15), FadeIn(trule), run_time=1.4)
        self.play(FadeIn(ques, shift=UP * 0.15), run_time=1.0)
        self.next_slide()
