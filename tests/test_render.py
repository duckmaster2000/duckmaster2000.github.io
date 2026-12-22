"""The Render window, run against a stand-in render.py that prints what the real one prints.

The real one needs Manim Teaching and minutes per lecture; this one answers in a moment, records
its arguments, and (when asked to be slow) keeps running with a child process, so Stop can be
checked to end the child too.
"""

import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from tests.helpers import Answers, DialogDriver, app, fresh, pump

app()
from PySide6.QtWidgets import QMessageBox  # noqa: E402

from prep import dialogs, media  # noqa: E402
from prep import render as R  # noqa: E402
from prep import render_dialog  # noqa: E402
from prep import window as winmod  # noqa: E402

FAKE = r'''
import json, os, subprocess, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent
args = sys.argv[1:]
(ROOT / "args.json").write_text(json.dumps(args))

def opt(name):
    return args[args.index(name) + 1] if name in args else None

if "--new" in args:
    slug = opt("--new")
    title = " ".join(args[args.index("--new") + 2:]) or slug
    (ROOT / "lectures" / slug).mkdir(parents=True)
    (ROOT / "lectures" / slug / "meta.json").write_text(json.dumps({"title": title, "scene": "Talk",
                                                                     "author": os.environ.get("LECTURE_AUTHOR", "")}))
    print(f"created {ROOT / 'lectures' / slug}")
    sys.exit(0)
if "--import" in args:
    slug = opt("--name") or Path(opt("--import")).stem
    (ROOT / "lectures" / slug).mkdir(parents=True, exist_ok=True)
    (ROOT / "lectures" / slug / "meta.json").write_text(json.dumps({"title": "Imported", "scene": "S"}))
    print(f"imported lectures/{slug}\nrender it with:  python render.py {slug} -q l")
    sys.exit(0)
if "--export" in args:
    Path(opt("--export")).write_text("# lecture\n")
    print("wrote", opt("--export"))
    sys.exit(0)
if "--index" in args:
    sys.exit(0)

slug = args[0]
if (ROOT / "slow").exists():
    child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    (ROOT / "child.pid").write_text(str(child.pid))
    if slug != "solo":
        print("rendering 1 scenes, 1 at a time (stops at the first error)", flush=True)
    i = 0
    while True:
        i += 1
        sys.stdout.write(f"\rAnimation {i}: Write(Text('x')):  {i % 100}%|")
        sys.stdout.flush()
        time.sleep(0.05)
if opt("--beats") == "99":
    print("rendering 2 scenes, 2 at a time (stops at the first error)")
    print("\n  FAILED Two  (manim exit code 1)\nTraceback (most recent call last):\nValueError: boom\n")
    sys.exit("RENDER FAILED in scene Two.  The render was stopped (0 scene(s) had finished).")
if slug == "solo" and "--package-only" not in args:  # one scene: manim's own log, no scene count
    for i in range(7):
        print(f"[12/20/26 08:48:14] INFO     Animation {i} : Partial movie file written in 'x'      ")
    print("                             Played 7 animations")
elif "--package-only" not in args:
    print("rendering 2 scenes, 2 at a time (stops at the first error)")
    print("  done   One   (1/2)")
    print("  done   Two   (2/2)")
    if "--beats" in args or "--scenes" in args:
        print("partial render: not packaged (render without --beats to package the whole lecture)")
        sys.exit(0)
    if "--no-package" in args:
        sys.exit(0)
out = ROOT / "rendered" / slug
(out / "clips" / "480p").mkdir(parents=True, exist_ok=True)
print("packaging 2 slides x 1 qualities with 2 workers ...")
print("  1/2  (0s)")
(out / "manifest.json").write_text(json.dumps({
    "title": slug, "slides": [{}, {}],
    "variants": {"480p": {"width": 854, "height": 480, "fps": 15, "dir": "clips/480p"}}}))
print(f"done in 0s -> {out}  (0.1 MB of clips)")
'''


