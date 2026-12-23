"""Render lectures and build the website.  Run by .github/workflows/lectures.yml.

    python .github/lectures/site.py plan                    which lectures need rendering (to $GITHUB_OUTPUT)
    python .github/lectures/site.py render SLUG Q HASH      render one lecture into out/
    python .github/lectures/site.py tool SLUG               MODE=check: does every scene build? (tools/smoke.py)
                                                            MODE=draft: render some beats or scenes into out/draft/
    python .github/lectures/site.py publish                 keep the renders, build _site/ for GitHub Pages

A lecture is a folder manim-teaching/lectures/SLUG/ with lecture.py and meta.json.  It is on the website when
its meta.json says "website": true; "web_quality" is l (480p), m (720p), h (1080p) or p (1440p).

Besides rendering, a run started by hand (the teacher page's "Check" and "Draft") can, for one lecture, check that
every scene builds without rendering anything (MODE=check), or render a draft of some beats or scenes that is kept
as the run's "draft-SLUG" artifact and never published (MODE=draft).  Neither builds the website.

Finished renders are kept as assets of one GitHub release, "lecture-renders": SLUG.tar for each lecture plus
state.json, which records what each render was made from.  Videos therefore never go into the git history.
A lecture is rendered again only when its code, the shared code it uses or its quality changes.
Only runs on main write to the release and publish the website; runs on other branches render what changed
and leave the built site as a downloadable artifact.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import time
from collections import deque
from pathlib import Path

REPO = Path(os.environ.get("LECTURES_REPO") or Path(__file__).resolve().parents[2])
ENGINE = REPO / "manim-teaching"
OUT = REPO / "out"
SITE = REPO / "_site"
TAG = "lecture-renders"

SLUG_RE = re.compile(r"[a-z][a-z0-9_]*\Z")
MODES = ("render", "check", "draft")
BEATS_RE = re.compile(r"\d{1,4}(,\d{1,4})*\Z")                     # "2,3"
SCENES_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*(,[A-Za-z_][A-Za-z0-9_]*)*\Z")
QUALITIES = {"l": "480p", "m": "720p", "h": "1080p", "p": "1440p"}
# Shared code whose change can change every render.
ENGINE_FILES = ["render.py", "requirements.txt", "utils", "tools/package.py", "lectures/__init__.py"]
# Not copied from the repository into the website.
NOT_ON_SITE = {"manim-teaching", "_site", "out", "node_modules", "supabase", "IMPROVEMENTS_LOG.md"}  # the log stays in the repository
SITE_LIMIT = 1_000_000_000  # GitHub Pages refuses a site larger than 1 GB


# ----------------------------------------------------------------------------------------------- GitHub glue
def annotate(level, title, message=""):
    """A message that GitHub shows on the run's page (and the teacher page reads)."""
    def esc(s, extra=""):
        s = s.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
        for ch in extra:
            s = s.replace(ch, {":": "%3A", ",": "%2C"}[ch])
        return s
    print(f"::{level} title={esc(title, ':,')}::{esc(message or title)}", flush=True)


def write_output(**values):
    path = os.environ.get("GITHUB_OUTPUT")
    lines = "".join(f"{k}={v}\n" for k, v in values.items())
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(lines)
    else:
        sys.stdout.write(lines)


def write_summary(text):
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text + "\n")
    print(text)


def on_main():
    return os.environ.get("GITHUB_REF") == "refs/heads/main"


def run_url():
    server, repo, run = (os.environ.get(k, "") for k in ("GITHUB_SERVER_URL", "GITHUB_REPOSITORY", "GITHUB_RUN_ID"))
    return f"{server}/{repo}/actions/runs/{run}" if server and repo and run else ""


def now():
    return time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime())


class Release:
    """The "lecture-renders" release, through GitHub's gh command.

    LECTURES_RELEASE_DIR=<folder> makes a plain folder stand in for it (used by the tests).
    """

    def __init__(self):
        fake = os.environ.get("LECTURES_RELEASE_DIR")
        self.fake = Path(fake) if fake else None
        self.repo = os.environ.get("GITHUB_REPOSITORY", "")

    def _gh(self, *args, check=True):
        p = subprocess.run(["gh", *args, "-R", self.repo], capture_output=True, text=True)
        if check and p.returncode:
            raise SystemExit(f"gh {' '.join(args)} failed:\n{p.stderr.strip()}")
        return p

    def exists(self):
        if self.fake:
            return self.fake.is_dir()
        p = self._gh("release", "view", TAG, "--json", "tagName", check=False)
        if p.returncode == 0:
            return True
        if "not found" in (p.stderr + p.stdout).lower():
            return False
        raise SystemExit(f"Could not look up the {TAG} release:\n{p.stderr.strip()}")

    def ensure(self):
        if self.fake:
            self.fake.mkdir(parents=True, exist_ok=True)
        elif not self.exists():
            self._gh("release", "create", TAG, "--title", "Lecture renders", "--latest=false",
                     "--target", os.environ.get("GITHUB_SHA", "main"),
                     "--notes", "Rendered lectures for the website, kept here by the Lectures workflow. "
                                "Each SLUG.tar is one packaged lecture; state.json says what it was rendered from. "
                                "Do not edit by hand: delete an asset to make that lecture render again.")

    def download(self, name, folder):
        """Path of the downloaded asset, or None when the release or the asset does not exist."""
        folder.mkdir(parents=True, exist_ok=True)
        if self.fake:
            src = self.fake / name
            if not src.is_file():
                return None
            shutil.copy2(src, folder / name)
            return folder / name
        p = self._gh("release", "download", TAG, "-p", name, "-D", str(folder), "--clobber", check=False)
        if p.returncode == 0 and (folder / name).is_file():
            return folder / name
        msg = (p.stderr + p.stdout).lower()
        if "not found" in msg or "no assets" in msg:
            return None
        raise SystemExit(f"Could not download {name} from the {TAG} release:\n{p.stderr.strip()}")

    def upload(self, path):
        if self.fake:
            shutil.copy2(path, self.fake / path.name)
        else:
            self._gh("release", "upload", TAG, str(path), "--clobber")

    def delete(self, name):
        if self.fake:
            (self.fake / name).unlink(missing_ok=True)
        else:
            p = self._gh("release", "delete-asset", TAG, name, "-y", check=False)
            if p.returncode and "not found" not in (p.stderr + p.stdout).lower():
                raise SystemExit(f"Could not delete {name} from the {TAG} release:\n{p.stderr.strip()}")


