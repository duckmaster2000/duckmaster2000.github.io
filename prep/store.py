"""The user's own workspace: folders of lessons and a list of study materials.

Every person who runs the app gets their own copy of the template (prep/template.py),
saved as JSON in their user data folder. Nothing is shared or uploaded.
"""

from __future__ import annotations

import copy
import json
import os
import re
import time
import uuid
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PySide6.QtCore import QStandardPaths

from . import template

ROOT = Path(__file__).resolve().parent.parent  # the app folder (holds manim/ etc.)
TYPES = {
    "slide": "Slide",
    "youtube": "YouTube",
    "video": "Recording",
    "link": "Web page",
    "manim": "Manim slideshow",
}


def data_dir() -> Path:
    """Per-user folder, e.g. ~/Library/Application Support/USAAIO Prep on a Mac."""
    loc = QStandardPaths.writableLocation(QStandardPaths.StandardLocation.AppDataLocation)
    path = Path(loc) if loc else Path.home() / ".usaaio-prep"
    path.mkdir(parents=True, exist_ok=True)
    return path


def workspace_file() -> Path:
    return data_dir() / "workspace.json"


def new_id() -> str:
    return uuid.uuid4().hex[:12]


# ---------------------------------------------------------------- addresses


def safe_url(raw) -> str | None:
    """An http(s) address, or None. "example.com/page" gets https:// in front."""
    s = raw.strip() if isinstance(raw, str) else ""
    if not s:
        return None
    if not re.match(r"^[a-z][a-z0-9+.-]*:", s, re.I):
        s = "https://" + s
    try:
        u = urlparse(s)
    except ValueError:
        return None
    if u.scheme not in ("http", "https") or not u.hostname:
        return None
    if "." not in u.hostname and u.hostname != "localhost":
        return None
    return s


def host_of(url: str) -> str:
    try:
        host = urlparse(url).hostname or ""
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def _parse_time(t: str | None) -> int:
    if not t:
        return 0
    if t.isdigit():
        return int(t)
    m = re.fullmatch(r"(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", t)
    if not m:
        return 0
    h, mi, se = (int(x) if x else 0 for x in m.groups())
    return h * 3600 + mi * 60 + se


def youtube_info(raw) -> dict | None:
    """youtube.com/watch?v=…, youtu.be/…, /embed/…, /shorts/…, /live/…  ->  {id, start}"""
    url = safe_url(raw)
    if not url:
        return None
    u = urlparse(url)
    host = re.sub(r"^(www|m|music)\.", "", u.hostname or "")
    vid = None
    if host == "youtu.be":
        vid = u.path.lstrip("/").split("/")[0]
    elif host in ("youtube.com", "youtube-nocookie.com"):
        if u.path == "/watch":
            vid = (parse_qs(u.query).get("v") or [None])[0]
        else:
            m = re.match(r"^/(?:embed|shorts|live|v)/([^/?#]+)", u.path)
            vid = m.group(1) if m else None
    if not vid or not re.fullmatch(r"[A-Za-z0-9_-]{11}", vid):
        return None
    q = parse_qs(u.query)
    start = _parse_time((q.get("t") or q.get("start") or [None])[0])
    return {"id": vid, "start": start}


def youtube_watch_url(raw) -> str:
    info = youtube_info(raw)
    if not info:
        return raw
    return f"https://www.youtube.com/watch?v={info['id']}" + (f"&t={info['start']}s" if info["start"] else "")


def manim_folder(raw) -> str | None:
    """A Manim Teaching render folder (holds manifest.json): relative to the app or absolute."""
    s = raw.strip() if isinstance(raw, str) else ""
    if not s:
        return None
    s = os.path.expanduser(s)
    if s.endswith("manifest.json"):
        s = s[: -len("manifest.json")]
    s = s.rstrip("/\\")
    return s or None


def resolve_folder(path: str) -> Path:
    p = Path(path)
    return p if p.is_absolute() else ROOT / p


