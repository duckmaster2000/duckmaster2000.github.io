"""Live, per-frame mobjects (``Dyn``) and how to remove them for good (``hard_remove``)."""

from manim import *


# --------------------------------------------------------------------------------------
# Live, per-frame mobjects -- and how to kill them for good
# --------------------------------------------------------------------------------------
class Dyn(VGroup):
    """A container whose CONTENTS are rebuilt every frame by ``builder()``.

    Why not always_redraw?  always_redraw(f) builds a mobject and attaches an updater that
    calls mob.become(f()) on that same mobject.  Three things then conspire against ever
    getting rid of it:

      1. FadeOut sets opacity, but the updater's become() restores f()'s opacity on the very
         next frame -- so FadeOut is a visual no-op.
      2. clear_updaters() fixes (1), but Scene.remove(VGroup(a, b, c)) does NOT remove a, b, c
         when they were added individually: restructure_mobjects looks for the WRAPPER, which
         was never in scene.mobjects.  So wrapping leftovers in a VGroup to FadeOut them
         leaves the originals in the scene.
      3. Any Animation built on the mobject re-introduces it to the scene when it finishes.

    (A fourth trap -- children swapped out every frame get drawn as frozen ghosts for the
    whole duration of a play(); see ``refresh`` -- is why Dyn updates its children in place.)

    A Dyn sidesteps all three: the thing in the scene is a stable container, and ``kill()``
    both detaches the updater and EMPTIES it.  An empty VGroup has nothing to draw, so even a
    stray reference held by an animation cannot bring the old contents back.

    builder() must return a VGroup (wrap single mobjects: ``lambda: VGroup(my_line())``).
    """

    def __init__(self, builder):
        super().__init__()
        self.builder = builder
        self.refresh()
        self.add_updater(lambda m: m.refresh())

    def refresh(self):
        new = self.builder()
        if not self.submobjects:
            self.add(*new)
        else:
            # Update the existing children IN PLACE.  Swapping in brand-new children every
            # frame looks equivalent but is not: Scene.play() snapshots the FLAT list of
            # moving mobjects once, when the animation begins, and keeps drawing every
            # entry of that list on every frame.  Children replaced after that snapshot are
            # therefore still drawn -- frozen at their first-frame state -- which showed up
            # as a ghost copy of the line / bars / equation left behind during a play().
            self.become(new)

    def kill(self, scene):
        self.clear_updaters()
        fam = list(self.get_family())
        self.submobjects = []
        scene.remove(self, *fam)


def static_copy(mob):
    """An updater-free, independent copy of a mobject's current contents (safe to FadeOut)."""
    g = VGroup(*[m.copy() for m in mob.submobjects]) if isinstance(mob, VGroup) else mob.copy()
    g.clear_updaters()
    return g


def hard_remove(scene, *mobs):
    """Remove mobjects for good: drop updaters, empty Dyn containers, and pull the group AND
    every family member out of the scene (see Dyn's docstring for why the last part matters)."""
    for m in mobs:
        if m is None:
            continue
        m.clear_updaters()
        fam = list(m.get_family())
        if isinstance(m, Dyn):
            m.submobjects = []
        scene.remove(m, *fam)
