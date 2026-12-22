"""The Render window (Developer mode): every render.py option, its output and its progress.

It stays open on its own and can be closed while a render runs; the render carries on and the
"Render…" button in the developer bar shows how far it has got.
"""

from __future__ import annotations

import html
import os
import re
import subprocess
from datetime import datetime
from pathlib import Path

from PySide6.QtCore import QElapsedTimer, QSettings, Qt, QTimer, QUrl, Signal
from PySide6.QtGui import QDesktopServices, QFontDatabase, QGuiApplication
from PySide6.QtWidgets import (QButtonGroup, QCheckBox, QComboBox, QDialog, QFileDialog, QFrame, QHBoxLayout,
                               QLabel, QLineEdit, QMessageBox, QPlainTextEdit, QProgressBar, QPushButton,
                               QRadioButton, QScrollArea, QVBoxLayout, QWidget)

from . import render as R
from . import store

TASKS = (("render", "Render"), ("package", "Package again"), ("live", "Present live"), ("check", "Check"),
         ("new", "New lecture"), ("import", "Import"), ("export", "Export"), ("index", "Rebuild index"),
         ("delete", "Delete"))
NEEDS_LECTURE = {"render", "package", "export", "live", "check", "delete"}
RUN_TEXT = {"render": "Render", "package": "Package", "live": "Present live", "check": "Check", "new": "Create",
            "import": "Import", "export": "Export", "index": "Rebuild", "delete": "Delete…"}
LIVE_DETAIL = (("auto", "Auto: the sharpest that stays smooth"), ("1080", "1080p"), ("720", "720p"),
               ("540", "540p, for slow computers"))


def _label(text: str, obj: str = "fieldLabel") -> QLabel:
    lab = QLabel(text)
    lab.setObjectName(obj)
    lab.setWordWrap(True)
    return lab


def _btn(text: str, obj: str, slot) -> QPushButton:
    b = QPushButton(text)
    b.setObjectName(obj)
    b.setCursor(Qt.CursorShape.PointingHandCursor)
    b.clicked.connect(slot)
    return b


def _short(p: Path) -> str:
    """A path with the home folder written as ~ (the field reads ~ back)."""
    try:
        return "~/" + p.relative_to(Path.home()).as_posix()
    except ValueError:
        return str(p)


def _failure(errors: list[str], rc: int, last_line: str = "") -> str:
    """One line for the state label from render.py's error lines."""
    for e in errors:
        m = re.search(r"FAILED (\S+)\s+\((.+)\)", e)
        if m:
            return f"Failed in {m.group(1)} ({m.group(2)})"
    for e in errors:
        m = re.search(r"error: (.+)", e)
        if m and len(m.group(1)) < 120:
            return f"Failed: {m.group(1)}"
    if last_line and len(last_line) < 120 and not last_line.startswith(("Traceback", "$ ")):
        return f"Failed: {last_line}"
    return f"Failed (exit code {rc})"


def _clock(ms: int) -> str:
    s = ms // 1000
    return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