def load_manifest(path: str) -> tuple[dict, Path]:
    """Read and check a slideshow's manifest. Raises ValueError with a readable message."""
    folder = resolve_folder(path)
    mf = folder / "manifest.json"
    if not mf.is_file():
        raise ValueError(f"No manifest.json in {folder}")
    try:
        m = json.loads(mf.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        raise ValueError(f"Can't read {mf}: {e}") from e
    if not isinstance(m, dict) or not isinstance(m.get("slides"), list) or not m["slides"]:
        raise ValueError(f"{mf} has no slides")
    variants = m.get("variants")
    if not isinstance(variants, dict) or not any(isinstance(v, dict) for v in variants.values()):
        raise ValueError(f"{mf} has no video variants")
    m["variants"] = {k: v for k, v in variants.items() if isinstance(v, dict)}
    m["slides"] = [s if isinstance(s, dict) else {} for s in m["slides"]]
    beats = m.get("beats") if isinstance(m.get("beats"), list) else []
    m["beats"] = [b for b in beats if isinstance(b, dict) and isinstance(b.get("slide"), int)
                  and not isinstance(b.get("slide"), bool) and 0 <= b["slide"] < len(m["slides"])]
    return m, folder


# ---------------------------------------------------------------- normalising


def _str(v, limit: int) -> str:
    return v.strip()[:limit] if isinstance(v, str) else ""


def normalize(data) -> dict:
    """Turn anything (template, saved file, imported file) into a clean workspace."""
    seen: set[str] = set()

    def ident(v):
        s = v if isinstance(v, str) and re.fullmatch(r"[\w-]{1,64}", v) else new_id()
        while s in seen:
            s = new_id()
        seen.add(s)
        return s

    data = data if isinstance(data, dict) else {}
    tv = data.get("templateVersion")
    out = {
        "version": 1,
        "templateVersion": int(tv) if isinstance(tv, (int, float)) and 1 <= tv < 1e9 else 1,  # rejects NaN/inf
        "name": _str(data.get("name"), 60) or "USAAIO Prep",
        "folders": [],
        "materials": [],
    }
    for f in data.get("folders") or []:
        if not isinstance(f, dict):
            continue
        folder = {"id": ident(f.get("id")), "name": _str(f.get("name"), 80) or "Untitled folder", "items": []}
        for raw in f.get("items") or []:
            item = _normalize_item(raw, ident)
            if item:
                folder["items"].append(item)
        out["folders"].append(folder)
    for m in data.get("materials") or []:
        if not isinstance(m, dict):
            continue
        url = safe_url(m.get("url"))
        if not url:
            continue
        out["materials"].append({
            "id": ident(m.get("id")),
            "title": _str(m.get("title"), 140) or host_of(url),
            "url": url,
            "category": _str(m.get("category"), 60) or "General",
            "note": _str(m.get("note"), 400),
        })
    return out


def _normalize_item(raw, ident) -> dict | None:
    if not isinstance(raw, dict) or raw.get("type") not in TYPES:
        return None
    t = raw["type"]
    item = {
        "id": ident(raw.get("id")),
        "type": t,
        "title": _str(raw.get("title"), 140) or "Untitled",
        "notes": _str(raw.get("notes"), 4000),
    }
    if t == "slide":
        item["body"] = raw.get("body")[:8000] if isinstance(raw.get("body"), str) else ""
        item["image"] = _str(raw.get("image"), 2000)
    elif t == "youtube":
        if not youtube_info(raw.get("url")):
            return None
        item["url"] = safe_url(raw.get("url"))
    elif t == "video":
        item["url"] = safe_url(raw.get("url")) or ""
        item["path"] = _str(raw.get("path"), 2000)
        if not item["url"] and not item["path"]:
            return None
    elif t == "link":
        item["url"] = safe_url(raw.get("url"))
        if not item["url"]:
            return None
    elif t == "manim":
        item["url"] = manim_folder(raw.get("url"))
        if not item["url"]:
            return None
    return item


# ---------------------------------------------------------------- template


def template_version() -> int:
    v = template.TEMPLATE.get("version", 1)
    return int(v) if isinstance(v, int) and v >= 1 else 1


def from_template() -> dict:
    ws = normalize(copy.deepcopy(template.TEMPLATE))
    ws["templateVersion"] = template_version()
    return ws


def upgrade_from_template(ws: dict) -> bool:
    """Append folders added to the template since this copy was made (marked `since`)."""
    latest = template_version()
    if ws["templateVersion"] >= latest:
        return False
    names = {f["name"] for f in ws["folders"]}
    extra = [f for f in template.TEMPLATE.get("folders", [])
             if f.get("since", 1) > ws["templateVersion"] and _str(f.get("name"), 80) not in names]
    if extra:
        used = {f["id"] for f in ws["folders"]} | {it["id"] for f in ws["folders"] for it in f["items"]}
        for f in normalize({"folders": copy.deepcopy(extra)})["folders"]:
            if f["id"] in used:
                f["id"] = new_id()
            for it in f["items"]:
                if it["id"] in used:
                    it["id"] = new_id()
            ws["folders"].append(f)
    ws["templateVersion"] = latest
    return True


# ---------------------------------------------------------------- load / save


def load() -> dict:
    path = workspace_file()
    if path.exists():
        try:
            ws = normalize(json.loads(path.read_text(encoding="utf-8")))
        except (OSError, ValueError):  # ValueError covers bad JSON and bad UTF-8
            # keep the unreadable copy instead of silently overwriting it (and never overwrite an
            # earlier one)
            stamp = time.strftime("%Y%m%d-%H%M%S")
            backup = path.with_name(f"workspace.unreadable-{stamp}.json")
            n = 1
            while backup.exists():
                n += 1
                backup = path.with_name(f"workspace.unreadable-{stamp}-{n}.json")
            try:
                path.replace(backup)
            except OSError:
                pass
            ws = from_template()
            save(ws)
            return ws
        if upgrade_from_template(ws):
            save(ws)
        return ws
    ws = from_template()
    save(ws)
    return ws


def save(ws: dict) -> None:
    """Write atomically, so a crash never leaves a half-written file."""
    path = workspace_file()
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(ws, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def export_to(ws: dict, target: Path) -> None:
    data = {"app": "usaaio-prep", "version": 1, "workspace": ws}
    Path(target).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def import_from(source: Path) -> dict:
    """Read an exported file. Raises ValueError if it isn't one."""
    try:
        data = json.loads(Path(source).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as e:
        raise ValueError("That file isn't an exported workspace.") from e
    ws = data.get("workspace") if isinstance(data, dict) and "workspace" in data else data
    if not isinstance(ws, dict) or not (isinstance(ws.get("folders"), list) or isinstance(ws.get("materials"), list)):
        raise ValueError("That file isn't an exported workspace.")
    ws = normalize(ws)
    upgrade_from_template(ws)
    return ws