def load_state(rel):
    empty = {"version": 1, "lectures": {}}
    if not rel.exists():
        return empty
    path = rel.download("state.json", REPO / ".downloads")
    if path is None:
        return empty
    try:
        state = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(state, dict) or not isinstance(state.setdefault("lectures", {}), dict):
            raise ValueError("it is not the expected JSON object")
    except (ValueError, UnicodeDecodeError) as e:
        # Every later run would stop here with a traceback; say what to do instead.
        raise SystemExit(f"state.json in the {TAG} release is damaged ({e}). Delete it from the release and run "
                         f"the workflow again: every lecture then renders once more and a new state.json is made.")
    # A lecture whose record has the wrong shape is forgotten, so it renders again and gets a good record.
    bad = []
    for slug, entry in list(state["lectures"].items()):
        if not isinstance(entry, dict) or any(k in entry and not isinstance(entry[k], dict) for k in ("ok", "failed")):
            del state["lectures"][slug]
            bad.append(slug)
    if bad:
        annotate("warning", "state.json", f"state.json had damaged records for {', '.join(sorted(bad))}; "
                                          f"{'it renders' if len(bad) == 1 else 'they render'} again.")
    return state


# ------------------------------------------------------------------------------------------------- lectures
def lectures():
    """{slug: meta} for every lecture folder.  A meta.json that cannot be read gets a "_problem"."""
    found = {}
    for meta_path in sorted((ENGINE / "lectures").glob("*/meta.json")):
        slug = meta_path.parent.name
        if slug.startswith("_"):
            continue  # support package shared by lectures, not a lecture
        if not SLUG_RE.match(slug):
            found[slug] = {"_problem": "The folder name must be lower case letters, digits and _ "
                                       "(starting with a letter)."}
            continue
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if not isinstance(meta, dict):
                raise ValueError("it is not a JSON object")
        except (ValueError, UnicodeDecodeError) as e:
            meta = {"_problem": f"meta.json cannot be read: {e}"}
        if "_problem" not in meta and _type_problem(meta):
            meta["_problem"] = _type_problem(meta)
        if "_problem" not in meta:
            q = str(meta.get("web_quality", "m"))
            q = {v: k for k, v in QUALITIES.items()}.get(q, q)
            if q not in QUALITIES:
                meta["_problem"] = f'web_quality must be "l", "m", "h" or "p", not "{meta.get("web_quality")}".'
            elif not (meta.get("scene") or meta.get("scenes")):
                meta["_problem"] = 'meta.json does not name the lecture\'s class ("scene").'
            elif not (meta_path.parent / "lecture.py").is_file():
                meta["_problem"] = "The folder has no lecture.py."
            meta["_quality"] = q
        found[slug] = meta
    return found


def _type_problem(meta):
    """What has the wrong type in meta.json, or None.  A title that is a number, say, would otherwise stop the
    whole website build, and a scene that is not a name would be sent to render and fail there."""
    shown = lambda v: json.dumps(v)[:60]
    for k in ("title", "author", "description"):
        if k in meta and not isinstance(meta[k], str):
            return f'"{k}" must be text in quotes, not {shown(meta[k])}.'
    if "website" in meta and not isinstance(meta["website"], bool):   # "false" in quotes would count as on
        return f'"website" must be true or false, without quotes, not {shown(meta["website"])}.'
    if meta.get("scenes") not in (None, []):
        if not (isinstance(meta["scenes"], list) and all(isinstance(x, str) and x for x in meta["scenes"])):
            return f'"scenes" must be a list of class names, like ["IntroScene", "Outro"], not {shown(meta["scenes"])}.'
    elif meta.get("scene") is not None and not isinstance(meta["scene"], str):   # "" is "names no class", below
        return f'"scene" must be the lecture\'s class name in quotes, not {shown(meta["scene"])}.'
    if meta.get("scenes_excluded") is not None and not isinstance(meta["scenes_excluded"], dict):   # tools/smoke.py's form
        return (f'"scenes_excluded" must be the scenes left out, each with why, like {{"Outro": "it crashes"}}, '
                f'not {shown(meta["scenes_excluded"])}.')
    if "requires" in meta and not (isinstance(meta["requires"], list) and all(isinstance(x, str) for x in meta["requires"])):
        return f'"requires" must be a list of package folder names, like ["_shared"], not {shown(meta["requires"])}.'
    return None


def package_problems(meta):
    """What is wrong with the support packages meta.json "requires", one line each.  The render only finds out
    when lecture.py imports one, minutes into a GitHub run; and a package with an odd name is left out of the
    fingerprint, so editing it would not render the lecture again."""
    out = []
    for p in meta.get("requires") or []:
        if not isinstance(p, str):
            continue
        if not SLUG_RE.match(p.lstrip("_")):
            out.append(f'"requires" names "{p}", which is not a package folder name '
                       f'(lower case letters, digits and _, like "_shared").')
        elif not (ENGINE / "lectures" / p).is_dir():
            out.append(f'"requires" names "{p}", but there is no folder manim-teaching/lectures/{p}.')
    return out


