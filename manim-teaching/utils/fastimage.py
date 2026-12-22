"""Pictures that are cheap to copy, fade and draw.

Manim's ``ImageMobject`` keeps its own pixel array.  A moon made of ``ImageMobject(...).get_grid(20, 20)`` is 400 copies
of a megabyte, fading it re-computes 400 arrays every frame, and drawing it builds a full-frame image 400 times per
frame (about 300 ms for one frame).  Three changes, none of which alters what is drawn:

* the pixel array of a picture is read-only and shared between its copies; opacity changes produce (and cache) a new
  array instead of editing it in place;
* the camera skips pictures that are entirely off screen;
* a picture is resized only where it is visible (a tile that is much larger than the frame costs as much as the
  part you can see) and blended into just that part of the frame.
"""
from __future__ import annotations

import numpy as np

RESAMPLE_OVERRIDE = None  # live mode sets this to a cheaper filter (Image.BILINEAR)
_FADED: dict = {}  # (id(base), alpha*255 rounded) -> (base, array)
_FADED_MAX = 96
_done = False


def _freeze(a):
    a = np.ascontiguousarray(a)
    a.setflags(write=False)
    return a


def _faded(base, orig_alpha, alpha):
    """``base`` with its alpha channel multiplied by ``alpha`` (shared, read-only)."""
    k = int(round(float(alpha) * 255))
    if k >= 255:
        return base
    key = (id(base), k)
    hit = _FADED.get(key)
    if hit is not None and hit[0] is base:
        return hit[1]
    arr = base.copy()
    arr[:, :, 3] = orig_alpha * (k / 255.0)
    arr = _freeze(arr)
    if len(_FADED) >= _FADED_MAX:
        _FADED.pop(next(iter(_FADED)))
    _FADED[key] = (base, arr)
    return arr


def install():
    global _done
    if _done:
        return
    _done = True
    from manim.camera.camera import Camera
    from manim.camera.moving_camera import MovingCamera
    from manim.mobject.types.image_mobject import ImageMobject

    orig_init = ImageMobject.__init__
    orig_set_color = ImageMobject.set_color
    orig_interp = ImageMobject.interpolate_color

    def __init__(self, *a, **k):
        orig_init(self, *a, **k)
        self.pixel_array = self.pixel_array_base = _freeze(self.pixel_array)
        self.orig_alpha_pixel_array = _freeze(self.orig_alpha_pixel_array)
        self.image_opacity = 1.0

    def set_opacity(self, alpha):
        alpha = float(alpha)
        base = self.__dict__.get("pixel_array_base")
        if base is None:  # built without our __init__ (should not happen)
            self.pixel_array[:, :, 3] = self.orig_alpha_pixel_array * alpha
        else:
            self.pixel_array = _faded(base, self.orig_alpha_pixel_array, alpha)
        self.image_opacity = alpha
        self.stroke_opacity = alpha
        return self

    def set_color(self, color, alpha=None, family=True):
        if not self.pixel_array.flags.writeable:  # the pixels are about to be edited in place: take a private copy
            self.pixel_array = self.pixel_array.copy()
        r = orig_set_color(self, color, alpha, family)
        self.pixel_array = self.pixel_array_base = _freeze(self.pixel_array)
        self.orig_alpha_pixel_array = _freeze(self.pixel_array[:, :, 3])
        self.image_opacity = 1.0
        return r

    def interpolate_color(self, m1, m2, alpha):
        b1, b2 = m1.__dict__.get("pixel_array_base"), m2.__dict__.get("pixel_array_base")
        if b1 is not None and b1 is b2:  # the same picture at two opacities: just interpolate the opacity
            self.fill_opacity = m1.fill_opacity + (m2.fill_opacity - m1.fill_opacity) * alpha
            a = m1.image_opacity + (m2.image_opacity - m1.image_opacity) * alpha
            if self.__dict__.get("pixel_array_base") is not b1:
                self.pixel_array_base, self.orig_alpha_pixel_array = b1, m1.orig_alpha_pixel_array
            self.set_opacity(a)
            return
        orig_interp(self, m1, m2, alpha)
        if self.pixel_array is not None:  # keep the "shared, read-only" invariant after a real blend
            self.pixel_array = self.pixel_array_base = _freeze(self.pixel_array)
            self.orig_alpha_pixel_array = _freeze(self.pixel_array[:, :, 3])
            self.image_opacity = 1.0

    ImageMobject.__init__ = __init__
    ImageMobject.set_opacity = set_opacity
    ImageMobject.set_color = set_color
    ImageMobject.interpolate_color = interpolate_color

    orig_one = Camera.display_image_mobject
    state = {"last": None, "cache": {}}  # the last picture layout drawn, and finished frames of it

    def display_multiple(self, image_mobjects, pixel_array):
        if type(self) not in (Camera, MovingCamera):
            for im in image_mobjects:
                orig_one(self, im, pixel_array)
            return
        fc, fw, fh = self.frame_center, self.frame_width, self.frame_height
        x0, x1, y0, y1 = fc[0] - fw / 2, fc[0] + fw / 2, fc[1] - fh / 2, fc[1] + fh / 2
        H, W = pixel_array.shape[:2]
        _next_frame()
        jobs, sig = [], []
        image_mobjects = list(image_mobjects)
        try:  # which pictures touch the frame at all, for all of them at once
            P = np.array([im.points for im in image_mobjects])
            lo, hi = P.min(axis=1), P.max(axis=1)
            seen = ~((hi[:, 0] < x0) | (lo[:, 0] > x1) | (hi[:, 1] < y0) | (lo[:, 1] > y1))
            image_mobjects = [im for im, s in zip(image_mobjects, seen.tolist()) if s]
        except (ValueError, IndexError):  # pictures with different numbers of points / none
            pass
        for im in image_mobjects:
            g = _geometry(self, im, W, H)
            if g is None:
                continue
            if g == "rotated":
                jobs.append(("rotated", im))
                sig.append(None)
                continue
            jobs.append(("paint", g))
            # only shared, never-edited pixels can be recognised again by identity
            sig.append((id(g[0]), g[1:]) if not g[0].flags.writeable else None)
        if not jobs:
            return
        # Is the frame still plain background?  Then a see-through picture can be written straight into it, already
        # blended with that background at the picture's own (tiny) size, instead of being blended pixel by pixel.
        v = pixel_array.view(np.uint32) if pixel_array.flags.c_contiguous else None
        clean = bool(v is not None and (v == v.flat[0]).all())
        bgc = tuple(int(c) for c in pixel_array[0, 0, :3]) if clean else None
        painted = []

        def paint(todo):
            nonlocal clean
            for kind, g in todo:
                if kind == "rotated":
                    orig_one(self, g, pixel_array)
                    clean = False
                    continue
                r = g[4:8]
                free = clean and not any(r[0] < q[2] and q[0] < r[2] and r[1] < q[3] and q[1] < r[3] for q in painted)
                _paint(pixel_array, g, bgc if free else None)
                painted.append(r)

        # The pictures at the back that look exactly as in the previous frame (a still moon under a moving robot) are
        # drawn once: if the frame is still empty background, their finished result is remembered and copied back.
        last, state["last"] = state["last"], sig
        k = 0
        while last is not None and k < len(sig) and k < len(last) and sig[k] is not None and sig[k] == last[k]:
            k += 1
        start = 0
        if k and clean:
            pkey = (tuple(sig[:k]), W, H)
            bg = int(v.flat[0])
            hit = state["cache"].get(pkey)
            if hit is not None and hit[1] == bg:
                pixel_array[...] = hit[0]
                painted.extend(g[4:8] for _k, g in jobs[:k])
            else:
                paint(jobs[:k])
                if len(state["cache"]) >= 3:
                    state["cache"].pop(next(iter(state["cache"])))
                # (finished frame, background colour it was drawn over, the arrays: keeps their ids from being reused)
                state["cache"][pkey] = (pixel_array.copy(), bg, [g[0] for _k, g in jobs[:k]])
            start = k
        paint(jobs[start:])

    Camera.display_multiple_image_mobjects = display_multiple


