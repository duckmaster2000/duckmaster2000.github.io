"""ManimGL -> Manim Community compatibility layer (LaTeX-free).

3Blue1Brown's videos are written for *ManimGL* (``from manimlib import *``).  This module teaches Manim
Community the ManimGL names and behaviours those files use, so that converted scenes (see
``tools/import_3b1b.py``) run unchanged inside this repository::

    from utils.gl_compat import *

What is covered
* names:       ``ShowCreation``, ``FlashAround``, ``VFadeIn``, ``TransformMatchingStrings`` ... and the constants
* mobject API: ``get_width/set_width``, ``get_grid``, ``replicate``, ``set_backstroke``, ``always`` / ``f_always``,
               ``set_fill(..., border_width=)``, ``fix_in_frame`` ... (added to Manim CE's Mobject / VMobject)
* text:        ``Text`` with substring indexing (``text["abc"]``); ``Tex`` / ``TexText`` / ``MathTex`` WITHOUT LaTeX
               (formulas are turned into Unicode text -- approximate, but renderable on a machine with no TeX);
               ``DecimalNumber`` / ``Integer`` / ``Brace`` / ``NumberLine`` built without LaTeX
* scenes:      ``InteractiveScene`` (a ``BeatLecture``: every scene is one beat, ``self.embed()`` = a click point),
               ``self.frame``, ``TeacherStudentsScene`` and pi creatures as simple stand-ins
* missing art: ``ImageMobject`` / ``SVGMobject`` whose file is not in the repository (3b1b keeps those on Dropbox)
               become labelled placeholders instead of crashing

Anything this layer cannot do is flagged by ``tools/smoke.py`` rather than hidden.
"""

from __future__ import annotations

import inspect
import itertools as it
import json
import math
import os
import random
import re
import sys
import tempfile
import types
from collections import Counter, defaultdict
from functools import lru_cache, partial, reduce
from pathlib import Path
from typing import *  # noqa: F401,F403

import numpy as np
from manim import *  # noqa: F401,F403
from manim import config
from manim import ImageMobject as _CEImageMobject
from manim import Mobject, VMobject, VGroup, Group, SVGMobject as _CESVGMobject
from manim import Text as _CEText
from manim import (
    Arrow as _CEArrow,
    Axes as _CEAxes,
    DecimalNumber as _CEDecimalNumber,
    NumberLine as _CENumberLine,
    NumberPlane as _CENumberPlane,
    Vector as _CEVector,
    FadeIn as _CEFadeIn,
    FadeOut as _CEFadeOut,
    LaggedStart as _CELaggedStart,
    Animation,
)
from manim.utils.space_ops import *  # noqa: F401,F403

from utils import alignment as _alignment
from utils.slides import BeatLecture

Mobject.arrange = _alignment._arrange_orig  # 3b1b's layouts expect the plain arrange()

# ============================================================================
# constants / names ManimGL provides
# ============================================================================
FRAME_WIDTH = config.frame_width
FRAME_HEIGHT = config.frame_height
FRAME_X_RADIUS = FRAME_WIDTH / 2
FRAME_Y_RADIUS = FRAME_HEIGHT / 2
DEG = DEGREES
Colors = str  # type alias used in annotations
ShowCreation = Create
ParametricCurve = ParametricFunction  # ManimGL's name for the same thing
GREY_BROWN = "#736357"
ORIGIN_3D = ORIGIN


class Unsupported3D(Exception):
    """Raised where a converted scene turns to 3-D content this renderer cannot draw."""
DEFAULT_STROKE_WIDTH = 4
interpolate = interpolate  # noqa: F821 (from manim)
get_norm = np.linalg.norm


def clip(x, lo, hi):
    return min(max(x, lo), hi)


def binary_search(function, target, lower_bound, upper_bound, tolerance=1e-4):
    lh, rh = lower_bound, upper_bound
    while abs(rh - lh) > tolerance:
        mh = (lh + rh) / 2
        lx, mx, rx = [function(h) for h in (lh, mh, rh)]
        if lx == target:
            return lh
        if rx == target:
            return rh
        if lx <= target <= rx:
            if mx > target:
                rh = mh
            else:
                lh = mh
        elif lx > target > rx:
            lh, rh = rh, lh
        else:
            return None
    return mh


def inverse_interpolate(start, end, value):
    return np.true_divide(value - start, end - start)


def mid(a, b):
    return (a + b) / 2


def choose(n, k):
    return math.comb(int(n), int(k))


def gaussian(x, mu=0.0, sigma=1.0):
    return math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (sigma * math.sqrt(TAU))


def get_full_raster_image_path(name):
    return str(name)


def listify(x):
    return list(x) if isinstance(x, (list, tuple, set, types.GeneratorType)) else [x]


def batch_by_property(items, property_func):
    out, last = [], None
    for item in items:
        p = property_func(item)
        if last is None or p != last:
            out.append([item])
            last = p
        else:
            out[-1].append(item)
    return out


def resize_array(arr, length):
    arr = np.asarray(arr)
    return arr[np.linspace(0, len(arr) - 1, length).astype(int)]


def make_even(a, b):
    n = max(len(a), len(b))
    return resize_array(a, n), resize_array(b, n)


# ============================================================================
# optional third-party modules (torch, tiktoken ...): importable, fail only when called
# ============================================================================
class _Missing:
    def __init__(self, name):
        object.__setattr__(self, "_name", name)

    def __mro_entries__(self, bases):
        return (object,)

    def __getattr__(self, attr):
        if attr.startswith("__"):
            raise AttributeError(attr)
        return _Missing(f"{self._name}.{attr}")

    def __call__(self, *a, **k):
        raise ImportError(f"'{self._name}' is not installed; this scene needs it (pip install {self._name.split('.')[0]})")

    def __getitem__(self, k):
        return _Missing(f"{self._name}[...]")

    def __bool__(self):
        return False


def missing_module(name):
    return _Missing(name)


# ============================================================================
# helpers
# ============================================================================
def _flat(args):
    out = []
    for a in args:
        if isinstance(a, (types.GeneratorType, list, tuple, set, map, filter, zip)):
            out.extend(_flat(list(a)))
        else:
            out.append(a)
    return out


def _is_color_list(c):
    return isinstance(c, (list, tuple)) and len(c) > 0 and not isinstance(c[0], (int, float, np.floating, np.integer))


def _P(cls, name=None, force=False):
    """Add a method to a Manim CE class (unless it already has one, or force=True)."""

    def deco(fn):
        n = name or fn.__name__
        if force or not hasattr(cls, n):
            setattr(cls, n, fn)
        return fn

    return deco


def _wrap(cls, name):
    """Decorator: replace cls.name by new(original, self, ...)."""
    orig = getattr(cls, name)

    def deco(fn):
        def method(self, *a, **k):
            return fn(orig, self, *a, **k)

        method.__name__ = name
        setattr(cls, name, method)
        return fn

    return deco


# ============================================================================
# Mobject / VMobject / groups
# ============================================================================
def _group_class(m):
    return VGroup if isinstance(m, VMobject) else Group


@_P(Mobject)
def get_group_class(self):
    return _group_class(self)


@_P(Mobject)
def get_width(self):
    return self.width


@_P(Mobject)
def get_height(self):
    return self.height


@_P(Mobject)
def get_depth(self):
    return self.depth


@_P(Mobject)
def set_width(self, width, stretch=False, about_point=None, about_edge=ORIGIN, **kw):
    if stretch:
        return self.stretch_to_fit_width(width)
    if self.width == 0:
        return self
    return self.scale(width / self.width, about_point=about_point, about_edge=about_edge)


@_P(Mobject)
def set_height(self, height, stretch=False, about_point=None, about_edge=ORIGIN, **kw):
    if stretch:
        return self.stretch_to_fit_height(height)
    if self.height == 0:
        return self
    return self.scale(height / self.height, about_point=about_point, about_edge=about_edge)


@_P(Mobject)
def set_depth(self, depth, stretch=False, **kw):
    if self.depth == 0:
        return self
    return self.scale(depth / self.depth) if not stretch else self.stretch_to_fit_depth(depth)


@_P(Mobject)
def set_max_width(self, w, **kw):
    if self.width > w:
        self.set_width(w, **kw)
    return self


@_P(Mobject)
def set_max_height(self, h, **kw):
    if self.height > h:
        self.set_height(h, **kw)
    return self


@_P(Mobject)
def set_min_width(self, w, **kw):
    if self.width < w:
        self.set_width(w, **kw)
    return self


@_P(Mobject)
def set_min_height(self, h, **kw):
    if self.height < h:
        self.set_height(h, **kw)
    return self


@_P(Mobject)
def set_shape(self, width=None, height=None, depth=None):
    if width is not None:
        self.stretch_to_fit_width(width)
    if height is not None:
        self.stretch_to_fit_height(height)
    return self


@_P(Mobject)
def replicate(self, n):
    return _group_class(self)(*[self.copy() for _ in range(int(n))])


@_P(Mobject)
def get_grid(self, n_rows, n_cols=None, height=None, width=None, group_by_rows=False, group_by_cols=False, **kwargs):
    if n_cols is None:
        n_cols = n_rows
    grid = self.replicate(n_rows * n_cols)
    kwargs.setdefault("buff", MED_SMALL_BUFF)
    grid.arrange_in_grid(int(n_rows), int(n_cols), **kwargs)
    if height is not None:
        grid.set_height(height)
    if width is not None:
        grid.set_width(width)
    return grid


@_P(Mobject)
def refresh_bounding_box(self, *a, **k):
    return self


for _name in (
    "fix_in_frame", "unfix_from_frame", "set_gloss", "set_shading", "set_reflectiveness", "apply_depth_test",
    "deactivate_depth_test", "set_flat_stroke", "set_anti_alias_width", "set_joint_type", "use_winding_fill",
    "set_clip_plane", "set_scale_stroke_with_zoom", "note_changed_data", "lock_data", "unlock_data",
    "set_stroke_behind", "set_uniforms", "set_renderer_uniforms", "make_jagged",
):
    if not hasattr(Mobject, _name):
        setattr(Mobject, _name, (lambda self, *a, **k: self))


