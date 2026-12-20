"""Import / export lectures as Python files.

Export  ->  ``<slug>.lecture.py``: ONE self-contained Python file holding the whole lecture folder
            (lecture.py, helper modules, meta.json, assets, script ...) as a compressed payload.
            It is plain, readable Python at the top and can unpack itself:

                python my_talk.lecture.py --install [REPO_FOLDER]

Import  ->  accepts either
            * such an exported bundle (it is only *parsed*, never executed), or
            * a plain single-file lecture: any ``.py`` file with a class derived from ``BeatLecture``;
              it becomes ``lectures/<name>/lecture.py`` (+ meta.json).

The lecture's code needs this repository's ``utils/`` package (and, for imported 3Blue1Brown lectures,
``utils/gl_compat.py``); an exported file therefore carries the lecture, not the library.
"""

from __future__ import annotations

import ast
import base64
import json
import re
import textwrap
import zlib
from pathlib import Path

SKIP_DIRS = {"__pycache__", ".git", ".ipynb_checkpoints"}
SKIP_SUFFIXES = {".pyc", ".pyo"}
EXPORT_MARK = "LECTURE_EXPORT_VERSION"


def _slugify(text: str) -> str:
    s = re.sub(r"[^0-9a-zA-Z]+", "_", text).strip("_").lower()
    if not s or s[0].isdigit():
        s = "lecture_" + s
    return s


# ---------------------------------------------------------------------------
# export
# ---------------------------------------------------------------------------
TEMPLATE = '''\
#!/usr/bin/env python
"""Exported lecture: {title}

{description}

Contains the lecture folder  lectures/{slug}/  and the support packages it uses
({nfiles} files, {nbytes:,} bytes unpacked).
It needs the lecture-player repository's utils/ package to render.

Use it
    * in the Lecture Player: Import lecture...  (this file is only parsed, never run)
    * or:  python {filename} --install [REPO_FOLDER]
"""
{mark} = 1
SLUG = {slug!r}
TITLE = {title!r}
AUTHOR = {author!r}
SCENES = {scenes!r}
PAYLOAD = (
{payload}
)


def _unpack():
    import base64, json, zlib
    return json.loads(zlib.decompress(base64.b64decode(PAYLOAD)))["files"]


def install(repo=None, overwrite=False):
    from pathlib import Path
    repo = Path(repo or Path.cwd()).resolve()
    dest = repo / "lectures" / SLUG
    if dest.exists() and not overwrite:
        raise SystemExit(f"{{dest}} already exists (use --overwrite)")
    import base64
    for rel, data in _unpack().items():
        p = repo / "lectures" / rel
        if p.exists() and not rel.startswith(SLUG + "/") and not overwrite:
            continue  # shared support package already installed
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(base64.b64decode(data))
    (repo / "lectures" / "__init__.py").touch()
    print("installed", dest)


if __name__ == "__main__":
    import sys
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--install" in sys.argv:
        install(args[0] if args else None, overwrite="--overwrite" in sys.argv)
    else:
        print(__doc__)
'''


def collect_files(folder: Path, prefix: str = "") -> dict[str, bytes]:
    files = {}
    for p in sorted(folder.rglob("*")):
        rel = p.relative_to(folder)
        if p.is_dir() or any(part in SKIP_DIRS for part in rel.parts) or p.suffix in SKIP_SUFFIXES:
            continue
        files[prefix + rel.as_posix()] = p.read_bytes()
    return files


def bundle_files(root: Path, slug: str, meta: dict) -> dict[str, bytes]:
    """Everything the lecture needs, keyed relative to ``lectures/``: its own folder + the packages it requires."""
    lectures = Path(root) / "lectures"
    files = collect_files(lectures / slug, f"{slug}/")
    for pkg in meta.get("requires") or []:
        if (lectures / pkg).is_dir():
            files.update(collect_files(lectures / pkg, f"{pkg}/"))
    return files


def export_lecture(root: Path, slug: str, dest: Path) -> Path:
    """Write lectures/<slug>/ (plus the packages it requires) as one Python file at ``dest``."""
    src = Path(root) / "lectures" / slug
    if not (src / "lecture.py").exists():
        raise FileNotFoundError(f"no lecture source at {src}")
    meta = {}
    if (src / "meta.json").exists():
        meta = json.loads((src / "meta.json").read_text(encoding="utf-8"))
    files = bundle_files(root, slug, meta)
    blob = zlib.compress(
        json.dumps({"files": {k: base64.b64encode(v).decode("ascii") for k, v in files.items()}}).encode("utf-8"), 9
    )
    b64 = base64.b64encode(blob).decode("ascii")
    payload = "\n".join(f"    {b64[i:i + 100]!r}" for i in range(0, len(b64), 100))
    dest = Path(dest)
    text = TEMPLATE.format(
        title=meta.get("title", slug).replace('"""', "'''"),
        description=textwrap.fill(meta.get("description", ""), 100).replace('"""', "'''"),
        slug=slug,
        author=meta.get("author", ""),
        scenes=list(meta.get("scenes") or [meta.get("scene", "")]),
        nfiles=len(files),
        nbytes=sum(len(v) for v in files.values()),
        filename=dest.name,
        mark=EXPORT_MARK,
        payload=payload,
    )
    dest.write_text(text, encoding="utf-8")
    return dest


