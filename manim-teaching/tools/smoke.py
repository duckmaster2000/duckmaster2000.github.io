"""Smoke test: build every scene of a lecture WITHOUT rendering anything.

    python tools/smoke.py entropy_codewords [--scenes A,B] [--timeout 120] [--workers 4]

Each scene runs in its own process: its ``construct`` is executed with animations skipped
(``skip_animations=True``, ``dry_run``), which creates every mobject and plays every animation
logically but draws and writes nothing.  It answers "will this scene crash when rendered?" in seconds.
Results go to ``build/<slug>/smoke.json``.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import multiprocessing as mp
import os
import sys
import tempfile
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


def run_one(args):
    slug, scene, tmp = args
    t0 = time.time()
    os.environ["LECTURE_BUILD_DIR"] = tmp
    try:
        import warnings
        warnings.filterwarnings("ignore")
        from manim import config
        config.dry_run = True
        config.write_to_movie = False
        config.save_last_frame = False
        config.verbosity = "ERROR"
        config.disable_caching = True
        config.progress_bar = "none"
        # processes must not share the text/svg cache (and the path must stay short: Windows' 260-character limit)
        config.media_dir = os.path.join(tmp, f"m{abs(hash(scene)) % 10**6}")
        from manim.scene.scene_file_writer import SceneFileWriter
        SceneFileWriter.finish = lambda self: None  # nothing is written, so nothing to combine
        from manim_slides.slide.base import BaseSlide
        BaseSlide._save_slides = lambda self, *a, **k: None
        path = ROOT / "lectures" / slug / "lecture.py"
        sys.path.insert(0, str(ROOT))
        spec = importlib.util.spec_from_file_location("lecture", path)
        mod = importlib.util.module_from_spec(spec)
        sys.modules["lecture"] = mod
        spec.loader.exec_module(mod)
        cls = getattr(mod, scene)
        inst = cls(skip_animations=True)
        inst.render()
        return scene, "ok", "", time.time() - t0
    except BaseException as e:  # noqa: BLE001
        tb = traceback.extract_tb(e.__traceback__)
        where = ""
        for fr in reversed(tb):
            if "lectures" in fr.filename or "gl_compat" in fr.filename:
                where = f"{Path(fr.filename).name}:{fr.lineno} in {fr.name}"
                break
        return scene, "fail", f"{type(e).__name__}: {str(e)[:160]}  [{where}]", time.time() - t0


def friendly(msg: str) -> str:
    """Short, human reason for scenes_excluded."""
    m = msg.split("  [")[0]
    low = m.lower()
    if "no module named 'model'" in low or "ckpt" in low:
        return "needs the nanoGPT character-model weights (not in the repository)"
    if "huggingface" in low or "tiktoken" in low or "couldn't connect" in low:
        return "needs a downloaded language-model tokenizer (Qwen / GPT-2 / tiktoken)"
    if "torch" in low:
        return "needs PyTorch and trained weights"
    return m[:110]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("slug")
    ap.add_argument("--scenes")
    ap.add_argument("--timeout", type=int, default=150)
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 4) // 2))
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--update-meta", action="store_true", help="move crashing scenes to scenes_excluded in meta.json")
    a = ap.parse_args()
    os.environ["PYTHONUTF8"] = "1"  # inherited by the scene processes
    # a smoke test must never download anything (some scenes load Hugging Face models)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_DATASETS_OFFLINE="1")
    meta = json.loads((ROOT / "lectures" / a.slug / "meta.json").read_text(encoding="utf-8"))
    scenes = a.scenes.split(",") if a.scenes else list(meta.get("scenes") or [meta["scene"]]) + list(meta.get("scenes_excluded", {}))
    results = {}
    with tempfile.TemporaryDirectory() as tmp:
        ctx = mp.get_context("spawn")
        pending = list(scenes)
        # one fresh process per scene, `workers` at a time, each with a time limit
        running = []
        while pending or running:
            while pending and len(running) < a.workers:
                sc = pending.pop(0)
                q = ctx.Queue()
                p = ctx.Process(target=_child, args=((a.slug, sc, tmp), q))
                p.start()
                running.append((sc, p, q, time.time()))
            for item in list(running):
                sc, p, q, t0 = item
                if not q.empty():
                    results[sc] = q.get()[2:]
                    p.join(5)
                    running.remove(item)
                elif not p.is_alive():
                    results[sc] = ("fail", f"process died (exit code {p.exitcode})", time.time() - t0)
                    running.remove(item)
                elif time.time() - t0 > a.timeout:
                    p.terminate()
                    results[sc] = ("timeout", f"more than {a.timeout}s", a.timeout)
                    running.remove(item)
            time.sleep(0.1)
    ok = [s for s in scenes if results[s][0] == "ok"]
    print(f"{a.slug}: {len(ok)}/{len(scenes)} scenes build")
    if not a.quiet:
        for s in scenes:
            st, msg, dt = results[s]
            print(f"  {'OK  ' if st == 'ok' else st.upper():8s} {s:42s} {dt:5.1f}s  {msg}")
    if a.update_meta:  # scenes that crash are listed in meta.json (with the reason), not rendered by default
        mp_ = ROOT / "lectures" / a.slug / "meta.json"
        meta = json.loads(mp_.read_text(encoding="utf-8"))
        old_excluded = dict(meta.get("scenes_excluded", {}))
        excluded = dict(old_excluded)
        for s in scenes:
            if results[s][0] == "fail":
                excluded[s] = friendly(results[s][1])
            elif results[s][0] == "ok":
                excluded.pop(s, None)
        allscenes = list(meta.get("scenes") or []) + [s for s in old_excluded if s not in (meta.get("scenes") or [])]
        meta["scenes"] = [s for s in allscenes if s not in excluded]
        meta["scenes_excluded"] = {s: excluded[s] for s in allscenes if s in excluded}
        meta["scene"] = meta["scenes"][0] if meta["scenes"] else ""
        mp_.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")
    out = ROOT / "build" / a.slug
    out.mkdir(parents=True, exist_ok=True)
    (out / "smoke.json").write_text(json.dumps({s: {"status": results[s][0], "message": results[s][1]} for s in scenes}, indent=1), encoding="utf-8")


def _child(args, q):
    q.put(("r",) + run_one(args))


if __name__ == "__main__":
    main()