@_P(Mobject)
def get_bounding_box_point(self, direction):
    return self.get_critical_point(direction)


@_P(Mobject)
def match_points(self, other):
    return self.set_points(other.points.copy())


@_P(Mobject)
def has_points_or_family(self):
    return len(self.get_family()) > 0


@_P(Mobject)
def add_updater_gl(self, *a, **k):  # placeholder so hasattr checks pass
    return self


_orig_add_updater = Mobject.add_updater


def _add_updater(self, update_function, index=None, call_updater=True, call=None):
    if call is not None:
        call_updater = call
    return _orig_add_updater(self, update_function, index=index, call_updater=call_updater)


Mobject.add_updater = _add_updater


class _Always:
    def __init__(self, mob, functional=False):
        self._mob, self._functional = mob, functional

    def __getattr__(self, name):
        mob, functional = self._mob, self._functional

        def method(*args, **kwargs):
            def updater(m, dt=0):
                a = [x() if functional and callable(x) else x for x in args]
                k = {key: (v() if functional and callable(v) else v) for key, v in kwargs.items()}
                getattr(m, name)(*a, **k)

            mob.add_updater(updater)
            return mob

        return method


Mobject.always = property(lambda self: _Always(self))
Mobject.f_always = property(lambda self: _Always(self, functional=True))


def _color_or_default(c):
    return c


@_wrap(VMobject, "set_fill")
def _set_fill(orig, self, color=None, opacity=None, border_width=None, recurse=True, family=None, **kw):
    fam = recurse if family is None else family
    if _is_color_list(color):
        self.set_color_by_gradient(*color)
        color = None
        if opacity is not None:
            orig(self, opacity=opacity, family=fam)
    else:
        orig(self, color=color, opacity=opacity, family=fam)
    if border_width is not None:
        VMobject.set_stroke(self, width=border_width, family=fam)
    return self


@_wrap(VMobject, "set_stroke")
def _set_stroke(orig, self, color=None, width=None, opacity=None, background=None, behind=None, flat=None, recurse=True, family=None, **kw):
    bg = background if background is not None else behind
    fam = recurse if family is None else family
    if _is_color_list(color):
        color = color[0]
    if isinstance(width, (list, tuple, np.ndarray)):  # ManimGL allows a width that varies along the curve
        width = float(np.mean(width)) if len(width) else None
    return orig(self, color=color, width=width, opacity=opacity, background=bg if bg is not None else False, family=fam) if bg is not None else orig(self, color=color, width=width, opacity=opacity, family=fam)


@_wrap(Mobject, "set_color")
def _set_color(orig, self, color=WHITE, recurse=True, family=None, **kw):
    fam = recurse if family is None else family
    if _is_color_list(color):
        return self.set_color_by_gradient(*color)
    return orig(self, color, family=fam)


@_wrap(VMobject, "set_opacity")
def _set_opacity(orig, self, opacity, recurse=True, family=None, **kw):
    fam = recurse if family is None else family
    return orig(self, opacity, family=fam)


_img_set_opacity = _CEImageMobject.set_opacity


def _image_set_opacity(self, alpha, recurse=True, **kw):
    return _img_set_opacity(self, alpha)


_CEImageMobject.set_opacity = _image_set_opacity


def _mobject_set_opacity(self, opacity, recurse=True, family=None, **kw):
    """Plain Mobjects / Groups: pass the opacity on to whatever below them understands it."""
    for m in self.submobjects:
        m.set_opacity(opacity)
    return self


if "set_opacity" not in Mobject.__dict__:
    Mobject.set_opacity = _mobject_set_opacity


@_P(VMobject)
def set_backstroke(self, color=BLACK, width=3, background=True):
    VMobject.set_stroke(self, color, width, background=True)
    return self


@_P(Mobject)
def set_backstroke(self, color=BLACK, width=3, background=True):
    for m in self.family_members_with_points():
        if isinstance(m, VMobject):
            VMobject.set_stroke(m, color, width, background=True)
    return self


@_P(Mobject)
def get_color_gl(self):
    return self.get_color()


@_P(Mobject)
def set_submobject_colors_by_gradient_gl(self, *colors):
    return self.set_color_by_gradient(*colors)


# GL allows generators / lists as group members
def _patch_group_init(cls):
    orig = cls.__init__

    def __init__(self, *mobjects, **kwargs):
        orig(self, *_flat(mobjects), **kwargs)

    cls.__init__ = __init__


_patch_group_init(VGroup)
_patch_group_init(Group)


@_P(Mobject)
def to_default_state(self):
    return self


# ---- camera frame -----------------------------------------------------------------------------
from manim.mobject.frame import ScreenRectangle  # noqa: E402


@_P(ScreenRectangle)
def reorient(self, theta_degrees=None, phi_degrees=None, gamma_degrees=None, center=None, height=None, **kw):
    """3-D camera angles are ignored (Manim CE's 2-D camera); center and height are honoured."""
    if center is not None:
        self.move_to(center)
    if height is not None:
        self.set_height(height)
    return self


@_P(ScreenRectangle)
def to_default_state(self):
    self.set(height=config.frame_height)
    self.move_to(ORIGIN)
    return self


@_P(ScreenRectangle)
def increment_theta(self, *a, **k):
    return self


@_P(ScreenRectangle)
def increment_phi(self, *a, **k):
    return self


@_P(ScreenRectangle)
def set_euler_angles(self, *a, **k):
    return self


@_P(ScreenRectangle)
def get_euler_angles(self):
    return np.zeros(3)


@_P(ScreenRectangle)
def get_theta(self):
    return 0.0


@_P(ScreenRectangle)
def get_phi(self):
    return 0.0


# ============================================================================
# shapes with ManimGL signatures
# ============================================================================
class Arrow(_CEArrow):
    def __init__(self, start=LEFT, end=RIGHT, buff=0.25, thickness=None, tip_width_ratio=None, tip_angle=None,
                 path_arc=0, fill_color=None, color=None, stroke_width=None, **kw):
        kw.pop("max_width_to_length_ratio", None)
        kw.pop("max_tip_length_to_length_ratio", None)
        kw.pop("fill_opacity", None)
        kw.pop("stroke_color", None)
        kw.pop("tip_style", None)
        c = color or fill_color
        if thickness is not None and stroke_width is None:
            stroke_width = max(1.0, float(thickness))
        if stroke_width is not None:
            kw["stroke_width"] = stroke_width
        if c is not None:
            kw["color"] = c
        if path_arc:
            kw["path_arc"] = path_arc
        if isinstance(end, Mobject) or isinstance(start, Mobject):
            pass
        super().__init__(start, end, buff=buff, **kw)


class Vector(_CEVector):
    def __init__(self, direction=RIGHT, thickness=None, fill_color=None, color=None, buff=0, stroke_width=None, **kw):
        kw.pop("fill_opacity", None)
        kw.pop("stroke_color", None)
        c = color or fill_color
        if c is not None:
            kw["color"] = c
        if thickness is not None and stroke_width is None:
            stroke_width = max(1.0, float(thickness))
        if stroke_width is not None:
            kw["stroke_width"] = stroke_width
        super().__init__(np.array(direction, dtype=float), buff=buff, **kw)


class Brace(VMobject):
    """A curly brace drawn from Bezier curves (Manim CE's own Brace needs LaTeX)."""

    def __init__(self, mobject, direction=DOWN, buff=0.2, color=WHITE, stroke_width=0, fill_opacity=1.0, **kw):
        super().__init__(**kw)
        self.direction = np.array(direction, dtype=float)
        self.buff = buff
        length = abs(np.dot(mobject.get_critical_point(rotate_vector(self.direction, PI / 2)) -
                            mobject.get_critical_point(rotate_vector(self.direction, -PI / 2)), rotate_vector(self.direction, PI / 2)))
        self._build(max(length, 0.2))
        self.set_fill(color, fill_opacity)
        VMobject.set_stroke(self, color, stroke_width)
        angle = angle_of_vector(self.direction) + PI / 2
        self.rotate(angle - 0.0 * PI, about_point=ORIGIN)
        self.shift(mobject.get_critical_point(self.direction) + self.direction * buff)

    def _build(self, length):
        """A brace opening upwards (tip pointing DOWN) of the given length, centred on the origin."""
        w, h = length / 2, 0.18
        t = 0.03

        def half(sign):
            return [
                (sign * w, h),
                (sign * (w - 0.04), 0.02),
                (sign * (w * 0.55), 0.0),
                (sign * 0.12, -0.03),
                (sign * 0.04, -0.06),
                (0, -0.18),
            ]

        right = half(1)
        left = half(-1)[::-1]
        pts = []
        outer = left[:-1] + [(0, -h)] + right[1:][::-1][:0]
        # polygon outline of a thin brace: outer curve out, inner curve back
        top = [(-w, h * 0.2), (-w * 0.6, 0.0), (-0.08, -0.02), (0, -h), (0.08, -0.02), (w * 0.6, 0.0), (w, h * 0.2)]
        bottom = [(p[0], p[1] + t * (1 if abs(p[0]) < w else 0.0) + 0.05) for p in top[::-1]]
        pts = [np.array([x, y, 0.0]) for x, y in top + bottom]
        self.set_points_as_corners(pts + [pts[0]])
        self.make_smooth()

    def get_tip(self):
        return self.get_critical_point(self.direction)

    def get_text(self, *text, buff=0.15, **kw):
        t = Text(" ".join(text) if len(text) > 1 else text[0], **{k: v for k, v in kw.items() if k in ("font_size", "color")})
        t.next_to(self, self.direction, buff=buff)
        return t

    def get_tex(self, *tex, **kw):
        t = Tex(*tex, **kw)
        t.next_to(self, self.direction, buff=kw.get("buff", 0.15))
        return t

    def put_at_tip(self, mob, use_next_to=True, buff=0.15, **kw):
        mob.next_to(self.get_tip(), self.direction, buff=buff)
        return mob