# ---------------------------------------------------------------------------
# import
# ---------------------------------------------------------------------------
class ImportProblem(Exception):
    """Something the user should be told (bad file, name clash ...)."""


def _module_constants(tree: ast.Module) -> dict:
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                out[node.targets[0].id] = ast.literal_eval(node.value)
            except Exception:
                pass
    return out


def inspect_file(path: Path) -> dict:
    """What would importing ``path`` do?  -> {"kind": "bundle"|"single", "slug", "title", ...}"""
    path = Path(path)
    if path.suffix.lower() != ".py":
        raise ImportProblem("Choose a Python (.py) file.")
    try:
        text = path.read_text(encoding="utf-8")
        tree = ast.parse(text)
    except SyntaxError as e:
        raise ImportProblem(f"This file is not valid Python ({e.msg}, line {e.lineno}).")
    except UnicodeDecodeError:
        raise ImportProblem("This file is not a UTF-8 text file.")
    consts = _module_constants(tree)
    if EXPORT_MARK in consts and "PAYLOAD" in consts and "SLUG" in consts:
        return {"kind": "bundle", "slug": _slugify(consts["SLUG"]), "title": consts.get("TITLE", consts["SLUG"]),
                "author": consts.get("AUTHOR", ""), "scenes": consts.get("SCENES", []), "consts": consts}
    classes = []
    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            bases = [ast.unparse(b) for b in node.bases]
            if any(b.split(".")[-1] in ("BeatLecture", "InteractiveScene") or b.endswith("Lecture") for b in bases):
                classes.append(node.name)
    if not classes:
        raise ImportProblem(
            "No lecture found in this file: expected a class derived from BeatLecture\n"
            "(or an exported lecture bundle made by this player)."
        )
    stem = path.name
    for suf in (".lecture.py", ".py"):
        if stem.endswith(suf):
            stem = stem[: -len(suf)]
            break
    doc = (ast.get_docstring(tree) or "").strip().splitlines()
    title = doc[0].strip(" =-#") if doc else stem.replace("_", " ").title()
    if "sys.path" not in text:  # make the lecture able to find utils/ when run from lectures/<slug>/
        boot = (
            "import sys\nfrom pathlib import Path\n"
            "ROOT = Path(__file__).resolve().parents[2]\n"
            "if str(ROOT) not in sys.path:\n    sys.path.insert(0, str(ROOT))\n"
        )
        lines = text.splitlines(keepends=True)
        at = 0
        first = tree.body[0] if tree.body else None
        if isinstance(first, ast.Expr) and isinstance(getattr(first, "value", None), ast.Constant):
            at = first.end_lineno
        for node in tree.body:  # `from __future__` must stay first
            if isinstance(node, ast.ImportFrom) and node.module == "__future__":
                at = max(at, node.end_lineno)
        text = "".join(lines[:at]) + boot + "".join(lines[at:])
    return {"kind": "single", "slug": _slugify(stem), "title": title or stem, "author": "", "scenes": classes[:1],
            "text": text}


def import_lecture(root: Path, path: Path, overwrite: bool = False, slug: str | None = None) -> str:
    """Install a lecture file into ``root/lectures/``.  Returns the slug."""
    root = Path(root)
    info = inspect_file(path)
    slug = _slugify(slug) if slug else info["slug"]
    dest = root / "lectures" / slug
    if dest.exists() and not overwrite:
        raise FileExistsError(slug)
    (root / "lectures").mkdir(parents=True, exist_ok=True)
    (root / "lectures" / "__init__.py").touch()
    if info["kind"] == "bundle":
        files = json.loads(zlib.decompress(base64.b64decode(info["consts"]["PAYLOAD"])))["files"]
        for rel in files:
            if Path(rel).is_absolute() or ".." in Path(rel).parts:
                raise ImportProblem("The bundle contains unsafe file names.")
        orig = info["consts"]["SLUG"]
        for rel, data in files.items():
            if rel.startswith(orig + "/"):  # the lecture's own folder (the user may have renamed it)
                p = dest / rel[len(orig) + 1:]
            else:  # support package shared between lectures: keep what is already there
                p = root / "lectures" / rel
                if p.exists() and not overwrite:
                    continue
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(base64.b64decode(data))
    else:
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "lecture.py").write_text(info["text"], encoding="utf-8")
        (dest / "__init__.py").touch()
        (dest / "assets").mkdir(exist_ok=True)
        meta = {"title": info["title"], "author": "", "scene": info["scenes"][0], "description": ""}
        (dest / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (dest / "__init__.py").touch()
    return slug
