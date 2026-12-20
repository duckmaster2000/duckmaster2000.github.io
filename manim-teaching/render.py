"""Render a lecture and package it:  one command for everything.

    python render.py --list                          lectures, and whether each is rendered
    python render.py linear_regression -q h          render in high quality, then package into rendered/
    python render.py linear_regression -q l --beats 3,4      a quick draft of two beats (not packaged)
    python render.py linear_regression --package-only        re-package the last render (new qualities etc.)
    python render.py --new my_talk "My Talk Title"           start a new lecture from the template
    python render.py --index                         rebuild rendered/index.json

Quality:  -q l = 480p15 (draft)   -q m = 720p30   -q h = 1080p60 (use this for the talk)   -q p = 1440p60
"""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from utils.paths import LECTURES, build_dir, lecture_dir, rendered_dir  # noqa: E402


def list_lectures():
    rows = []
    for d in sorted(LECTURES.glob("*/meta.json")):
        slug = d.parent.name
        meta = json.loads(d.read_text(encoding="utf-8"))
        man = rendered_dir(slug) / "manifest.json"
        state = "rendered" if man.exists() else "not rendered"
        rows.append((slug, meta.get("title", slug), state))
    return rows


def _kill_tree(p):
    """Stop a manim process and everything it started (ffmpeg, ...)."""
    if p.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(p.pid)], capture_output=True)
    else:
        p.kill()