LIVE = r'''
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
(ROOT / "live_args.json").write_text(json.dumps(sys.argv[1:]))
print("live window closed")
'''
SMOKE = r'''
import sys
slug = sys.argv[1]
print(f"{slug}: 1/2 scenes build")
print("  OK       One      0.4s")
print("  FAIL     Two      0.2s  NameError: name 'x' is not defined")
'''
LIBRARY = r'''
import shutil
from pathlib import Path

def _size(p):
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.exists() else 0

def lecture_footprint(slug, root):
    paths = [root / "lectures" / slug, root / "rendered" / slug, root / "build" / slug]
    return [(p, _size(p)) for p in paths if p.exists()]

def delete_lecture(slug, root):
    items = lecture_footprint(slug, root)
    for p, _n in items:
        shutil.rmtree(p)
    return sum(n for _p, n in items), [p for p, _n in items]

def delete_render(slug, root, raw=False):
    freed = 0
    for t in [root / "rendered" / slug] + ([root / "build" / slug] if raw else []):
        if t.exists():
            freed += _size(t)
            shutil.rmtree(t)
    return freed
'''


def make_teaching(root: Path) -> Path:
    (root / "lectures" / "demo").mkdir(parents=True)
    (root / "lectures" / "demo" / "meta.json").write_text(json.dumps(
        {"title": "Demo lecture", "scenes": ["One", "Two"]}))
    (root / "lectures" / "solo").mkdir()
    (root / "lectures" / "solo" / "meta.json").write_text(json.dumps({"title": "Solo", "scene": "Only"}))
    (root / "lectures" / "broken").mkdir()
    (root / "lectures" / "broken" / "meta.json").write_text("{not json")
    (root / "render.py").write_text(FAKE)
    (root / "app").mkdir()
    (root / "app" / "__init__.py").write_text("")
    (root / "app" / "live.py").write_text(LIVE)
    (root / "app" / "library.py").write_text(LIBRARY)
    (root / "tools").mkdir()
    (root / "tools" / "smoke.py").write_text(SMOKE)
    (root / "lectures" / "demo" / "lecture.py").write_text("# demo\n")
    venv = root / ".venv" / ("Scripts" if os.name == "nt" else "bin")
    venv.mkdir(parents=True)
    (venv / ("python.exe" if os.name == "nt" else "python")).symlink_to(sys.executable)
    return root


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    # a finished child of a dead parent can linger as a zombie until it is reaped
    try:
        import subprocess
        state = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        return bool(state) and not state.startswith("Z")
    except OSError:
        return True


class Parsing(unittest.TestCase):
    def test_parallel_render_and_packaging(self):
        p = R.Progress()
        p.feed("rendering 20 scenes, 3 at a time (stops at the first error)")
        self.assertEqual((p.phase, p.done, p.total), ("render", 0, 20))
        p.feed("  working: Intro at animation 12, Loss at animation 3")
        self.assertEqual(p.activity, "Intro at animation 12, Loss at animation 3")
        p.feed("  done   Intro   (1/20)")
        self.assertEqual((p.done, p.total), (1, 20))
        p.feed("packaging 355 slides x 2 qualities with 5 workers ...")
        self.assertEqual((p.phase, p.done, p.total, p.activity), ("package", 0, 710, ""))
        p.feed("  41/710  (3s)")
        self.assertEqual(p.done, 41)
        p.feed("done in 6s -> /x/rendered/linear_regression  (29.2 MB of clips)")
        self.assertEqual((p.done, p.packaged_to), (710, "/x/rendered/linear_regression"))
        self.assertEqual(p.fraction(), 1.0)

    def test_single_scene_and_failures(self):
        p = R.Progress()
        p.feed("[12/20/26 08:48:14] INFO     Animation 17 : Partial movie file written in '/x'")
        self.assertEqual((p.activity, p.total, p.fraction()), ("animation 17", 0, None))
        p.feed("  12/40  (1s)")  # not packaging yet: not a packaging count
        self.assertEqual(p.done, 0)
        p.feed("  FAILED Loss  (manim exit code 1)")
        p.feed("RENDER FAILED in scene Loss.  The render was stopped")
        p.feed("render.py: error: lecture 'x' already exists (use --overwrite or --name)")
        self.assertEqual(len(p.errors), 3)
        self.assertFalse(p.feed("just some log line"))

    def test_tidy_lines(self):
        self.assertEqual(R.tidy_line("[12/20/26 08:53:52] INFO     Caching disabled." + " " * 300 + "cairo_renderer.py:83   "),
                         "[12/20/26 08:53:52] INFO     Caching disabled.")
        self.assertEqual(R.tidy_line("  done   One   (1/2)  "), "  done   One   (1/2)")
        self.assertEqual(R.tidy_status("Animation 49: FadeIn(x):  76%|███████▋  | 16/21 [00:00<00:00, 51.2it/s]"),
                         "Animation 49: FadeIn(x): 76% 16/21")

    def test_arguments(self):
        self.assertEqual(R.render_args("lr", "h"), ["lr", "-q", "h"])
        self.assertEqual(R.render_args("lr", "l", "3,4", "A,B", 2, True),
                         ["lr", "-q", "l", "--beats", "3,4", "--scenes", "A,B", "--workers", "2", "--no-package"])
        self.assertEqual(R.shown_command(["render.py", "--new", "talk", "My talk"]),
                         'python render.py --new talk "My talk"')
        self.assertEqual(R.human_size(950), "950 bytes")
        self.assertEqual(R.human_size(54_000_000), "54.0 MB")

    def test_lectures_and_variants(self):
        with tempfile.TemporaryDirectory() as d:
            root = make_teaching(Path(d))
            lecs = {x.slug: x for x in R.read_lectures(root)}
            self.assertEqual(lecs["demo"].scenes, ["One", "Two"])
            self.assertEqual(lecs["solo"].scenes, ["Only"])
            self.assertEqual(lecs["broken"].title, "broken")  # unreadable meta.json: still listed
            self.assertFalse(lecs["demo"].rendered)
            self.assertTrue(R.is_teaching(root))
            self.assertFalse(R.is_teaching(root / "lectures"))
            self.assertIsNotNone(R.teaching_python(root))
            for name in ("1080p", "720p", "480p"):
                (root / "clips" / name).mkdir(parents=True)
            v = {"1080p": {"height": 1080, "dir": "clips/1080p"}, "720p": {"height": 720, "dir": "clips/720p"},
                 "480p": {"height": 480, "dir": "clips/480p"}}
            self.assertEqual(media.pick_variant(root, v), "720p")
            self.assertEqual(media.pick_variant(root, {"1080p": v["1080p"], "1440p": {"height": 1440, "dir": "clips/1440p"}}),
                             "1080p")  # 1440p isn't there; nothing up to 720p: the smallest
            self.assertEqual(media.pick_variant(root, {"x": {"dir": "nowhere"}}), "x")


