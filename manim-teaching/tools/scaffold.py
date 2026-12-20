"""Create the skeleton of a new lecture:  python render.py --new my_talk "My Talk Title"."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from utils.paths import lecture_dir  # noqa: E402

TEMPLATE = '''"""
__TITLE__
__RULE__

Render  : python render.py __SLUG__ -q h        (-q l draft, -q m medium, -q h final)
Present : python -m app

Add a beat: write a ``beat_N_...`` method and add one ``self.beat(title, method)`` line to ``main``.
Each beat should end with an empty screen.  Use ``self.next_slide()`` wherever the speaker should click.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:                 # lets manim find the utils/ package
    sys.path.insert(0, str(ROOT))

import numpy as np
from manim import *

from utils.images import set_asset_dir
from utils.live import hard_remove
from utils.slides import BeatLecture
from utils.style import BLUE, FG, MINT, T, fit_width

set_asset_dir(Path(__file__).resolve().parent / "assets")      # optional images next to this file


class __CLASS__(BeatLecture):
    def main(self):
        self.beat("Title", self.beat_0_title)
        self.beat("First idea", self.beat_1_first_idea)

    def beat_0_title(self):
        title = fit_width(T("__TITLE__", 44, FG, weight=BOLD), 12.5)
        rule = Line(LEFT * 4.2, RIGHT * 4.2, color=BLUE, stroke_width=3)
        name = T("__AUTHOR__", 34, MINT)
        group = VGroup(title, rule, name).arrange(DOWN, buff=0.4)
        self.play(FadeIn(title, shift=UP * 0.2), run_time=1.0)
        self.play(FadeIn(rule), FadeIn(name, shift=UP * 0.1), run_time=0.9)
        self.next_slide()
        self.play(FadeOut(group), run_time=0.7)

    def beat_1_first_idea(self):
        words = T("Your first idea goes here", 40, FG)
        self.play(FadeIn(words, shift=UP * 0.15), run_time=1.0)
        self.next_slide()
        self.play(FadeOut(words), run_time=0.7)
'''


def new_lecture(slug, title, author=""):
    if not re.fullmatch(r"[a-z][a-z0-9_]*", slug):
        raise SystemExit("the lecture name must be lower_snake_case, e.g. gradient_descent")
    d = lecture_dir(slug)
    if d.exists():
        raise SystemExit(f"{d} already exists")
    cls = "".join(p.capitalize() for p in slug.split("_")) + "Lecture"
    (d / "assets").mkdir(parents=True)
    (d / "script").mkdir()
    (d / "__init__.py").write_text("", encoding="utf-8")
    (d / "lecture.py").write_text(
        TEMPLATE.replace("__TITLE__", title).replace("__RULE__", "=" * len(title)).replace("__SLUG__", slug)
        .replace("__CLASS__", cls).replace("__AUTHOR__", author or "Your Name"), encoding="utf-8")
    (d / "meta.json").write_text(json.dumps(
        {"title": title, "author": author, "scene": cls, "description": ""}, indent=2), encoding="utf-8")
    return d
