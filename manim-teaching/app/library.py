"""Finds lectures: source folders (lectures/<slug>/) and rendered ones
(rendered/<slug>/manifest.json), plus housekeeping (delete a render, rebuild the index)."""

from __future__ import annotations

import json
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path


def find_root() -> Path:
    """Folder that holds `lectures/` and `rendered/`.

    Running from source: the repo root.  Frozen EXE (present.exe): the folder of the EXE.
    """
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[1]


@dataclass
class Lecture:
    slug: str
    title: str
    author: str = ""
    description: str = ""
    series: str = ""  # e.g. "Compression is Intelligence" (groups lectures in the list)
    source: str = ""  # e.g. "3Blue1Brown" (shown as a tag)
    scenes: tuple = ()  # scene classes rendered for this lecture (imported lectures)
    excluded: dict = field(default_factory=dict)  # scene -> why it is not rendered by default (imported lectures)
    has_source: bool = False
    manifest: dict | None = None
    rendered_dir: Path | None = None
    source_dir: Path | None = None

    @property
    def rendered(self) -> bool:
        return self.manifest is not None

    @property
    def slide_count(self) -> int:
        return len(self.manifest["slides"]) if self.manifest else 0

    @property
    def beats(self) -> list[dict]:
        return self.manifest["beats"] if self.manifest else []

    @property
    def minutes(self) -> float:
        """Total playing time of all slides' animations, in minutes."""
        if not self.manifest:
            return 0.0
        return sum(s.get("duration", 0) for s in self.manifest["slides"]) / 60

    @property
    def variants(self) -> list[str]:
        """Quality names, best first."""
        if not self.manifest:
            return []
        v = self.manifest["variants"]
        return sorted(v, key=lambda k: -v[k]["height"] * v[k]["fps"])

    def clip_path(self, variant: str, slide: int) -> Path:
        d = self.manifest["variants"][variant]["dir"]
        return self.rendered_dir / d / f"{slide:03d}.mp4"

    def thumb_path(self, slide: int) -> Path | None:
        s = self.manifest["slides"][slide].get("thumb") if self.manifest else None
        return self.rendered_dir / s if s else None

    def size_mb(self, variant: str) -> float:
        return self.manifest["variants"][variant]["bytes"] / 1e6

    def total_mb(self) -> float:
        return sum(v["bytes"] for v in self.manifest["variants"].values()) / 1e6 if self.manifest else 0.0

    def beat_of_slide(self, slide: int) -> int:
        return self.manifest["slides"][slide]["beat"]

    def beat_title(self, beat: int) -> str:
        for b in self.beats:
            if b["index"] == beat:
                return b["title"]
        return f"Beat {beat}"


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def scan(root: Path | None = None) -> list[Lecture]:
    root = root or find_root()
    found: dict[str, Lecture] = {}

    src = root / "lectures"
    if src.is_dir():
        for d in sorted(src.iterdir()):
            if not d.is_dir() or not (d / "lecture.py").exists():
                continue
            meta = _read(d / "meta.json") or {}
            found[d.name] = Lecture(
                slug=d.name,
                title=meta.get("title", d.name.replace("_", " ").title()),
                author=meta.get("author", ""),
                description=meta.get("description", ""),
                series=meta.get("series", ""),
                source=meta.get("source", ""),
                scenes=tuple(meta.get("scenes") or ()),
                excluded=dict(meta.get("scenes_excluded") or {}),
                has_source=True,
                source_dir=d,
            )

    out = root / "rendered"
    if out.is_dir():
        for d in sorted(out.iterdir()):
            man = _read(d / "manifest.json") if d.is_dir() else None
            if not man:
                continue
            lec = found.get(d.name) or Lecture(slug=d.name, title=man.get("title", d.name))
            lec.manifest, lec.rendered_dir = man, d
            lec.title = man.get("title", lec.title)
            lec.author = man.get("author", lec.author)
            lec.description = man.get("description", lec.description)
            found[d.name] = lec

    return sorted(found.values(), key=lambda l: (l.series.lower() or "~", l.title.lower()))


