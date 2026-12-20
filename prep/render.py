"""Run Manim Teaching's render.py from the app and follow its progress.

Manim Teaching (a separate folder, with its own virtual environment that has manim, cairo and
ffmpeg) does the rendering. This module finds it, builds render.py command lines, runs them in a
process group of their own (so Stop also ends the manim and ffmpeg processes render.py starts),
and turns the output into progress: "done Scene (3/20)" while rendering, "  120/710  (41s)" while
packaging.
"""

from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

from PySide6.QtCore import QObject, QTimer, Signal

QUALITIES = {  # render.py -q value: (label, detail)
    "l": ("480p", "15 fps, a quick draft"),
    "m": ("720p", "30 fps"),
    "h": ("1080p", "60 fps, plus a 720p copy"),
    "p": ("1440p", "60 fps, plus a 720p copy"),
}
SLUG = re.compile(r"[a-z][a-z0-9_]*")


# ---------------------------------------------------------------- finding Manim Teaching


def is_teaching(folder: Path | str | None) -> bool:
    return bool(folder) and (Path(folder) / "render.py").is_file() and (Path(folder) / "lectures").is_dir()


def teaching_python(folder: Path) -> Path | None:
    """The Python of Manim Teaching's own virtual environment (that is where manim lives)."""
    for rel in (".venv/bin/python", ".venv/Scripts/python.exe", "venv/bin/python", "venv/Scripts/python.exe"):
        p = Path(folder) / rel
        if p.exists():
            return p
    return None


def guess_teaching(saved: str = "") -> Path | None:
    """The saved folder if it still works, else the usual places."""
    app_root = Path(__file__).resolve().parent.parent
    for cand in (saved, Path.home() / "Downloads" / "Manim Teaching", Path.home() / "Documents" / "Manim Teaching",
                 Path.home() / "Desktop" / "Manim Teaching", app_root.parent / "Manim Teaching"):
        if cand and is_teaching(cand):
            return Path(cand)
    return None


@dataclass
class Lecture:
    slug: str
    title: str
    rendered: bool
    scenes: list[str] = field(default_factory=list)