def _files(base):
    if base.is_file():
        return [base]
    if not base.is_dir():
        return []
    return sorted(p for p in base.rglob("*") if p.is_file())


def source_hash(slug, meta):
    """Fingerprint of everything a render of this lecture depends on.

    meta.json counts only for what changes the video (class names, support packages, quality): a new title or
    description is applied to the published lecture without rendering it again.
    """
    h = hashlib.sha256()
    key = {k: meta.get(k) for k in ("scene", "scenes", "requires")}
    key["quality"] = meta.get("_quality")
    h.update(json.dumps(key, sort_keys=True).encode())
    requires = [p for p in (meta.get("requires") or []) if isinstance(p, str) and SLUG_RE.match(p.lstrip("_"))]
    for rel in [f"lectures/{slug}", *(f"lectures/{p}" for p in requires), *ENGINE_FILES]:
        for f in _files(ENGINE / rel):
            r = f.relative_to(ENGINE).as_posix()
            if "__pycache__" in f.parts or f.suffix in (".pyc", ".pyo") or f.name == ".DS_Store":
                continue
            if r == f"lectures/{slug}/meta.json":
                continue
            h.update(r.encode() + b"\0" + hashlib.sha256(f.read_bytes()).digest())
    return h.hexdigest()[:16]


def lecture_state(slug, meta, entry):
    """What the website should say about a lecture: published / failed / waiting / hidden / problem."""
    if "_problem" in meta:
        return "problem"
    if not meta.get("website"):
        return "hidden"
    h = source_hash(slug, meta)
    if (entry.get("ok") or {}).get("hash") == h:
        return "published"
    if (entry.get("failed") or {}).get("hash") == h:
        return "failed"
    return "waiting"


# ---------------------------------------------------------------------------------------------------- plan
def cmd_plan():
    only = os.environ.get("LECTURE", "").strip()
    mode = os.environ.get("MODE", "").strip().lower() or "render"
    if mode not in MODES:
        annotate("error", "Unknown mode", f"The mode must be render, check or draft, not '{mode}'.")
        return 1
    lecs = lectures()
    if mode != "render":
        return plan_tool(mode, only, lecs)
    state = load_state(Release())["lectures"]
    force = os.environ.get("FORCE", "").strip().lower() == "true"
    if only and only not in lecs:
        annotate("error", "No such lecture", f"There is no lecture folder called '{only}'.")
        return 1
    if only and not lecs[only].get("website") and "_problem" not in lecs[only]:
        annotate("error", "Not on the website", f"'{only}' is not set to show on the website "
                                                 f'(its meta.json needs "website": true).')
        return 1
    jobs, rows = [], []
    for slug, meta in lecs.items():
        if only and slug != only:
            continue
        if "_problem" in meta:
            if meta.get("website", True):
                annotate("error", f"{slug} cannot be rendered", meta["_problem"])
            rows.append((slug, "cannot render: " + meta["_problem"]))
            continue
        if not meta.get("website"):
            continue
        h = source_hash(slug, meta)
        entry = state.get(slug, {})
        if force:
            why = "render requested"
        elif (entry.get("ok") or {}).get("hash") == h:
            rows.append((slug, "up to date"))
            continue
        elif (entry.get("failed") or {}).get("hash") == h:
            rows.append((slug, "failed last time with this same code: change it, or run the workflow with "
                               "'render even if nothing changed'"))
            continue
        else:
            why = "changed" if entry else "new"
        for line in package_problems(meta):
            annotate("warning", f"{slug}: support package", line)
        jobs.append({"slug": slug, "quality": meta["_quality"], "hash": h})
        rows.append((slug, f"{why}: rendering at {QUALITIES[meta['_quality']]}"))
    write_output(matrix=json.dumps(jobs), count=len(jobs), tool="[]", tool_count=0, publish="true")
    write_summary("### Lectures\n\n| Lecture | |\n|---|---|\n"
                  + "".join(f"| {s} | {w} |\n" for s, w in rows) if rows else "No lectures are on the website yet.")
    return 0


def scene_names(meta):
    """Every scene class of a lecture: the rendered ones, then those left out (scenes_excluded)."""
    names = list(meta.get("scenes") or [meta.get("scene")])
    names += [s for s in (meta.get("scenes_excluded") or {}) if s not in names]   # a dict: _type_problem checks
    return [s for s in names if isinstance(s, str) and s]


