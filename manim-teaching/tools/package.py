"""Package a finished render into ``rendered/<slug>/`` -- small, streamable and ready for a website.

Input  (written by a render):  build/<slug>/slides/<Scene>.json, .../files/<Scene>/*.mp4, <Scene>.beats.json
Output ``rendered/<slug>/``::

    manifest.json            everything a player needs: titles, beats, per-slide duration, file names
    clips/<height>p/NNN.mp4  one short clip per slide, one folder per quality (e.g. 1080p, 720p)
    thumbs/NNN.jpg           the last frame of every slide (a picture of the state the slide ends in)

Why this layout
* One clip per slide: a player (the desktop app, or a web page) loads only the slide it is about to
  show plus its neighbours -- never the whole lecture.
* Every clip is re-encoded with a short, closed GOP (a keyframe every 0.4 s) and ``+faststart``.  That is
  what makes playing a slide BACKWARDS cheap without storing a reversed copy: the player decodes one
  GOP at a time and shows it in reverse.  It also makes seeking instant and the files stream well.
* A lower quality (720p30) is written next to the full one so a website can choose the lighter files.
"""
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from fractions import Fraction
from pathlib import Path

import av
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from utils.paths import build_dir, lecture_dir, rendered_dir, RENDERED  # noqa: E402

GOP_SECONDS = 0.4          # keyframe interval: also the unit in which the player reverses a slide
CRF = 19


def encode_clip(job):
    """Re-encode ``src`` -> ``dst`` at ``size`` / ``fps`` with short closed GOPs.  Returns (frames, last_frame_jpg_bytes?)."""
    src, dst, width, height, fps, thumb = job
    inp = av.open(str(src))
    ins = inp.streams.video[0]
    src_fps = float(ins.average_rate or fps)
    step = max(1, int(round(src_fps / fps)))
    gop = max(2, int(round(GOP_SECONDS * fps)))
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    out = av.open(str(dst), "w", options={"movflags": "+faststart"})
    outs = out.add_stream("libx264", rate=fps)
    outs.width, outs.height, outs.pix_fmt = width, height, "yuv420p"
    outs.options = {"crf": str(CRF), "preset": "medium", "tune": "animation",
                    "x264-params": f"keyint={gop}:min-keyint={gop}:scenecut=0:open-gop=0:bframes=2"}
    n = 0
    last = None
    for k, frame in enumerate(inp.decode(ins)):
        last = frame
        if k % step:
            continue
        f = frame.reformat(width, height, "yuv420p") if (frame.width, frame.height) != (width, height) else frame
        f = f.reformat(format="yuv420p") if f.format.name != "yuv420p" else f
        f.pts = n
        f.time_base = Fraction(1, int(fps))
        for pkt in outs.encode(f):
            out.mux(pkt)
        n += 1
    for pkt in outs.encode():
        out.mux(pkt)
    out.close()
    inp.close()
    if thumb and last is not None:
        im = last.to_image()
        im.thumbnail((480, 270))
        Path(thumb).parent.mkdir(parents=True, exist_ok=True)
        im.convert("RGB").save(thumb, quality=82)
    return n


