"""Baseline alignment, so sub/superscripts, fractions and hats sit on one line."""

import numpy as np
from manim import *


# --------------------------------------------------------------------------------------
# Baseline alignment.  ``VGroup.arrange(RIGHT)`` lines objects up by their bounding BOXES, so a
# part with a superscript / subscript / descender / hat sits a little higher or lower than its
# neighbours.  ``align_baselines`` measures each text part's real baseline (from where its letters
# sit, using a per-character probe) and lines fractions up on the height of the '=' sign.
# --------------------------------------------------------------------------------------
_PROBE = {}


def _probe(ch):
    """(bottom, centre) of the glyph ``ch`` above the baseline of an 'x', in units for a 100pt font."""
    if ch not in _PROBE:
        r = None
        if ch not in "<>&":
            try:
                p = MarkupText(f"x{ch}", font_size=100)
                if len(p) == 2:
                    base = p[0].get_bottom()[1]
                    r = (p[1].get_bottom()[1] - base, p[1].get_center()[1] - base)
            except Exception:
                r = None
        _PROBE[ch] = r
    return _PROBE[ch]


def _glyph_info(mob):
    """[(char, glyph, small)] for a T / MK / TM mobject (small = sub- or superscript), else None."""
    if isinstance(mob, Text):
        chars = [c for c in mob.text if not c.isspace()]
        glyphs = list(mob)
        return [(c, g, False) for c, g in zip(chars, glyphs)] if len(chars) == len(glyphs) else None
    mk = getattr(mob, "markup", None)
    if mk is None:
        return None
    glyphs = list(mob) if isinstance(mob, MarkupText) else list(mob[0])
    out, depth, in_tag, tag = [], 0, False, ""
    for ch in mk:
        if ch == "<":
            in_tag, tag = True, ""
        if in_tag:
            tag += ch
            if ch == ">":
                in_tag = False
                if tag in ("<sup>", "<sub>"):
                    depth += 1
                elif tag in ("</sup>", "</sub>"):
                    depth -= 1
            continue
        if ch.isspace() or ch == "~":
            continue
        out.append((ch, depth > 0))
    if len(out) != len(glyphs):
        return None
    return [(c, g, s) for (c, s), g in zip(out, glyphs)]


def _text_size(mob):
    return float(mob.font_size if isinstance(mob, (Text, MarkupText)) else mob[0].font_size)


def baseline_of(mob):
    """y of the baseline of a text mobject (None if it is not text)."""
    info = _glyph_info(mob)
    if not info:
        return None
    size = _text_size(mob)
    est = []
    for c, g, small in info:
        pr = None if small else _probe(c)
        if pr is not None:
            est.append(g.get_bottom()[1] - pr[0] * size / 100.0)
    return float(np.median(est)) if est else None


def _is_frac(m):
    return isinstance(m, VGroup) and len(m) == 3 and isinstance(m[1], Line) and abs(m[1].get_end()[1] - m[1].get_start()[1]) < 1e-6


def align_baselines(items):
    """Shift ``items`` (text mobjects, fractions) vertically so their baselines agree (a fraction's rule
    sits at the height of an '=' sign).  Does nothing if something in the row is not text / a fraction."""
    items = list(items)
    if len(items) < 2:
        return
    rows = []
    for m in items:
        b = baseline_of(m)
        if b is not None:
            rows.append(("t", b, m))
        elif _is_frac(m):
            rows.append(("f", m[1].get_center()[1], m))
        else:
            return
    texts = [r for r in rows if r[0] == "t"]
    if not texts:
        return
    big = max(texts, key=lambda r: _text_size(r[2]))
    base = big[1]
    ax = _probe("=")[1] * _text_size(big[2]) / 100.0
    for kind, y, m in rows:
        m.shift(UP * ((base if kind == "t" else base + ax) - y))


_arrange_orig = Mobject.arrange


def _arrange_aligned(self, direction=RIGHT, *args, **kwargs):
    res = _arrange_orig(self, direction, *args, **kwargs)
    d = np.asarray(direction, dtype=float)
    if isinstance(self, VGroup) and d[0] > 0 and abs(d[1]) < 1e-9 and kwargs.get("aligned_edge") is None:
        cy = self.get_center()[1]
        align_baselines(list(self))
        self.shift(UP * (cy - self.get_center()[1]))
    return res


Mobject.arrange = _arrange_aligned