def plan_tool(mode, only, lecs):
    """A check or a draft of one lecture.  The lecture need not be on the website."""
    what = "check" if mode == "check" else "draft"
    if not only:
        annotate("error", "No lecture named", f"Name the lecture to {what}.")
        return 1
    if only not in lecs:
        annotate("error", "No such lecture", f"There is no lecture folder called '{only}'.")
        return 1
    meta = lecs[only]
    if "_problem" in meta:
        annotate("error", f"{only} cannot be used", meta["_problem"])
        return 1
    beats = re.sub(r"\s+", "", os.environ.get("BEATS", ""))
    scenes = re.sub(r"\s+", "", os.environ.get("SCENES", ""))
    quality = os.environ.get("QUALITY", "").strip() or "l"
    if beats and not BEATS_RE.match(beats):
        annotate("error", "Bad beats", f"Beats are numbers separated by commas, like 2,3 (not '{beats}').")
        return 1
    if scenes and not SCENES_RE.match(scenes):
        annotate("error", "Bad scenes", f"Scenes are class names separated by commas (not '{scenes}').")
        return 1
    unknown = [s for s in scenes.split(",") if s and s not in scene_names(meta)]
    if unknown:
        annotate("error", "No such scene", f"{only} has no scene called {', '.join(unknown)}. "
                                           f"Its scenes: {', '.join(scene_names(meta))}.")
        return 1
    if quality not in QUALITIES:
        annotate("error", "Bad quality", f"The quality must be l, m, h or p, not '{quality}'.")
        return 1
    for line in package_problems(meta):
        annotate("warning", f"{only}: support package", line)
    job = {"slug": only, "mode": mode, "beats": beats, "scenes": scenes, "quality": quality,
           "verb": "Check" if mode == "check" else "Draft of"}
    write_output(matrix="[]", count=0, tool=json.dumps([job]), tool_count=1, publish="false")
    part = (f"beats {beats}" if beats else "") + (" and " if beats and scenes else "") + (f"scenes {scenes}" if scenes else "")
    write_summary(f"### {'Check' if mode == 'check' else 'Draft'}: {only}\n\n"
                  + ("Building every scene without rendering anything." if mode == "check"
                     else f"Rendering {part or 'the whole lecture'} at {QUALITIES[quality]}; not published."))
    return 0


# -------------------------------------------------------------------------------------------------- render
def error_text(lines, rc):
    keep = [l for l in lines if l.strip()]
    text = "\n".join(keep[-45:])
    if len(text) > 6000:
        text = text[-6000:]
    return text or f"render.py stopped with exit code {rc} and printed nothing."