class RenderWindow(unittest.TestCase):
    def setUp(self):
        fresh()
        self.tmp = tempfile.TemporaryDirectory()
        self.root = make_teaching(Path(self.tmp.name) / "Manim Teaching")
        self.dialogs = DialogDriver()
        self.answers = Answers()
        for target, name, value in ((dialogs.Sheet, "exec", lambda d: self.dialogs(d)),
                                    (winmod.QMessageBox, "question", self.answers),
                                    (R, "guess_teaching", lambda saved="": None)):
            p = mock.patch.object(target, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.w = winmod.Window()
        self.w.set_mode("developer")
        self.w.show()
        self.w.open_render()
        self.d = self.w.render_dlg
        self.d.set_folder(str(self.root))

    def tearDown(self):
        self.d.stop_now()
        self.w.close()
        self.w.deleteLater()
        pump(0.05)
        self.tmp.cleanup()

    def task(self, key):
        next(b for b in self.d.tasks.buttons() if b.property("key") == key).setChecked(True)

    def lecture(self, slug):
        self.d.lecture.setCurrentIndex(self.d.lecture.findData(slug))

    def quality(self, key):
        next(b for b in self.d.quality.buttons() if b.property("key") == key).setChecked(True)

    def run_and_wait(self, limit=20.0):
        self.d.run()
        end = time.monotonic() + limit
        while self.d.running() or self.d.task_run and self.d.ticker.isActive():
            self.assertLess(time.monotonic(), end, "render.py didn't finish")
            pump(0.05)
        pump(0.2)

    def args(self):
        return json.loads((self.root / "args.json").read_text())

    def test_finds_lectures(self):
        self.assertIsNotNone(self.d.python)
        self.assertEqual([self.d.lecture.itemData(i) for i in range(self.d.lecture.count())], ["broken", "demo", "solo"])
        self.lecture("demo")
        self.assertIn("2 scenes: One, Two", self.d.scenes_note.text())
        self.assertIn("not rendered yet", self.d.lecture_note.text())

    def test_render_package_and_add_to_lessons(self):
        self.lecture("demo")
        self.quality("l")
        self.assertEqual(self.d.command.text(), "python render.py demo -q l")
        self.run_and_wait()
        self.assertEqual(self.args(), ["demo", "-q", "l"])
        self.assertTrue(self.d.state.text().startswith("Rendered and packaged"), self.d.state.text())
        self.assertEqual(self.w.render_btn.text(), "Render…")
        self.assertIn("rendered", self.d.lecture_note.text())
        self.assertTrue(self.d.add_btn.isVisible())
        self.assertEqual(self.d.add_btn.text(), "Add to lessons…")
        n = len(self.w.entries())

        def check(dlg):
            self.assertEqual(dlg.type_key(), "manim")
            self.assertEqual(dlg.title.text(), "Demo lecture")
            self.assertEqual(dlg.manim.text(), str(self.root / "rendered" / "demo"))
            self.assertFalse(dlg.delete_btn.isVisible())
        self.dialogs.queue.append(check)
        self.d._add_to_lessons()
        self.assertEqual(len(self.w.entries()), n + 1)
        self.assertEqual(self.d.add_btn.text(), "Show in lessons")
        added = self.w.find_item(self.w.selected)[2]
        self.assertEqual((added["type"], added["title"]), ("manim", "Demo lecture"))
        # rendering it again recognises the item that's already there
        self.run_and_wait()
        self.assertEqual(self.d.add_btn.text(), "Show in lessons")
        self.w.selected = ""
        self.d._add_to_lessons()
        self.assertEqual(self.w.selected, added["id"])
        self.assertEqual(len(self.w.entries()), n + 1)

    def test_all_render_options(self):
        self.lecture("demo")
        self.quality("p")
        self.d.workers.setCurrentIndex(self.d.workers.findData(1))
        self.d.no_package.setChecked(True)
        self.run_and_wait()
        self.assertEqual(self.args(), ["demo", "-q", "p", "--workers", "1", "--no-package"])
        self.assertTrue(self.d.state.text().startswith("Rendered, not packaged"))
        self.assertFalse(self.d.add_btn.isVisible())
        self.d.beats.setText(" 3, 4 ")
        self.d.scenes.setText("Two")
        self.assertFalse(self.d.no_package.isEnabled())  # partial renders are never packaged anyway
        self.run_and_wait()
        self.assertEqual(self.args(), ["demo", "-q", "p", "--beats", "3,4", "--scenes", "Two", "--workers", "1"])
        self.assertTrue(self.d.state.text().startswith("Partial render done"))
        self.assertFalse((self.root / "rendered" / "demo").exists())

    def test_bad_input_is_caught_before_running(self):
        self.lecture("demo")
        self.d.beats.setText("3-4")
        self.d.run()
        self.assertFalse(self.d.running())
        self.assertTrue(self.d.error.isVisible())
        self.assertIn("Beats", self.d.error.text())
        self.d.beats.setText("3")  # fixing it clears the message
        self.assertFalse(self.d.error.isVisible())
        self.task("new")
        self.d.new_slug.setText("My Talk")
        self.d.run()
        self.assertIn("folder name", self.d.error.text())
        self.d.new_slug.setText("demo")
        self.assertIn("already exists", self.d.error.text())
        self.task("import")
        self.d.import_file.setText(str(self.root / "nope.py"))
        self.d.run()
        self.assertIn("doesn't exist", self.d.error.text())
        self.task("package")
        self.lecture("solo")
        self.d.run()
        self.assertIn("nothing to package", self.d.error.text())
        self.assertFalse((self.root / "args.json").exists())

    def test_failure_is_reported(self):
        self.lecture("demo")
        self.d.beats.setText("99")
        self.run_and_wait()
        self.assertTrue(self.d.state.text().startswith("Failed"), self.d.state.text())
        self.assertEqual(self.d.state.text(), "Failed in Two (manim exit code 1)")
        self.assertIn("ValueError: boom", self.d.log.toPlainText())

    def test_new_import_export_index(self):
        self.task("new")
        self.d.new_slug.setText("my_talk")
        self.d.new_title.setText("  My   talk ")
        self.d.new_author.setText("Ada")
        self.run_and_wait()
        self.assertEqual(self.args(), ["--new", "my_talk", "My talk"])
        self.assertEqual(json.loads((self.root / "lectures/my_talk/meta.json").read_text())["author"], "Ada")
        self.assertEqual(self.d.lecture.currentData(), "my_talk")
        self.assertTrue(self.d.show_btn.isVisible())

        src = Path(self.tmp.name) / "shared lecture.py"
        src.write_text("# x\n")
        self.task("import")
        self.d.import_file.setText(str(src))
        self.d.import_name.setText("shared")
        self.d.overwrite.setChecked(True)
        self.run_and_wait()
        self.assertEqual(self.args(), ["--import", str(src), "--name", "shared", "--overwrite"])
        self.assertEqual(self.d.lecture.currentData(), "shared")

        out = Path(self.tmp.name) / "demo export.py"
        self.task("export")
        self.lecture("solo")
        self.assertTrue(self.d.export_edit.text().endswith("solo.py"))  # follows the lecture until you type
        self.lecture("demo")
        self.assertTrue(self.d.export_edit.text().endswith("demo.py"))
        self.d.export_edit.clear()
        from PySide6.QtTest import QTest
        QTest.keyClicks(self.d.export_edit, str(out))
        self.lecture("solo")
        self.lecture("demo")
        self.assertEqual(self.d.export_edit.text(), str(out))
        self.d.export_edit.setText(str(out))
        self.run_and_wait()
        self.assertEqual(self.args(), ["demo", "--export", str(out)])
        self.assertTrue(out.is_file())
        self.assertEqual(self.d.show_btn.text(), "Show file")

        self.task("index")
        self.run_and_wait()
        self.assertEqual(self.args(), ["--index"])
        self.assertTrue(self.d.state.text().startswith("Index rebuilt"))

    def test_progress_and_stop_end_the_whole_group(self):
        (self.root / "slow").write_text("")
        self.lecture("demo")
        self.d.run()
        end = time.monotonic() + 10
        while not (self.root / "child.pid").exists() or "Animation" not in self.d.activity.text():
            self.assertLess(time.monotonic(), end)
            pump(0.05)
        child = int((self.root / "child.pid").read_text())
        self.assertTrue(alive(child))
        self.assertEqual(self.d.bar.maximum(), 1)  # "rendering 1 scenes": a real count
        self.assertTrue(self.w.render_btn.text().startswith("Rendering"))
        self.assertTrue(self.d.stop_btn.isVisible())
        self.assertFalse(self.d.run_btn.isEnabled())
        self.d.stop()
        end = time.monotonic() + 10
        while self.d.running() or self.d.ticker.isActive():
            self.assertLess(time.monotonic(), end, "Stop didn't end render.py")
            pump(0.05)
        pump(0.3)
        self.assertEqual(self.d.state.text(), "Stopped")
        self.assertEqual(self.w.render_btn.text(), "Render…")
        end = time.monotonic() + 5
        while alive(child) and time.monotonic() < end:
            time.sleep(0.05)
        self.assertFalse(alive(child), "the child process outlived Stop")
        self.assertTrue(self.d.run_btn.isEnabled())

    def test_single_scene_counts_from_last_time(self):
        self.lecture("solo")
        self.run_and_wait()
        self.assertTrue(self.d.state.text().startswith("Rendered and packaged"))
        (self.root / "slow").write_text("")
        self.d.run()
        end = time.monotonic() + 10
        while "of about 7" not in self.d.state.text():
            self.assertLess(time.monotonic(), end, self.d.state.text())
            pump(0.05)
        self.assertEqual(self.d.bar.maximum(), 7)
        self.assertNotIn("█", self.d.activity.text())
        self.d.stop()

    def test_closing_the_window_keeps_it_running_and_quitting_asks(self):
        (self.root / "slow").write_text("")
        self.lecture("demo")
        self.d.run()
        pump(0.5)
        self.d.close()
        pump(0.2)
        self.assertTrue(self.d.running())
        self.answers.queue.append(QMessageBox.StandardButton.Cancel)
        self.assertFalse(self.w.close())
        self.assertTrue(self.d.running())
        self.assertIn("still running", self.answers.asked[-1])
        self.assertTrue(self.w.close())  # Yes: stops it, then quits
        self.assertFalse(self.d.running())

    def test_present_live(self):
        self.lecture("demo")
        self.task("live")
        self.assertTrue(self.d.live_start.isVisible())  # two scenes: where to start
        self.d.live_detail.setCurrentIndex(self.d.live_detail.findData("720"))
        self.d.live_full.setChecked(False)
        self.d.live_start.setCurrentIndex(1)
        self.assertEqual(self.d.run_btn.text(), "Present live")
        self.run_and_wait()
        got = json.loads((self.root / "live_args.json").read_text())
        self.assertEqual(got, ["demo", "--height", "720", "--screen", "0", "--windowed", "--start-scene", "1"])
        self.assertTrue(self.d.state.text().startswith("Live presentation ended"))
        self.lecture("solo")
        self.assertFalse(self.d.live_start.isVisible())  # one scene: nothing to choose

    def test_check(self):
        self.lecture("demo")
        self.task("check")
        self.assertEqual(self.d.command.text(), "python tools/smoke.py demo")
        self.run_and_wait()
        self.assertEqual(self.d.state.text(), "Only 1 of 2 scenes build: the log says which and why")
        self.assertIn("NameError", self.d.log.toPlainText())

    def test_delete_render_then_lecture(self):
        self.lecture("demo")
        self.run_and_wait()  # render it first
        self.assertTrue((self.root / "rendered" / "demo").is_dir())
        self.task("delete")
        self.assertEqual(self.d.run_btn.text(), "Delete…")
        self.assertEqual(self.d.run_btn.objectName(), "danger")
        asked = []

        def answer(reply):
            def fake(box):
                asked.append(box.informativeText())
                return reply
            return fake
        with mock.patch.object(render_dialog.QMessageBox, "exec", answer(QMessageBox.StandardButton.Cancel)):
            self.d.run()
        self.assertIn("rendered/demo", asked[-1])
        self.assertFalse(self.d.running())
        self.assertTrue((self.root / "rendered" / "demo").is_dir(), "Cancel deletes nothing")
        with mock.patch.object(render_dialog.QMessageBox, "exec", answer(QMessageBox.StandardButton.Yes)):
            self.run_and_wait()
        self.assertFalse((self.root / "rendered" / "demo").exists())
        self.assertTrue((self.root / "lectures" / "demo").is_dir(), "the source stays")
        self.assertTrue(self.d.state.text().startswith("Deleted"))
        self.assertIn("not rendered yet", self.d.lecture_note.text())
        self.d.run()  # nothing left to delete
        self.assertIn("nothing rendered", self.d.error.text())
        self.d.del_lecture.setChecked(True)
        with mock.patch.object(render_dialog.QMessageBox, "exec", answer(QMessageBox.StandardButton.Yes)):
            self.run_and_wait()
        self.assertIn("lectures/demo", asked[-1])
        self.assertFalse((self.root / "lectures" / "demo").exists())
        self.assertEqual(self.d.lecture.findData("demo"), -1)

    def test_delete_warns_about_lessons_items(self):
        self.lecture("demo")
        self.run_and_wait()
        self.dialogs.queue.append(lambda dlg: None)
        self.d._add_to_lessons()
        self.task("delete")
        asked = []

        def fake(box):
            asked.append(box.informativeText())
            return QMessageBox.StandardButton.Cancel
        with mock.patch.object(render_dialog.QMessageBox, "exec", fake):
            self.d.run()
        self.assertIn("“Demo lecture” will stop playing", asked[-1])

    def test_lecture_details(self):
        (self.root / "lectures" / "demo" / "meta.json").write_text(json.dumps(
            {"title": "Demo lecture", "scenes": ["One", "Two"], "author": "Ada", "description": "About demos."}))
        self.d.reload_lectures("demo")
        self.assertEqual(self.d.lecture_about.text(), "By Ada. About demos.")
        self.run_and_wait()
        self.assertIn("Rendered: 2 slides", self.d.lecture_about.text())
        self.assertIn("in 480p", self.d.lecture_about.text())
        opened = []
        with mock.patch.object(render_dialog.QDesktopServices, "openUrl", lambda u: opened.append(u.toLocalFile())):
            self.d.open_lecture_btn.click()
        self.assertEqual(opened, [str(self.root / "lectures" / "demo")])

    def test_missing_folder_or_venv(self):
        self.d.set_folder(str(self.root / "lectures"))
        self.assertIn("no render.py", self.d.folder_note.text())
        self.assertFalse(self.d.run_btn.isEnabled())
        shutil.rmtree(self.root / ".venv")
        self.d.set_folder(str(self.root))
        self.assertIn("no .venv", self.d.folder_note.text())
        self.assertFalse(self.d.run_btn.isEnabled())


if __name__ == "__main__":
    unittest.main()
