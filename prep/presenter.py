"""Presenter view: a second window for the speaker, like Manim Teaching's.

The main window is what the audience sees (full screen on the audience screen). This window shows
what is on that screen now, what comes next (the end state of the next Manim slide, or the next
item), the section, the item's notes, the talk time and the time of day, with the same keys as
the main window.
"""

from __future__ import annotations

import time

from PySide6.QtCore import Qt, QTimer
from PySide6.QtGui import QGuiApplication, QImage
from PySide6.QtWidgets import (QComboBox, QFrame, QHBoxLayout, QLabel, QPushButton, QSizePolicy, QTextBrowser,
                               QVBoxLayout, QWidget)

from . import store
from .media import Message, ProgressBar, Screen, SlideView, Stage


def clock_text(seconds: float) -> str:
    s = max(0, int(seconds))
    return f"{s // 3600}:{s // 60 % 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def screen_label(scr, i: int) -> str:
    g = scr.geometry()
    main = "  (main)" if scr == QGuiApplication.primaryScreen() else ""
    return f"Screen {i + 1}: {scr.name() or 'display'}, {g.width()}×{g.height()}{main}"


def _small(text: str, obj: str = "presLabel") -> QLabel:
    lab = QLabel(text)
    lab.setObjectName(obj)
    return lab


