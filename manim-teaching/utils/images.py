"""Images next to a lecture: use a file from the lecture's assets folder if present, else a vector fallback."""

import os
from manim import *


_ASSET_DIRS = []


def set_asset_dir(path):
    """Tell ``asset`` where this lecture keeps its image files (call once at the top of the lecture)."""
    _ASSET_DIRS.insert(0, os.fspath(path))


def asset(name):
    """Path of ``name`` in the lecture's assets folder, or None if the file is not there."""
    for d in _ASSET_DIRS:
        p = os.path.join(d, name)
        if os.path.exists(p):
            return p
    return None


def image_or(name, builder, width):
    p = asset(name)
    if p:
        img = ImageMobject(p)
        img.scale_to_fit_width(width)
        return img
    return builder()