# --------------------------------------------------------------------------
# housekeeping
# --------------------------------------------------------------------------
def rebuild_index(root: Path | None = None):
    """rendered/index.json: one entry per packaged lecture (what the website's lecture list reads)."""
    root = root or find_root()
    out = root / "rendered"
    out.mkdir(exist_ok=True)
    items = []
    for m in sorted(out.glob("*/manifest.json")):
        d = _read(m)
        if not d:
            continue
        items.append(
            {
                "slug": d["slug"],
                "title": d["title"],
                "author": d.get("author", ""),
                "description": d.get("description", ""),
                "slides": len(d["slides"]),
                "beats": len(d["beats"]),
                "variants": {k: v["bytes"] for k, v in d["variants"].items()},
                "created": d.get("created", ""),
            }
        )
    (out / "index.json").write_text(json.dumps(items, indent=1), encoding="utf-8")


def delete_render(slug: str, root: Path | None = None, raw: bool = False) -> int:
    """Delete rendered/<slug>/ (the packaged clips); with raw=True also build/<slug>/ (Manim's own output).

    The lecture's source (lectures/<slug>/) is never touched.  Returns the number of bytes freed.
    """
    root = root or find_root()
    if not slug or Path(slug).name != slug or slug in (".", ".."):
        raise ValueError(f"bad lecture name: {slug!r}")
    freed = 0
    targets = [root / "rendered" / slug] + ([root / "build" / slug] if raw else [])
    for t in targets:
        if t.exists():
            freed += sum(f.stat().st_size for f in t.rglob("*") if f.is_file())
            shutil.rmtree(t)
    rebuild_index(root)
    return freed


# --------------------------------------------------------------------------
# deleting a whole lecture
# --------------------------------------------------------------------------
def _check_slug(slug: str):
    if not slug or Path(slug).name != slug or slug in (".", "..") or slug.startswith("."):
        raise ValueError(f"bad lecture name: {slug!r}")


def _tree_size(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    total = 0
    for f in path.rglob("*"):
        try:
            if f.is_file():
                total += f.stat().st_size
        except OSError:
            pass
    return total


def _support_packages(slug: str, root: Path) -> list[str]:
    """Support packages (``lectures/_name``) that this lecture needs and that no other lecture needs."""
    meta = _read(root / "lectures" / slug / "meta.json") or {}
    mine = [r for r in meta.get("requires") or [] if isinstance(r, str)]
    out = []
    for req in mine:
        if not (root / "lectures" / req).is_dir() or Path(req).name != req:
            continue
        shared = False
        for d in (root / "lectures").iterdir():
            if d.is_dir() and d.name not in (slug, req) and (d / "lecture.py").exists():
                other = _read(d / "meta.json") or {}
                if req in (other.get("requires") or []):
                    shared = True
                    break
        if not shared:
            out.append(req)
    return out


def lecture_footprint(slug: str, root: Path | None = None) -> list[tuple[Path, int]]:
    """Everything delete_lecture() would remove, with sizes: source, packaged render, Manim's raw build output, and the
    support packages that only this lecture uses."""
    root = root or find_root()
    _check_slug(slug)
    paths = [root / "lectures" / slug, root / "rendered" / slug, root / "build" / slug]
    paths += [root / "lectures" / r for r in _support_packages(slug, root)]
    return [(p, _tree_size(p)) for p in paths if p.exists()]


def _rmtree(path: Path):
    import os
    import stat

    def onerror(func, p, _exc):  # read-only files (copied from elsewhere) would otherwise block the delete
        try:
            os.chmod(p, stat.S_IWRITE)
            func(p)
        except OSError:
            pass

    shutil.rmtree(path, onerror=onerror)
    if path.exists():
        raise OSError(f"could not delete {path} (is a file in it open in another program, e.g. the player?)")


def delete_lecture(slug: str, root: Path | None = None) -> tuple[int, list[Path]]:
    """Delete a lecture completely: lectures/<slug>/ (its Python and every file in it), rendered/<slug>/, build/<slug>/,
    support packages only it uses, and its place in the launcher's folder layout.  Returns (bytes freed, paths removed).
    """
    root = root or find_root()
    items = lecture_footprint(slug, root)
    base = root.resolve()
    removed, freed = [], 0
    for path, size in items:
        resolved = path.resolve()
        if base not in resolved.parents:  # never delete anything outside the project folder
            raise ValueError(f"refusing to delete {path}")
        _rmtree(path)
        removed.append(path)
        freed += size
    layout = root / "library_layout.json"
    if layout.exists():
        data = _read(layout)
        if isinstance(data, dict):
            placement = data.get("placement") or {}
            gone = {slug, *(p.name for p in removed)}
            if any(k in placement for k in gone):
                data["placement"] = {k: v for k, v in placement.items() if k not in gone}
                layout.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
    rebuild_index(root)
    return freed, removed