class PresenterView(QWidget):
    def __init__(self, win):
        super().__init__(None, Qt.WindowType.Window)
        self.win = win
        self.setObjectName("presenter")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.setWindowTitle("Presenter view")
        self.player = None
        self.next_slide = -1  # the Manim slide whose end state the Next box waits for

        root = QVBoxLayout(self)
        root.setContentsMargins(24, 18, 24, 18)
        root.setSpacing(12)

        top = QHBoxLayout()
        head = QLabel("Presenter view")
        head.setObjectName("sheetTitle")
        top.addWidget(head)
        top.addStretch(1)
        top.addWidget(_small("Audience sees the main window on", "muted"))
        self.screens = QComboBox()
        self.screens.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.screens.setToolTip("Full screen (F) puts the main window on this screen")
        self.screens.activated.connect(lambda i: win.set_audience_screen(self.screens.itemData(i)))
        top.addWidget(self.screens)
        root.addLayout(top)

        body = QHBoxLayout()
        body.setSpacing(24)
        root.addLayout(body, 1)

        left = QVBoxLayout()
        left.setSpacing(8)
        left.addWidget(_small("NOW"))
        self.now_box = QVBoxLayout()
        self.now_box.setContentsMargins(0, 0, 0, 0)
        left.addLayout(self.now_box, 1)
        self.progress = ProgressBar()
        self.progress.seek.connect(lambda f: self.player.progress.seek.emit(f) if self.player is not None else None)
        left.addWidget(self.progress)
        self.section = QLabel()
        self.section.setObjectName("presSection")
        self.section.setWordWrap(True)
        left.addWidget(self.section)
        self.status = QLabel()
        self.status.setObjectName("muted")
        left.addWidget(self.status)
        body.addLayout(left, 3)

        right = QVBoxLayout()
        right.setSpacing(8)
        right.addWidget(_small("NEXT"))
        self.next_box = QVBoxLayout()
        self.next_box.setContentsMargins(0, 0, 0, 0)
        holder = QWidget()
        holder.setLayout(self.next_box)
        holder.setMinimumHeight(170)
        holder.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
        right.addWidget(holder, 2)
        self.next_caption = QLabel()
        self.next_caption.setObjectName("muted")
        self.next_caption.setWordWrap(True)
        right.addWidget(self.next_caption)
        right.addSpacing(8)
        right.addWidget(_small("NOTES"))
        self.notes = QTextBrowser()
        self.notes.setObjectName("presNotes")
        self.notes.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.notes.setOpenExternalLinks(True)
        right.addWidget(self.notes, 2)
        right.addSpacing(8)
        clocks = QHBoxLayout()
        talk = QVBoxLayout()
        talk.setSpacing(0)
        talk.addWidget(_small("TALK TIME"))
        self.talk = QLabel("0:00")
        self.talk.setObjectName("presClock")
        self.talk.ensurePolished()
        self.talk.setMinimumWidth(self.talk.fontMetrics().horizontalAdvance("0:00:00") + 8)  # room for long talks
        talk.addWidget(self.talk)
        clocks.addLayout(talk)
        clocks.addStretch(1)
        wall = QVBoxLayout()
        wall.setSpacing(0)
        wall.addWidget(_small("TIME"), 0, Qt.AlignmentFlag.AlignRight)
        self.wall = QLabel()
        self.wall.setObjectName("presWall")
        self.wall.ensurePolished()
        self.wall.setMinimumWidth(self.wall.fontMetrics().horizontalAdvance("00:00") + 6)
        self.wall.setAlignment(Qt.AlignmentFlag.AlignRight)
        wall.addWidget(self.wall, 0, Qt.AlignmentFlag.AlignRight)
        talk.addStretch(1)
        wall.addStretch(1)  # both headings on one line
        clocks.addLayout(wall)
        right.addLayout(clocks)
        body.addLayout(right, 2)

        line = QFrame()
        line.setObjectName("navLine")
        root.addWidget(line)
        buttons = QHBoxLayout()
        buttons.setSpacing(4)
        self.pause_btn = None
        for text, fn, tip, name in (("← Previous", lambda: win._arrow(-1), "←", ""),
                                    ("Next →", lambda: win._arrow(1), "→ or Space", ""),
                                    ("Pause", win.toggle_pause, "P", "pause"),
                                    ("Black", win.toggle_black, "B", "black"),
                                    ("Sections…", lambda: win.beat_menu(), "G, or type a number", "sections"),
                                    ("Reset clock", win.reset_clock, "R", ""),
                                    ("Full screen", win.toggle_present, "F", "full")):
            b = QPushButton(text)
            b.setObjectName("quiet")
            b.setToolTip(tip)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.clicked.connect(lambda _=False, f=fn: f())
            buttons.addWidget(b)
            if name:
                setattr(self, f"{name}_btn", b)
        buttons.addStretch(1)
        close = QPushButton("Close")
        close.setObjectName("quiet")
        close.setToolTip("V")
        close.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        close.clicked.connect(self.close)
        buttons.addWidget(close)
        root.addLayout(buttons)

        win.install_shortcuts(self)
        self.ticker = QTimer(self, interval=500, timeout=self.tick)
        self.ticker.start()
        self.fill_screens()
        self.resize(1180, 760)

    # ------------------------------------------------------------ content
    @staticmethod
    def _clear(box):
        while box.count():
            w = box.takeAt(0).widget()
            if w is not None:
                w.hide()
                w.deleteLater()

    def fill_screens(self):
        self.screens.clear()
        current = self.win.audience_screen()
        for i, scr in enumerate(QGuiApplication.screens()):
            self.screens.addItem(screen_label(scr, i), scr.name())
        self.screens.setCurrentIndex(max(0, self.screens.findData(current.name() if current else "")))
        self.screens.setEnabled(self.screens.count() > 1)

    def item_changed(self):
        """The main window shows a different item (or rebuilt it): rebuild Now and Next."""
        if self.player is not None:
            for sig, slot in ((self.player.shown, self._mirror), (self.player.changed, self.refresh),
                              (self.player.preview_ready, self._preview)):
                try:
                    sig.disconnect(slot)
                except (RuntimeError, TypeError):
                    pass
        self.player = self.win.player
        self._clear(self.now_box)
        self.now_screen = None
        found = self.win.find_item(self.win.selected)
        item = found[2] if found else None
        if self.player is not None:
            self.now_screen = Screen(self.player.bg)
            self.now_screen.set_image(self.player.screen.image)
            self.now_screen.clicked.connect(lambda: self.win._arrow(1))
            self.now_box.addWidget(Stage(self.now_screen), 1)
            self.player.shown.connect(self._mirror)
            self.player.changed.connect(self.refresh)
            self.player.preview_ready.connect(self._preview)
            self.progress.ticks = list(self.player.progress.ticks)
        elif item is not None and item["type"] == "slide":
            self.now_box.addWidget(Stage(SlideView(item)), 1)
        elif item is not None:
            self.now_box.addWidget(Stage(Message(item["title"], store.TYPES[item["type"]] + ": opens outside the app")), 1)
        else:
            self.now_box.addWidget(Stage(Message("Nothing selected")), 1)
        self.progress.setVisible(self.player is not None)
        notes = (item or {}).get("notes", "")
        self.notes.setPlainText(notes)
        self.notes.setPlaceholderText("No notes for this item. Add them with Edit in Developer mode.")
        self.next_slide = -2  # rebuild the Next box
        self.refresh()

    def _mirror(self, img: QImage):
        if self.now_screen is not None:
            self.now_screen.set_image(img)

    def _preview(self, slide: int, img: QImage):
        if slide == self.next_slide and isinstance(getattr(self, "next_widget", None), Screen):
            self.next_widget.set_image(img)

    def _set_next(self, widget: QWidget, caption: str):
        self._clear(self.next_box)
        self.next_widget = widget
        self.next_box.addWidget(Stage(widget) if not isinstance(widget, Stage) else widget, 1)
        self.next_caption.setText(caption)

    def refresh(self):
        w, p = self.win, self.player
        e = w.entries()
        idx = next((i for i, (it, _) in enumerate(e) if it["id"] == w.selected), -1)
        item = e[idx][0] if idx >= 0 else None
        folder = e[idx][1] if idx >= 0 else None
        black = "  ·  screen is black" if w.black else ""
        if p is not None:
            bi = p.current_beat()
            b = p.beat_list[bi] if bi >= 0 else None
            self.section.setText(f"{b.get('index', bi)}. {b.get('title') or 'Section'}" if b else item["title"])
            shown = p.current_slide() + 1 if p.playing else max(p.pos, 1)
            self.status.setText(f"{item['title']}  ·  slide {shown} of {p.n}  ·  {p.state_text()}{black}")
            self.progress.set_fraction(p.progress.fraction)
            self.pause_btn.setText("Play" if p.paused else "Pause")
        elif item is not None:
            self.section.setText(item["title"])
            self.status.setText(f"{folder['name']}  ·  item {idx + 1} of {len(e)}{black}")
        else:
            self.section.setText("")
            self.status.setText("")
        self.pause_btn.setEnabled(p is not None and p.playing)
        self.sections_btn.setEnabled(p is not None and bool(p.beat_list))
        self.black_btn.setText("Show screen" if w.black else "Black")
        self.full_btn.setText("Exit full screen" if w.presenting else "Full screen")

        # what comes next: the next slide of this lecture, else the next item
        if p is not None and p.pos < p.n:
            want = p.k + 1 if p.playing and p.dir > 0 else p.pos
            if want < p.n:
                if want != self.next_slide:
                    self.next_slide = want
                    scr = Screen(p.bg)
                    scr.setCursor(Qt.CursorShape.ArrowCursor)
                    self._set_next(scr, f"Slide {want + 1} of {p.n}, where it ends")
                    p.request_preview(want)
                return
        nxt = e[idx + 1][0] if 0 <= idx < len(e) - 1 else None
        key = -3 if nxt is None else ("item", nxt["id"])
        if key == self.next_slide:
            return
        self.next_slide = key
        if nxt is None:
            self._set_next(Message("The end"), "Nothing after this item.")
        elif nxt["type"] == "slide":
            self._set_next(SlideView(nxt), f"Next item: {nxt['title']}")
        else:
            self._set_next(Message(nxt["title"], store.TYPES[nxt["type"]]), f"Next item: {nxt['title']}")

    def tick(self):
        self.talk.setText(clock_text(self.win.talk_seconds()))
        self.wall.setText(time.strftime("%H:%M"))

    def closeEvent(self, e):
        self.ticker.stop()
        self.win.presenter_closed()
        super().closeEvent(e)
