"""Shared building blocks for Manim Slides lectures.  See FUNCTIONS.md for a list of everything in here.

Import what you need from the module that owns it, e.g.::

    from utils.plots2d import Plot
    from utils.plots3d import Stage3D, Box3D, Scatter3D
    from utils.text import MK, make_frac

Importing the package loads ``utils.alignment``, which makes ``VGroup.arrange(RIGHT)`` line text up on
its baselines; every lecture therefore gets that behaviour automatically.
"""
from utils import alignment  # noqa: F401  (side effect: baseline-aligned arrange)