def read_meta(folder: Path, slug: str) -> dict:
    try:
        meta = json.loads((Path(folder) / "lectures" / slug / "meta.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return meta if isinstance(meta, dict) else {}


def read_lectures(folder: Path) -> list[Lecture]:
    """Lectures straight from lectures/*/meta.json, the same files render.py --list reads."""
    out = []
    for meta_file in sorted((Path(folder) / "lectures").glob("*/meta.json")):
        slug = meta_file.parent.name
        try:
            meta = json.loads(meta_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            meta = {}
        meta = meta if isinstance(meta, dict) else {}
        scenes = meta.get("scenes") if isinstance(meta.get("scenes"), list) else [meta.get("scene")]
        out.append(Lecture(slug=slug, title=str(meta.get("title") or slug),
                           rendered=(Path(folder) / "rendered" / slug / "manifest.json").is_file(),
                           scenes=[s for s in scenes if isinstance(s, str) and s]))
    return out


def rendered_folder(folder: Path, slug: str) -> Path:
    return Path(folder) / "rendered" / slug


# ---------------------------------------------------------------- reading the output

_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
_BAR = re.compile(r"\|[\u2580-\u259f #=.-]*\|")  # a progress bar drawn with block characters


def tidy_line(s: str) -> str:
    """manim's log pads each line to the full width and puts the source file at the far right."""
    return re.sub(r"\s{2,}[\w.]+\.py:\d+$", "", s.rstrip())


def tidy_status(s: str) -> str:
    """A progress-bar line, readable: "Animation 49: FadeIn(...): 76% 16/21 [00:00<00:00, ...]"."""
    s = _BAR.sub(" ", s.strip())
    s = re.sub(r"\s*\[[^\]]*\]\s*$", "", s)  # tqdm's timing part
    return re.sub(r"\s{2,}", " ", s).strip().rstrip("|").strip()


@dataclass
class Progress:
    phase: str = ""          # "render", "package" or ""
    done: int = 0
    total: int = 0
    activity: str = ""       # latest sign of life, e.g. "animation 14"
    packaged_to: str = ""    # set when packaging finished
    animation: int = 0       # the animation a single-scene render is on
    played: int = 0          # "Played 500 animations": how many the scene had, once it's done
    errors: list[str] = field(default_factory=list)

    def feed(self, line: str) -> bool:
        """Read one line of render.py output; True if the progress changed."""
        s = line.strip()
        m = re.match(r"rendering (\d+) scenes", s)
        if m:
            self.phase, self.done, self.total = "render", 0, int(m.group(1))
            return True
        m = re.match(r"done\s+\S+\s+\((\d+)/(\d+)\)$", s)
        if m:
            self.phase, self.done, self.total = "render", int(m.group(1)), int(m.group(2))
            return True
        m = re.match(r"packaging (\d+) slides x (\d+) qualities", s)
        if m:
            self.phase, self.done, self.total = "package", 0, int(m.group(1)) * int(m.group(2))
            self.activity = ""
            return True
        m = re.match(r"(\d+)/(\d+)\s+\(\d+s\)$", s)
        if m and self.phase == "package":
            self.done, self.total = int(m.group(1)), int(m.group(2))
            return True
        m = re.match(r"done in \d+s -> (.+?)\s+\(", s)
        if m:
            self.packaged_to, self.done = m.group(1), self.total
            return True
        if s.startswith("working:"):  # render.py's heartbeat every 30 s: where each scene is
            self.activity = s[len("working:"):].strip()
            return True
        m = re.search(r"Played (\d+) animations", s)
        if m:
            self.played = int(m.group(1))
            return True
        m = re.search(r"Animation (\d+)", s)
        if m:
            self.animation = max(self.animation, int(m.group(1)))
            self.activity = f"animation {m.group(1)}"
            return True
        if re.search(r"\bFAILED\b|RENDER FAILED|render\.py: error:|^error:|Traceback", s):
            self.errors.append(s)
            return True
        return False

    def fraction(self) -> float | None:
        return self.done / self.total if self.total else None


# ---------------------------------------------------------------- running


class RenderProcess(QObject):
    """One run of render.py. Output arrives line by line on the main thread."""

    line = Signal(str)       # a finished line of output
    status = Signal(str)     # a line being redrawn in place (progress bars)
    finished = Signal(int)   # exit code; negative if stopped

    def __init__(self, parent=None):
        super().__init__(parent)
        self.proc: subprocess.Popen | None = None
        self.stopping = False
        self._reader: threading.Thread | None = None
        self._kill_timer = QTimer(self, singleShot=True, interval=6000, timeout=self._kill_hard)

    def running(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def start(self, python: Path, folder: Path, argv: list[str], extra_env: dict | None = None):
        """Run `python -u ARGV...` in Manim Teaching's folder: argv starts with the script (render.py,
        app/live.py, tools/smoke.py) or with -c."""
        if self.running():
            raise RuntimeError("a render is already running")
        env = dict(os.environ)
        for k in ("PYTHONPATH", "PYTHONHOME", "VIRTUAL_ENV", "QT_QPA_PLATFORM"):  # this app's, not render.py's
            env.pop(k, None)
        env.update({"PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8", "NO_COLOR": "1", "TERM": "dumb",
                    "COLUMNS": "1000"})  # else manim's log wraps lines at 80 columns, mid-path
        env.update(extra_env or {})
        kw = {}
        if os.name == "nt":
            kw["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            kw["start_new_session"] = True  # its own process group: Stop reaches manim and ffmpeg too
        self.stopping = False
        self.proc = subprocess.Popen([str(python), "-u", *argv], cwd=str(folder),
                                     env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                     stderr=subprocess.STDOUT, **kw)
        self._reader = threading.Thread(target=self._read, args=(self.proc,), name="render-output", daemon=True)
        self._reader.start()

    def _read(self, proc: subprocess.Popen):
        buf, last_status = "", 0.0
        while True:
            chunk = proc.stdout.read1(4096) if hasattr(proc.stdout, "read1") else proc.stdout.read(4096)
            if not chunk:
                break
            buf += _ANSI.sub("", chunk.decode("utf-8", "replace"))
            while True:
                m = re.search(r"\r\n|\n|\r", buf)
                if not m or (m.group() == "\r" and m.end() == len(buf)):  # a lone \r at the end may be half of \r\n
                    break
                piece, buf = buf[:m.start()], buf[m.end():]
                if m.group() != "\r":
                    self.line.emit(tidy_line(piece))
                elif time.monotonic() - last_status > 0.15:  # progress bars redraw far more often than that
                    last_status = time.monotonic()
                    self.status.emit(piece)
        if buf.strip():
            self.line.emit(tidy_line(buf))
        proc.stdout.close()
        rc = proc.wait()
        self.finished.emit(-1 if self.stopping else rc)

    def stop(self):
        """Interrupt render.py and everything it started; force it if it hasn't ended in 6 s."""
        if not self.running():
            return
        self.stopping = True
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(self.proc.pid)], capture_output=True)
            return
        try:
            os.killpg(self.proc.pid, signal.SIGINT)  # render.py cleans up its manim processes on Ctrl+C
        except ProcessLookupError:
            return
        self._kill_timer.start()

    def stop_now(self, timeout: float = 5.0):
        """Stop and wait (used when the app quits): Ctrl+C first, then force."""
        if not self.running():
            return
        self.stop()
        try:
            self.proc.wait(timeout)
        except subprocess.TimeoutExpired:
            self._kill_hard()
            try:
                self.proc.wait(2)
            except subprocess.TimeoutExpired:
                pass
        self._kill_timer.stop()
        if os.name != "nt":
            self._kill_hard()  # anything of its group still left over
        self._reader.join(2)

    def _kill_hard(self):
        if self.proc is not None and os.name != "nt":
            try:
                os.killpg(self.proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass


def render_args(slug: str, quality: str, beats: str = "", scenes: str = "", workers: int = 0,
                no_package: bool = False) -> list[str]:
    args = [slug, "-q", quality]
    if beats:
        args += ["--beats", beats]
    if scenes:
        args += ["--scenes", scenes]
    if workers:
        args += ["--workers", str(workers)]
    if no_package:
        args.append("--no-package")
    return args


def shown_command(argv: list[str]) -> str:
    """The command as you would type it in Manim Teaching's folder."""
    def q(a):
        return a if re.fullmatch(r"[\w,./:=@+-]+", a) else '"' + a.replace('"', '\\"') + '"'
    return "python " + " ".join(q(a) for a in argv)


# Deleting goes through Manim Teaching's own app/library.py, so it removes exactly what its own
# launcher would (and rebuilds rendered/index.json the same way). Run with -c in its folder.
DELETE_CODE = """\
import sys
from pathlib import Path
from app.library import delete_lecture, delete_render
slug, what = sys.argv[1], sys.argv[2]
root = Path.cwd()
if what == "lecture":
    freed, removed = delete_lecture(slug, root)
    for p in removed:
        print("deleted", p.relative_to(root).as_posix())
else:
    freed = delete_render(slug, root, raw=(what == "render+build"))
    print("deleted rendered/" + slug + (" and build/" + slug if what == "render+build" else ""))
print("freed %.1f MB" % (freed / 1e6))
"""
FOOTPRINT_CODE = """\
import json, sys
from pathlib import Path
from app.library import lecture_footprint
root = Path.cwd()
print(json.dumps([[p.relative_to(root).as_posix(), n] for p, n in lecture_footprint(sys.argv[1], root)]))
"""


def folder_size(path: Path) -> int:
    if not path.exists():
        return 0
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


def human_size(n: float) -> str:
    for unit in ("bytes", "KB", "MB", "GB"):
        if n < 1000 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "bytes" else f"{n:.1f} {unit}"
        n /= 1000
    return f"{n:.1f} GB"


def footprint(python: Path, folder: Path, slug: str, what: str) -> list[tuple[str, int]]:
    """What a delete would remove, with sizes. For a whole lecture, Manim Teaching works it out
    (it also removes support packages only that lecture uses)."""
    if what == "lecture":
        out = subprocess.run([str(python), "-c", FOOTPRINT_CODE, slug], cwd=str(folder), capture_output=True,
                             text=True, timeout=60, stdin=subprocess.DEVNULL)
        if out.returncode != 0:
            raise RuntimeError((out.stderr or out.stdout).strip().splitlines()[-1] if (out.stderr or out.stdout).strip()
                               else f"exit code {out.returncode}")
        return [(str(p), int(n)) for p, n in json.loads(out.stdout.strip().splitlines()[-1])]
    rels = [f"rendered/{slug}"] + ([f"build/{slug}"] if what == "render+build" else [])
    return [(r, folder_size(Path(folder) / r)) for r in rels if (Path(folder) / r).exists()]


if __name__ == "__main__":  # quick check: python -m prep.render
    f = guess_teaching()
    print(f, teaching_python(f) if f else None, file=sys.stderr)