def _render_parallel(base, scenes, jobs, env, media_root):
    """One manim process per scene, ``jobs`` at a time.

    Each process gets its own media folder: the processes used to share one, and two scenes making the same text
    at the same moment crashed each other ("cannot find ...svg").  The first scene that fails stops the whole render
    (running scenes are killed, queued ones never start) and the error is printed, so a broken lecture does not
    keep a machine busy for hours.
    """
    import tempfile
    import threading
    import time

    print(f"rendering {len(scenes)} scenes, {jobs} at a time (stops at the first error)", flush=True)
    lock = threading.Lock()
    running, failed, finished = {}, [], []
    queue = list(scenes)
    progress, last_beat = {}, time.time()

    def _tail_bytes(log, n=6000):  # a second handle: the child shares the write handle's file position
        with open(log.name, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - n))
            return f.read()

    def discard(log):
        log.close()
        try:
            os.unlink(log.name)
        except OSError:
            pass

    def launch(scene):
        log = tempfile.NamedTemporaryFile(prefix="render_", suffix=".log", delete=False)
        cmd = [*base, scene, "--media_dir", str(media_root / scene)]
        p = subprocess.Popen(cmd, cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
        running[scene] = (p, log)

    def tail(log, n=40):
        return "\n".join(_tail_bytes(log, 20000).decode("utf-8", "replace").strip().splitlines()[-n:])

    try:
        while (queue or running) and not failed:
            while queue and len(running) < jobs and not failed:
                launch(queue.pop(0))
            time.sleep(0.4)
            if time.time() - last_beat > 30 and running:  # a sign of life: where is each scene?
                last_beat = time.time()
                parts = []
                for scene, (p, log) in running.items():
                    nums = re.findall(rb"Animation (\d+)", _tail_bytes(log))
                    n = int(nums[-1]) if nums else 0
                    seen = progress.get(scene)
                    if seen is None or seen[0] != n:
                        progress[scene] = (n, time.time())
                    stuck = time.time() - progress[scene][1]
                    parts.append(f"{scene} at animation {n}" + (f" (no progress for {int(stuck // 60)} min!)" if stuck > 240 else ""))
                print("  working: " + "; ".join(parts), flush=True)
            for scene, (p, log) in list(running.items()):
                rc = p.poll()
                if rc is None:
                    continue
                del running[scene]
                if rc == 0:
                    finished.append(scene)
                    print(f"  done   {scene}   ({len(finished)}/{len(scenes)})", flush=True)
                else:
                    failed.append(scene)
                    print(f"\n  FAILED {scene}  (manim exit code {rc})\n" + tail(log) + "\n", flush=True)
                discard(log)
    finally:
        for scene, (p, log) in running.items():
            _kill_tree(p)
            discard(log)
    if failed:
        raise SystemExit(f"RENDER FAILED in scene {failed[0]}.  The render was stopped ({len(finished)} scene(s) had finished, "
                         f"{len(running)} were cancelled, {len(queue)} never started).  Fix the error above, or leave that "
                         f"scene out, and render again.")


def render(slug, quality, beats=None, package=True, workers=None, only=None):
    meta = json.loads((lecture_dir(slug) / "meta.json").read_text(encoding="utf-8"))
    env = dict(os.environ)
    env.pop("LECTURE_BEATS", None)
    env["PYTHONUTF8"] = "1"  # imported lectures read text/json files without naming an encoding
    if beats:
        env["LECTURE_BEATS"] = beats
    from tools.package import scene_list
    scenes = only.split(",") if only else scene_list(meta)
    env["PYTHONWARNINGS"] = "ignore"  # keeps the log readable (pydub / numpy deprecation chatter)
    # --disable_caching: Manim's animation cache fingerprints the WHOLE scene (every array of every object) before each
    # play() call; in a big scene that alone takes minutes per animation. Every scene renders into its own fresh media
    # folder, so the cache never had anything to reuse anyway.
    base = [sys.executable, "-m", "manim", f"-q{quality}", "--disable_caching", str(lecture_dir(slug) / "lecture.py")]
    media_root = build_dir(slug) / "media"
    jobs = max(1, min(len(scenes), workers or 3 if len(scenes) > 1 else 1, (os.cpu_count() or 2) // 2))
    if jobs <= 1:
        cmd = [*base, *scenes, "--media_dir", str(media_root)]
        print(" ".join(cmd))
        rc = subprocess.call(cmd, cwd=ROOT, env=env, stdin=subprocess.DEVNULL)
        if rc != 0:
            raise SystemExit(f"RENDER FAILED: manim stopped with exit code {rc} (see the error above).")
    else:  # several scenes: one manim process per scene, a few at a time
        _render_parallel(base, scenes, jobs, env, media_root)
    if beats or only:
        print("partial render: not packaged (render without --beats to package the whole lecture)")
        return
    if package:
        from tools.package import package as pack
        pack(slug, workers=workers)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("slug", nargs="?")
    ap.add_argument("-q", "--quality", default="h", choices=["l", "m", "h", "p"])
    ap.add_argument("--beats", help="comma separated beat numbers (partial draft render, not packaged)")
    ap.add_argument("--scenes", help="comma separated scene class names: render only these (imported lectures; not packaged)")
    ap.add_argument("--no-package", action="store_true")
    ap.add_argument("--package-only", action="store_true")
    ap.add_argument("--workers", type=int)
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--index", action="store_true")
    ap.add_argument("--new", nargs="+", metavar=("SLUG", "TITLE"))
    ap.add_argument("--export", metavar="FILE", help="write the lecture SLUG as one self-contained .py file")
    ap.add_argument("--import", dest="import_file", metavar="FILE", help="install a lecture from a .py file")
    ap.add_argument("--overwrite", action="store_true", help="with --import: replace an existing lecture")
    ap.add_argument("--name", help="with --import: install under this name")
    a = ap.parse_args()
    if a.import_file:
        from app.lecture_io import ImportProblem, import_lecture
        try:
            slug = import_lecture(ROOT, Path(a.import_file), overwrite=a.overwrite, slug=a.name)
        except FileExistsError as e:
            ap.error(f"lecture '{e}' already exists (use --overwrite or --name)")
        except ImportProblem as e:
            ap.error(str(e))
        print(f"imported lectures/{slug}\nrender it with:  python render.py {slug} -q l")
        return
    if a.export:
        if not a.slug:
            ap.error("--export needs a lecture name")
        from app.lecture_io import export_lecture
        print("wrote", export_lecture(ROOT, a.slug, Path(a.export)))
        return
    if a.list:
        for slug, title, state in list_lectures():
            print(f"{slug:28s} {state:13s} {title}")
        return
    if a.index:
        from tools.package import write_index
        write_index()
        return
    if a.new:
        from tools.scaffold import new_lecture
        d = new_lecture(a.new[0], " ".join(a.new[1:]) or a.new[0].replace("_", " ").title(),
                        author=os.environ.get("LECTURE_AUTHOR", ""))
        print(f"created {d}\nedit {d / 'lecture.py'}, then:  python render.py {a.new[0]} -q l")
        return
    if not a.slug:
        ap.error("give a lecture name (see --list)")
    if a.package_only:
        from tools.package import package as pack
        pack(a.slug, workers=a.workers)
        return
    render(a.slug, a.quality, a.beats, package=not a.no_package, workers=a.workers, only=a.scenes)


if __name__ == "__main__":
    main()
