"""Speed-ups that do not change what is drawn.

``Text(...)`` costs 50-90 ms in Manim (Pango -> SVG file -> SVG parse -> Bezier paths), and a lecture builds
thousands of them -- many of them identical (the same label, the same number).  ``install()`` makes the
second and later identical ``Text``/``MarkupText`` a copy of the first (about 10x cheaper).

Used automatically by ``utils.slides`` (so ``render.py`` benefits as well) and by the live engine.
"""

from __future__ import annotations

import copy

_CACHE: dict = {}
_MAX = 3000
_installed = False
stats = {"hits": 0, "misses": 0}


def _key(cls, text, args, kwargs):
    try:
        for v in list(args) + list(kwargs.values()):
            if hasattr(v, "submobjects") or callable(v):
                return None
        return (cls, str(text), repr(args), repr(sorted(kwargs.items())))
    except Exception:  # noqa: BLE001
        return None


def _wrap(base):
    orig = base.__init__
    if getattr(orig, "_fastcache", False):
        return

    def __init__(self, text="", *args, **kwargs):
        key = _key(type(self), text, args, kwargs)
        proto = _CACHE.get(key) if key else None
        if proto is not None:
            stats["hits"] += 1
            self.__dict__.update(copy.deepcopy(proto.__dict__))
            return
        orig(self, text, *args, **kwargs)
        stats["misses"] += 1
        if key and len(_CACHE) < _MAX:
            _CACHE[key] = _Proto(self)

    __init__._fastcache = True
    __init__.__wrapped__ = orig
    base.__init__ = __init__


class _Proto:
    """A frozen copy of a freshly built Text: only its attribute dict is kept."""

    def __init__(self, mob):
        self.__dict__ = copy.deepcopy(mob.__dict__)


def install():
    global _installed
    if _installed:
        return
    _installed = True
    from manim.mobject.text.text_mobject import MarkupText, Text

    _wrap(Text)
    _wrap(MarkupText)
    install_speedups()


# ----------------------------------------------------------------------------------------------
# Cairo path building and Mobject copying: the same results, several times faster
# ----------------------------------------------------------------------------------------------
_ATOMIC = (int, float, bool, str, type(None), bytes, complex)
# values that are never changed in place after a Mobject is built: copies may share them
_SHARED = {"ManimColor", "LineJointType", "CapStyleType", "Path", "WindowsPath", "PosixPath", "float64"}


def _fast_set_cairo_context_path(self, ctx, vmobject):
    """Camera.set_cairo_context_path with the per-curve work done in numpy / plain floats."""
    import numpy as np

    from manim.camera.camera import Camera

    pts = vmobject.points
    n = len(pts)
    if type(self).transform_points_pre_display is not Camera.transform_points_pre_display or n == 0:
        return _ORIG_PATH(self, ctx, vmobject)
    xy = pts[:, :2]
    if not np.isfinite(xy).all():
        return _ORIG_PATH(self, ctx, vmobject)
    atol = vmobject.tolerance_for_point_equality
    idx = np.arange(4, n, 4)
    splits = [0, n]
    if idx.size:
        a, b = xy[idx - 1], xy[idx]
        close = (np.abs(a - b) <= atol + 1.0e-5 * np.abs(b)).all(axis=1)
        splits = [0, *idx[~close].tolist(), n]
    flat = xy.ravel().tolist()
    ctx.new_path()
    for i1, i2 in zip(splits, splits[1:]):
        if i2 - i1 < 4:
            continue
        ctx.new_sub_path()
        ctx.move_to(flat[2 * i1], flat[2 * i1 + 1])
        for i in range(i1, i2 - ((i2 - i1) % 4), 4):
            ctx.curve_to(*flat[2 * i + 2 : 2 * i + 8])
        x0, y0, x1, y1 = flat[2 * i1], flat[2 * i1 + 1], flat[2 * i2 - 2], flat[2 * i2 - 1]
        if abs(x0 - x1) <= atol + 1.0e-5 * abs(x1) and abs(y0 - y1) <= atol + 1.0e-5 * abs(y1):
            ctx.close_path()
    return self


_ORIG_PATH = None