def package(slug, scene=None, workers=None, log=print):
    meta = json.loads((lecture_dir(slug) / "meta.json").read_text(encoding="utf-8"))
    scenes = [scene] if scene else scene_list(meta)
    slides_dir = build_dir(slug) / "slides"
    # a lecture is one scene (our own lectures) or an ordered list of scenes (imported ones: each scene = one beat group).
    # Beat numbers are renumbered so they run 0, 1, 2 ... across all scenes.
    slides, beat_titles, offset = [], {}, 0
    cfg = None
    for sc in scenes:
        c = json.loads((slides_dir / f"{sc}.json").read_text(encoding="utf-8"))
        cfg = cfg or c
        bf = slides_dir / f"{sc}.beats.json"
        titles = {b["index"]: b["title"] for b in json.loads(bf.read_text(encoding="utf-8"))} if bf.exists() else {}
        used = set()
        for s in c["slides"]:
            note = (s.get("notes") or "").strip()
            if note.startswith("beat "):
                k = int(note[5:])
                used.add(k)
                s = dict(s, notes=f"beat {offset + k}")
                beat_titles[offset + k] = titles.get(k, f"Beat {offset + k}")
            slides.append(s)
        offset += (max(used) + 1) if used else 0
    scene = scenes[0] if len(scenes) == 1 else "+".join(scenes)
    width, height = cfg["resolution"]
    src0 = av.open(str(Path(slides[0]["file"]) if Path(slides[0]["file"]).is_absolute() else ROOT / slides[0]["file"]))
    fps = float(src0.streams.video[0].average_rate)
    src0.close()

    def src_path(s):
        p = Path(s["file"])
        return p if p.is_absolute() else (ROOT / p if (ROOT / p).exists() else slides_dir.parent / p)

    variants = {f"{height}p": (width, height, int(round(fps)))}
    if height > 720:
        variants["720p"] = (1280, 720, min(30, int(round(fps))))

    out_root = rendered_dir(slug)
    tmp = out_root.with_name(out_root.name + ".tmp")
    if tmp.exists():
        import shutil
        shutil.rmtree(tmp)
    jobs, names = [], []
    for i, s in enumerate(slides):
        for vname, (w, h, f) in variants.items():
            thumb = tmp / "thumbs" / f"{i:03d}.jpg" if vname == f"{height}p" else None
            jobs.append((str(src_path(s)), str(tmp / "clips" / vname / f"{i:03d}.mp4"), w, h, f, str(thumb) if thumb else None))
    t0 = time.time()
    frames = {}
    workers = workers or max(1, min(6, (os.cpu_count() or 4) // 2))
    log(f"packaging {len(slides)} slides x {len(variants)} qualities with {workers} workers ...")
    with ProcessPoolExecutor(workers) as ex:
        for k, n in enumerate(ex.map(encode_clip, jobs)):
            frames[(k // len(variants), list(variants)[k % len(variants)])] = n
            if k % 40 == 0:
                log(f"  {k + 1}/{len(jobs)}  ({time.time() - t0:.0f}s)")

    beat_of_slide, current = [], None
    beats = []
    for i, s in enumerate(slides):
        note = (s.get("notes") or "").strip()
        if note.startswith("beat "):
            current = int(note[5:])
            beats.append({"index": current, "slide": i, "title": beat_titles.get(current, f"Beat {current}")})
        beat_of_slide.append(current)
    vinfo = {}
    for vname, (w, h, f) in variants.items():
        d = tmp / "clips" / vname
        vinfo[vname] = {"width": w, "height": h, "fps": f, "dir": f"clips/{vname}",
                        "bytes": sum(p.stat().st_size for p in d.iterdir())}
    manifest = {
        "slug": slug, "title": meta.get("title", slug), "author": meta.get("author", ""),
        "description": meta.get("description", ""), "scene": scene, "background": cfg.get("background_color", "#000000"),
        "created": time.strftime("%Y-%m-%d %H:%M"), "gop_seconds": GOP_SECONDS,
        "variants": vinfo, "beats": beats,
        "slides": [{"i": i, "beat": beat_of_slide[i], "thumb": f"thumbs/{i:03d}.jpg",
                    "frames": {v: frames[(i, v)] for v in variants},
                    "duration": round(frames[(i, f"{height}p")] / int(round(fps)), 3)} for i in range(len(slides))],
    }
    (tmp / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    if out_root.exists():
        import shutil
        shutil.rmtree(out_root)
    tmp.rename(out_root)
    write_index()
    mb = sum(v["bytes"] for v in vinfo.values()) / 1e6
    log(f"done in {time.time() - t0:.0f}s -> {out_root}  ({mb:.1f} MB of clips)")
    return out_root


def scene_list(meta):
    """Scene class names of a lecture, in order (``scenes`` in meta.json, else the single ``scene``)."""
    return list(meta.get("scenes") or [meta["scene"]])


def write_index():
    """rendered/index.json: one entry per packaged lecture (for a website's lecture list)."""
    from app.library import rebuild_index
    rebuild_index(ROOT)


if __name__ == "__main__":
    package(sys.argv[1])
