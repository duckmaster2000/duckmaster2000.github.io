"""``BeatLecture``: the base class every lecture derives from.

A lecture is a list of *beats*.  Each beat is one method that builds its own pictures, plays its
animations, calls ``self.next_slide()`` wherever the speaker should click, and leaves the screen
empty again.  The lecture's ``main()`` is the only place that lists the beats, in order::

    class MyLecture(BeatLecture):
        def main(self):
            self.beat("Title", self.beat_0_title)
            self.beat("The idea", self.beat_1_idea)

        def beat_0_title(self): ...
        def beat_1_idea(self): ...

What the base class takes care of
* the tempo of every animation (see ``utils.tempo``) and the extra closing frame per animation;
* a slide break (``next_slide(notes="beat N")``) in front of every beat, which is how the player
  builds its beat menu;
* ``LECTURE_BEATS=2,3`` in the environment renders only those beats (handy while editing);
* where the output goes: ``build/<lecture folder name>/slides`` (no reversed copies are made, the
  player plays a slide backwards on the fly), plus a ``<Scene>.beats.json`` listing the beat titles.
"""
import json
import inspect
import os
from pathlib import Path

from manim import *
from manim_slides import Slide

from utils import fastcache
from utils.paths import build_dir
from utils.style import BG
from utils.tempo import MIN_RUN, SPEED, _retime

fastcache.install()  # identical Text(...) objects are copied instead of rebuilt: ~5x faster scene set-up


class BeatLecture(Slide, MovingCameraScene):
    skip_reversing = True              # the native player reverses a slide on the fly
    speed = SPEED                      # every run_time is divided by this (waits are left alone)
    min_run = MIN_RUN                  # ... but an animation that was already shorter is left as it is

    def __init__(self, *args, **kwargs):
        self.slug = Path(inspect.getfile(type(self))).resolve().parent.name
        if "output_folder" not in kwargs:
            root = os.environ.get("LECTURE_BUILD_DIR")
            kwargs["output_folder"] = (Path(root) if root else build_dir(self.slug)) / "slides"
        super().__init__(*args, **kwargs)
        self.shared = {}               # beats hand objects to later beats through this dict
        self._beats = []

    def setup(self):
        Slide.setup(self)
        MovingCameraScene.setup(self)

    # -- make every animation actually ARRIVE ---------------------------------------
    def compile_animations(self, *args, **kwargs):
        anims = super().compile_animations(*args, **kwargs)
        for a in anims:
            _retime(a)
            if not isinstance(a, Wait):
                a.run_time = max(min(a.run_time, self.min_run),
                                 a.run_time / (self.speed * getattr(self, "pace", 1.0)))
        return anims

    def get_time_progression(self, run_time, description, n_iterations=None,
                             override_skip_animations=False):
        """Manim renders frames at t = 0, 1/fps, ... but stops BEFORE t = run_time, so the
        last frame written is always a frame short of the end state and the next slide then
        opens on the true end state -- a visible snap.  Add one closing frame at exactly
        t = run_time (waits excluded, so looping slides stay a whole number of frames)."""
        bar = super().get_time_progression(run_time, description, n_iterations,
                                           override_skip_animations)
        if (not description.startswith("Waiting") and not self.renderer.skip_animations
                and len(bar.iterable) > 0 and bar.iterable[-1] < run_time - 1e-6):
            bar.iterable = list(bar.iterable) + [run_time]
            bar.total = len(bar.iterable) if n_iterations is None else bar.total
        return bar

    # -- the lecture -------------------------------------------------------------------
    def construct(self):
        self.camera.background_color = ManimColor(BG)
        self.main()
        self._write_beat_list()

    def main(self):
        """Override: call ``self.beat(title, method)`` once per beat, in order."""
        raise NotImplementedError("a lecture must define main()")

    def beat(self, title, method):
        """Play one beat.  Beats are numbered 0, 1, 2 ... in the order they are called."""
        i = len(self._beats)
        self._beats.append({"index": i, "title": title, "method": method.__name__})
        only = os.environ.get("LECTURE_BEATS")
        if only and str(i) not in only.split(","):
            return
        self.next_slide(notes=f"beat {i}")       # the slide that opens a beat is named "beat N"
        method()

    def _write_beat_list(self):
        folder = Path(self._output_folder)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / f"{type(self).__name__}.beats.json").write_text(
            json.dumps(self._beats, indent=1, ensure_ascii=False), encoding="utf-8")