def _geometry(cam, im, W, H):
    """Where a picture lands on the frame: None (not visible), "rotated" (use Manim's own drawing), or a tuple
    (pixels, size, source box, resampling, x0, y0, x1, y1)."""
    from scipy.spatial.distance import pdist

    from manim import TAU
    from manim.utils.space_ops import angle_of_vector

    corner = cam.points_to_pixel_coords(im, im.points)
    ul, ur, dl, _ = corner
    right, down = ur - ul, dl - ul
    angle = angle_of_vector(right)
    if int(360 * angle / TAU) != 0 or not np.isfinite(corner).all():
        return "rotated"
    if right[0] <= 0 or down[1] <= 0:
        return "rotated"  # mirrored: Manim's own path
    # Edges are rounded as numbers, not sizes: two pictures that touch (a tiled moon) then share the same pixel column
    # instead of leaving a one pixel gap or overlap (a visible line).
    x0f, y0f = int(np.floor(ul[0] + 0.5)), int(np.floor(ul[1] + 0.5))
    pw = max(int(np.floor(ur[0] + 0.5)) - x0f, 1)
    ph = max(int(np.floor(dl[1] + 0.5)) - y0f, 1)
    nul = np.array([x0f, y0f])
    vx0, vy0 = max(int(nul[0]), 0), max(int(nul[1]), 0)
    vx1, vy1 = min(int(nul[0]) + pw, W), min(int(nul[1]) + ph, H)
    if vx1 <= vx0 or vy1 <= vy0:
        return None
    src = im.get_pixel_array()
    sh, sw = src.shape[:2]
    box = ((vx0 - nul[0]) * sw / pw, (vy0 - nul[1]) * sh / ph, (vx1 - nul[0]) * sw / pw, (vy1 - nul[1]) * sh / ph)
    return (src, (vx1 - vx0, vy1 - vy0), tuple(round(float(v), 4) for v in box), (RESAMPLE_OVERRIDE if RESAMPLE_OVERRIDE is not None else im.resampling_algorithm), vx0, vy0, vx1, vy1,
            pw, ph, int(nul[0]), int(nul[1]))