class BraceLabel(VMobject):
    def __init__(self, mobject, text, brace_direction=DOWN, **kw):
        super().__init__()
        self.brace = Brace(mobject, brace_direction)
        self.label = Tex(text) if isinstance(text, str) else text
        self.brace.put_at_tip(self.label)
        self.add(self.brace, self.label)


# ============================================================================
# LaTeX-free formulas
# ============================================================================
_GREEK = {n: c for n, c in zip(
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(),
    "αβγδεζηθικλμνξπρστυφχψω")}
_GREEK.update({"varepsilon": "ε", "varphi": "φ", "vartheta": "ϑ", "varrho": "ϱ", "varsigma": "ς"})
_GREEK_UP = {n.capitalize(): c.upper() for n, c in zip(
    "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(),
    "αβγδεζηθικλμνξπρστυφχψω") if n in ("gamma", "delta", "theta", "lambda", "xi", "pi", "sigma", "upsilon", "phi", "psi", "omega")}
_SYM = {
    "sum": "∑", "prod": "∏", "int": "∫", "oint": "∮", "infty": "∞", "cdot": "·", "times": "×", "div": "÷", "ldots": "…",
    "dots": "…", "cdots": "⋯", "vdots": "⋮", "ddots": "⋱", "rightarrow": "→", "to": "→", "leftarrow": "←", "gets": "←",
    "Rightarrow": "⇒", "Leftarrow": "⇐", "leftrightarrow": "↔", "Leftrightarrow": "⇔", "iff": "⇔", "implies": "⇒",
    "uparrow": "↑", "downarrow": "↓", "mapsto": "↦", "approx": "≈", "neq": "≠", "ne": "≠", "leq": "≤", "le": "≤",
    "geq": "≥", "ge": "≥", "ll": "≪", "gg": "≫", "sim": "∼", "simeq": "≃", "equiv": "≡", "propto": "∝", "pm": "±",
    "mp": "∓", "in": "∈", "notin": "∉", "ni": "∋", "subset": "⊂", "supset": "⊃", "subseteq": "⊆", "cup": "∪", "cap": "∩",
    "emptyset": "∅", "varnothing": "∅", "forall": "∀", "exists": "∃", "partial": "∂", "nabla": "∇", "bullet": "•",
    "circ": "∘", "ell": "ℓ", "hbar": "ℏ", "langle": "⟨", "rangle": "⟩", "lfloor": "⌊", "rfloor": "⌋", "lceil": "⌈",
    "rceil": "⌉", "colon": ":", "mid": "|", "ast": "∗", "star": "⋆", "oplus": "⊕", "otimes": "⊗", "wedge": "∧",
    "vee": "∨", "neg": "¬", "top": "⊤", "bot": "⊥", "angle": "∠", "triangle": "△", "square": "□", "checkmark": "✓",
    "log": "log", "ln": "ln", "exp": "exp", "sin": "sin", "cos": "cos", "tan": "tan", "min": "min", "max": "max",
    "arg": "arg", "lim": "lim", "det": "det", "dim": "dim", "sup": "sup", "inf": "inf", "Pr": "Pr", "mathbb": "",
    "quad": "  ", "qquad": "    ", "hline": "", "centering": "", "displaystyle": "", "textstyle": "", "limits": "",
    "nonumber": "", "big": "", "Big": "", "bigg": "", "Bigg": "", "left": "", "right": "", "bigl": "", "bigr": "",
    "|": "‖", "{": "{", "}": "}", "%": "%", "$": "$", "&": "&", "_": "_", "#": "#", ",": " ", ";": " ", ":": " ", "!": "", " ": " ",
    "\\": "\n",
}
_SYM.update(_GREEK)
_SYM.update(_GREEK_UP)
_SUB = str.maketrans("0123456789+-=()aehijklmnoprstuvx", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ")
_SUP = str.maketrans("0123456789+-=()ni", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ")
_TEXT_CMDS = {"text", "mathrm", "textbf", "mathbf", "mathit", "textit", "operatorname", "mathcal", "mathsf", "mathtt",
              "boldsymbol", "bm", "textrm", "texttt", "emph", "underline", "overline", "bar", "hat", "tilde", "vec",
              "widehat", "widetilde", "mathbb", "mathscr", "mathfrak", "cancel", "boxed", "phantom", "hphantom", "vphantom"}
_ACCENT = {"hat": "\u0302", "tilde": "\u0303", "bar": "\u0304", "vec": "\u20d7", "overline": "\u0305", "widehat": "\u0302", "widetilde": "\u0303"}


def _tokenize(s):
    toks, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "\\":
            m = re.match(r"\\([A-Za-z]+)", s[i:])
            if m:
                toks.append(("cmd", m.group(1)))
                i += len(m.group(0))
                if i < len(s) and s[i] == " ":
                    i += 1  # TeX swallows the space after a control word
            elif i + 1 < len(s):
                toks.append(("cmd", s[i + 1]))
                i += 2
            else:
                i += 1
        elif c in "{}^_&":
            toks.append((c, c))
            i += 1
        else:
            toks.append(("ch", c))
            i += 1
    return toks


class _P2:
    def __init__(self, toks):
        self.t, self.i = toks, 0

    def group(self):
        """Parse one argument: a {...} group or a single token."""
        if self.i >= len(self.t):
            return ""
        k, v = self.t[self.i]
        if k == "{":
            self.i += 1
            out = self.seq(stop="}")
            self.i += 1
            return out
        return self.atom()

    def seq(self, stop=None):
        out = []
        while self.i < len(self.t):
            k, v = self.t[self.i]
            if k == stop:
                break
            if k == "}":
                self.i += 1
                continue
            piece = self.atom()
            # scripts attach to the previous piece
            out.append(piece)
        return "".join(out)

    def atom(self):
        k, v = self.t[self.i]
        self.i += 1
        if k == "ch":
            return v
        if k == "{":
            out = self.seq(stop="}")
            self.i += 1
            return out
        if k == "&":
            return "  "
        if k in "^_":
            arg = self.group()
            tbl = _SUP if k == "^" else _SUB
            conv = arg.translate(tbl)
            if all(ch in tbl or ch.isspace() for ch in arg) or all(ord(x) > 0x2070 for x in conv):
                return conv
            return ("^" if k == "^" else "_") + (f"({arg})" if len(arg) > 1 else arg)
        # commands
        if v == "frac" or v == "dfrac" or v == "tfrac":
            a, b = self.group(), self.group()
            wa = a if len(a) <= 1 or a.isalnum() else f"({a})"
            wb = b if len(b) <= 1 or b.isalnum() else f"({b})"
            return f"{wa}/{wb}"
        if v == "sqrt":
            if self.i < len(self.t) and self.t[self.i][0] == "ch" and self.t[self.i][1] == "[":
                while self.t[self.i][1] != "]":
                    self.i += 1
                self.i += 1
            a = self.group()
            return f"√({a})" if len(a) > 1 else f"√{a}"
        if v in ("overbrace", "underbrace"):
            return self.group()
        if v in ("begin", "end"):
            self.group()
            return ""
        if v in ("color", "textcolor", "colorbox"):
            self.group()
            return self.group() if v != "color" else ""
        if v in ("mathbb",):
            a = self.group()
            return a.translate(str.maketrans({"R": "ℝ", "N": "ℕ", "Z": "ℤ", "Q": "ℚ", "C": "ℂ", "E": "𝔼", "P": "ℙ"}))
        if v in _ACCENT:
            a = self.group()
            return "".join(ch + _ACCENT[v] for ch in a) if len(a) <= 2 else a
        if v in _TEXT_CMDS:
            return self.group()
        if v in ("tag", "label", "hspace", "vspace", "rule", "kern"):
            self.group()
            return ""
        if v in _SYM:
            return _SYM[v]
        return ""  # unknown command: drop it

    def parse(self):
        return self.seq()


def latex_to_text(s: str, text_mode: bool = False) -> str:
    """Approximate a LaTeX snippet by Unicode text (no TeX needed)."""
    s = re.sub(r"\\\\\s*\[[^\]\n]*(?:in|pt|cm|mm|em|ex)\]", r"\\\\", s)  # "\\[0.1in]": a line break with spacing
    if text_mode:  # plain text with $...$ islands
        parts = re.split(r"(?<!\\)\$", s)
        out = []
        for i, p in enumerate(parts):
            out.append(latex_to_text(p) if i % 2 else _P2(_tokenize(p)).parse() if "\\" in p or "{" in p else p)
        return "".join(out)
    return _P2(_tokenize(s)).parse()


_FONT_SCALE = 1.0


class Text(_CEText):
    """GL-flavoured Text: extra keyword arguments are accepted, ``text["abc"]`` selects the glyphs of 'abc'."""

    _KNOWN = {"fill_opacity", "stroke_width", "color", "font_size", "line_spacing", "font", "slant", "weight", "t2c",
              "t2f", "t2g", "t2s", "t2w", "gradient", "tab_width", "height", "width", "should_center",
              "disable_ligatures", "warn_missing_font", "use_svg_cache"}

    def __init__(self, text, font_size=48, color=None, fill_color=None, t2c=None, alignment=None, lsh=None,
                 font="", **kwargs):
        kw = {k: v for k, v in kwargs.items() if k in self._KNOWN}
        if "line_spacing" not in kw and lsh is not None:
            kw["line_spacing"] = lsh
        kw.setdefault("warn_missing_font", False)
        text = str(text)
        self._orig_text = text
        c = color or fill_color or kwargs.get("fill_color") or WHITE
        super().__init__(text, font=font or "", font_size=font_size, color=c, **kw)
        for key, value in (t2c or {}).items():  # done here: Manim's own t2c refuses overlapping keys
            for part in self._find(key):
                VGroup(*part).set_color(value)
        if kwargs.get("fill_opacity") is None and kwargs.get("opacity") is not None:
            self.set_opacity(kwargs["opacity"])

    # visible glyphs (CE drops whitespace from submobjects)
    def _glyph_positions(self):
        txt = self._orig_text
        idx = [i for i, ch in enumerate(txt) if not ch.isspace()]
        return idx if len(idx) == len(self.submobjects) else None

    def _find(self, sub: str):
        """Glyph lists, one per occurrence of ``sub`` (empty if the text has no such part)."""
        txt = self._orig_text
        idx = self._glyph_positions()
        out = []
        if idx is not None and sub:
            where = {pos: k for k, pos in enumerate(idx)}
            start = 0
            while True:
                j = txt.find(sub, start)
                if j < 0:
                    break
                part = [self.submobjects[where[p]] for p in range(j, j + len(sub)) if p in where]
                if part:
                    out.append(part)
                start = j + len(sub)
        return out

    def select(self, sub: str):
        found = VGroup(*[VGroup(*part) for part in self._find(sub)])  # one group per occurrence, like 3b1b's
        if not found.submobjects:
            # The formula text no longer matches the author's LaTeX: fall back on the whole expression
            # so the animation still runs (it just highlights more than intended).
            found.add(VGroup(*self.submobjects))
        return found

    def __getitem__(self, key):
        if isinstance(key, str):
            return self.select(key)
        return super().__getitem__(key)

    def get_text(self):
        return self._orig_text

    def get_part_by_text(self, sub, **kw):
        return self.select(sub)

    def set_color_by_text(self, sub, color):
        self.select(sub).set_color(color)
        return self

    def set_color_by_text_to_color_map(self, cmap):
        for k, v in cmap.items():
            self.set_color_by_text(k, v)
        return self


class MarkupText(Text):
    pass


class Tex(Text):
    """LaTeX without LaTeX: the formula is converted to Unicode text (see ``latex_to_text``).

    Supports ``t2c`` / ``tex_to_color_map`` / ``isolate``-style colouring, ``tex["part"]``, ``get_part_by_tex``,
    ``set_color_by_tex``, ``make_number_changeable``.
    """

    _text_mode = False

    def __init__(self, *tex_strings, font_size=48, color=None, fill_color=None, t2c=None, tex_to_color_map=None,
                 isolate=None, alignment=None, **kwargs):
        raw = "".join(str(t) for t in tex_strings)
        self.tex_string = raw
        text = latex_to_text(raw, text_mode=self._text_mode).strip("\n")
        cmap = {}
        for src in (t2c, tex_to_color_map):
            for k, v in (src or {}).items():
                key = latex_to_text(k, text_mode=self._text_mode)
                if key.strip():
                    cmap[key] = v
        kwargs.pop("math_mode", None)
        kwargs.pop("organize_left_to_right", None)
        kwargs.pop("template", None)
        kwargs.pop("tex_environment", None)
        kwargs.pop("additional_preamble", None)
        kwargs.pop("path_string_config", None)
        if "\n" in text and not self._text_mode:
            pass
        super().__init__(text or " ", font_size=font_size, color=color, fill_color=fill_color, t2c=cmap, **kwargs)

    def get_tex(self):
        return self.tex_string

    def __getitem__(self, key):
        if isinstance(key, str):  # tex["\cdot"]: the part is named in LaTeX, the text holds its Unicode form
            converted = latex_to_text(key, text_mode=self._text_mode)
            return self.select(converted if converted.strip() and self._find(converted) else key)
        return Text.__getitem__(self, key)

    def get_part_by_tex(self, tex, **kw):
        return self.select(latex_to_text(tex, text_mode=self._text_mode))

    def get_parts_by_tex(self, tex, **kw):
        return self.get_part_by_tex(tex)

    def set_color_by_tex(self, tex, color, **kw):
        self.get_part_by_tex(tex).set_color(color)
        return self

    def set_color_by_tex_to_color_map(self, cmap, **kw):
        for k, v in cmap.items():
            self.set_color_by_tex(k, v)
        return self

    def slice_by_tex(self, start_tex=None, stop_tex=None, **kw):
        txt = self._orig_text
        a = txt.find(latex_to_text(start_tex)) if start_tex else 0
        b = txt.find(latex_to_text(stop_tex), a) if stop_tex else len(txt)
        idx = self._glyph_positions() or []
        sel = [self.submobjects[k] for k, p in enumerate(idx) if a <= p < b]
        return VGroup(*sel)

    def make_number_changeable(self, value, index=0, replace_all=False, **kwargs):
        s = str(value)
        group = self.select(s)
        dec = DecimalNumber(float(value), num_decimal_places=len(s.split(".")[1]) if "." in s else 0,
                            font_size=kwargs.get("font_size", self.font_size if hasattr(self, "font_size") else 48))
        if len(group):
            dec.move_to(VGroup(*group))
            dec.set_color(group[0].get_color())
            group.set_opacity(0)
        self.add(dec)
        return dec


class TexText(Tex):
    _text_mode = True


MathTex = Tex
OldTex = Tex
OldTexText = TexText
SingleStringMathTex = Tex
Title = lambda *a, **k: TexText(*a, **k).to_edge(UP)  # noqa: E731


# ============================================================================
# numbers without LaTeX
# ============================================================================
class DecimalNumber(VGroup):
    def __init__(self, number=0, num_decimal_places=2, include_sign=False, group_with_commas=True, unit=None,
                 font_size=48, color=None, fill_color=None, edge_to_fix=LEFT, show_ellipsis=False,
                 include_background_rectangle=False, **kwargs):
        super().__init__()
        self.number = number
        self.num_decimal_places = num_decimal_places
        self.include_sign = include_sign
        self.group_with_commas = group_with_commas
        self.unit = unit
        self.font_size = font_size
        self.edge_to_fix = edge_to_fix
        self.show_ellipsis = show_ellipsis
        self._color = color or fill_color or WHITE
        self._font = kwargs.get("font", "")
        self._build(number, first=True)

    def _format(self, value):
        value = float(value)
        s = f"{abs(value):,.{self.num_decimal_places}f}" if self.group_with_commas else f"{abs(value):.{self.num_decimal_places}f}"
        sign = "-" if (value < 0 and round(abs(value), self.num_decimal_places) != 0) else ("+" if self.include_sign else "")
        if value < 0 and round(abs(value), self.num_decimal_places) == 0:
            sign = "-" if self.include_sign is False and False else sign
        out = sign + s
        if self.show_ellipsis:
            out += "..."
        if self.unit:
            out += latex_to_text(self.unit) if "\\" in self.unit else self.unit
        return out

    def _build(self, value, first=False):
        t = Text(self._format(value), font_size=self.font_size, color=self._color, font=self._font)
        if not first:
            color = self.get_color() if len(self.submobjects) else self._color
            t.set_color(color)
            old = self.copy()
            t.move_to(old.get_critical_point(self.edge_to_fix) if len(old.submobjects) else ORIGIN,
                      aligned_edge=self.edge_to_fix)
            if len(old.submobjects):
                t.set_opacity(self.get_fill_opacity() if hasattr(self, "get_fill_opacity") else 1)
        self.submobjects = []
        self.add(*t.submobjects)
        self.number = value

    def set_value(self, number):
        self._build(number)
        return self

    def get_value(self):
        return self.number

    def increment_value(self, delta=1):
        return self.set_value(self.number + delta)

    def get_tex(self):
        return self._format(self.number)

    @property
    def text(self):
        return self._format(self.number)


class Integer(DecimalNumber):
    def __init__(self, number=0, num_decimal_places=0, **kw):
        super().__init__(number, num_decimal_places=num_decimal_places, **kw)


class ChangeDecimalToValue(Animation):
    def __init__(self, decimal_mob, target_number, **kwargs):
        self.start_number = decimal_mob.number
        self.target_number = target_number
        super().__init__(decimal_mob, **kwargs)

    def interpolate_mobject(self, alpha):
        a = self.rate_func(alpha)
        self.mobject.set_value(interpolate(self.start_number, self.target_number, a))


class CountInFrom(ChangeDecimalToValue):
    def __init__(self, decimal_mob, source_number=0, **kwargs):
        super().__init__(decimal_mob, decimal_mob.number, **kwargs)
        self.start_number = source_number


class Variable(VGroup):
    def __init__(self, value, label, **kw):
        super().__init__()
        self.label = Tex(label) if isinstance(label, str) else label
        self.value = DecimalNumber(value, **kw)
        self.add(self.label, self.value)
        self.arrange(RIGHT)
        self.tracker = ValueTracker(value)


class _GLNumberLineMixin:
    def add_numbers(self, x_values=None, excluding=None, font_size=24, num_decimal_places=None, **kw):
        if x_values is None:
            x_values = self.get_tick_range()
        excluding = excluding or []
        nums = VGroup()
        for x in x_values:
            if any(abs(x - e) < 1e-9 for e in excluding):
                continue
            ndp = num_decimal_places if num_decimal_places is not None else (0 if float(x).is_integer() else 2)
            m = DecimalNumber(x, num_decimal_places=ndp, font_size=font_size)
            m.next_to(self.n2p(x), DOWN, buff=0.15)
            nums.add(m)
        self.numbers = nums
        self.add(nums)
        return nums


class NumberLine(_GLNumberLineMixin, _CENumberLine):
    def __init__(self, x_range=(-8, 8, 1), width=None, unit_size=None, include_numbers=False, numbers_to_exclude=None,
                 decimal_number_config=None, line_to_number_buff=None, numbers_with_elongated_ticks=None,
                 big_tick_spacing=None, tick_size=None, **kw):
        x_range = list(x_range)
        if width is not None:
            kw["length"] = width
        elif unit_size is not None:
            kw["unit_size"] = unit_size
        if tick_size is not None:
            kw["tick_size"] = tick_size
        if numbers_with_elongated_ticks is not None:
            kw["numbers_with_elongated_ticks"] = numbers_with_elongated_ticks
        kw["include_numbers"] = False
        super().__init__(x_range=x_range, **kw)
        self._number_font_size = 24
        if include_numbers:
            self.add_numbers(excluding=numbers_to_exclude or [], font_size=(decimal_number_config or {}).get("font_size", 24))

    def get_tick_range(self):
        r = self.x_range
        return np.arange(r[0], r[1] + r[2] * 0.5, r[2]) if len(r) >= 3 else np.arange(r[0], r[1] + 1)


class UnitInterval(NumberLine):
    def __init__(self, x_range=(0, 1, 0.1), unit_size=10, numbers_with_elongated_ticks=(0, 1), decimal_number_config=None,
                 include_numbers=False, **kw):
        kw.setdefault("tick_size", 0.1)
        super().__init__(x_range=x_range, unit_size=unit_size, numbers_with_elongated_ticks=list(numbers_with_elongated_ticks),
                         include_numbers=include_numbers, decimal_number_config=decimal_number_config, **kw)


class Axes(_CEAxes):
    def __init__(self, x_range=(-1, 10, 1), y_range=(-1, 5, 1), width=None, height=None, axis_config=None, **kw):
        if width is not None:
            kw["x_length"] = width
        if height is not None:
            kw["y_length"] = height
        ac = dict(axis_config or {})
        ac["include_numbers"] = False
        for k in ("num_sampled_graph_points_per_tick",):
            kw.pop(k, None)
        super().__init__(x_range=list(x_range), y_range=list(y_range), axis_config=ac, **kw)

    def get_graph(self, function, x_range=None, **kw):
        return self.plot(function, x_range=x_range, **{k: v for k, v in kw.items() if k in ("color", "use_smoothing", "stroke_width", "discontinuities")})

    def add_coordinate_labels(self, *a, **k):
        return VGroup()

    def get_axis_labels(self, x_label="x", y_label="y", **kw):
        xl = Tex(x_label, font_size=30) if isinstance(x_label, str) else x_label
        yl = Tex(y_label, font_size=30) if isinstance(y_label, str) else y_label
        xl.next_to(self.x_axis.get_end(), DOWN, buff=0.2)
        yl.next_to(self.y_axis.get_end(), LEFT, buff=0.2)
        return VGroup(xl, yl)


class NumberPlane(_CENumberPlane):
    def __init__(self, x_range=(-8, 8, 1), y_range=(-4, 4, 1), width=None, height=None, axis_config=None, **kw):
        if width is not None:
            kw["x_length"] = width
        if height is not None:
            kw["y_length"] = height
        ac = dict(axis_config or {})
        ac["include_numbers"] = False
        for k in ("faded_line_ratio", "background_line_style"):
            pass
        super().__init__(x_range=list(x_range), y_range=list(y_range), axis_config=ac, **kw)


# ============================================================================
# animations
# ============================================================================
class FadeIn(_CEFadeIn):
    def __init__(self, mobject, shift=None, scale=1.0, **kwargs):
        super().__init__(mobject, shift=shift, scale=scale, **kwargs)


class FadeOut(_CEFadeOut):
    def __init__(self, mobject, shift=None, scale=1.0, **kwargs):
        super().__init__(mobject, shift=shift, scale=scale, **kwargs)


VFadeIn = FadeIn
VFadeOut = FadeOut


class LaggedStart(_CELaggedStart):
    def __init__(self, *animations, lag_ratio=0.05, **kwargs):
        super().__init__(*_flat(animations), lag_ratio=lag_ratio, **kwargs)


def FlashAround(mobject, buff=0.1, time_width=1.0, stroke_width=3, color=YELLOW, run_time=1.0, **kw):
    rect = SurroundingRectangle(mobject, buff=buff, color=color, stroke_width=stroke_width)
    return ShowPassingFlash(rect, time_width=time_width, run_time=run_time)


def FlashUnder(mobject, buff=0.1, time_width=1.0, stroke_width=3, color=YELLOW, run_time=1.0, **kw):
    line = Line(mobject.get_corner(DL) + DOWN * buff, mobject.get_corner(DR) + DOWN * buff, color=color, stroke_width=stroke_width)
    return ShowPassingFlash(line, time_width=time_width, run_time=run_time)


VShowPassingFlash = ShowPassingFlash
TransformMatchingStrings = TransformMatchingShapes
TransformMatchingTex = TransformMatchingShapes
TransformMatchingParts = TransformMatchingShapes


def FlashyFadeIn(mobject, **kw):
    return FadeIn(mobject, **kw)


# ============================================================================
# missing artwork -> placeholders
# ============================================================================
MISSING_ASSETS: dict = {}  # asset name -> how many times it was asked for (tools/smoke.py reports this)


class _Placeholder(VGroup):
    """A labelled box standing in for artwork that is not in the repository.

    Labels are text (slow to draw), so only the first few copies keep theirs: a 20 x 20 grid of one missing
    picture is 400 plain boxes instead of 400 pieces of text.
    """

    is_placeholder = True
    _copies = 0

    def copy(self):
        _Placeholder._copies += 1
        if _Placeholder._copies > 4 and len(self.submobjects) > 1:
            return _Placeholder(self.submobjects[0].copy())
        return super().copy()


def _placeholder(name, width=2.0, height=1.2, color=GREY_D):
    key = str(name)
    MISSING_ASSETS[key] = MISSING_ASSETS.get(key, 0) + 1
    r = Rectangle(width=width, height=height, stroke_color=GREY_B, stroke_width=1.5, fill_color=color, fill_opacity=0.35)
    t = Text(Path(key).name[:28], font_size=14, color=GREY_B)
    t.move_to(r)
    return _Placeholder(r, t)


def _resolve_asset(name):
    p = Path(str(name))
    if p.exists():
        return p
    for base in _ASSET_DIRS:
        for cand in (base / p, base / p.name):
            if cand.exists():
                return cand
        if not p.suffix:
            for ext in (".svg", ".png", ".jpg", ".jpeg", ".gif"):
                if (base / (p.name + ext)).exists():
                    return base / (p.name + ext)
    return _find_in_lectures(p)


_LECTURE_FILES = None  # lower-case file name -> [paths], every image / svg under lectures/


def _find_in_lectures(p: Path):
    """The converted lectures keep their artwork in lectures/<name>/images/...; find a file by name (and as much of
    the folder part as matches), whatever lecture asked for it."""
    global _LECTURE_FILES
    if _LECTURE_FILES is None:
        _LECTURE_FILES = {}
        try:
            from utils.paths import LECTURES

            for f in Path(LECTURES).rglob("*"):
                if f.suffix.lower() in (".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp") and f.is_file():
                    _LECTURE_FILES.setdefault(f.name.lower(), []).append(f)
        except Exception:
            pass
    names = [p.name.lower()] if p.suffix else [p.name.lower() + e for e in (".svg", ".png", ".jpg", ".jpeg")]
    want = "/".join(x for x in p.as_posix().lower().split("/") if x not in ("", ".", ".."))
    want = want.rsplit(".", 1)[0] if p.suffix else want
    for name in names:
        hits = _LECTURE_FILES.get(name, [])
        for h in hits:
            if h.as_posix().lower().rsplit(".", 1)[0].endswith(want):
                return h
        if hits:
            return hits[0]
    return None


_ASSET_DIRS = [Path.cwd()]


def add_asset_dir(path):
    """Tell the shim where images / svgs live (called by the support package's __init__)."""
    p = Path(path)
    if p not in _ASSET_DIRS:
        _ASSET_DIRS.insert(0, p)


class ImageMobject(_CEImageMobject):
    """Like Manim's, but a missing file (or a URL) becomes a labelled placeholder rectangle."""

    def __new__(cls, filename_or_array=None, *args, **kwargs):
        if isinstance(filename_or_array, (str, Path)):
            f = _resolve_asset(filename_or_array)
            if f is None or str(filename_or_array).startswith("http"):
                return _placeholder(filename_or_array, kwargs.get("width", 3.2) if "width" in kwargs else 3.2,
                                    kwargs.get("height", 1.8) if "height" in kwargs else 1.8)
        return super().__new__(cls)

    def __init__(self, filename_or_array=None, *args, height=None, width=None, **kwargs):
        if isinstance(filename_or_array, (str, Path)):
            f = _resolve_asset(filename_or_array)
            filename_or_array = str(f) if f else filename_or_array
        kwargs.pop("opacity", None)
        super().__init__(filename_or_array, *args, **{k: v for k, v in kwargs.items() if k in ("scale_to_resolution", "invert", "image_mode")})
        if height is not None:
            self.set_height(height)
        elif width is not None:
            self.set_width(width)


class SVGMobject(_CESVGMobject):
    """Like Manim's, but a missing file becomes a placeholder shape."""

    def __new__(cls, file_name=None, *args, **kwargs):
        if isinstance(file_name, (str, Path)):
            f = _resolve_asset(file_name if str(file_name).endswith(".svg") else str(file_name) + ".svg")
            if f is None:
                return _placeholder(file_name, 1.0, 1.0)
        return super().__new__(cls)

    def __init__(self, file_name=None, *args, height=None, width=None, **kwargs):
        f = _resolve_asset(file_name if str(file_name).endswith(".svg") else str(file_name) + ".svg")
        keep = {k: v for k, v in kwargs.items() if k in ("should_center", "color", "fill_color", "fill_opacity", "stroke_color",
                                                          "stroke_width", "stroke_opacity", "opacity")}
        keep.pop("opacity", None)
        if f is None:  # a subclass of SVGMobject asked for art we don't have
            VMobject.__init__(self)
            MISSING_ASSETS[str(file_name)] = MISSING_ASSETS.get(str(file_name), 0) + 1
            if "arrow" in str(file_name).lower():
                self.add(Arrow(LEFT * 0.5, RIGHT * 0.5, buff=0, color=GREY_B, stroke_width=4))
            else:
                self.add(Square(side_length=1.0, stroke_color=GREY_B, stroke_width=2, fill_color=GREY_D, fill_opacity=0.4))
            self.is_placeholder = True
            if height is not None:
                self.set_height(height)
            elif width is not None:
                self.set_width(width)
            return
        super().__init__(str(f), **keep)
        if height is not None:
            self.set_height(height)
        elif width is not None:
            self.set_width(width)


class VideoMobject(VGroup):
    def __new__(cls, *args, **kwargs):
        return _placeholder(args[0] if args else "video", 3.2, 1.8)


class SVGMobjectLike(SVGMobject):
    pass


# ============================================================================
# the Scene
# ============================================================================
def _pretty(name):
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", name)


class InteractiveScene(BeatLecture):
    """A 3b1b scene as one beat.  ``construct`` is the author's own method, untouched; ``embed()`` = a click point."""

    speed = 1.0
    min_run = 0.0
    background = BLACK

    def __init_subclass__(cls, **kw):
        super().__init_subclass__(**kw)
        orig = cls.__dict__.get("construct")
        if orig is not None and not getattr(orig, "_gl_wrapped", False):

            def construct(self, _orig=orig):
                if getattr(self, "_in_gl_construct", False):  # reached through super().construct()
                    return _orig(self)
                self._in_gl_construct = True
                try:
                    self.camera.background_color = ManimColor(self.background)
                    self.beat(_pretty(type(self).__name__), lambda: self._run_gl_construct(_orig))
                finally:
                    self._in_gl_construct = False
                self._write_beat_list()

            construct._gl_wrapped = True
            cls.construct = construct

    # BeatLecture machinery that must not retime GL scenes
    def compile_animations(self, *args, **kwargs):
        return super(BeatLecture, self).compile_animations(*args, **kwargs)  # skip BeatLecture's retiming

    def main(self):  # not used: construct() is the author's
        pass

    @property
    def frame(self):
        return self.camera.frame

    def play(self, *args, **kwargs):
        args = [a for a in _flat(args) if a is not None]
        if not args:
            return
        return super().play(*args, **kwargs)

    def embed(self, *a, **k):
        self.next_slide()

    def add_sound(self, *a, **k):
        pass

    def checkpoint_paste(self, *a, **k):
        pass

    def checkpoint(self, *a, **k):
        pass

    def wait_until(self, *a, **k):
        self.wait(0.5)

    def set_floor_plane(self, *a, **k):
        # What follows is a 3-D surface (camera.reorient, Surface ...): this renderer is 2-D only, so the scene
        # ends here, with a note, instead of crashing half way.
        raise Unsupported3D("the 3-D surface section")

    def _run_gl_construct(self, original):
        try:
            original(self)
        except Unsupported3D:
            note = Text("(the 3-D surface that follows is not supported in this version)", font_size=24, color=GREY_B)
            note.to_edge(DOWN, buff=0.3)
            self.play(FadeIn(note))
            self.wait(2)

    @property
    def time(self):
        return self.renderer.time


class SideScrollEndScreen(InteractiveScene):
    def construct(self):
        t = Text("End screen (placeholder)", font_size=36, color=GREY_B)
        self.add(t)
        self.wait(1)


EndScreen = SideScrollEndScreen
LogoGenerationTemplate = InteractiveScene
OpeningQuote = InteractiveScene


# ---- pi creatures (art lives on 3b1b's Dropbox: simple stand-ins) ---------------------------------
class PiCreature(VGroup):
    def __init__(self, mode="plain", color=BLUE_E, height=3.0, flip_at_start=False, **kw):
        super().__init__()
        self.mode = mode
        body = Circle(radius=0.5, fill_color=color, fill_opacity=1, stroke_width=0)
        eyes = VGroup()
        for s in (-1, 1):
            w = Circle(radius=0.14, fill_color=WHITE, fill_opacity=1, stroke_width=0).move_to(UP * 0.12 + RIGHT * s * 0.2)
            p = Dot(radius=0.06, color=BLACK).move_to(w)
            eyes.add(VGroup(w, p))
        mouth = Arc(radius=0.2, start_angle=PI * 1.15, angle=PI * 0.7, stroke_width=3, color=BLACK).shift(DOWN * 0.18)
        self.body, self.eyes, self.mouth = body, eyes, mouth
        self.add(body, eyes, mouth)
        self.set_height(height)
        self.is_flipped = False

    def change(self, mode, look_at=None):
        self.mode = mode
        if look_at is not None:
            return self.animate.look_at(look_at)
        return self.animate.scale(1.0)

    change_mode = change

    def look_at(self, point_or_mobject):
        return self

    def look(self, direction):
        return self

    def blink(self):
        return self

    def get_eyes(self):
        return self.eyes

    def get_mode(self):
        return self.mode

    def flip(self, axis=UP, **kw):
        self.is_flipped = not self.is_flipped
        return super().flip(axis)

    def says(self, text, **kw):
        return Write(Text(text, font_size=28).next_to(self, UP))

    def get_bubble(self, *a, **k):
        return VGroup()


class Randolph(PiCreature):
    def __init__(self, mode="plain", **kw):
        super().__init__(mode, color=BLUE_E, **kw)


class Mortimer(PiCreature):
    def __init__(self, mode="plain", **kw):
        super().__init__(mode, color=GREY_BROWN, **kw)


class Mathematician(PiCreature):
    def __init__(self, mode="plain", **kw):
        super().__init__(mode, color=GREY_D, **kw)


Teacher = Mortimer
Student = Randolph


def Blink(pi_creature, **kw):
    return Wait(0.3)


class TeacherStudentsScene(InteractiveScene):
    def setup(self):
        super().setup()
        self.teacher = Mortimer().to_corner(DR)
        self.students = VGroup(*[Randolph() for _ in range(3)])
        self.students.arrange(RIGHT).to_corner(DL)
        self.pi_creatures = VGroup(self.teacher, *self.students)
        self.add(self.pi_creatures)

    def teacher_says(self, text, **kw):
        return [Write(Text(str(text), font_size=28).next_to(self.teacher, UP))]

    def student_says(self, text, index=0, **kw):
        return [Write(Text(str(text), font_size=28).next_to(self.students[index], UP))]

    def play_student_changes(self, *modes, **kw):
        self.wait(1)

    def change_student_modes(self, *modes, **kw):
        self.play(Wait(0.5))

    def get_student_changes(self, *modes, **kw):
        return [Wait(0.5)]

    def get_teacher(self):
        return self.teacher

    def get_students(self):
        return self.students

    def zoom_in_on_thought_bubble(self, *a, **k):
        pass


PiCreatureScene = TeacherStudentsScene


# ============================================================================
# round 2: signatures / helpers found by the smoke tests
# ============================================================================
import collections.abc as _abc
from manim import Rectangle as _CERectangle, RoundedRectangle as _CERoundedRectangle, LaggedStartMap as _CELaggedStartMap


class Rectangle(_CERectangle):
    def __init__(self, width=4.0, height=2.0, **kw):
        super().__init__(width=width, height=height, **kw)


class RoundedRectangle(_CERoundedRectangle):
    def __init__(self, width=4.0, height=2.0, corner_radius=0.5, **kw):
        super().__init__(width=width, height=height, corner_radius=corner_radius, **kw)


def LaggedStartMap(anim_class, group, *args, lag_ratio=0.05, run_time=2.0, **anim_kwargs):
    """3b1b: one ``anim_class(sub, *args, **kwargs)`` per submobject of ``group``, staggered."""
    anims = [anim_class(sub, *args, **anim_kwargs) for sub in group]
    return LaggedStart(*anims, lag_ratio=lag_ratio, run_time=run_time)


_orig_animation_init = Animation.__init__


def _animation_init(self, mobject, *a, time_span=None, **kw):
    """``time_span=(start, end)``: the animation only runs inside that window of ``run_time``."""
    if time_span is not None:
        start, end = time_span
        total = kw.get("run_time", end)
        kw["run_time"] = total
        base = kw.pop("rate_func", None) or smooth

        def windowed(t, _s=start / total, _e=end / total, _f=base):
            return _f(float(np.clip((t - _s) / max(_e - _s, 1e-9), 0, 1)))

        kw["rate_func"] = windowed
    _orig_animation_init(self, mobject, *a, **kw)


Animation.__init__ = _animation_init


class _OutputStub:
    def __init__(self):
        self._root = Path(tempfile.gettempdir()) / "gl_stub" / "a" / "b" / "c"

    def get_output_file_rootname(self):
        return self._root

    def __getattr__(self, name):
        return lambda *a, **k: None


InteractiveScene.file_writer = property(lambda self: _OutputStub())


# Axes build their axes from Manim's own NumberLine, so the LaTeX-free numbers go on that class too
_CENumberLine.add_numbers = _GLNumberLineMixin.add_numbers


def _get_number_mobject(self, x, font_size=24, num_decimal_places=None, **kw):
    ndp = num_decimal_places if num_decimal_places is not None else (0 if float(x).is_integer() else 2)
    m = DecimalNumber(x, num_decimal_places=ndp, font_size=font_size)
    m.next_to(self.n2p(x), DOWN, buff=0.15)
    return m


_CENumberLine.get_number_mobject = _get_number_mobject


# ---- colour helpers, dots ---------------------------------------------------------------------------
from manim import color_gradient as _ce_color_gradient


def color_gradient(reference_colors, length_of_output, interp_by_hsl=False, **kw):
    return _ce_color_gradient(reference_colors, length_of_output)


@_P(Mobject)
def make_3d(self, *a, **k):
    return self


@_P(Mobject)
def pfp(self, alpha):
    return self.point_from_proportion(alpha)


class TrueDot(Dot):
    def __init__(self, center=ORIGIN, radius=0.05, **kw):
        if isinstance(center, Mobject):
            center = center.get_center()
        kw.pop("glow_factor", None)
        super().__init__(point=center, radius=radius, **kw)


class GlowDot(VGroup):
    """A soft glowing dot: a few concentric translucent discs."""

    def __init__(self, center=ORIGIN, radius=0.2, glow_factor=2.0, color=YELLOW, opacity=1.0, **kw):
        super().__init__()
        if isinstance(center, Mobject):
            center = center.get_center()
        n = 7
        outer = radius * max(1.5, 1 + glow_factor)
        for i in range(n):
            r = outer * (1 - i / n)
            self.add(Circle(radius=r, stroke_width=0, fill_color=color, fill_opacity=opacity * 0.9 / n * (1 + 0.6 * i / n)))
        self.move_to(center)
        self.radius = radius
        self.glow_factor = glow_factor

    def set_radius(self, radius):
        self.scale(radius / self.radius)
        self.radius = radius
        return self

    def set_glow_factor(self, g):
        return self


def random_bright_color(hue_range=(0.0, 1.0), saturation_range=(0.5, 0.8), luminance_range=(0.5, 1.0)):
    import colorsys
    h = random.uniform(*hue_range)
    s = random.uniform(*saturation_range)
    l = random.uniform(*luminance_range)
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return ManimColor.from_rgb((r, g, b))


random_color = random_bright_color


def ArrowTip(angle=-PI / 4, width=None, length=None, fill_color=WHITE, fill_opacity=1, stroke_width=0, **kw):
    tip = ArrowTriangleFilledTip(fill_opacity=fill_opacity, stroke_width=stroke_width, color=fill_color)
    tip.rotate(angle)
    return tip


from manim.mobject.mobject import _AnimationBuilder


def _set_anim_args(self, **kwargs):
    self.anim_args.update(kwargs)
    return self


_AnimationBuilder.set_anim_args = _set_anim_args


@_P(Mobject)
def align_data_and_family(self, other, *a, **k):
    self.align_data(other)
    return self


@_wrap(VMobject, "insert_n_curves")
def _insert_n_curves(orig, self, n, *a, **k):
    try:
        return orig(self, n, *a, **k)
    except (ValueError, IndexError):  # a degenerate sub-path: the extra curves are only cosmetic
        return self


# ---- more GL signatures -------------------------------------------------------------------------------
def get_output_dir():
    return str(Path(tempfile.gettempdir()) / "gl_output")


def _match_coord(axis):
    def match(self, other, direction=None, **kw):
        if isinstance(other, Mobject):
            try:
                return _CE_MATCH[axis](self, other)
            except IndexError:  # `other` is empty
                return self
        return self.shift((other[axis] - self.get_center()[axis]) * np.eye(3)[axis])  # a point, as in GL

    return match


_CE_MATCH = {0: Mobject.match_x, 1: Mobject.match_y, 2: Mobject.match_z}
Mobject.match_x, Mobject.match_y, Mobject.match_z = _match_coord(0), _match_coord(1), _match_coord(2)

from manim import ThreeDAxes as _CEThreeDAxes


class ThreeDAxes(_CEThreeDAxes):
    def __init__(self, x_range=(-6, 6, 1), y_range=(-5, 5, 1), z_range=(-4, 4, 1), width=None, height=None, depth=None,
                 axis_config=None, **kw):
        if width is not None:
            kw["x_length"] = width
        if height is not None:
            kw["y_length"] = height
        if depth is not None:
            kw["z_length"] = depth
        ac = dict(axis_config or {})
        ac["include_numbers"] = False
        for k in ("z_axis_config", "num_axis_pieces", "num_sampled_graph_points_per_tick"):
            kw.pop(k, None)
        super().__init__(x_range=list(x_range), y_range=list(y_range), z_range=list(z_range), axis_config=ac, **kw)

    def get_graph(self, function, x_range=None, **kw):
        return self.plot(function, x_range=x_range, **{k: v for k, v in kw.items() if k in ("color", "use_smoothing", "stroke_width")})

    def add_coordinate_labels(self, *a, **k):
        return VGroup()


def _says(self, text, mode=None, look_at=None, **kw):
    return Write(Text(str(text), font_size=28).next_to(self, UP))


PiCreature.says = _says


def _tss_setup(orig):
    def setup(self):
        orig(self)
        self.screen = ScreenRectangle(height=4).to_corner(UR)

    return setup


TeacherStudentsScene.setup = _tss_setup(TeacherStudentsScene.setup)
TeacherStudentsScene.change_students = lambda self, *modes, **kw: [Wait(0.5)]
TeacherStudentsScene.teacher_changes = lambda self, *a, **kw: [Wait(0.5)]
TeacherStudentsScene.play_teacher_changes = lambda self, *a, **kw: self.wait(0.5)


# ---- round 3 ---------------------------------------------------------------------------------------------
from manim import interpolate_color as _ce_interpolate_color, TracedPath as _TracedPath


def interpolate_color(c1, c2, alpha):
    return _ce_interpolate_color(ManimColor(c1), ManimColor(c2), alpha)


class BulletedList(VGroup):
    def __init__(self, *items, buff=0.3, aligned_edge=LEFT, font_size=36, bullet="\u2022", **kw):
        super().__init__()
        for item in items:
            line = VGroup(Text(bullet, font_size=font_size), TexText(str(item), font_size=font_size))
            line.arrange(RIGHT, buff=0.2, aligned_edge=DOWN)
            self.add(line)
        self.arrange(DOWN, buff=buff, aligned_edge=aligned_edge)


def TracingTail(mob_or_func, stroke_width=5, stroke_color=WHITE, time_traced=1.0, **kw):
    func = mob_or_func if callable(mob_or_func) else mob_or_func.get_center
    return _TracedPath(func, stroke_color=stroke_color, stroke_width=stroke_width, dissipating_time=time_traced)


class Disk3D(Circle):
    def __init__(self, radius=1.0, resolution=None, **kw):
        super().__init__(radius=radius, fill_opacity=kw.pop("fill_opacity", 0.5), stroke_width=kw.pop("stroke_width", 1))


@_P(Mobject)
def get_shape(self):
    return np.array([self.width, self.height, self.depth])


@_P(Mobject)
def set_shape(self, *dims):
    if len(dims) > 0 and dims[0] is not None:
        self.stretch_to_fit_width(dims[0])
    if len(dims) > 1 and dims[1] is not None:
        self.stretch_to_fit_height(dims[1])
    return self


class _VideoPlaceholder(VGroup):
    """Stands in for a video clip that is not in the repository."""

    def play_from(self, *a, **k):
        return self

    play = pause = set_time = set_loop = play_from


class VideoMobject(VGroup):
    def __new__(cls, *args, **kwargs):
        vg = _VideoPlaceholder()
        vg.add(*_placeholder(args[0] if args else "video", 3.2, 1.8).submobjects)
        return vg


def _scene_replace(orig):
    def replace(self, old, new):
        try:
            return orig(self, old, new)
        except ValueError:  # GL quietly adds the new mobject when the old one was never in the scene
            self.add(new)

    return replace


InteractiveScene.replace = _scene_replace(Scene.replace)

_orig_numberline_init = NumberLine.__init__


def _numberline_init(self, *a, big_tick_numbers=None, **kw):
    _orig_numberline_init(self, *a, **kw)


NumberLine.__init__ = _numberline_init


# ---- round 4 ---------------------------------------------------------------------------------------------
from manim import Arc as _CEArc


class Arc(_CEArc):
    """GL order: Arc(start_angle, angle, radius)."""

    def __init__(self, start_angle=0, angle=TAU / 4, radius=1.0, n_components=None, arc_center=ORIGIN, **kw):
        kw.pop("num_components", None)
        super().__init__(radius=radius, start_angle=start_angle, angle=angle, arc_center=arc_center, **kw)


def VFadeInThenOut(mobject, **kw):
    kw.setdefault("rate_func", there_and_back)
    return FadeIn(mobject, **kw)


def FullScreenFadeRectangle(fill_color=BLACK, fill_opacity=0.7, stroke_width=0, **kw):
    return FullScreenRectangle(fill_color=fill_color, fill_opacity=fill_opacity, stroke_width=stroke_width)


class VPrism(Rectangle):
    """GL's 3-D prism, drawn flat (width x height)."""

    def __init__(self, width=1.0, height=1.0, depth=None, **kw):
        kw.setdefault("fill_opacity", 0.5)
        super().__init__(width=width, height=height, **{k: v for k, v in kw.items() if k in ("fill_opacity", "fill_color", "stroke_width", "color", "stroke_color")})


class ThoughtBubble(VGroup):
    """A cloud-ish bubble: an ellipse with a trail of small circles."""

    def __init__(self, content=None, direction=LEFT, **kw):
        if not isinstance(content, Mobject) and content is not None:  # ThoughtBubble(LEFT) style call
            direction, content = content, None
        super().__init__()
        body = Ellipse(width=3.0, height=2.0, stroke_color=WHITE, stroke_width=2, fill_color=BLACK, fill_opacity=0.9)
        trail = VGroup(*[Circle(radius=r, stroke_color=WHITE, stroke_width=2, fill_color=BLACK, fill_opacity=0.9)
                         for r in (0.05, 0.1, 0.18)]).arrange(UR, buff=0.08)
        trail.next_to(body, DL, buff=0.0)
        self.body, self.trail = body, trail
        # like ManimGL's SVG bubble: self[0] = the three trail circles followed by the cloud
        self.add(VGroup(*trail.submobjects, body))
        self.content = VGroup()
        if content is not None:
            self.add_content(content)

    def add_content(self, mob):
        mob.set_max_width(self.body.width * 0.8)
        mob.set_max_height(self.body.height * 0.7)
        mob.move_to(self.body)
        self.content = mob
        self.add(mob)
        return self

    def pin_to(self, mob, *a, **k):
        self.next_to(mob, UR, buff=0.2)
        return self

    def resize_to_content(self, *a, **k):
        return self

    def get_content(self):
        return self.content

    def clear(self):
        return self


def _thinks(self, text, **kw):
    return Write(Text(str(text), font_size=28).next_to(self, UP))


PiCreature.thinks = _thinks
PiCreature.get_thought_bubble = lambda self, *a, **k: ThoughtBubble().next_to(self, UR, buff=0.1)
PiCreature.get_speech_bubble = lambda self, *a, **k: ThoughtBubble().next_to(self, UR, buff=0.1)
PiCreature.look_at = lambda self, *a, **k: self

_animation_init_2 = Animation.__init__


def _animation_init_3(self, mobject, *a, group_type=None, **kw):
    _animation_init_2(self, mobject, *a, **kw)


Animation.__init__ = _animation_init_3


# ---- round 5 ---------------------------------------------------------------------------------------------
interpolate_color_by_hsl = interpolate_color
_OutputStub.output_directory = property(lambda self: self._root)
Text.string = property(lambda self: getattr(self, "tex_string", None) or self._orig_text)
PiCreature.bubble = None


# ---- round 6 ---------------------------------------------------------------------------------------------
def _set_submobjects(self, submobject_list):
    self.submobjects = list(submobject_list)  # GL accepts any iterable (e.g. a VGroup); CE needs a list
    return self


Mobject.set_submobjects = _set_submobjects
_VideoPlaceholder.time = 0.0
_VideoPlaceholder.get_time = lambda self: 0.0
_VideoPlaceholder.get_duration = lambda self: 1.0

_orig_numberline_init_2 = NumberLine.__init__


def _numberline_init_2(self, *a, line_to_number_direction=None, line_to_number_buff=None, **kw):
    _orig_numberline_init_2(self, *a, **kw)


NumberLine.__init__ = _numberline_init_2


# ---- round 7 (found by tools/audit_live.py, which plays the animations) ---------------------------------------
def _mobject_interpolate_color(self, mobject1, mobject2, alpha):
    return self  # a plain Mobject has no colour to blend (VMobject / ImageMobject override this)


if Mobject.interpolate_color is not VMobject.interpolate_color:
    Mobject.interpolate_color = _mobject_interpolate_color


@_wrap(Mobject, "get_extremum_along_dim")
def _extremum_safe(orig, self, *a, **k):
    try:
        return orig(self, *a, **k)
    except IndexError:  # a group with no points: GL answers with the origin
        return 0.0


def _vgroup_radd(self, other):
    if isinstance(other, (list, tuple)):
        return VGroup(*other, *self.submobjects)
    return NotImplemented


VGroup.__radd__ = _vgroup_radd


def Checkmark(color=GREEN, stroke_width=6, **kw):
    mark = VMobject(stroke_color=color, stroke_width=stroke_width, fill_opacity=0)
    mark.set_points_as_corners([np.array([-0.35, 0.0, 0]), np.array([-0.1, -0.3, 0]), np.array([0.4, 0.4, 0])])
    return mark.set_color(color)


def Exmark(color=RED, stroke_width=6, **kw):
    a = Line(np.array([-0.3, 0.3, 0]), np.array([0.3, -0.3, 0]), stroke_width=stroke_width, color=color)
    b = Line(np.array([-0.3, -0.3, 0]), np.array([0.3, 0.3, 0]), stroke_width=stroke_width, color=color)
    return VGroup(a, b)


class Clock(VGroup):
    """A round clock face with an hour and a minute hand (ManimGL's Clock)."""

    def __init__(self, radius=1.0, **kw):
        super().__init__()
        self.circle = Circle(radius=radius, stroke_color=WHITE, stroke_width=3, fill_color=BLACK, fill_opacity=0.0)
        self.ticks = VGroup(*[
            Line(UP * radius * 0.88, UP * radius * 0.98, stroke_width=2, color=GREY_B).rotate(-k * TAU / 12, about_point=ORIGIN)
            for k in range(12)
        ])
        self.hour_hand = Line(ORIGIN, UP * radius * 0.5, stroke_width=5, color=WHITE)
        self.minute_hand = Line(ORIGIN, UP * radius * 0.78, stroke_width=3, color=WHITE)
        self.add(self.circle, self.ticks, self.hour_hand, self.minute_hand)


class ClockPassesTime(Animation):
    def __init__(self, clock, hours_passed=12, rate_func=linear, run_time=5, **kw):
        self.hours_passed = hours_passed
        super().__init__(clock, rate_func=rate_func, run_time=run_time, **{k: v for k, v in kw.items() if k in ("lag_ratio",)})

    def begin(self):
        clock = self.mobject
        self._hour0, self._min0 = clock.hour_hand.copy(), clock.minute_hand.copy()
        self._pivot = clock.circle.get_center()
        super().begin()

    def interpolate_mobject(self, alpha):
        clock, h = self.mobject, self.hours_passed * alpha
        clock.hour_hand.become(self._hour0.copy().rotate(-h * TAU / 12, about_point=self._pivot))
        clock.minute_hand.become(self._min0.copy().rotate(-h * TAU, about_point=self._pivot))


def cycle_animation(animation, **kw):
    """Keep an animation running forever (it loops) while the mobject is on screen."""
    mob = animation.mobject
    state = {"t": 0.0, "started": False}

    def updater(m, dt):
        if not state["started"]:
            animation.begin()
            state["started"] = True
        state["t"] = (state["t"] + dt) % max(animation.run_time, 1e-6)
        animation.interpolate(state["t"] / max(animation.run_time, 1e-6))

    mob.add_updater(updater)
    return mob


from manim import Code as _CECode  # noqa: E402


def Code(text=None, alignment=None, language="python", font_size=20, **kw):
    """ManimGL's Code(text): CE's Code wants code_string=... and has no `alignment`."""
    import textwrap

    if text is None:
        text = kw.pop("code_string", "")
    code = textwrap.dedent(str(text)).strip("\n")
    keep = {k: v for k, v in kw.items() if k in ("tab_width", "background")}
    obj = _CECode(code_string=code, language=language, formatter_style="monokai", add_line_numbers=False,
                  background_config={"stroke_width": 1, "stroke_color": GREY_D, "fill_color": "#1a1a1a", "buff": 0.2, "corner_radius": 0.1},
                  paragraph_config={"font_size": font_size}, **keep)
    return obj


from manim import ValueTracker as _CEValueTracker  # noqa: E402


class ValueTracker(_CEValueTracker):
    """CE's ValueTracker holds one number; ManimGL's may hold a vector (e.g. probabilities)."""

    def __init__(self, value=0, **kw):
        arr = np.asarray(value, dtype=float)
        super().__init__(float(arr) if arr.ndim == 0 else 0.0, **kw)
        self._vec = arr if arr.ndim else None

    def get_value(self):
        return self._vec.copy() if self._vec is not None else super().get_value()

    def set_value(self, value):
        arr = np.asarray(value, dtype=float)
        if arr.ndim == 0:
            self._vec = None
            return super().set_value(float(arr))
        self._vec = arr.copy()
        return self

    def interpolate(self, mobject1, mobject2, alpha, path_func=None, **kw):
        a, b = getattr(mobject1, "_vec", None), getattr(mobject2, "_vec", None)
        if a is not None and b is not None:
            self._vec = (1 - alpha) * a + alpha * b
            return self
        return super().interpolate(mobject1, mobject2, alpha, *(() if path_func is None else (path_func,)), **kw)


def _reverse_submobjects(self, recurse=False):
    self.submobjects.reverse()
    return self


if not hasattr(Mobject, "reverse_submobjects"):
    Mobject.reverse_submobjects = _reverse_submobjects


# ---- ManimGL parity: suspend_updating() sticks ---------------------------------------------------------------
# In ManimGL `mob.suspend_updating()` holds until `resume_updating()`.  Manim CE resumes the mobject's updaters again
# when ANY animation of that mobject ends, so a bit frozen with suspend_updating() started flickering after its next
# animation (and then crashed a later `.animate.set_value()`, whose glyphs no longer matched).
_gl_anim_begin, _gl_anim_finish = Animation.begin, Animation.finish


def _anim_begin(self):
    mob = getattr(self, "mobject", None)
    self._gl_held = [m for m in mob.get_family() if m.updating_suspended] if mob is not None else []
    return _gl_anim_begin(self)


def _anim_finish(self):
    _gl_anim_finish(self)
    for m in getattr(self, "_gl_held", ()):
        m.updating_suspended = True


Animation.begin = _anim_begin
Animation.finish = _anim_finish

# ---- ManimGL's Mobject.surround(mobject, buff=...) -----------------------------------------------------------
def _gl_surround(self, mobject, dim_to_match=0, stretch=False, buff=0.25, buffer_factor=None):
    self.replace(mobject, dim_to_match, stretch)
    if buffer_factor is not None:
        self.scale(buffer_factor)
    else:
        length = mobject.length_over_dim(dim_to_match)
        if length > 1e-8:
            self.scale((length + buff) / length)
    return self


Mobject.surround = _gl_surround

def _gl_circle_surround(self, mobject, dim_to_match=0, stretch=False, buff=0.25, buffer_factor=None):
    self.replace(mobject, dim_to_match, stretch)
    if buffer_factor is not None:
        self.scale(buffer_factor)
    else:
        self.stretch((self.width + 2 * buff) / max(self.width, 1e-8), 0)
        self.stretch((self.height + 2 * buff) / max(self.height, 1e-8), 1)
    return self


Circle.surround = _gl_circle_surround