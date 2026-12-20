"""Shared setup for the tests: offscreen Qt, a throwaway data folder, and dialog stand-ins.

Run every test with:   .venv/bin/python -m unittest discover tests
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

# No windows on screen. The offscreen screen is only 800x800 by default, which is smaller than
# the app's minimum size, so give it a 1920x1200 screen instead.
if os.environ.get("QT_QPA_PLATFORM", "offscreen") == "offscreen":
    os.environ["QT_QPA_PLATFORM"] = f"offscreen:configfile={Path(__file__).resolve().parent / 'offscreen_screen.json'}"
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from prep.main import _unhide_qt_plugins  # noqa: E402

_unhide_qt_plugins()

from PySide6.QtCore import QSettings, QStandardPaths  # noqa: E402
from PySide6.QtWidgets import QApplication, QMessageBox  # noqa: E402

# Test mode points the data folder at ~/.qttest/…, and the separate app name keeps QSettings
# apart from the real app's, so tests never touch a real workspace.
QStandardPaths.setTestModeEnabled(True)

ROOT = Path(__file__).resolve().parent.parent
LECTURE = ROOT / "manim" / "linear_regression"


def app() -> QApplication:
    a = QApplication.instance()
    if a is None:
        a = QApplication([sys.argv[0]])
        a.setOrganizationName("USAAIO Prep Test")
        a.setApplicationName("USAAIO Prep Test")
        from prep.style import apply
        apply(a)
    return a


def fresh() -> None:
    """Empty data folder and settings."""
    import shutil

    from prep import store
    app()
    shutil.rmtree(store.data_dir(), ignore_errors=True)
    QSettings().clear()


def pump(seconds: float = 0.15) -> None:
    a = app()
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        a.processEvents()
        time.sleep(0.005)


class DialogDriver:
    """Stands in for Sheet.exec: each queued function fills in the dialog and returns
    None (press Save), "delete" or "cancel"."""

    def __init__(self):
        self.queue = []
        self.seen = []

    def __call__(self, dialog):
        self.seen.append(type(dialog).__name__)
        action = self.queue.pop(0)(dialog) if self.queue else "cancel"
        if action == "delete":
            dialog._delete()
        elif action == "cancel":
            dialog.reject()
        else:
            dialog._save()
        return dialog.result()


class Answers:
    """Stands in for QMessageBox.question; answers Yes unless told otherwise."""

    def __init__(self):
        self.queue = []
        self.asked = []

    def __call__(self, parent, title, text, *rest, **kw):
        self.asked.append(text)
        return self.queue.pop(0) if self.queue else QMessageBox.StandardButton.Yes


class StrayWindows:
    """Records every top-level widget that gets shown. A widget made visible before it has a
    parent opens as a window of its own and steals focus from the main window."""

    def __init__(self):
        from PySide6.QtCore import QEvent, QObject

        outer = self

        class Filter(QObject):
            def eventFilter(self, obj, event):
                if event.type() == QEvent.Type.Show and obj.isWidgetType() and obj.isWindow():
                    outer.shown.append(type(obj).__name__)
                return False

        self.shown: list[str] = []
        self.filter = Filter()

    def __enter__(self):
        app().installEventFilter(self.filter)
        return self

    def __exit__(self, *exc):
        app().removeEventFilter(self.filter)