def _fast_deepcopy(self, memo):
    """Mobject.__deepcopy__ without the generic copy.deepcopy overhead on every attribute."""
    import numpy as np

    from manim.mobject.mobject import Mobject

    cls = self.__class__
    result = cls.__new__(cls)
    memo[id(self)] = result
    rd = result.__dict__
    deep = copy.deepcopy
    for k, v in self.__dict__.items():
        t = type(v)
        if t in _ATOMIC or t.__name__ in _SHARED:
            rd[k] = v
        elif t is np.ndarray and not v.flags.writeable:  # read-only arrays (picture pixels) are shared by copies
            rd[k] = v
        elif t is np.ndarray and v.dtype != object:
            r = memo.get(id(v))
            if r is None:
                r = memo[id(v)] = v.copy()
            rd[k] = r
        elif t is list and v and isinstance(v[0], Mobject):
            r = memo.get(id(v))
            if r is None:
                r = memo[id(v)] = [
                    (memo[id(m)] if id(m) in memo else m.__deepcopy__(memo)) if isinstance(m, Mobject) else deep(m, memo)
                    for m in v
                ]
            rd[k] = r
        else:
            rd[k] = deep(v, memo)
    result.original_id = str(id(self))
    return result


_patched = False


def install_speedups():
    global _patched, _ORIG_PATH
    if _patched:
        return
    _patched = True
    from manim.camera.camera import Camera
    from manim.mobject.mobject import Mobject

    global _ORIG_FAMILY
    _ORIG_FAMILY = Mobject.get_family
    Mobject.get_family = _fast_get_family
    Camera.display_multiple_non_background_colored_vmobjects = _fast_display_multiple
    _ORIG_PATH = Camera.set_cairo_context_path
    Camera.set_cairo_context_path = _fast_set_cairo_context_path
    Mobject.__deepcopy__ = _fast_deepcopy
    from utils import fastimage

    fastimage.install()
    _make_crashes_exit()
    _parse_svg_in_memory()


def _parse_svg_in_memory():
    """SVGMobject writes a modified copy of the file next to the original (`arrow_.svg`), parses it and deletes it.
    Two scenes using the same SVG at once (a parallel render, the audit) tripped over each other's copy
    ("no element found", "file not found").  Parse it from memory instead; same result, nothing on disk."""
    import io

    import svgelements as se
    from manim.mobject.svg import svg_mobject as sm

    def generate_mobject(self):
        element_tree = sm.ET.parse(self.get_file_path())
        new_tree = self.modify_xml_tree(element_tree)
        buffer = io.BytesIO()
        new_tree.write(buffer)
        buffer.seek(0)
        svg = se.SVG.parse(buffer)
        self.add(*self.get_mobjects_from(svg))
        self.flip(sm.RIGHT)  # Flip y

    sm.SVGMobject.generate_mobject = generate_mobject


def _make_crashes_exit():
    """When a scene raises, Manim prints the error but the process never ends: its movie-writer thread is not a daemon
    and waits for frames that will never come, so a failed render just sat there (for an hour, in one case).
    Tell that thread to stop as the error passes through."""
    from manim.scene.scene import Scene

    original = Scene.render

    def render(self, *args, **kwargs):
        try:
            return original(self, *args, **kwargs)
        except BaseException:
            queue = getattr(getattr(getattr(self, "renderer", None), "file_writer", None), "queue", None)
            if queue is not None:
                queue.put((-1, None))
            raise

    Scene.render = render


def _fast_get_family(self, recurse=True):
    """Mobject.get_family in one pass (the original rebuilds and de-duplicates lists at every level)."""
    out = []
    stack = [self]
    pop, push = stack.pop, stack.extend
    while stack:
        m = pop()
        out.append(m)
        subs = m.submobjects
        if subs:
            push(reversed(subs))
    if len({id(m) for m in out}) != len(out):  # a mobject shared between groups: keep Manim's exact behaviour
        return _ORIG_FAMILY(self, recurse)
    return out


_ORIG_FAMILY = None


def _width(w):
    try:
        return float(max(w)) if hasattr(w, "__len__") else float(w or 0)
    except (TypeError, ValueError):
        return 0.0


def _fast_display_multiple(self, vmobjects, pixel_array):
    """Camera.display_multiple_non_background_colored_vmobjects, skipping shapes that are entirely off screen."""
    ctx = self.get_cairo_context(pixel_array)
    from manim.camera.camera import Camera
    from manim.camera.moving_camera import MovingCamera

    if type(self) not in (Camera, MovingCamera):
        for vm in vmobjects:
            self.display_vectorized(vm, ctx)
        return
    fc, fw, fh = self.frame_center, self.frame_width, self.frame_height
    x0, x1 = fc[0] - fw / 2, fc[0] + fw / 2
    y0, y1 = fc[1] - fh / 2, fc[1] + fh / 2
    for vm in vmobjects:
        pts = vm.points
        if len(pts):
            m = 0.25 + 0.03 * max(_width(getattr(vm, "stroke_width", 0)), _width(getattr(vm, "background_stroke_width", 0)))
            xs, ys = pts[:, 0], pts[:, 1]
            if xs.max() < x0 - m or xs.min() > x1 + m or ys.max() < y0 - m or ys.min() > y1 + m:
                continue
        self.display_vectorized(vm, ctx)
