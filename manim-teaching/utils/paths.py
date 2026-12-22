"""Where things live in the repository (one place, so nothing hard-codes a folder).

    <ROOT>/utils/               shared building blocks (this package)
    <ROOT>/lectures/<slug>/     one folder per lecture: lecture.py, meta.json, assets/, script/
    <ROOT>/build/<slug>/        scratch output of a render (Manim partial files, raw slide clips)
    <ROOT>/rendered/<slug>/     the finished, packaged lecture (manifest.json + slide clips + thumbnails)
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LECTURES = ROOT / "lectures"
BUILD = ROOT / "build"
RENDERED = ROOT / "rendered"


def lecture_dir(slug):
    return LECTURES / slug


def build_dir(slug):
    return BUILD / slug


def rendered_dir(slug):
    return RENDERED / slug