def cmd_render(slug, quality, h):
    if not SLUG_RE.match(slug) or quality not in QUALITIES:
        raise SystemExit(f"bad lecture name or quality: {slug!r} {quality!r}")
    OUT.mkdir(exist_ok=True)
    (ENGINE / "manim.cfg").write_text("[CLI]\nprogress_bar = none\n", encoding="utf-8")  # keeps the log readable
    env = dict(os.environ, PYTHONUNBUFFERED="1", COLUMNS="160", NO_COLOR="1", TERM="dumb")
    started = time.time()
    proc = subprocess.Popen([sys.executable, "-u", "render.py", slug, "-q", quality], cwd=ENGINE, env=env,
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")
    tail = deque(maxlen=200)
    for line in proc.stdout:
        sys.stdout.write(line)
        sys.stdout.flush()
        tail.append(line.rstrip("\n").split("\r")[-1].rstrip())
    rc = proc.wait()
    result = {"slug": slug, "quality": quality, "hash": h, "commit": os.environ.get("GITHUB_SHA", ""),
              "at": now(), "seconds": round(time.time() - started), "run": run_url()}
    folder = ENGINE / "rendered" / slug
    if rc == 0 and (folder / "manifest.json").is_file():
        with tarfile.open(OUT / f"{slug}.tar", "w") as t:
            t.add(folder, arcname=slug)
        result.update(ok=True, bytes=sum(f.stat().st_size for f in _files(folder)))
    else:
        result.update(ok=False, error=error_text(tail, rc))
        annotate("error", f"{slug} did not render", result["error"])
    (OUT / f"{slug}.result.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    return 0 if result["ok"] else 1


def cmd_tool(slug):
    """MODE=check: build every scene without rendering (tools/smoke.py).  MODE=draft: render some beats or
    scenes, unpackaged, into out/draft/SLUG/.  Problems are reported as annotations, which the teacher page shows."""
    mode = os.environ.get("MODE", "").strip()
    beats = re.sub(r"\s+", "", os.environ.get("BEATS", ""))
    scenes = re.sub(r"\s+", "", os.environ.get("SCENES", ""))
    quality = os.environ.get("QUALITY", "").strip() or "l"
    if (not SLUG_RE.match(slug) or mode not in ("check", "draft") or quality not in QUALITIES
            or (beats and not BEATS_RE.match(beats)) or (scenes and not SCENES_RE.match(scenes))):
        raise SystemExit(f"bad tool request: {slug!r} {mode!r} {beats!r} {scenes!r} {quality!r}")
    meta = lectures().get(slug)
    if meta is None or "_problem" in meta:
        annotate("error", f"{slug} cannot be used", (meta or {}).get("_problem", "There is no such lecture."))
        return 1
    env = dict(os.environ, PYTHONUNBUFFERED="1", COLUMNS="160", NO_COLOR="1", TERM="dumb")
    if mode == "check":
        names = scenes.split(",") if scenes else list(meta.get("scenes") or [meta.get("scene")])
        cmd = [sys.executable, "-u", "tools/smoke.py", slug, "--scenes", ",".join(names)]
    else:
        (ENGINE / "manim.cfg").write_text("[CLI]\nprogress_bar = none\n", encoding="utf-8")
        cmd = [sys.executable, "-u", "render.py", slug, "-q", quality, "--no-package"]
        if beats:
            cmd += ["--beats", beats]
        if scenes:
            cmd += ["--scenes", scenes]
    tail = deque(maxlen=200)
    proc = subprocess.Popen(cmd, cwd=ENGINE, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace")
    for line in proc.stdout:
        sys.stdout.write(line)
        sys.stdout.flush()
        tail.append(line.rstrip("\n").split("\r")[-1].rstrip())
    rc = proc.wait()
    if mode == "check":
        return report_check(slug, rc, tail)
    return collect_draft(slug, rc, tail)


def report_check(slug, rc, tail):
    try:
        results = json.loads((ENGINE / "build" / slug / "smoke.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        annotate("error", f"{slug} could not be checked", error_text(tail, rc))
        return 1
    bad = {s: r for s, r in results.items() if r.get("status") != "ok"}
    for scene, r in bad.items():
        why = "it took too long (more than 150 seconds)" if r.get("status") == "timeout" else r.get("message") or "it failed"
        annotate("error", f"{scene} does not build", f"{scene}: {why}")
    if bad:
        return 1
    n = len(results)
    annotate("notice", "The lecture builds", f"All {n} scene{'s' if n != 1 else ''} of {slug} ran without an error. "
                                              "Nothing was rendered.")
    return 0


def collect_draft(slug, rc, tail):
    if rc != 0:
        annotate("error", f"The draft of {slug} did not render", error_text(tail, rc))
        return 1
    media = ENGINE / "build" / slug / "media"
    clips = [f for f in _files(media) if f.suffix == ".mp4" and "partial_movie_files" not in f.parts]
    if not clips:
        annotate("error", f"The draft of {slug} made no video", error_text(tail, rc))
        return 1
    dest = OUT / "draft" / slug
    dest.mkdir(parents=True, exist_ok=True)
    for f in clips:
        name = f.name if sum(c.name == f.name for c in clips) == 1 else f"{f.parent.name}_{f.name}"
        shutil.copy2(f, dest / name)
    size = sum(f.stat().st_size for f in clips)
    annotate("notice", "Draft ready", f"{len(clips)} video{'s' if len(clips) != 1 else ''} ({size / 1e6:.1f} MB): "
                                      f"download draft-{slug} from this run. It is kept for 7 days.")
    return 0


# ------------------------------------------------------------------------------------------------- publish
def _extract(tar_path, dest, slug):
    with tarfile.open(tar_path) as t:
        for m in t.getmembers():
            parts = Path(m.name).parts
            if not parts or parts[0] != slug or ".." in parts or m.issym() or m.islnk():
                raise SystemExit(f"{tar_path.name} holds an unexpected file: {m.name}")
        if hasattr(tarfile, "data_filter"):
            t.extractall(dest, filter="data")
        else:
            t.extractall(dest)


def _unpack(tar_path, rendered, slug):
    """The lecture's manifest, from its render unpacked into rendered/; with the reason, None when the render
    can't be read (a .tar cut short on the way, a damaged manifest.json). Nothing of it is left half unpacked."""
    try:
        _extract(tar_path, rendered, slug)
        man = json.loads((rendered / slug / "manifest.json").read_text(encoding="utf-8"))
        # The player needs a slide to show and a quality to play it in (a render always has both), with the
        # folder of that quality's clips.
        ok = (isinstance(man, dict) and isinstance(man.get("slides"), list) and isinstance(man.get("beats"), list)
              and len(man["slides"]) > 0
              and all(isinstance(x, dict) and _is_num(x.get("duration", 0)) for x in man["slides"])
              and isinstance(man.get("variants"), dict) and len(man["variants"]) > 0
              and all(isinstance(v, dict) and _is_num(v.get("bytes")) and isinstance(v.get("dir"), str)
                      for v in man["variants"].values())
              and all(isinstance(man.get(k, ""), str) for k in ("title", "author", "description")))
        if not ok:
            raise ValueError("manifest.json is not a lecture's manifest")
        return man, ""
    except (tarfile.TarError, OSError, ValueError, EOFError) as e:      # a JSON error is a ValueError
        shutil.rmtree(rendered / slug, ignore_errors=True)
        return None, str(e) or type(e).__name__


def _copy_site_files():
    if SITE.exists():
        shutil.rmtree(SITE)
    SITE.mkdir()
    for p in sorted(REPO.iterdir()):
        if p.name.startswith(".") or p.name in NOT_ON_SITE:
            continue
        if p.is_dir():
            shutil.copytree(p, SITE / p.name, ignore=shutil.ignore_patterns(".*", "__pycache__"))
        else:
            shutil.copy2(p, SITE / p.name)


# A page names its scripts and stylesheets with ?v=<fingerprint of the file>.  GitHub Pages lets browsers
# keep files for 10 minutes, so without it a visitor can get a new page with an old script (seen: an empty
# Lessons tab after the folder cards went live).  A changed file gets a new address; an unchanged one keeps
# its address and stays cached.
_REF_IN_HTML = re.compile(r'''((?:src|href)=")([^"?#:]+\.(?:js|css))(")''')
_REF_IN_JS = re.compile(r'''((?:\bfrom|\bimport)\s*\(?\s*)(['"])(\.{1,2}/[^'"?#]+\.js)\2''')


def stamp_versions(root: Path) -> None:
    done: dict[Path, str] = {}

    def fingerprint(path: Path, seen=()) -> str:
        if path in done:
            return done[path]
        if path.suffix == ".js" and path not in seen:
            text = path.read_text(encoding="utf-8")
            # a module's address must change when a module it imports changes, so stamp its imports first
            def module(m):
                target = (path.parent / m.group(3)).resolve()
                if not target.is_file() or root.resolve() not in target.parents:
                    return m.group(0)
                return f"{m.group(1)}{m.group(2)}{m.group(3)}?v={fingerprint(target, seen + (path,))}{m.group(2)}"
            new = _REF_IN_JS.sub(module, text)
            if new != text:
                path.write_text(new, encoding="utf-8")
        done[path] = hashlib.sha256(path.read_bytes()).hexdigest()[:10]
        return done[path]

    for page in sorted(root.rglob("*.html")):
        text = page.read_text(encoding="utf-8")

        def ref(m):
            if m.group(2).startswith("/"):
                return m.group(0)
            target = (page.parent / m.group(2)).resolve()
            if not target.is_file() or root.resolve() not in target.parents:
                return m.group(0)
            return f"{m.group(1)}{m.group(2)}?v={fingerprint(target)}{m.group(3)}"
        new = _REF_IN_HTML.sub(ref, text)
        if new != text:
            page.write_text(new, encoding="utf-8")


# ------------------------------------------------------------------------------------------- problem bank
# problems/<id>.json, one problem per file (format: problems/README.md).  The site gets them all in one file,
# problems/bank.json; a file that does not follow the format is left out and reported.
PROBLEMS = REPO / "problems"
CLASS_FOLDERS = REPO / "problemset" / "folders.json"   # the folders everyone sees on the Problemset tab
PROBLEM_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")
PROBLEM_TYPES = ("choice", "number", "formula", "code", "explain", "program")
PROBLEM_LINK = re.compile(r"https?://[^\s\"'<>]{3,}", re.I)
CODE_FILES = ("starter.py", "solution.py", "checks.py", "samples.json")      # of a coding problem, in problems/code/<id>/
_FILE_NAME = re.compile(r"[\w-]+(\.[\w-]+)*")
PROBLEM_SOURCES = ("hand-written", "olympiad", "ai")
PROBLEM_STATUSES = ("approved", "unreviewed")


def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def problem_error(p, stem):
    """Why problem p (read from problems/<stem>.json) cannot go on the site, or None."""
    if not isinstance(p, dict):
        return "the file must hold one JSON object"
    if p.get("id") != stem or not PROBLEM_ID.match(stem):
        return f'"id" must be the file name without .json ("{stem}"), in lower case letters, digits and -'
    n = p.get("number")
    if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= 999999:
        return '"number" must be a whole number from 1 to 999999 (the problem\'s number on the site, e.g. 1061)'
    # A problem can live on another site: "link" is its address there, and then its own text and answers are optional.
    link = p.get("link")
    if "link" in p and not (isinstance(link, str) and len(link) <= 500 and PROBLEM_LINK.fullmatch(link)):
        return '"link" must be the problem\'s web address, starting with https://'
    online = "link" in p
    if not isinstance(p.get("title"), str) or not p["title"].strip():
        return '"title" must be some text'
    if not isinstance(p.get("statement"), str) or (not online and not p["statement"].strip()):
        return '"statement" must be some text'
    t = p.get("topics")
    if not isinstance(t, list) or not t or not all(isinstance(x, str) and x.strip() for x in t):
        return '"topics" must be a list of at least one topic name'
    if p.get("difficulty") not in (1, 2, 3, 4, 5) or isinstance(p.get("difficulty"), bool):
        return '"difficulty" must be a whole number from 1 to 5'
    if "round" in p and (p["round"] not in (1, 2, 3) or isinstance(p["round"], bool)):
        return '"round" must be 1, 2 or 3 (the USAAIO round the problem is for)'
    if p.get("type") not in PROBLEM_TYPES:
        return f'"type" must be one of {", ".join(PROBLEM_TYPES)}'
    if p["type"] == "program":
        c = p.get("code")

        def names(v):
            return isinstance(v, list) and all(isinstance(x, str) and _FILE_NAME.fullmatch(x) for x in v)
        if not isinstance(c, dict) or not names(c.get("packages")):
            return 'a coding problem needs "code" with a list of "packages"'
        if not names(c.get("optional", [])):
            return '"optional" in "code" must be a list of packages'
        if not names(c.get("files", [])) or not names(c.get("hidden", [])):
            return '"files" and "hidden" in "code" must be lists of file names'
        if "seconds" in c and not (_is_num(c["seconds"]) and 1 <= c["seconds"] <= 300):
            return '"seconds" in "code" must be a number from 1 to 300'
        need = [*CODE_FILES, *(f"files/{f}" for f in c.get("files", [])), *(f"hidden/{f}" for f in c.get("hidden", []))]
        for f in need:
            if not (PROBLEMS / "code" / stem / f).is_file():
                return f"problems/code/{stem}/{f} is missing"
    a = p.get("answer")
    if not isinstance(a, dict) or not isinstance(a.get("parts", []), list):
        return '"answer" must be an object with a list of "parts"'
    for i, part in enumerate(a.get("parts", []), 1):
        bad = f"answer part {i}"
        if not isinstance(part, dict) or not isinstance(part.get("label"), str) or not part["label"].strip():
            return f"{bad} needs a label"
        kind = part.get("kind")
        tol = part.get("tolerance", 0)
        if kind in ("number", "vector") and (not _is_num(tol) or tol < 0):
            return f'{bad}: "tolerance" must be a number, 0 or more'
        if kind == "number":
            if not _is_num(part.get("value")):
                return f'{bad}: "value" must be a number'
        elif kind == "vector":
            v = part.get("values")
            if not isinstance(v, list) or not v or not all(_is_num(x) for x in v):
                return f'{bad}: "values" must be a list of numbers'
        elif kind == "choice":
            o = part.get("options")
            if not isinstance(o, list) or len(o) < 2 or not all(isinstance(x, str) and x.strip() for x in o):
                return f'{bad}: "options" must list at least two choices'
            c = part.get("correct")
            if isinstance(c, bool) or c not in range(len(o)):
                return f'{bad}: "correct" must be the number of the right option, counting from 0'
        elif kind == "text":
            acc = part.get("accept")
            if not isinstance(acc, list) or not acc or not all(isinstance(x, str) and x.strip() for x in acc):
                return f'{bad}: "accept" must list the accepted answers'
        else:
            return f'{bad}: "kind" must be number, vector, choice or text'
    if p["type"] != "program" and not online and not a.get("parts") and not (isinstance(a.get("text"), str) and a["text"].strip()):
        return 'the answer needs either parts that can be checked or a model answer ("text")'
    if "text" in a and not isinstance(a["text"], str):
        return '"answer.text" must be text'
    h = p.get("hints", [])
    if not isinstance(h, list) or not all(isinstance(x, str) and x.strip() for x in h):
        return '"hints" must be a list of texts'
    if not isinstance(p.get("explanation", ""), str):
        return '"explanation" must be text'
    if p.get("source") not in PROBLEM_SOURCES:
        return f'"source" must be one of {", ".join(PROBLEM_SOURCES)}'
    if p.get("status") not in PROBLEM_STATUSES:
        return '"status" must be "approved" or "unreviewed"'
    return None


def _no_constant(name):
    # Python reads NaN and Infinity, but a browser's JSON.parse does not: one in bank.json would make the
    # whole problem bank unreadable on the site.
    raise ValueError(f"{name} is not allowed in JSON")


def load_problems():
    """({id: problem}, [(file name, error)]) for problems/*.json."""
    good, bad = {}, []
    for f in sorted(PROBLEMS.glob("*.json")) if PROBLEMS.is_dir() else []:
        try:
            p = json.loads(f.read_text(encoding="utf-8"), parse_constant=_no_constant)
        except (OSError, ValueError) as e:
            bad.append((f.name, f"not valid JSON: {e}"))
            continue
        err = problem_error(p, f.stem)
        if not err:
            same = next((q for q in good.values() if q["number"] == p["number"]), None)
            if same:
                err = f'number {p["number"]} is already used by {same["id"]}.json'
        if err:
            bad.append((f.name, err))
        else:
            good[f.stem] = p
    return good, bad


def lecture_problems(slug, meta, bank):
    """The problems attached to a lecture in its meta.json, as [{"id", "section"}]; unknown ids are reported."""
    out = []
    raw = meta.get("problems", [])
    if not isinstance(raw, list):
        annotate("warning", f"{slug}: problems", '"problems" in meta.json must be a list.')
        return out
    for item in raw:
        pid = item.get("id") if isinstance(item, dict) else item
        if not isinstance(pid, str) or pid not in bank:
            annotate("warning", f"{slug}: unknown problem", f'meta.json lists the problem "{pid}", which is not in problems/.')
            continue
        section = item.get("section") if isinstance(item, dict) else None
        if isinstance(section, bool) or not isinstance(section, int) or section < 0:
            section = None
        if all(e["id"] != pid for e in out):
            out.append({"id": pid, "section": section})
    return out


def class_folders(bank):
    """problemset/folders.json as [{"id", "name", "problems"}]; unknown problems are left out and reported."""
    if not CLASS_FOLDERS.is_file():
        return []
    try:
        raw = json.loads(CLASS_FOLDERS.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        annotate("warning", "problemset/folders.json left out", f"not valid JSON: {e}")
        return []
    raw = raw.get("folders") if isinstance(raw, dict) else None
    if not isinstance(raw, list):
        annotate("warning", "problemset/folders.json left out", 'It must hold {"folders": [...]}.')
        return []
    out, used = [], set()
    for f in raw:
        name = f.get("name") if isinstance(f, dict) else None
        if not isinstance(name, str) or not name.strip():
            annotate("warning", "problemset/folders.json", "A folder without a name was left out.")
            continue
        base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "folder"
        fid, k = base, 2
        while fid in used:
            fid, k = f"{base}-{k}", k + 1
        used.add(fid)
        ids = []
        for pid in f.get("problems") if isinstance(f.get("problems"), list) else []:
            if not isinstance(pid, str):   # e.g. {"id": ...}, as in a lecture's meta.json
                annotate("warning", f"problemset/folders.json: {name}",
                         f'{json.dumps(pid)} was left out: a folder lists problem ids, like "softmax-from-logits".')
            elif pid not in bank:
                annotate("warning", f"problemset/folders.json: {name}", f'The problem "{pid}" is not in problems/.')
            elif pid not in ids:
                ids.append(pid)
        out.append({"id": fid, "name": name.strip(), "problems": ids})
    return out


def _template():
    """The new-lecture template, filled in, for the teacher page's download link."""
    import ast  # read, not imported: importing it would need manim, which this job does not install
    tree = ast.parse((ENGINE / "tools" / "scaffold.py").read_text(encoding="utf-8"))
    TEMPLATE = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
                    and any(getattr(t, "id", "") == "TEMPLATE" for t in n.targets))
    title = "My Talk"
    return (TEMPLATE.replace("__TITLE__", title).replace("__RULE__", "=" * len(title))
            .replace("__SLUG__", "my_talk").replace("__CLASS__", "MyTalkLecture").replace("__AUTHOR__", "Your Name"))


def cmd_publish():
    rel = Release()
    main = on_main()
    state = load_state(rel)
    lecs = lectures()
    results = {}
    for p in sorted(OUT.glob("*.result.json")) if OUT.is_dir() else []:
        try:
            r = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):            # cut short on the way: a JSON error is a ValueError
            r = None
        if not (isinstance(r, dict) and isinstance(r.get("slug"), str) and isinstance(r.get("ok"), bool)):
            # one job's result must not stop the whole site: that render isn't counted, so it runs again
            annotate("warning", f"{p.name} left out",
                     "This run's result for it could not be read; the lecture will render again on the next run.")
            continue
        results[r["slug"]] = r

    # 1. keep this run's renders
    if main and any(r["ok"] for r in results.values()):
        rel.ensure()
    for slug, r in results.items():
        entry = state["lectures"].setdefault(slug, {})
        if r["ok"]:
            if main:
                rel.upload(OUT / f"{slug}.tar")
            entry["ok"] = {k: r.get(k) for k in ("hash", "quality", "commit", "at", "seconds", "bytes", "run")}
            entry.pop("failed", None)
        else:
            entry["failed"] = {k: r.get(k) for k in ("hash", "quality", "commit", "at", "error", "run")}

    # 2. build the site
    _copy_site_files()
    stamp_versions(SITE)
    bank, bad_problems = load_problems()
    for name, err in bad_problems:
        annotate("warning", f"problems/{name} left out", err)
    (SITE / "problems").mkdir(exist_ok=True)
    (SITE / "problems" / "bank.json").write_text(json.dumps(
        {"updated": now(), "problems": list(bank.values()), "folders": class_folders(bank)}, indent=1, ensure_ascii=False), encoding="utf-8")
    lec_site = SITE / "lectures"
    rendered = lec_site / "rendered"
    rendered.mkdir(parents=True, exist_ok=True)
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    branch = os.environ.get("GITHUB_REF_NAME", "main")
    index, status = [], {}
    for slug, meta in lecs.items():
        entry = state["lectures"].get(slug, {})
        ok, failed = entry.get("ok") or {}, entry.get("failed") or {}
        st = lecture_state(slug, meta, entry)
        info = {"title": meta.get("title", slug), "author": meta.get("author", ""),
                "website": bool(meta.get("website")), "quality": meta.get("_quality", ""), "state": st}
        if st == "problem":
            info["error"] = meta["_problem"]
        if failed and st == "failed":
            info.update(error=failed.get("error", ""), failed_at=failed.get("at"), failed_run=failed.get("run"))
        live = False
        if meta.get("website") and ok and "_problem" not in meta:
            local = OUT / f"{slug}.tar"
            tar = local if (results.get(slug) or {}).get("ok") and local.is_file() \
                else rel.download(f"{slug}.tar", REPO / ".downloads")
            if tar is None:
                annotate("warning", f"{slug}: render missing",
                         f"The {TAG} release has no {slug}.tar; the lecture will render again on the next run.")
                state["lectures"][slug].pop("ok", None)
                info["state"] = "waiting"
            man, why = (None, "") if tar is None else _unpack(tar, rendered, slug)
            if tar is not None and man is None:
                annotate("warning", f"{slug}: render unreadable",
                         f"Its {slug}.tar could not be read ({why}); the lecture will render again on the next run.")
                state["lectures"][slug].pop("ok", None)
                info["state"] = "waiting"
            elif man is not None:
                man_path = rendered / slug / "manifest.json"
                for k in ("title", "author", "description"):  # edits to meta.json apply without a new render
                    man[k] = meta.get(k, man.get(k, ""))
                man_path.write_text(json.dumps(man, indent=1), encoding="utf-8")
                live = True
                index.append({
                    "slug": slug, "title": man["title"], "author": man.get("author", ""),
                    "description": man.get("description", ""), "slides": len(man["slides"]),
                    "beats": len(man["beats"]),
                    "minutes": round(sum(s.get("duration", 0) for s in man["slides"]) / 60, 1),
                    "variants": {k: v["bytes"] for k, v in man["variants"].items()},
                    "rendered": ok.get("at", ""), "thumb": f"rendered/{slug}/thumbs/000.jpg",
                    "source": f"{server}/{repo}/blob/{branch}/manim-teaching/lectures/{slug}/lecture.py" if repo else "",
                    "problems": lecture_problems(slug, meta, bank),
                })
                info.update(rendered_at=ok.get("at"), rendered_commit=ok.get("commit"), bytes=ok.get("bytes"),
                            seconds=ok.get("seconds"))
        info["live"] = live
        status[slug] = info
    index.sort(key=lambda e: e["title"].lower())
    (rendered / "index.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    (lec_site / "status.json").write_text(json.dumps(
        {"updated": now(), "commit": os.environ.get("GITHUB_SHA", ""), "run": run_url(), "lectures": status,
         "problems": {"count": len(bank), "left_out": [{"file": n, "error": e} for n, e in bad_problems]}},
        indent=1), encoding="utf-8")
    (lec_site / "template.py").write_text(_template(), encoding="utf-8")

    size = sum(f.stat().st_size for f in _files(SITE))
    if size > SITE_LIMIT:
        annotate("error", "Website too large", f"The site would be {size / 1e6:.0f} MB; GitHub Pages allows 1000 MB. "
                                               "Take a lecture off the website or use a lower quality.")
        return 1
    if size > 0.8 * SITE_LIMIT:
        annotate("warning", "Website nearly full", f"The site is {size / 1e6:.0f} MB of the 1000 MB GitHub Pages allows.")

    # 3. forget lectures that left the website, then save what the release now holds
    gone = [s for s in state["lectures"] if s not in lecs or not lecs[s].get("website")]
    if main:
        for slug in gone:
            rel.delete(f"{slug}.tar")
            del state["lectures"][slug]
        if results or gone or any(s.get("state") == "waiting" for s in status.values()):
            rel.ensure()
            path = REPO / ".downloads" / "state.json"
            path.parent.mkdir(exist_ok=True)
            path.write_text(json.dumps(state, indent=1, sort_keys=True), encoding="utf-8")
            rel.upload(path)

    rows = "".join(f"| {s} | {i['state']} |\n" for s, i in status.items())
    write_summary(f"### Website\n\n{len(index)} lecture(s) published, {size / 1e6:.0f} MB in all"
                  + ("" if main else " (not published: this is not the main branch)") + "\n\n| Lecture | State |\n"
                  "|---|---|\n" + rows)
    return 0


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    cmd, args = argv[0], argv[1:]
    if cmd == "plan":
        return cmd_plan()
    if cmd == "render" and len(args) == 3:
        return cmd_render(*args)
    if cmd == "tool" and len(args) == 1:
        return cmd_tool(*args)
    if cmd == "publish":
        return cmd_publish()
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
