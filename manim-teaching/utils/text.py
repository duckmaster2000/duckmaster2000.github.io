"""Text and formulas without LaTeX: markup text, fractions, symbols, formula morphing."""

import numpy as np
from manim import *
from utils.style import FG


# --------------------------------------------------------------------------------------
# Fractions (no LaTeX): numerator, rule, denominator
# --------------------------------------------------------------------------------------
def make_frac(top, bottom, pad=0.14, stroke=2.4, color=FG):
    w = max(top.width, bottom.width) + 2 * pad
    bar = Line(LEFT * w / 2, RIGHT * w / 2, color=color, stroke_width=stroke)
    return VGroup(top, bar, bottom).arrange(DOWN, buff=0.1)


def MK(markup, size=32, color=FG):
    """MarkupText shorthand: <sub>, <sup>, <span foreground=...> and overline all work."""
    m = MarkupText(markup, font_size=size, color=color)
    if "overline" in markup:
        # Pango's overline is a fat bar floating at the ascender line.  Find the flat bars that sit
        # in the upper part of the line (minus / equals signs sit in the middle, so are skipped),
        # then slim them, shorten them a little and pull them down onto the letter.
        top_cut = m.get_center()[1] + 0.2 * m.height
        for sub in m.submobjects:
            if sub.width > 0 and sub.height < 0.25 * sub.width and sub.get_center()[1] > top_cut:
                c = sub.get_center()
                sub.stretch(0.4, 1, about_point=c)
                sub.stretch(0.85, 0, about_point=c)
                sub.shift(DOWN * 0.09 * size / 34)
    m.markup = markup
    return m


def sym(name, sub=None, color=FG, size=38):
    """A single coloured symbol such as w₁ / x₂ / b."""
    s = name if sub is None else f"{name}<sub>{sub}</sub>"
    return MK(f'<span foreground="{color}">{s}</span>', size, color)


def place_left(g, x, y):
    """Position a group so its LEFT edge sits at x (so a growing number never shifts the 'ŷ =')."""
    return g.move_to([x, y, 0], aligned_edge=LEFT)


def tilde_over(glyph, color=None):
    """A hand-drawn tilde floating above a glyph (the unicode combining tilde renders badly)."""
    w, h = max(glyph.width, 0.12) * 0.92, max(glyph.height, 0.1)
    a = 0.075 * h
    xs = np.linspace(-0.5, 0.5, 18)
    pts = np.column_stack([xs * w, a * np.sin(2 * np.pi * (xs + 0.5)), np.zeros_like(xs)])
    t = VMobject().set_points_smoothly(pts)
    t.set_fill(opacity=0).set_stroke(color or glyph.get_color(), width=max(1.6, 7.0 * h))
    return t.move_to(glyph.get_top() + UP * (0.20 * h) + (glyph.get_center()[0] - glyph.get_top()[0]) * RIGHT)


def TM(markup, size=32, color=FG):
    """MK with tildes: a '~' typed right after a letter puts a tilde over that letter
    ("X~ W~" -> X̃ W̃).  Returns VGroup(text, tildes) so it moves as one object."""
    out, vis, marks, in_tag = "", 0, [], False
    for ch in markup:
        if ch == "<":
            in_tag = True
        if in_tag:
            out += ch
            in_tag = ch != ">"
            continue
        if ch == "~":
            marks.append(vis - 1)
            continue
        out += ch
        if not ch.isspace():
            vis += 1
    m = MK(out, size, color)
    if len(m) != vis:
        print(f"[TM] warning: {len(m)} glyphs for {vis} visible characters in {markup!r}")
    tl = VGroup(*[tilde_over(m[i], m[i].get_color()) for i in marks if i < len(m)])
    g = VGroup(m, tl)
    g.markup = markup                       # (kept so that ``diff_morph`` can match terms up)
    return g


def text_units(mob, markup):
    """Split a MK / TM mobject into 'terms': [(key, [glyph or tilde mobjects])].  A coloured <span>
    is ONE term (so  X~  or  φ(X)  moves / fades as a whole); every other visible character is its own
    term.  The glyph order of a MarkupText is the order of its visible, non-space characters."""
    if isinstance(mob, VGroup) and len(mob) == 2 and isinstance(mob[0], MarkupText):
        glyphs, tildes = list(mob[0]), list(mob[1])
    else:
        glyphs, tildes = list(mob), []
    units, span, gi, ti, in_tag, tag = [], None, 0, 0, False, ""
    for ch in markup:
        if ch == "<":
            in_tag, tag = True, ""
        if in_tag:
            tag += ch
            if ch == ">":
                in_tag = False
                if tag.startswith("<span"):
                    span = ["", []]
                elif tag == "</span>" and span is not None:
                    units.append((span[0], span[1]))
                    span = None
            continue
        if ch.isspace():
            continue
        if ch == "~":
            tgt = span if span is not None else (None if not units else [units[-1][0], units[-1][1]])
            if tgt is not None and ti < len(tildes):
                tgt[0] += "~"
                tgt[1].append(tildes[ti])
                ti += 1
                if span is None:
                    units[-1] = (tgt[0], tgt[1])
            continue
        if gi >= len(glyphs):
            continue
        if span is not None:
            span[0] += ch
            span[1].append(glyphs[gi])
        else:
            units.append((ch, [glyphs[gi]]))
        gi += 1
    return units


def diff_morph(scene, old, new):
    """Turn the formula ``old`` into ``new`` (both carry ``.markup``) keeping every term that stays
    (it just glides to its new place) and fading out / in only the terms that differ.
    Returns (animations, finish): play the animations, then call finish()."""
    import difflib
    ou, nu = text_units(old, old.markup), text_units(new, new.markup)
    sm = difflib.SequenceMatcher(None, [k for k, _ in ou], [k for k, _ in nu], autojunk=False)
    scene.remove(old)
    temps, anims = [], []
    for op, a0, a1, b0, b1 in sm.get_opcodes():
        if op == "equal":
            for (_, om), (_, nm) in zip(ou[a0:a1], nu[b0:b1]):
                cps = [m.copy() for m in om]
                temps += cps
                scene.add(*cps)
                if len(om) == len(nm):
                    anims += [Transform(c, n) for c, n in zip(cps, nm)]
                else:
                    anims += [FadeOut(c) for c in cps]
                    fresh = [n.copy() for n in nm]
                    temps += fresh
                    anims += [FadeIn(f) for f in fresh]
            continue
        for _, om in ou[a0:a1]:
            cps = [m.copy() for m in om]
            temps += cps
            scene.add(*cps)
            anims += [FadeOut(c) for c in cps]
        for _, nm in nu[b0:b1]:
            fresh = [m.copy() for m in nm]
            temps += fresh
            anims += [FadeIn(f) for f in fresh]

    def finish():
        scene.remove(*temps)
        scene.add(new)
    return anims, finish