_RESIZED: dict = {}  # (id(pixels), width, height, resampling) -> (pixels, whole picture at that size)
_SEEN_NOW: set = set()
_SEEN_PREV: set = set()
_RESIZED_MAX_PIXELS = 5_000_000


def _next_frame():
    global _SEEN_NOW, _SEEN_PREV
    _SEEN_PREV, _SEEN_NOW = _SEEN_NOW, set()


def _sub_image(src, image, g, tag=None):
    """The visible part of a picture at its on-screen size.  A picture that keeps its size from frame to frame (a moon
    panning past the camera) is resized once as a whole and cropped; otherwise only the visible part is resized."""
    _src, size, box, res, vx0, vy0, vx1, vy1, pw, ph, nx, ny = g
    key = (id(src), pw, ph, res, tag)
    _SEEN_NOW.add(key)
    if not src.flags.writeable and pw * ph <= _RESIZED_MAX_PIXELS:
        hit = _RESIZED.get(key)
        if hit is None and key in _SEEN_PREV:
            if len(_RESIZED) >= 6:
                _RESIZED.pop(next(iter(_RESIZED)))
            hit = _RESIZED[key] = (src, image.resize((pw, ph), resample=res))
        if hit is not None and hit[0] is src:
            return hit[1].crop((vx0 - nx, vy0 - ny, vx1 - nx, vy1 - ny))
    return image.resize(size, resample=res, box=box)


_PRE: dict = {}  # (id(pixels), alpha, background) -> (pixels, the picture blended with that background)


def _preblend(src, image, flat, bg):
    from PIL import Image

    key = (id(src), flat, bg)
    hit = _PRE.get(key)
    if hit is not None and hit[0] is src:
        return hit[1]
    a = flat / 255.0
    rgb = src[:, :, :3].astype(np.float32) * a + np.array(bg, np.float32) * (1 - a) + 0.5
    img = Image.fromarray(rgb.astype(np.uint8), "RGB")
    if len(_PRE) >= 32:
        _PRE.pop(next(iter(_PRE)))
    _PRE[key] = (src, img)
    return img


def _paint(pixel_array, g, bg=None):
    """Draw one picture.  ``bg`` (an RGB tuple) means the part of the frame it lands on is still that plain colour."""
    from PIL import Image

    src, size, box, res, vx0, vy0, vx1, vy1 = g[:8]
    kind, image, flat = _pil_parts(src)
    if kind == "flat":  # one alpha for the whole picture (the usual case, and every faded one): RGB only
        if flat == 0:
            return
        if bg is not None and not src.flags.writeable and flat < 255:
            sub = _sub_image(src, _preblend(src, image, flat, bg), g, tag=(flat, bg))
            pixel_array[vy0:vy1, vx0:vx1, :3] = np.asarray(sub)
            return
        sub = _sub_image(src, image, g)
        if flat >= 255:
            pixel_array[vy0:vy1, vx0:vx1, :3] = np.asarray(sub)
            return
        if size[0] * size[1] <= 60_000:  # a small tile of a mosaic: plain numpy, no PIL round trip
            d = pixel_array[vy0:vy1, vx0:vx1, :3]
            a = flat / 255.0
            d[...] = np.asarray(sub) * np.float32(a) + d * np.float32(1 - a) + np.float32(0.5)
            return
        # whole RGBA rows copy much faster than 3 of 4 channels, and Pillow blends the four together
        region = Image.fromarray(np.ascontiguousarray(pixel_array[vy0:vy1, vx0:vx1]), "RGBA")
        pixel_array[vy0:vy1, vx0:vx1] = np.asarray(Image.blend(region, sub.convert("RGBA"), flat / 255.0))
        return
    # a picture with its own transparency (sprites): resize with Pillow's premultiplied RGBA, composite that part only
    sub = _sub_image(src, image, g)
    region = Image.fromarray(np.ascontiguousarray(pixel_array[vy0:vy1, vx0:vx1]), "RGBA")
    pixel_array[vy0:vy1, vx0:vx1] = np.asarray(Image.alpha_composite(region, sub))


_PIL: dict = {}  # id(read-only pixel array) -> (array, kind, image, constant alpha)


def _pil_parts(arr):
    """("flat", RGB image, alpha) when the picture has a single alpha value, else ("rgba", RGBA image, 0)."""
    from PIL import Image

    hit = _PIL.get(id(arr))
    if hit is not None and hit[0] is arr:
        return hit[1:]
    a = arr[:, :, 3]
    mn, mx = int(a.min()), int(a.max())
    if mn == mx:
        parts = ("flat", Image.fromarray(np.ascontiguousarray(arr[:, :, :3]), "RGB"), mx)
    else:
        parts = ("rgba", Image.fromarray(np.ascontiguousarray(arr), "RGBA"), 0)
    if not arr.flags.writeable:  # shared pixels never change: worth remembering
        if len(_PIL) >= 64:
            _PIL.pop(next(iter(_PIL)))
        _PIL[id(arr)] = (arr, *parts)
    return parts