class RenderDialog(QDialog):
    busy_text = Signal(str)  # for the developer bar button: "" when nothing is running

    def __init__(self, win):
        super().__init__(win)
        self.win = win
        self.settings = QSettings()
        self.setWindowTitle("Render")
        self.setModal(False)
        self.folder: Path | None = None
        self.python: Path | None = None
        self.lectures: list[R.Lecture] = []
        self.progress = R.Progress()
        self.task_run = ""          # the task of the current or last run
        self.run_slug = ""
        self.run_partial = False
        self.run_no_package = False
        self.expected = 0           # animations the last full render of a single-scene lecture played
        self.export_file = ""
        self.proc = R.RenderProcess(self)
        self.proc.line.connect(self._on_line)
        self.proc.status.connect(self._on_status)
        self.proc.finished.connect(self._on_finished)
        self.clock = QElapsedTimer()
        self.ticker = QTimer(self, interval=1000, timeout=self._show_progress)

        outer = QVBoxLayout(self)
        outer.setContentsMargins(24, 20, 24, 18)
        outer.setSpacing(14)
        outer.addWidget(_label("Render a lecture", "sheetTitle"))
        cols = QHBoxLayout()
        cols.setSpacing(24)
        outer.addLayout(cols, 1)

        # ---- left: what to run
        left = QWidget()
        form = QVBoxLayout(left)
        form.setContentsMargins(0, 0, 12, 0)
        form.setSpacing(6)
        scroll = QScrollArea()  # the longest tasks need more room than a small screen has
        scroll.setWidget(left)
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        scroll.setFixedWidth(396)
        cols.addWidget(scroll)

        form.addWidget(_label("Manim Teaching folder"))
        self.folder_edit = QLineEdit()
        self.folder_edit.setPlaceholderText("The folder with render.py")
        self.folder_edit.editingFinished.connect(lambda: self.set_folder(self.folder_edit.text().strip()))
        row = QHBoxLayout()
        row.addWidget(self.folder_edit, 1)
        row.addWidget(_btn("Choose…", "bordered", self._choose_folder))
        form.addLayout(row)
        self.folder_note = _label("", "hint")
        form.addWidget(self.folder_note)

        form.addSpacing(8)
        form.addWidget(_label("Task"))
        self.tasks = QButtonGroup(self)
        pills = QVBoxLayout()
        pills.setSpacing(6)
        for i in range(0, len(TASKS), 3):
            line = QHBoxLayout()
            line.setSpacing(6)
            for key, text in TASKS[i:i + 3]:
                b = QRadioButton(text)
                b.setObjectName("typePill")
                b.setCursor(Qt.CursorShape.PointingHandCursor)
                b.setProperty("key", key)
                self.tasks.addButton(b)
                line.addWidget(b)
            line.addStretch(1)
            pills.addLayout(line)
        form.addLayout(pills)

        # the lecture (render, package again, export)
        self.lecture_box = QWidget()
        lv = QVBoxLayout(self.lecture_box)
        lv.setContentsMargins(0, 8, 0, 0)
        lv.setSpacing(6)
        head = QHBoxLayout()
        head.addWidget(_label("Lecture"))
        head.addStretch(1)
        self.open_lecture_btn = _btn("Open folder", "link", self._open_lecture_folder)
        self.open_lecture_btn.setToolTip("Its folder in lectures/, with lecture.py")
        head.addWidget(self.open_lecture_btn)
        lv.addLayout(head)
        self.lecture = QComboBox()
        self.lecture.setMaxVisibleItems(16)
        self.lecture.currentIndexChanged.connect(self._lecture_changed)
        lv.addWidget(self.lecture)
        self.lecture_note = _label("", "hint")
        lv.addWidget(self.lecture_note)
        self.lecture_about = _label("", "hint")
        lv.addWidget(self.lecture_about)
        form.addWidget(self.lecture_box)

        self.panes: dict[str, QWidget] = {}

        def pane(key):
            w = QWidget()
            v = QVBoxLayout(w)
            v.setContentsMargins(0, 8, 0, 0)
            v.setSpacing(6)
            self.panes[key] = w
            form.addWidget(w)
            return v

        # render
        v = pane("render")
        v.addWidget(_label("Quality"))
        self.quality = QButtonGroup(self)
        qrow = QHBoxLayout()
        qrow.setSpacing(6)
        for key, (name, _detail) in R.QUALITIES.items():
            b = QRadioButton(name)
            b.setObjectName("typePill")
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.setProperty("key", key)
            self.quality.addButton(b)
            qrow.addWidget(b)
        qrow.addStretch(1)
        v.addLayout(qrow)
        self.quality_note = _label("", "hint")
        v.addWidget(self.quality_note)
        v.addSpacing(4)
        v.addWidget(_label("Only these beats (optional)"))
        self.beats = QLineEdit()
        self.beats.setPlaceholderText("e.g. 3,4")
        v.addWidget(self.beats)
        v.addSpacing(4)
        v.addWidget(_label("Only these scenes (optional)"))
        self.scenes = QLineEdit()
        v.addWidget(self.scenes)
        self.scenes_note = _label("", "hint")
        v.addWidget(self.scenes_note)
        self.partial_note = _label("With beats or scenes it's a quick partial render: the clips stay in build/ and "
                                   "aren't packaged.", "hint")
        v.addWidget(self.partial_note)
        v.addSpacing(4)
        self.no_package = QCheckBox("Don't package (leave the clips in build/)")
        v.addWidget(self.no_package)

        # package again
        v = pane("package")
        v.addWidget(_label("Packages the last render's clips into rendered/ again, without rendering anything: "
                           "use it after packaging failed, or to rebuild the thumbnails.", "hint"))

        # workers (render and package again)
        self.workers_box = QWidget()
        wv = QHBoxLayout(self.workers_box)
        wv.setContentsMargins(0, 8, 0, 0)
        wv.setSpacing(8)
        wv.addWidget(_label("At once"))
        self.workers = QComboBox()
        self.workers.setToolTip("How many scenes render, and how many clips are packaged, at the same time")
        self.workers.addItem("Auto", 0)
        for n in range(1, max(2, os.cpu_count() or 2) + 1):
            self.workers.addItem(str(n), n)
        wv.addWidget(self.workers)
        wv.addWidget(_label("Auto: up to 3 scenes at a time.", "hint"), 1)
        form.addWidget(self.workers_box)

        # new lecture
        v = pane("new")
        v.addWidget(_label("Folder name"))
        self.new_slug = QLineEdit()
        self.new_slug.setPlaceholderText("my_talk")
        v.addWidget(self.new_slug)
        v.addWidget(_label("Lower-case letters, digits and _, starting with a letter.", "hint"))
        v.addSpacing(4)
        v.addWidget(_label("Title"))
        self.new_title = QLineEdit()
        v.addWidget(self.new_title)
        v.addSpacing(4)
        v.addWidget(_label("Author (optional)"))
        self.new_author = QLineEdit()
        v.addWidget(self.new_author)
        v.addWidget(_label("Starts a lecture from Manim Teaching's template, in lectures/<folder name>.", "hint"))

        # import
        v = pane("import")
        v.addWidget(_label("Lecture file (.py)"))
        self.import_file = QLineEdit()
        row = QHBoxLayout()
        row.addWidget(self.import_file, 1)
        row.addWidget(_btn("Choose…", "bordered", self._choose_import))
        v.addLayout(row)
        v.addSpacing(4)
        v.addWidget(_label("Install as (optional)"))
        self.import_name = QLineEdit()
        self.import_name.setPlaceholderText("the name in the file")
        v.addWidget(self.import_name)
        self.overwrite = QCheckBox("Replace a lecture with the same name")
        v.addWidget(self.overwrite)

        # export
        v = pane("export")
        v.addWidget(_label("Save as"))
        self.export_edit = QLineEdit()
        self.export_edit.textEdited.connect(lambda _t: self.export_edit.setProperty("auto", False))  # typed: keep it
        row = QHBoxLayout()
        row.addWidget(self.export_edit, 1)
        row.addWidget(_btn("Choose…", "bordered", self._choose_export))
        v.addLayout(row)
        v.addWidget(_label("One self-contained .py file that someone else can import.", "hint"))

        # index
        v = pane("index")
        v.addWidget(_label("Rewrites rendered/index.json, the list of rendered lectures that Manim Teaching's "
                           "website reads.", "hint"))

        # present live
        v = pane("live")
        v.addWidget(_label("Runs the lecture's Python and draws every frame while you present: nothing has to be "
                           "rendered first. In its window: → next, ← back, P pause, B black, F full screen, "
                           "Esc to end.", "hint"))
        v.addSpacing(4)
        v.addWidget(_label("Detail"))
        self.live_detail = QComboBox()
        for val, text in LIVE_DETAIL:
            self.live_detail.addItem(text, val)
        v.addWidget(self.live_detail)
        v.addSpacing(4)
        v.addWidget(_label("Screen"))
        self.live_screen = QComboBox()
        v.addWidget(self.live_screen)
        self.live_full = QCheckBox("Full screen")
        self.live_full.setChecked(True)
        v.addWidget(self.live_full)
        self.live_start_label = _label("Start at")
        v.addSpacing(4)
        v.addWidget(self.live_start_label)
        self.live_start = QComboBox()
        v.addWidget(self.live_start)

        # check
        v = pane("check")
        v.addWidget(_label("Builds every scene with the animations skipped (nothing is drawn or written) to find "
                           "the ones that would crash when rendered. Takes seconds, not minutes.", "hint"))

        # delete
        v = pane("delete")
        v.addWidget(_label("Delete"))
        self.delete_what = QButtonGroup(self)
        self.del_render = QRadioButton("The rendered video (rendered/)")
        self.del_build = QCheckBox("and Manim's raw output (build/)")
        self.del_lecture = QRadioButton("The whole lecture, its source too")
        self.del_render.setChecked(True)
        for b in (self.del_render, self.del_lecture):
            self.delete_what.addButton(b)
        v.addWidget(self.del_render)
        sub = QHBoxLayout()
        sub.setContentsMargins(24, 0, 0, 0)
        sub.addWidget(self.del_build)
        v.addLayout(sub)
        v.addWidget(self.del_lecture)
        v.addWidget(_label("You'll see exactly what goes, and its size, before anything is deleted. "
                           "Export the lecture first if you may want it back.", "hint"))

        form.addSpacing(10)
        self.command = QLabel()
        self.command.setObjectName("command")
        self.command.setWordWrap(True)
        self.command.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self.command.setToolTip("The same command, if you'd rather type it in Manim Teaching's folder")
        form.addWidget(self.command)
        self.error = _label("", "error")
        form.addWidget(self.error)
        form.addStretch(1)

        # ---- right: progress and output
        right = QVBoxLayout()
        right.setSpacing(8)
        cols.addLayout(right, 1)
        top = QHBoxLayout()
        self.state = QLabel("Not running")
        self.state.setObjectName("renderState")
        self.state.setWordWrap(True)
        self.elapsed = QLabel("")
        self.elapsed.setObjectName("muted")
        top.addWidget(self.state, 1)
        top.addWidget(self.elapsed)
        right.addLayout(top)
        self.bar = QProgressBar()
        self.bar.setObjectName("renderBar")
        self.bar.setTextVisible(False)
        self.bar.setRange(0, 1)
        self.bar.setValue(0)
        right.addWidget(self.bar)
        self.activity = QLabel("")
        self.activity.setObjectName("muted")
        self.activity.setMinimumWidth(1)  # long manim lines must not widen the window
        right.addWidget(self.activity)
        self.log = QPlainTextEdit()
        self.log.setObjectName("renderLog")
        self.log.setReadOnly(True)
        self.log.setLineWrapMode(QPlainTextEdit.LineWrapMode.WidgetWidth)
        self.log.setMaximumBlockCount(6000)
        mono = QFontDatabase.systemFont(QFontDatabase.SystemFont.FixedFont).family()
        self.log.setStyleSheet(f"font-family: '{mono}'; font-size: 12px;")
        self.command.setStyleSheet(f"font-family: '{mono}';")
        self.log.setPlaceholderText("render.py's output appears here.")
        right.addWidget(self.log, 1)
        after = QHBoxLayout()
        after.setSpacing(6)
        self.add_btn = _btn("Add to lessons…", "bordered", self._add_to_lessons)
        self.show_btn = _btn("Show folder", "bordered", self._show_result)
        after.addWidget(self.add_btn)
        after.addWidget(self.show_btn)
        after.addStretch(1)
        right.addLayout(after)

        line = QFrame()
        line.setObjectName("navLine")
        outer.addWidget(line)
        actions = QHBoxLayout()
        self.keep_note = QLabel("You can close this window: the render keeps going.")
        self.keep_note.setObjectName("hint")
        actions.addWidget(self.keep_note)
        actions.addStretch(1)
        actions.addWidget(_btn("Close", "quiet", self.close))
        self.stop_btn = _btn("Stop", "danger", self.stop)
        actions.addWidget(self.stop_btn)
        self.run_btn = _btn("Run", "", self.run)
        self.run_btn.setDefault(True)
        actions.addWidget(self.run_btn)
        outer.addLayout(actions)

        # every widget has its parent now, so hiding and showing them is safe
        for w in (self.add_btn, self.show_btn, self.stop_btn, self.keep_note, self.error):
            w.hide()
        task = self.settings.value("render/task", "render")
        q = self.settings.value("render/quality", "h")
        for b in self.tasks.buttons():
            b.setChecked(b.property("key") == task)
        if not self.tasks.checkedButton():
            self.tasks.buttons()[0].setChecked(True)
        for b in self.quality.buttons():
            b.setChecked(b.property("key") == q)
        if not self.quality.checkedButton():
            self.quality.buttons()[2].setChecked(True)
        w = self.settings.value("render/workers", 0)
        self.workers.setCurrentIndex(max(0, self.workers.findData(int(w) if str(w).isdigit() else 0)))
        self.tasks.buttonToggled.connect(lambda *_: self._sync())
        self.quality.buttonToggled.connect(lambda *_: self._sync())
        for edit in (self.beats, self.scenes, self.new_slug, self.new_title, self.import_file, self.import_name,
                     self.export_edit):
            edit.textChanged.connect(self._sync)
        for box in (self.no_package, self.overwrite, self.del_build, self.del_render, self.del_lecture):
            box.toggled.connect(self._sync)
        d = self.settings.value("render/live_detail", "auto")
        self.live_detail.setCurrentIndex(max(0, self.live_detail.findData(d)))
        self.fill_screens()
        for combo in (self.live_detail, self.live_screen, self.live_start):
            combo.currentIndexChanged.connect(self._sync)
        self.live_full.toggled.connect(self._sync)
        self.workers.currentIndexChanged.connect(self._sync)
        self.set_folder(str(R.guess_teaching(str(self.settings.value("render/folder", "") or "")) or ""))
        self.resize(1000, 780)
        self.run_btn.setFocus()

    # ------------------------------------------------------------ state
    def task(self) -> str:
        b = self.tasks.checkedButton()
        return b.property("key") if b else "render"

    def quality_key(self) -> str:
        b = self.quality.checkedButton()
        return b.property("key") if b else "h"

    def current_lecture(self) -> R.Lecture | None:
        i = self.lecture.currentIndex()
        return self.lectures[i] if 0 <= i < len(self.lectures) else None

    def running(self) -> bool:
        return self.proc.running()

    def set_folder(self, path: str):
        p = Path(path).expanduser() if path else None
        self.folder = p if R.is_teaching(p) else None
        self.python = R.teaching_python(p) if self.folder else None
        self.folder_edit.setText(_short(p) if p else "")
        self.folder_edit.setCursorPosition(0)
        if self.folder:
            self.settings.setValue("render/folder", str(self.folder))
        if not p:
            self.folder_note.setText("Choose your copy of Manim Teaching.")
        elif not self.folder:
            self.folder_note.setText("That folder has no render.py and lectures/ folder.")
        elif not self.python:
            self.folder_note.setText("It has no .venv yet. Set Manim Teaching up first (its README says how).")
        else:
            try:
                shown = "./" + self.python.relative_to(self.folder).as_posix()
            except ValueError:
                shown = str(self.python)
            self.folder_note.setText(f"Runs with {shown}.")
        self.reload_lectures()

    def reload_lectures(self, select: str = ""):
        keep = select or (self.current_lecture().slug if self.current_lecture() else
                          str(self.settings.value("render/lecture", "") or ""))
        self.lectures = R.read_lectures(self.folder) if self.folder else []
        self.lecture.blockSignals(True)
        self.lecture.clear()
        for lec in self.lectures:
            self.lecture.addItem(lec.title, lec.slug)
            self.lecture.setItemData(self.lecture.count() - 1, lec.slug, Qt.ItemDataRole.ToolTipRole)
        i = self.lecture.findData(keep)
        self.lecture.setCurrentIndex(i if i >= 0 else 0)
        self.lecture.blockSignals(False)
        self._lecture_changed()

    def _lecture_changed(self, *_):
        lec = self.current_lecture()
        if not lec:
            self.lecture_note.setText("No lectures found." if self.folder else "")
            self.scenes_note.setText("")
            self.scenes.setPlaceholderText("")
            self.lecture_about.setText("")
            self.live_start.clear()
        else:
            mf = R.rendered_folder(self.folder, lec.slug) / "manifest.json"
            try:
                dt = datetime.fromtimestamp(mf.stat().st_mtime)
                when = f"rendered {dt.day} {dt:%b %Y, %H:%M}"
            except OSError:
                when = "not rendered yet"
            self.lecture_note.setText(f"lectures/{lec.slug} · {when}")
            self.lecture_about.setText(self._about(lec))
            self.live_start.blockSignals(True)
            self.live_start.clear()
            self.live_start.addItem("The beginning", 0)
            for i, name in enumerate(lec.scenes[1:], 1):
                self.live_start.addItem(f"Scene {i + 1}: {name}", i)
            self.live_start.blockSignals(False)
            n = len(lec.scenes)
            names = ", ".join(lec.scenes[:3]) + (f" and {n - 3} more" if n > 3 else "")
            self.scenes_note.setText(f"Class names, comma separated. It has {n} scene{'' if n == 1 else 's'}: {names}."
                                     if n else "Class names, comma separated.")
            self.scenes.setToolTip("\n".join(lec.scenes))
            self.scenes.setPlaceholderText(lec.scenes[0] if lec.scenes else "")
            if self.export_edit.text().strip() == "" or self.export_edit.property("auto"):
                self.export_edit.setText(str(Path.home() / "Downloads" / f"{lec.slug}.py"))
                self.export_edit.setProperty("auto", True)
        self._sync()

    def _sync(self, *_):
        t = self.task()
        for key, w in self.panes.items():
            w.setVisible(key == t)
        self.lecture_box.setVisible(t in NEEDS_LECTURE)
        self.workers_box.setVisible(t in ("render", "package"))
        multi = self.live_start.count() > 1
        self.live_start.setVisible(multi)
        self.live_start_label.setVisible(multi)
        self.del_build.setEnabled(self.del_render.isChecked())
        self.open_lecture_btn.setEnabled(self.current_lecture() is not None)
        self.run_btn.setText(RUN_TEXT.get(t, "Run"))
        want = "danger" if t == "delete" else ""
        if self.run_btn.objectName() != want:
            self.run_btn.setObjectName(want)
            self.run_btn.style().unpolish(self.run_btn)
            self.run_btn.style().polish(self.run_btn)
        name, detail = R.QUALITIES[self.quality_key()]
        self.quality_note.setText(f"{name}, {detail}.")
        partial = bool(self.beats.text().strip() or self.scenes.text().strip())
        self.partial_note.setVisible(partial)
        self.no_package.setEnabled(not partial)
        args, problem, _ = self.build()
        self.command.setText(self._command_text(args) if args is not None else "")
        self.command.setVisible(args is not None)
        self.error.setText(problem or "")
        self.error.setVisible(bool(problem) and self.error.property("shown") is True)
        busy = self.running()
        self.run_btn.setEnabled(not busy and self.python is not None)
        self.stop_btn.setVisible(busy)
        self.keep_note.setVisible(busy)
        for b in self.tasks.buttons():
            b.setEnabled(not busy)

    def build(self) -> tuple[list[str] | None, str, QWidget | None]:
        """render.py's arguments for the form, or the reason they can't be built yet."""
        t = self.task()
        lec = self.current_lecture()
        if t in NEEDS_LECTURE and not lec:
            return None, "Choose a lecture.", self.lecture
        if t == "render":
            beats = re.sub(r"\s+", "", self.beats.text())
            scenes = re.sub(r"\s+", "", self.scenes.text())
            if beats and not re.fullmatch(r"\d+(,\d+)*", beats):
                return None, "Beats are numbers separated by commas, like 3,4.", self.beats
            if scenes and not re.fullmatch(r"[A-Za-z_]\w*(,[A-Za-z_]\w*)*", scenes):
                return None, "Scenes are class names separated by commas.", self.scenes
            return ["render.py", *R.render_args(lec.slug, self.quality_key(), beats, scenes,
                                                self.workers.currentData() or 0,
                                                self.no_package.isChecked() and not (beats or scenes))], "", None
        if t == "package":
            args = ["render.py", lec.slug, "--package-only"]
            if self.workers.currentData():
                args += ["--workers", str(self.workers.currentData())]
            if not lec.rendered and not (self.folder / "build" / lec.slug).is_dir():
                return args, "This lecture hasn't been rendered, so there's nothing to package.", None
            return args, "", None
        if t == "new":
            slug = self.new_slug.text().strip()
            if not R.SLUG.fullmatch(slug):
                return None, "Give the new lecture a folder name like my_talk.", self.new_slug
            if (self.folder / "lectures" / slug).exists():
                return None, f"lectures/{slug} already exists.", self.new_slug
            title = " ".join(self.new_title.text().split()).lstrip("-").strip()
            return ["render.py", "--new", slug, *([title] if title else [])], "", None
        if t == "import":
            f = os.path.expanduser(self.import_file.text().strip())
            if not f:
                return None, "Choose the lecture's .py file.", self.import_file
            args = ["render.py", "--import", f]
            if self.import_name.text().strip():
                args += ["--name", self.import_name.text().strip()]
            if self.overwrite.isChecked():
                args.append("--overwrite")
            if not Path(f).expanduser().is_file():
                return args, "That file doesn't exist.", self.import_file
            return args, "", None
        if t == "export":
            f = os.path.expanduser(self.export_edit.text().strip())
            if not f:
                return None, "Choose where to save the file.", self.export_edit
            return ["render.py", lec.slug, "--export", f], "", None
        if t == "live":
            argv = ["app/live.py", lec.slug, "--height", self.live_detail.currentData() or "auto"]
            if self.live_screen.currentData() is not None and self.live_screen.currentData() >= 0:
                argv += ["--screen", str(self.live_screen.currentData())]
            if not self.live_full.isChecked():
                argv.append("--windowed")
            if self.live_start.isVisible() and self.live_start.currentData():
                argv += ["--start-scene", str(self.live_start.currentData())]
            if not (self.folder / "app" / "live.py").is_file():
                return argv, "This copy of Manim Teaching has no live mode (app/live.py).", None
            return argv, "", None
        if t == "check":
            argv = ["tools/smoke.py", lec.slug]
            if not (self.folder / "tools" / "smoke.py").is_file():
                return argv, "This copy of Manim Teaching has no tools/smoke.py.", None
            return argv, "", None
        if t == "delete":
            what = "lecture" if self.del_lecture.isChecked() else ("render+build" if self.del_build.isChecked()
                                                                   else "render")
            argv = ["-c", R.DELETE_CODE, lec.slug, what]
            if not (self.folder / "app" / "library.py").is_file():
                return argv, "This copy of Manim Teaching has no app/library.py to delete with.", None
            dirs = ["rendered"] + (["build"] if what == "render+build" else [])
            if what != "lecture" and not any((self.folder / d / lec.slug).exists() for d in dirs):
                return argv, "There's nothing rendered to delete.", None
            return argv, "", None
        return ["render.py", "--index"], "", None

    def _command_text(self, argv: list[str]) -> str:
        if argv and argv[0] == "-c":
            what = {"lecture": "delete_lecture", "render": "delete_render"}.get(argv[3], "delete_render(raw=True)")
            return f"Deletes with Manim Teaching's own app/library.py: {what}(\"{argv[2]}\")"
        return R.shown_command(argv)

    def _about(self, lec: R.Lecture) -> str:
        """Who made it, what it is, and the render's slides, length and size."""
        meta = R.read_meta(self.folder, lec.slug)
        parts = []
        if meta.get("author"):
            parts.append(f"By {meta['author']}.")
        if meta.get("description"):
            parts.append(str(meta["description"]))
        if lec.rendered:
            try:
                from .media import lecture_facts
                m, _ = store.load_manifest(str(R.rendered_folder(self.folder, lec.slug)))
                q = ", ".join(sorted(m["variants"], key=lambda k: -(m["variants"][k].get("height") or 0)))
                parts.append(f"Rendered: {lecture_facts(m)}, in {q}.")
            except ValueError:
                pass
        return " ".join(parts)

    def fill_screens(self):
        keep = self.live_screen.currentData()
        self.live_screen.blockSignals(True)
        self.live_screen.clear()
        from .presenter import screen_label
        screens = QGuiApplication.screens()
        for i, scr in enumerate(screens):
            self.live_screen.addItem(screen_label(scr, i), i)
        aud = self.win.audience_screen() if hasattr(self.win, "audience_screen") else None
        want = keep if keep is not None else (screens.index(aud) if aud in screens else 0)
        self.live_screen.setCurrentIndex(max(0, self.live_screen.findData(want)))
        self.live_screen.blockSignals(False)

    def showEvent(self, e):
        self.fill_screens()  # a projector may have been plugged in since
        super().showEvent(e)

    def _open_lecture_folder(self):
        lec = self.current_lecture()
        if lec and self.folder:
            QDesktopServices.openUrl(QUrl.fromLocalFile(str(self.folder / "lectures" / lec.slug)))

    def _confirm_delete(self, argv: list[str]) -> bool:
        slug, what = argv[2], argv[3]
        try:
            items = R.footprint(self.python, self.folder, slug, what)
        except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as e:
            self.state.setText(f"Couldn't work out what to delete: {e}")
            return False
        if not items:
            self.state.setText("Nothing to delete.")
            return False
        lec = self.current_lecture()
        lines = "".join(f"<li><code>{html.escape(p)}</code>&nbsp;&nbsp;{R.human_size(n)}</li>" for p, n in items)
        total = R.human_size(sum(n for _p, n in items))
        uses = self._items_playing(slug)
        warn = (f"<p>The lessons item{'s' if len(uses) > 1 else ''} "
                + ", ".join(f"“{html.escape(t)}”" for t in uses) + " will stop playing.</p>") if uses else ""
        box = QMessageBox(self)
        box.setIcon(QMessageBox.Icon.Warning)
        box.setWindowTitle("Delete")
        box.setText(f"Delete {'the lecture' if what == 'lecture' else 'the render of'} “{html.escape(lec.title if lec else slug)}”?")
        box.setInformativeText(f"These are removed for good ({total}):<ul>{lines}</ul>{warn}This can't be undone.")
        box.setStandardButtons(QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel)
        box.button(QMessageBox.StandardButton.Yes).setText("Delete")
        box.setDefaultButton(QMessageBox.StandardButton.Cancel)
        return box.exec() == QMessageBox.StandardButton.Yes

    def _items_playing(self, slug: str) -> list[str]:
        target = R.rendered_folder(self.folder, slug).resolve()
        out = []
        for it, _f in self.win.entries():
            if it.get("type") == "manim":
                try:
                    if store.resolve_folder(it.get("url", "")).resolve() == target:
                        out.append(it["title"])
                except (OSError, ValueError):
                    pass
        return out

    # ------------------------------------------------------------ choosing files
    def _choose_folder(self):
        path = QFileDialog.getExistingDirectory(self, "Manim Teaching folder",
                                                str(self.folder or Path.home() / "Downloads"))
        if path:
            self.set_folder(path)

    def _choose_import(self):
        path, _ = QFileDialog.getOpenFileName(self, "Import a lecture", str(Path.home() / "Downloads"),
                                              "Lecture (*.py)")
        if path:
            self.import_file.setText(path)

    def _choose_export(self):
        path, _ = QFileDialog.getSaveFileName(self, "Export the lecture", self.export_edit.text(), "Lecture (*.py)")
        if path:
            self.export_edit.setProperty("auto", False)
            self.export_edit.setText(path if path.endswith(".py") else path + ".py")

    # ------------------------------------------------------------ running
    def run(self):
        if self.running() or not self.python:
            return
        args, problem, focus = self.build()
        if problem or args is None:
            self.error.setProperty("shown", True)
            self.error.setText(problem)
            self.error.show()
            if focus is not None:
                focus.setFocus()
            return
        self.error.setProperty("shown", False)
        self.error.hide()
        t = self.task()
        lec = self.current_lecture()
        self.settings.setValue("render/task", t)
        self.settings.setValue("render/quality", self.quality_key())
        self.settings.setValue("render/workers", self.workers.currentData() or 0)
        if lec:
            self.settings.setValue("render/lecture", lec.slug)
        self.task_run = t
        self.expected = 0
        if t == "render" and lec and len(lec.scenes) == 1 and not ("--beats" in args or "--scenes" in args):
            n = self.settings.value(f"render/animations/{lec.slug}", 0)
            self.expected = int(n) if str(n).isdigit() else 0
        if t == "delete" and not self._confirm_delete(args):
            return
        if t == "live":
            self.settings.setValue("render/live_detail", self.live_detail.currentData())
        self.run_slug = lec.slug if lec and t in NEEDS_LECTURE else (args[2] if t == "new" else "")
        self.run_partial = t == "render" and ("--beats" in args or "--scenes" in args)
        self.run_no_package = "--no-package" in args
        self.export_file = args[3] if t == "export" else ""
        env = {"LECTURE_AUTHOR": self.new_author.text().strip()} if t == "new" and self.new_author.text().strip() else {}
        if self.log.document().blockCount() > 1 or self.log.toPlainText():
            self.log.appendPlainText("")
        self.log.appendPlainText(f"$ {self._command_text(args)}")
        self.progress = R.Progress()
        self.state.setToolTip("")
        self.add_btn.hide()
        self.show_btn.hide()
        try:
            self.proc.start(self.python, self.folder, args, env)
        except OSError as e:
            self.state.setText("Couldn't start")
            self.log.appendPlainText(str(e))
            return
        self.log.setFocus()  # Run is about to be disabled; don't let focus fall onto the folder field
        self.clock.start()
        self.ticker.start()
        self._show_progress()
        self._sync()

    def stop(self):
        if self.running():
            self.state.setText("Stopping…")
            self.proc.stop()

    def stop_now(self):
        self.proc.stop_now()

    def _on_line(self, s: str):
        self.progress.feed(s)
        self.log.appendPlainText(s)  # follows the end unless you've scrolled up to read
        self._show_progress()

    def _on_status(self, s: str):
        self.progress.feed(s)
        if self.progress.phase != "package":
            self.activity.setText(self._elide(R.tidy_status(s)))
            self._show_bar()

    def _elide(self, s: str) -> str:
        return self.activity.fontMetrics().elidedText(s, Qt.TextElideMode.ElideRight, max(100, self.activity.width()))

    def _show_progress(self):
        if not self.running():
            return
        p = self.progress
        self.elapsed.setText(_clock(self.clock.elapsed()))
        if p.phase == "render" and p.total:
            text = f"Rendering scenes: {p.done} of {p.total} done"
        elif p.phase == "package" and p.total:
            text = f"Packaging clips: {p.done} of {p.total}"
        elif self.task_run == "render":
            text = "Rendering"
        else:
            text = {"live": "Presenting live. Press Esc in its window to end.", "check": "Checking the scenes…",
                    "delete": "Deleting…"}.get(self.task_run, "Working…")
        if self.state.text() != "Stopping…":
            self.state.setText(text)
        if not p.total and self.expected and p.animation:
            text = f"Rendering: animation {p.animation} of about {self.expected}"
            if self.state.text() != "Stopping…":
                self.state.setText(text)
        self._show_bar()
        if p.phase == "package":
            self.activity.setText("")
        elif p.activity:
            self.activity.setText(self._elide(p.activity))
        pct = f" {round(100 * p.done / p.total)}%" if p.total else "…"
        self.busy_text.emit(("Packaging" if p.phase == "package" else "Rendering") + pct
                            if self.task_run in ("render", "package") else
                            "Presenting live…" if self.task_run == "live" else "Working…")

    def _show_bar(self):
        p = self.progress
        if p.total:
            self.bar.setRange(0, p.total)
            self.bar.setValue(p.done)
        elif self.expected and p.animation:  # a single scene: as far as last time's count goes
            self.bar.setRange(0, self.expected)
            self.bar.setValue(min(p.animation, self.expected))
        else:
            self.bar.setRange(0, 0)  # a moving bar: nothing says how far it has got

    def _on_finished(self, rc: int):
        self.ticker.stop()
        took = _clock(self.clock.elapsed())
        self.bar.setRange(0, 1)
        self.bar.setValue(1 if rc == 0 else 0)
        self.activity.setText("")
        self.busy_text.emit("")
        t = self.task_run
        lec = next((x for x in self.lectures if x.slug == self.run_slug), None)
        if (rc == 0 and t == "render" and not self.run_partial and self.progress.played and lec
                and len(lec.scenes) == 1):  # single-scene lectures: remember how long the scene is
            self.settings.setValue(f"render/animations/{self.run_slug}", self.progress.played)
        if rc == -1:
            self.state.setText("Stopped")
            self.log.appendPlainText("(stopped)")
        elif rc != 0:
            lines = [ln for ln in self.log.toPlainText().splitlines() if ln.strip()]
            self.state.setText(_failure(self.progress.errors, rc, lines[-1].strip() if lines else ""))
            self.state.setToolTip("\n".join(self.progress.errors[:6]))
        elif t == "check":
            m = next((re.search(r": (\d+)/(\d+) scenes build", ln) for ln in self.log.toPlainText().splitlines()
                      if re.search(r": (\d+)/(\d+) scenes build", ln)), None)
            if m and m.group(1) != m.group(2):
                self.state.setText(f"Only {m.group(1)} of {m.group(2)} scenes build: the log says which and why")
            else:
                self.state.setText(f"All {m.group(2)} scenes build" if m else f"Checked in {took}")
        elif t == "delete":
            freed = re.findall(r"freed ([\d.]+ MB)", self.log.toPlainText())
            self.state.setText("Deleted" + (f", {freed[-1]} freed" if freed else ""))
            found = self.win.find_item(self.win.selected)
            if found and found[2].get("type") == "manim":
                self.win.render_viewer()  # it may have been playing what was just deleted
        else:
            done = {"render": "Partial render done" if self.run_partial else
                    ("Rendered, not packaged" if self.run_no_package else "Rendered and packaged"),
                    "package": "Packaged", "new": "Lecture created", "import": "Imported",
                    "export": "Exported", "index": "Index rebuilt", "live": "Live presentation ended"}.get(t, "Done")
            self.state.setText(f"{done} after {took}" if t == "live" else f"{done} in {took}")
        self.elapsed.setText(took)
        select = ""
        if rc == 0 and t == "import":
            m = next((re.match(r"imported lectures/(\S+)", ln) for ln in self.log.toPlainText().splitlines()[-6:]
                      if ln.startswith("imported lectures/")), None)
            select = m.group(1) if m else ""
            self.run_slug = select
        if rc == 0 and t == "new":
            select = self.run_slug
        self.reload_lectures(select)
        if rc == 0:
            self._offer_next()
            self._refresh_viewer()
        self._sync()
        if not self.isVisible():
            self.win.toast(self.state.text() + ".")

    # ------------------------------------------------------------ afterwards
    def _result_path(self) -> Path | None:
        if not self.folder:
            return None
        t = self.task_run
        if t == "export":
            return Path(self.export_file).expanduser()
        if t in ("new", "import") and self.run_slug:
            return self.folder / "lectures" / self.run_slug
        if t == "render" and (self.run_partial or self.run_no_package):
            return self.folder / "build" / self.run_slug
        if t in ("render", "package"):
            return R.rendered_folder(self.folder, self.run_slug)
        if t in ("live", "delete"):
            return None
        if t == "check":
            return self.folder / "lectures" / self.run_slug
        return self.folder / "rendered"

    def _packaged(self) -> bool:
        return (self.task_run in ("render", "package") and not self.run_partial and self.folder is not None
                and (R.rendered_folder(self.folder, self.run_slug) / "manifest.json").is_file())

    def _existing_item(self) -> str:
        """The id of a lessons item that already plays this lecture's rendered folder."""
        target = R.rendered_folder(self.folder, self.run_slug).resolve()
        for it, _f in self.win.entries():
            if it.get("type") == "manim":
                try:
                    if store.resolve_folder(it.get("url", "")).resolve() == target:
                        return it["id"]
                except (OSError, ValueError):
                    pass
        return ""

    def _offer_next(self):
        path = self._result_path()
        self.show_btn.setText("Show file" if self.task_run == "export" else "Show folder")
        self.show_btn.setVisible(path is not None and path.exists())
        if self._packaged():
            self.add_btn.setText("Show in lessons" if self._existing_item() else "Add to lessons…")
            self.add_btn.show()

    def _show_result(self):
        path = self._result_path()
        if path is None:
            return
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(path.parent if path.is_file() else path)))

    def _add_to_lessons(self):
        existing = self._existing_item()
        if existing:
            self.win.switch_tab(0)
            self.win.select(existing)
            self.win.raise_()
            self.win.activateWindow()
            return
        lec = next((x for x in self.lectures if x.slug == self.run_slug), None)
        added = self.win.edit_item(None, preset={"type": "manim", "title": lec.title if lec else self.run_slug,
                                                 "url": str(R.rendered_folder(self.folder, self.run_slug))})
        if added:
            self.add_btn.setText("Show in lessons")

    def _refresh_viewer(self):
        """If the lecture on screen is the one just packaged, load the new clips."""
        found = self.win.find_item(self.win.selected)
        if self.folder and found and found[2].get("type") == "manim" and self._packaged():
            try:
                same = (store.resolve_folder(found[2].get("url", "")).resolve()
                        == R.rendered_folder(self.folder, self.run_slug).resolve())
            except (OSError, ValueError):
                same = False
            if same:
                self.win.render_viewer()
