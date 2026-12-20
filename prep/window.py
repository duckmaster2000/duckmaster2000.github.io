"""Main window: Lessons and Study materials, in Presenter or Developer mode."""

from __future__ import annotations

import time
from datetime import date
from pathlib import Path

from PySide6.QtCore import QByteArray, QEvent, QSettings, Qt, QTimer, QUrl, Signal
from PySide6.QtGui import QDesktopServices, QFont, QGuiApplication, QKeySequence, QShortcut
from PySide6.QtWidgets import (QAbstractItemView, QApplication, QButtonGroup, QDialog, QFileDialog, QFrame,
                               QHBoxLayout, QLabel, QLineEdit, QPlainTextEdit,
                               QMainWindow, QMenu, QMessageBox, QPushButton, QScrollArea, QSizePolicy, QSplitter,
                               QStackedWidget, QToolButton, QTreeWidget, QTreeWidgetItem, QVBoxLayout, QWidget)

from . import store
from .dialogs import NEW_FOLDER, FolderDialog, ItemDialog, MaterialDialog
from .media import ManimPlayer, Message, PreviewCard, SlideView, Stage, lecture_facts
from .presenter import clock_text

ROLE = Qt.ItemDataRole.UserRole


def hline() -> QFrame:
    f = QFrame()
    f.setObjectName("navLine")
    return f


def button(text: str, obj: str = "", slot=None, tip: str = "") -> QPushButton:
    b = QPushButton(text)
    if obj:
        b.setObjectName(obj)
    b.setCursor(Qt.CursorShape.PointingHandCursor)
    if tip:
        b.setToolTip(tip)
    if slot:
        b.clicked.connect(slot)
    return b


class LessonTree(QTreeWidget):
    """The lesson list. In Developer mode, folders and items can be dragged to a new place; the
    window makes the move in the workspace and redraws the list (Qt never moves rows itself)."""

    dropped = Signal(object, object, str)  # dragged (kind, id); target (kind, id) or None; above/below/on/end

    def __init__(self):
        super().__init__()
        self.setDragDropMode(QAbstractItemView.DragDropMode.InternalMove)
        self.setDefaultDropAction(Qt.DropAction.MoveAction)
        self.setDropIndicatorShown(True)
        self.setDragEnabled(False)

    def dropEvent(self, e):
        dragged = self.selectedItems()
        src = dragged[0].data(0, ROLE) if dragged else None
        e.setDropAction(Qt.DropAction.IgnoreAction)
        e.accept()
        if not src:
            return
        node = self.itemAt(e.position().toPoint())
        pos = self.dropIndicatorPosition()
        where = {QAbstractItemView.DropIndicatorPosition.AboveItem: "above",
                 QAbstractItemView.DropIndicatorPosition.BelowItem: "below",
                 QAbstractItemView.DropIndicatorPosition.OnItem: "on"}.get(pos, "end")
        target = None
        if node is not None and where != "end":
            target = node.data(0, ROLE)
            if target is None and node.parent() is not None:  # the "Empty" row of an empty folder
                target = ("empty", node.parent().data(0, ROLE)[1])
        self.dropped.emit(src, target, where)


class Window(QMainWindow):
    def __init__(self):
        super().__init__()
        self.settings = QSettings()
        self.ws = store.load()
        self.mode = "developer" if self._setting_str("mode") == "developer" else "presenter"
        self.selected = self._setting_str("selected")
        self.player: ManimPlayer | None = None
        self.presenting = False
        self.save_failed = False
        self.render_dlg = None  # the Render window, made the first time it's opened
        self.presenter = None   # the presenter view, while it's open
        self.black = False      # B: the audience sees a black screen
        self.talk_start: float | None = None  # the talk clock starts at the first step

        root = QWidget()
        self.setCentralWidget(root)
        outer = QVBoxLayout(root)
        outer.setContentsMargins(0, 0, 0, 0)
        outer.setSpacing(0)
        outer.addWidget(self._build_header())
        self.pages = QStackedWidget()
        self.pages.addWidget(self._build_lessons())
        self.pages.addWidget(self._build_materials())
        body = QWidget()
        bl = QHBoxLayout(body)
        bl.setContentsMargins(28, 0, 28, 0)
        bl.addWidget(self.pages)
        outer.addWidget(body, 1)

        self.toast_label = QLabel(root)
        self.toast_label.setObjectName("toast")
        self.toast_label.hide()
        self.toast_timer = QTimer(self, singleShot=True, interval=2600, timeout=self.toast_label.hide)

        self.black_cover = QWidget(root)  # B: covers everything the audience sees
        self.black_cover.setObjectName("blackCover")
        self.black_cover.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.black_cover.setToolTip("Black screen. Press B to show it again.")
        self.black_cover.mouseReleaseEvent = lambda e: self.toggle_black()
        self.black_cover.hide()
        self.clock_timer = QTimer(self, interval=500, timeout=self._tick_clock)
        self.clock_timer.start()

        self.install_shortcuts(self)
        self.resize(1240, 820)
        self.setMinimumSize(820, 560)
        self._restore_layout()
        self.render_all()
        self.switch_tab(1 if self._setting_str("tab") == "1" else 0)

    # ------------------------------------------------------------ building
    def _build_header(self) -> QWidget:
        self.header = QWidget()
        self.header.setObjectName("header")
        self.header.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        h = QHBoxLayout(self.header)
        h.setContentsMargins(28, 0, 28, 1)  # keep the bottom border visible
        h.setSpacing(8)
        self.brand = QLabel()
        self.brand.setObjectName("brand")
        sub = QLabel("USA Artificial Intelligence Olympiad")
        sub.setObjectName("brandSub")
        self.brand_sub = sub
        h.addWidget(self.brand)
        h.addSpacing(6)
        h.addWidget(sub)
        h.addStretch(1)
        self.tab_group = QButtonGroup(self)
        for i, name in enumerate(("Lessons", "Study materials")):
            b = button(name, "tab")
            b.setCheckable(True)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            self.tab_group.addButton(b, i)
            h.addWidget(b)
        self.tab_group.idClicked.connect(self.switch_tab)
        h.addSpacing(16)
        switch = QFrame()
        switch.setObjectName("modeSwitch")
        sl = QHBoxLayout(switch)
        sl.setContentsMargins(2, 2, 2, 2)
        sl.setSpacing(0)
        self.mode_group = QButtonGroup(self)
        for key, name in (("presenter", "Presenter"), ("developer", "Developer")):
            b = button(name, "mode")
            b.setCheckable(True)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
            b.setProperty("key", key)
            b.setSizePolicy(QSizePolicy.Policy.Fixed, QSizePolicy.Policy.Fixed)  # never squeeze the labels
            self.mode_group.addButton(b)
            sl.addWidget(b)
        self.mode_group.buttonClicked.connect(lambda b: self.set_mode(b.property("key")))
        h.addWidget(switch, 0, Qt.AlignmentFlag.AlignVCenter)
        self.workspace_btn = button("Workspace", "quiet", self.open_workspace)
        h.addWidget(self.workspace_btn)
        return self.header

    def _dev_bar(self, text: str, *buttons) -> QWidget:
        bar = QWidget()
        bar.setObjectName("devBar")
        bar.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        lay = QHBoxLayout(bar)
        lay.setContentsMargins(0, 14, 0, 12)
        lab = QLabel(text)
        lab.setObjectName("muted")
        lay.addWidget(lab)
        lay.addStretch(1)
        for b in buttons:
            lay.addWidget(b)
        return bar

    def _build_lessons(self) -> QWidget:
        page = QWidget()
        v = QVBoxLayout(page)
        v.setContentsMargins(0, 0, 0, 0)
        v.setSpacing(0)
        self.edit_sel_btn = button("Edit", "quiet", self.edit_selected)
        self.up_btn = button("↑", "quiet", lambda: self.move_selected(-1), "Move up")
        self.down_btn = button("↓", "quiet", lambda: self.move_selected(1), "Move down")
        self.render_btn = button("Render…", "quiet", self.open_render, "Render a lecture with Manim Teaching")
        self.lessons_dev = self._dev_bar(
            "Developer mode. Changes save automatically.",
            self.edit_sel_btn, self.up_btn, self.down_btn,
            self.render_btn,
            button("New folder", "quiet", self.new_folder),
            button("Add slide or video", "", lambda: self.edit_item(None)),
        )
        v.addWidget(self.lessons_dev)
        self.splitter = QSplitter(Qt.Orientation.Horizontal)
        self.splitter.setHandleWidth(28)
        self.search = QLineEdit()
        self.search.setObjectName("search")
        self.search.setPlaceholderText("Search lessons   /")
        self.search.setClearButtonEnabled(True)
        self.search.setFocusPolicy(Qt.FocusPolicy.ClickFocus)  # never the first thing with the keyboard: keys move slides
        self.search.textChanged.connect(lambda _t: self._apply_search())
        self.tree = LessonTree()
        self.tree.dropped.connect(self.move_node)
        self.tree.setHeaderHidden(True)
        self.tree.setIndentation(14)
        self.tree.setRootIsDecorated(False)
        self.tree.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.tree.setMinimumWidth(220)
        self.tree.setWordWrap(True)
        self.tree.itemClicked.connect(self._tree_clicked)
        self.tree.itemDoubleClicked.connect(lambda it, _c: self.edit_selected() if self.mode == "developer" else None)
        self.tree.setContextMenuPolicy(Qt.ContextMenuPolicy.CustomContextMenu)
        self.tree.customContextMenuRequested.connect(self._tree_menu)
        self.tree.itemExpanded.connect(lambda it: self._remember_collapsed(it, False))
        self.tree.itemCollapsed.connect(lambda it: self._remember_collapsed(it, True))
        self.tree_panel = QWidget()
        tp = QVBoxLayout(self.tree_panel)
        tp.setContentsMargins(0, 14, 0, 0)
        tp.setSpacing(8)
        tp.addWidget(self.search)
        tp.addWidget(self.tree, 1)
        self.splitter.addWidget(self.tree_panel)

        self.viewer = QWidget()
        vv = QVBoxLayout(self.viewer)
        vv.setContentsMargins(0, 22, 0, 22)
        vv.setSpacing(8)
        meta_row = QHBoxLayout()
        self.meta = QLabel()
        self.meta.setObjectName("meta")
        self.open_btn = button("Open ↗", "link", self.open_current)
        meta_row.addWidget(self.meta)
        meta_row.addStretch(1)
        meta_row.addWidget(self.open_btn)
        vv.addLayout(meta_row)
        self.title = QLabel()
        self.title.setObjectName("viewerTitle")
        self.title.setWordWrap(True)
        vv.addWidget(self.title)
        self.media_box = QVBoxLayout()
        self.media_box.setContentsMargins(0, 4, 0, 0)
        vv.addLayout(self.media_box, 1)
        self.notes = QLabel()
        self.notes.setObjectName("notes")
        self.notes.setWordWrap(True)
        self.notes.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        vv.addWidget(self.notes)
        vv.addWidget(hline())
        nav = QHBoxLayout()
        self.prev_btn = button("← Previous", "quiet", lambda: self.step(-1), "Previous item")
        self.next_btn = button("Next →", "quiet", lambda: self.step(1), "Next item  (→ steps through a slideshow first)")
        self.edit_btn = button("Edit", "quiet", self.edit_selected)
        self.full_btn = button("Full screen", "quiet", self.toggle_present, "Full screen (F)")
        self.pres_btn = button("Presenter view", "quiet", self.toggle_presenter,
                               "Notes, what comes next and the talk time, in a window of their own (V)")
        for b in (self.prev_btn, self.next_btn, self.edit_btn, self.full_btn, self.pres_btn):
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.talk_label = QLabel()
        self.talk_label.setObjectName("talkClock")
        self.talk_label.setToolTip("Talk time, from your first step. R resets it.")
        self.talk_label.ensurePolished()
        self.talk_label.setMinimumWidth(self.talk_label.fontMetrics().horizontalAdvance("Talk time 0:00:00   ·   00:00") + 6)
        nav.addWidget(self.prev_btn)
        nav.addWidget(self.next_btn)
        nav.addSpacing(10)
        nav.addWidget(self.talk_label)
        nav.addStretch(1)
        nav.addWidget(self.edit_btn)
        nav.addWidget(self.pres_btn)
        nav.addWidget(self.full_btn)
        vv.addLayout(nav)
        self.splitter.addWidget(self.viewer)
        self.splitter.setStretchFactor(1, 1)
        self.splitter.setSizes([290, 900])
        v.addWidget(self.splitter, 1)
        return page

    def _build_materials(self) -> QWidget:
        page = QWidget()
        v = QVBoxLayout(page)
        v.setContentsMargins(0, 0, 0, 0)
        v.setSpacing(0)
        self.materials_dev = self._dev_bar("Developer mode. Changes save automatically.",
                                           button("Add link", "", lambda: self.edit_material(None)))
        v.addWidget(self.materials_dev)
        self.materials_scroll = QScrollArea()
        self.materials_scroll.setWidgetResizable(True)
        v.addWidget(self.materials_scroll, 1)
        return page

    def install_shortcuts(self, widget: QWidget):
        """The keys, on this window and on the presenter view (same keys as Manim Teaching's player)."""
        def sc(keys, fn, while_typing=None):
            for k in keys:
                s = QShortcut(QKeySequence(k), widget)
                s.setContext(Qt.ShortcutContext.WindowShortcut)
                s.activated.connect(lambda f=fn, t=while_typing: (t() if t else None) if self._typing() else f())
        lessons = self.pages.currentIndex
        sc(["Right", "PgDown", "Space", "Down", "Return", "Enter"], lambda: self._arrow(1), self._search_enter)
        sc(["Left", "PgUp", "Up", "Backspace"], lambda: self._arrow(-1))
        sc(["F", "F11"], lambda: self.toggle_present() if lessons() == 0 else None)
        sc(["Escape"], self._escape, self._escape)
        sc(["P", "K"], self.toggle_pause)
        sc(["B", "."], self.toggle_black)
        sc(["G"], lambda: self.beat_menu())
        for d in "0123456789":
            sc([d], lambda d=d: self.beat_menu(d))
        sc(["Home"], lambda: self.go_edge(-1))
        sc(["End"], lambda: self.go_edge(1))
        sc(["R"], self.reset_clock)
        sc(["V"], self.toggle_presenter)
        sc(["/", "Ctrl+F"], self.focus_search, self.focus_search)
        sc(["Ctrl+E"], lambda: self.set_mode("presenter" if self.mode == "developer" else "developer"),
           lambda: self.set_mode("presenter" if self.mode == "developer" else "developer"))
        sc(["Ctrl+1"], lambda: self.switch_tab(0) if not self.presenting else None)
        sc(["Ctrl+2"], lambda: self.switch_tab(1) if not self.presenting else None)

    def _typing(self) -> bool:
        """True while a text field of this window has the keyboard (keys are text then)."""
        w = QApplication.focusWidget()
        return isinstance(w, (QLineEdit, QPlainTextEdit)) and w.window() is self

    # ------------------------------------------------------------ state helpers
    # QSettings hands values back in backend-dependent types (a one-item list can come back as a
    # plain string, numbers as strings), and the file can be edited by hand: read defensively.
    def _setting_str(self, key: str) -> str:
        v = self.settings.value(key, "")
        return str(v) if isinstance(v, (str, int)) and not isinstance(v, bool) else ""

    def _setting_list(self, key: str) -> list[str]:
        v = self.settings.value(key, [])
        if isinstance(v, str):
            return [v] if v else []
        return [x for x in v if isinstance(x, str)] if isinstance(v, (list, tuple)) else []

    def save(self) -> bool:
        """Write the workspace. If that fails, say so once (not on every change); the changes stay
        in memory and every later change tries again."""
        try:
            store.save(self.ws)
        except OSError as e:
            if not self.save_failed:
                self.save_failed = True
                QMessageBox.warning(self, "Couldn't save",
                                    f"Your changes couldn't be saved:\n{e}\n\nThey are kept while the app is open, and "
                                    "saving is tried again with every change.")
            else:
                self.toast("Still couldn't save.")
            return False
        if self.save_failed:
            self.save_failed = False
            self.toast("Saved again.")
        return True

    def entries(self) -> list[tuple[dict, dict]]:
        return [(it, f) for f in self.ws["folders"] for it in f["items"]]

    def find_item(self, item_id: str):
        for f in self.ws["folders"]:
            for i, it in enumerate(f["items"]):
                if it["id"] == item_id:
                    return f, i, it
        return None

    def find_folder(self, folder_id: str):
        return next((f for f in self.ws["folders"] if f["id"] == folder_id), None)

    def ensure_selection(self):
        if not self.selected or not self.find_item(self.selected):
            e = self.entries()
            self.selected = e[0][0]["id"] if e else ""

    def toast(self, text: str):
        lab = self.toast_label
        lab.setText(text)
        lab.adjustSize()
        cw = self.centralWidget()
        lab.move((cw.width() - lab.width()) // 2, cw.height() - lab.height() - 24)
        lab.raise_()
        lab.show()
        self.toast_timer.start()

    # ------------------------------------------------------------ rendering
    def render_all(self):
        self.brand.setText(self.ws["name"])
        self.setWindowTitle(self.ws["name"])
        dev = self.mode == "developer"
        for b in self.mode_group.buttons():
            b.setChecked(b.property("key") == self.mode)
        self.workspace_btn.setVisible(dev)
        self.brand_sub.setVisible(self.width() >= (1100 if dev else 960))
        self.lessons_dev.setVisible(dev and not self.presenting)
        self.materials_dev.setVisible(dev)
        self.tree.setDragEnabled(dev)
        self.talk_label.setVisible(not dev and not self.presenting)
        self._tick_clock()
        self.render_tree()
        self.render_viewer()
        self.render_materials()

    def render_tree(self):
        self.ensure_selection()
        collapsed = set(self._setting_list("collapsed"))
        self.tree.blockSignals(True)
        self.tree.clear()
        bold = QFont(self.tree.font())
        bold.setBold(True)
        bold.setPixelSize(12)
        current = None
        for f in self.ws["folders"]:
            top = QTreeWidgetItem([f"{f['name']}   {len(f['items'])}"])
            top.setData(0, ROLE, ("folder", f["id"]))
            top.setToolTip(0, f"{f['name']}  ({len(f['items'])})")
            top.setFont(0, bold)
            top.setFlags(Qt.ItemFlag.ItemIsEnabled | Qt.ItemFlag.ItemIsSelectable | Qt.ItemFlag.ItemIsDragEnabled
                         | Qt.ItemFlag.ItemIsDropEnabled)
            self.tree.addTopLevelItem(top)
            for it in f["items"]:
                child = QTreeWidgetItem([it["title"]])
                child.setData(0, ROLE, ("item", it["id"]))
                child.setToolTip(0, f"{it['title']}\n{store.TYPES[it['type']]}")
                top.addChild(child)
                if it["id"] == self.selected:
                    current = child
            if not f["items"]:
                empty = QTreeWidgetItem(["Empty"])
                empty.setFlags(Qt.ItemFlag.ItemIsEnabled | Qt.ItemFlag.ItemIsDropEnabled)  # drop here to fill it
                empty.setForeground(0, self.tree.palette().placeholderText())
                top.addChild(empty)
            top.setExpanded(f["id"] not in collapsed)
        if current is not None:
            self.tree.setCurrentItem(current)
        if self.search.text().strip():
            self._apply_search()
        self.tree.blockSignals(False)
        self._sync_dev_buttons()

    def _remember_collapsed(self, top: QTreeWidgetItem, is_collapsed: bool):
        data = top.data(0, ROLE)
        if not data or data[0] != "folder":
            return
        collapsed = set(self._setting_list("collapsed"))
        (collapsed.add if is_collapsed else collapsed.discard)(data[1])
        self.settings.setValue("collapsed", list(collapsed))

    def _tree_clicked(self, node: QTreeWidgetItem, _col=0):
        data = node.data(0, ROLE)
        if data and data[0] == "item":
            self.select(data[1])
        elif data and data[0] == "folder":
            node.setExpanded(not node.isExpanded())
        self._sync_dev_buttons()

    def _selected_node(self):
        node = self.tree.currentItem()
        return node.data(0, ROLE) if node is not None else None

    def _sync_dev_buttons(self):
        data = self._selected_node()
        self.edit_sel_btn.setEnabled(bool(data))
        if not data:
            self.up_btn.setEnabled(False)
            self.down_btn.setEnabled(False)
            return
        if data[0] == "folder":
            ids = [f["id"] for f in self.ws["folders"]]
            i = ids.index(data[1]) if data[1] in ids else -1
            self.up_btn.setEnabled(i > 0)
            self.down_btn.setEnabled(0 <= i < len(ids) - 1)
        else:
            ids = [it["id"] for it, _ in self.entries()]
            i = ids.index(data[1]) if data[1] in ids else -1
            self.up_btn.setEnabled(i > 0)
            self.down_btn.setEnabled(0 <= i < len(ids) - 1)

    def clear_media(self):
        if self.player is not None:
            self.player.stop()
            self.player = None
        while self.media_box.count():
            w = self.media_box.takeAt(0).widget()
            if w is not None:
                w.hide()  # deleteLater only runs once control is back in the event loop
                w.deleteLater()

    def render_viewer(self):
        self.clear_media()
        self.ensure_selection()
        e = self.entries()
        idx = next((i for i, (it, _) in enumerate(e) if it["id"] == self.selected), -1)
        dev = self.mode == "developer"
        self.edit_btn.setVisible(dev)
        if idx < 0:
            self.meta.setText("")
            self.title.setText("Nothing to show yet.")
            self.notes.setText("Add a slide, a YouTube video, a recording or a web page to get started." if dev
                               else "Switch to Developer mode to add slides and videos.")
            self.open_btn.hide()
            for b in (self.prev_btn, self.next_btn, self.edit_btn, self.full_btn):
                b.setEnabled(False)
            if self.presenter is not None:
                self.presenter.item_changed()
            return
        for b in (self.full_btn, self.edit_btn):
            b.setEnabled(True)
        item, folder = e[idx]
        t = item["type"]
        self.meta.setText(f"{folder['name']}   /   {store.TYPES[t]}   /   {idx + 1} of {len(e)}")
        self.title.setText(item["title"])
        self.title.setVisible(t != "slide")
        self.notes.setText(item.get("notes", ""))
        self.notes.setVisible(bool(item.get("notes")))
        self.prev_btn.setEnabled(idx > 0)
        self.next_btn.setEnabled(idx < len(e) - 1)
        self.open_btn.setVisible(t in ("youtube", "link", "video"))
        self.open_btn.setText({"youtube": "Watch on YouTube ↗", "link": "Open in browser ↗",
                               "video": "Play in video player ↗"}.get(t, ""))
        self.media_box.addWidget(self._media_for(item), 1)
        if self.player is not None:
            self.player.started.connect(self._start_clock)
            self.meta.setText(self.meta.text() + "   /   " + lecture_facts(self.player.manifest))
        if self.presenter is not None:
            self.presenter.item_changed()

    def _media_for(self, item: dict) -> QWidget:
        t = item["type"]
        if t == "slide":
            return Stage(SlideView(item))
        if t == "manim":
            try:
                self.player = ManimPlayer(item)
                return self.player
            except ValueError as e:
                return Stage(Message("This slideshow couldn’t be loaded.", str(e)))
        if t == "youtube":
            info = store.youtube_info(item["url"])
            return Stage(PreviewCard("Watch on YouTube", QUrl(store.youtube_watch_url(item["url"])),
                                     image_url=f"https://i.ytimg.com/vi/{info['id']}/hqdefault.jpg"))
        if t == "link":
            return Stage(PreviewCard(store.host_of(item["url"]), QUrl(item["url"])))
        # recording
        if item.get("path"):
            p = store.resolve_folder(item["path"])
            if not p.is_file():
                return Stage(Message("This recording isn’t on this computer.", str(p)))
            return Stage(PreviewCard("Play in video player", QUrl.fromLocalFile(str(p)), local_video=str(p)))
        return Stage(PreviewCard(store.host_of(item["url"]), QUrl(item["url"])))

    def render_materials(self):
        dev = self.mode == "developer"
        content = QWidget()
        v = QVBoxLayout(content)
        v.setContentsMargins(0, 6, 0, 30)
        v.setSpacing(0)
        if not self.ws["materials"]:
            lab = QLabel("No links yet. Use “Add link” to start your reading list." if dev else "No study materials yet.")
            lab.setObjectName("muted")
            v.addSpacing(20)
            v.addWidget(lab)
        groups: dict[str, list[dict]] = {}
        for m in self.ws["materials"]:
            groups.setdefault(m["category"], []).append(m)
        for cat, items in groups.items():
            title = QLabel(cat)
            title.setObjectName("groupTitle")
            title.setIndent(0)  # its bottom border would otherwise indent the text past the rows below
            v.addWidget(title)
            for i, m in enumerate(items):
                v.addWidget(self._material_row(m, dev, i == 0, i == len(items) - 1))
        v.addStretch(1)
        wrap = QWidget()
        h = QHBoxLayout(wrap)
        h.setContentsMargins(0, 0, 0, 0)
        content.setMaximumWidth(760)
        h.addWidget(content, 1)
        h.addStretch(0)
        self.materials_scroll.setWidget(wrap)

    def _material_row(self, m: dict, dev: bool, first: bool, last: bool) -> QWidget:
        row = QWidget()
        row.setObjectName("material")
        row.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        h = QHBoxLayout(row)
        h.setContentsMargins(0, 11, 0, 11)
        col = QVBoxLayout()
        col.setSpacing(3)
        title = QLabel(f'<a href="{_attr(m["url"])}" style="color:#ece9e3; text-decoration:none;">{_text(m["title"])}</a>'
                       f'&nbsp;&nbsp;<span style="color:#66635c; font-size:12px;">{_text(store.host_of(m["url"]))}</span>')
        title.setObjectName("materialTitle")
        title.setOpenExternalLinks(True)
        title.setToolTip(m["url"])
        col.addWidget(title)
        if m.get("note"):
            note = QLabel(m["note"])
            note.setObjectName("materialNote")
            note.setWordWrap(True)
            col.addWidget(note)
        h.addLayout(col, 1)
        if dev:
            for text, tip, fn, off in (("Edit", "Edit link", lambda: self.edit_material(m["id"]), False),
                                       ("↑", "Move up", lambda: self.move_material(m["id"], -1), first),
                                       ("↓", "Move down", lambda: self.move_material(m["id"], 1), last)):
                b = QToolButton()
                b.setText(text)
                b.setToolTip(tip)
                b.setEnabled(not off)
                b.setCursor(Qt.CursorShape.PointingHandCursor)
                b.clicked.connect(fn)
                h.addWidget(b, 0, Qt.AlignmentFlag.AlignTop)
        return row

    # ------------------------------------------------------------ actions
    def switch_tab(self, i: int):
        i = i if i in (0, 1) else 0
        self.tab_group.button(i).setChecked(True)
        self.pages.setCurrentIndex(i)
        self.settings.setValue("tab", i)

    def set_mode(self, mode: str):
        self.mode = "developer" if mode == "developer" else "presenter"
        self.settings.setValue("mode", self.mode)
        self.render_all()

    def select(self, item_id: str):
        if item_id == self.selected and self.player is not None:
            return
        self.selected = item_id
        self.settings.setValue("selected", item_id)
        self.render_tree()
        self.render_viewer()

    def step(self, d: int):
        self._unblack()
        self._start_clock()
        e = self.entries()
        idx = next((i for i, (it, _) in enumerate(e) if it["id"] == self.selected), -1)
        if 0 <= idx + d < len(e):
            self.select(e[idx + d][0]["id"])

    def _arrow(self, d: int):
        if self.pages.currentIndex() != 0:
            return
        self._unblack()
        self._start_clock()
        if self.player is not None and (self.player.next() if d > 0 else self.player.back()):
            return
        self.step(d)

    def go_edge(self, d: int):
        """Home / End: the start or end of the lecture, or the first or last item."""
        if self.pages.currentIndex() != 0:
            return
        self._unblack()
        if self.player is not None:
            self.player.go_end() if d > 0 else self.player.go_home()
            return
        e = self.entries()
        if e:
            self.select(e[-1 if d > 0 else 0][0]["id"])

    # -- presenting: pause, black, sections, talk time, presenter view
    def toggle_pause(self):
        if self.player is not None:
            self.player.toggle_pause()

    def toggle_black(self):
        self.black = not self.black
        if self.black:
            self.black_cover.setGeometry(self.centralWidget().rect())
            self.black_cover.raise_()
            self.black_cover.show()
        else:
            self.black_cover.hide()
        if self.presenter is not None:
            self.presenter.refresh()

    def _unblack(self):
        if self.black:
            self.toggle_black()

    def beat_menu(self, prefill: str = ""):
        if self.player is not None and self.player.beat_list and self.pages.currentIndex() == 0:
            parent = self.presenter if self.presenter is not None and self.presenter.isActiveWindow() else self
            self._unblack()
            self.player.beat_menu(prefill, parent)

    def _start_clock(self):
        if self.talk_start is None:
            self.talk_start = time.monotonic()

    def reset_clock(self):
        """R: the talk time starts again from now (or at the next step, if it hadn't started)."""
        self.talk_start = time.monotonic() if self.talk_start is not None else None
        self._tick_clock()

    def talk_seconds(self) -> float:
        return time.monotonic() - self.talk_start if self.talk_start is not None else 0.0

    def _tick_clock(self):
        if self.talk_label.isVisible():
            self.talk_label.setText(f"Talk time {clock_text(self.talk_seconds())}   ·   {time.strftime('%H:%M')}")

    def toggle_presenter(self):
        if self.presenter is not None:
            self.presenter.close()
            return
        from .presenter import PresenterView
        self.presenter = PresenterView(self)
        aud = self.audience_screen()
        others = [s for s in QGuiApplication.screens() if s is not aud]
        target = QGuiApplication.primaryScreen() if QGuiApplication.primaryScreen() in others else (
            others[0] if others else aud)
        if target is not None:  # on a screen of its own when there is one
            g = target.availableGeometry()
            self.presenter.move(g.topLeft() + (g.center() - g.topLeft()) * 0.1)
            self.presenter.resize(min(1180, g.width() - 40), min(760, g.height() - 40))
        self.presenter.item_changed()
        self.presenter.show()
        self.presenter.raise_()
        self.presenter.activateWindow()
        self.pres_btn.setText("Close presenter view")

    def presenter_closed(self):
        self.presenter = None
        self.pres_btn.setText("Presenter view")

    def audience_screen(self):
        """The screen full screen goes to: the one chosen in the presenter view, else a second screen
        if there is one (a projector), else this window's own."""
        screens = QGuiApplication.screens()
        name = self._setting_str("audience")
        for s in screens:
            if name and s.name() == name:
                return s
        primary = QGuiApplication.primaryScreen()
        external = [s for s in screens if s is not primary]
        if external and self.presenter is not None:
            return external[0]
        return self.screen() or primary

    def set_audience_screen(self, name: str):
        self.settings.setValue("audience", name or "")
        if self.presenting:  # move there now
            self.toggle_present()
            self.toggle_present()

    # -- search
    def focus_search(self):
        if self.presenting:
            return
        self.switch_tab(0)
        self.search.setFocus()
        self.search.selectAll()

    def _search_enter(self):
        if self.search.hasFocus():
            first = next((n for n in self._visible_items()), None)
            if first is not None:
                self.select(first.data(0, ROLE)[1])
            self.search.clearFocus()

    def _escape(self):
        if self._typing():
            if self.search.hasFocus():
                self.search.clear()
                self.search.clearFocus()
            return
        if self.presenting:
            self.toggle_present()

    def _visible_items(self):
        for i in range(self.tree.topLevelItemCount()):
            top = self.tree.topLevelItem(i)
            for j in range(top.childCount()):
                c = top.child(j)
                data = c.data(0, ROLE)
                if data and not c.isHidden() and not top.isHidden():
                    yield c

    def _apply_search(self):
        """Hide what doesn't match: an item matches on its title, notes or slide text; a folder on
        its name (then all of it shows)."""
        q = self.search.text().strip().lower()
        for i in range(self.tree.topLevelItemCount()):
            top = self.tree.topLevelItem(i)
            folder = self.find_folder(top.data(0, ROLE)[1])
            whole = not q or (folder is not None and q in folder["name"].lower())
            any_hit = False
            for j in range(top.childCount()):
                c = top.child(j)
                data = c.data(0, ROLE)
                found = self.find_item(data[1]) if data else None
                hay = " ".join(str(found[2].get(k, "")) for k in ("title", "notes", "body", "url")).lower() if found else ""
                hit = whole or (bool(hay) and q in hay)
                c.setHidden(not hit)
                any_hit = any_hit or (hit and found is not None)
            top.setHidden(bool(q) and not whole and not any_hit)
            if q:
                top.setExpanded(True)
        if not q:  # back to how the folders were
            collapsed = set(self._setting_list("collapsed"))
            for i in range(self.tree.topLevelItemCount()):
                top = self.tree.topLevelItem(i)
                top.setExpanded(top.data(0, ROLE)[1] not in collapsed)

    # -- drag and drop (Developer mode)
    def move_node(self, src, target, where: str) -> bool:
        """Move a dragged folder or item. target: ("folder"|"item"|"empty", id) or None (empty space);
        where: above, below, on or end. Returns True if anything moved."""
        folders = self.ws["folders"]
        if not src or self.mode != "developer":
            return False
        kind, ident = src
        if kind == "folder":
            f = self.find_folder(ident)
            if f is None:
                return False
            if target is None:
                dest = len(folders)
            else:
                tf = self.find_folder(target[1]) if target[0] in ("folder", "empty") else (
                    self.find_item(target[1]) or (None,))[0]
                if tf is None or tf is f:
                    return False
                dest = folders.index(tf) + (0 if target[0] == "folder" and where == "above" else 1)
            i = folders.index(f)
            folders.pop(i)
            folders.insert(dest - (1 if dest > i else 0), f)
        else:
            found = self.find_item(ident)
            if found is None:
                return False
            item = found[2]
            if target is None:
                tf, j = folders[-1], len(folders[-1]["items"])
            elif target[0] == "item":
                t = self.find_item(target[1])
                if t is None or t[2] is item:
                    return False
                tf, j = t[0], t[1] + (0 if where == "above" else 1)
            else:
                tf = self.find_folder(target[1])
                if tf is None:
                    return False
                if target[0] == "empty" or where == "on":
                    j = len(tf["items"])
                elif where == "below":
                    j = 0
                else:  # above a folder: the end of the folder before it
                    k = folders.index(tf)
                    tf, j = (folders[k - 1], len(folders[k - 1]["items"])) if k > 0 else (tf, 0)
            sf, si = found[0], found[1]
            if sf is tf and si < j:
                j -= 1
            if sf is tf and si == j:
                return False
            sf["items"].pop(si)
            tf["items"].insert(j, item)
            self.selected = item["id"]
            self.settings.setValue("selected", item["id"])
        self.save()
        self.render_tree()
        self.render_viewer()
        self.toast("Moved.")
        return True

    def open_current(self):
        found = self.find_item(self.selected)
        if not found:
            return
        it = found[2]
        if it["type"] == "youtube":
            QDesktopServices.openUrl(QUrl(store.youtube_watch_url(it["url"])))
        elif it["type"] == "video" and it.get("path"):
            QDesktopServices.openUrl(QUrl.fromLocalFile(str(store.resolve_folder(it["path"]))))
        elif it.get("url"):
            QDesktopServices.openUrl(QUrl(it["url"]))

    def toggle_present(self):
        """Full screen with only the viewer showing."""
        if not self.presenting:
            self._was_maximized = self.isMaximized()
            self._save_layout()
            self._show_chrome(False)
            self.switch_tab(0)
            scr = self.audience_screen()
            if scr is not None and scr is not self.screen():
                self._restore_geometry = self.saveGeometry()
                if self.windowHandle() is not None:
                    self.windowHandle().setScreen(scr)
                self.move(scr.availableGeometry().topLeft())
            self.showFullScreen()
        else:
            self._show_chrome(True)
            self.showMaximized() if getattr(self, "_was_maximized", False) else self.showNormal()
            back = getattr(self, "_restore_geometry", None)
            if back is not None:  # it went to another screen: come back to where it was
                self._restore_geometry = None
                self.restoreGeometry(back)
        if self.presenter is not None:
            self.presenter.refresh()

    def _show_chrome(self, show: bool):
        self.presenting = not show
        self.header.setVisible(show)
        self.tree_panel.setVisible(show)
        self.talk_label.setVisible(show and self.mode == "presenter")
        self.lessons_dev.setVisible(self.mode == "developer" and show)
        self.full_btn.setText("Full screen" if show else "Exit full screen")

    def changeEvent(self, e):
        super().changeEvent(e)
        # Full screen can also be left without us: the macOS green button, Ctrl+Cmd+F, the window
        # manager. Bring the header and list back whenever that happens.
        if e.type() == QEvent.Type.WindowStateChange and self.presenting and not self.isFullScreen():
            self._show_chrome(True)

    # -- lessons editing
    def _tree_menu(self, pos):
        if self.mode != "developer":
            return
        node = self.tree.itemAt(pos)
        if node is None or not node.data(0, ROLE):
            return
        self.tree.setCurrentItem(node)
        kind, ident = node.data(0, ROLE)
        menu = QMenu(self)
        if kind == "folder":
            menu.addAction("Add to this folder…", lambda: self.edit_item(None, ident))
            menu.addAction("Rename or delete…", lambda: self.edit_folder(ident))
        else:
            menu.addAction("Edit…", lambda: self.edit_item(ident))
            menu.addAction("Delete", lambda: self.delete_item(ident))
        menu.addSeparator()
        menu.addAction("Move up", lambda: self.move_selected(-1))
        menu.addAction("Move down", lambda: self.move_selected(1))
        menu.exec(self.tree.viewport().mapToGlobal(pos))

    def edit_selected(self):
        data = self._selected_node()
        if not data:
            found = self.find_item(self.selected)
            data = ("item", self.selected) if found else None
        if not data:
            return
        if data[0] == "folder":
            self.edit_folder(data[1])
        else:
            self.edit_item(data[1])

    def move_selected(self, d: int):
        data = self._selected_node()
        if not data:
            return
        if data[0] == "folder":
            ids = [f["id"] for f in self.ws["folders"]]
            i = ids.index(data[1])
            j = i + d
            if 0 <= j < len(ids):
                f = self.ws["folders"].pop(i)
                self.ws["folders"].insert(j, f)
        else:
            self.move_item(data[1], d)
            return
        self.save()
        self.render_tree()
        self._reselect_folder(data[1])
        self.render_viewer()

    def _reselect_folder(self, folder_id: str):
        for i in range(self.tree.topLevelItemCount()):
            node = self.tree.topLevelItem(i)
            if node.data(0, ROLE) == ("folder", folder_id):
                self.tree.setCurrentItem(node)
        self._sync_dev_buttons()

    def move_item(self, item_id: str, d: int):
        """Past the top/bottom of a folder, the item moves into the neighbouring folder."""
        found = self.find_item(item_id)
        if not found:
            return
        folder, i, it = found
        fi = self.ws["folders"].index(folder)
        j = i + d
        if 0 <= j < len(folder["items"]):
            folder["items"].insert(j, folder["items"].pop(i))
        else:
            k = fi + d
            if not 0 <= k < len(self.ws["folders"]):
                return
            folder["items"].pop(i)
            target = self.ws["folders"][k]
            if d < 0:
                target["items"].append(it)
            else:
                target["items"].insert(0, it)
        self.save()
        self.selected = item_id
        self.render_tree()
        self.render_viewer()

    def new_folder(self):
        dlg = FolderDialog(self)
        if dlg.exec() == QDialog.DialogCode.Accepted:
            self.ws["folders"].append({"id": store.new_id(), "name": dlg.value(), "items": []})
            self.save()
            self.render_tree()
            self.toast("Folder added.")

    def edit_folder(self, folder_id: str):
        folder = self.find_folder(folder_id)
        if not folder:
            return
        dlg = FolderDialog(self, folder["name"], editing=True)
        if dlg.exec() != QDialog.DialogCode.Accepted:
            return
        if dlg.deleted:
            n = len(folder["items"])
            msg = (f"Delete “{folder['name']}” and the {'item' if n == 1 else f'{n} items'} in it? This can’t be undone."
                   if n else f"Delete the folder “{folder['name']}”?")
            if not self.confirm(msg):
                return
            self.ws["folders"].remove(folder)
            self.toast("Folder deleted.")
        else:
            folder["name"] = dlg.value()
        self.save()
        self.render_tree()
        self.render_viewer()

    def edit_item(self, item_id: str | None, folder_id: str | None = None, preset: dict | None = None) -> bool:
        """Edit an item, or add one (filled in from `preset` if given). True if something was saved."""
        found = self.find_item(item_id) if item_id else None
        if folder_id is None:
            cur = self.find_item(self.selected)
            folder_id = found[0]["id"] if found else (cur[0]["id"] if cur else None)
        dlg = ItemDialog(self.ws, self, found[2] if found else preset, folder_id)
        if dlg.exec() != QDialog.DialogCode.Accepted:
            return False
        if dlg.deleted:
            self.delete_item(item_id)
            return False
        item = dlg.result_item
        if dlg.result_folder == NEW_FOLDER:
            target = {"id": store.new_id(), "name": dlg.result_new_folder, "items": []}
            self.ws["folders"].append(target)
        else:
            target = self.find_folder(dlg.result_folder) or self.ws["folders"][0]
        now = self.find_item(item["id"])
        if now and now[0] is target:
            target["items"][now[1]] = item
        else:
            if now:
                now[0]["items"].pop(now[1])
            target["items"].append(item)
        self.save()
        self.selected = item["id"]
        self.settings.setValue("selected", item["id"])
        self.render_tree()
        self.render_viewer()
        self.toast("Saved." if found else f"Added to “{target['name']}”.")
        return True

    def delete_item(self, item_id: str):
        found = self.find_item(item_id)
        if not found or not self.confirm(f"Delete “{found[2]['title']}”? This can’t be undone."):
            return
        e = [it["id"] for it, _ in self.entries()]
        i = e.index(item_id)
        found[0]["items"].pop(found[1])
        if self.selected == item_id:
            rest = [x for x in e if x != item_id]
            self.selected = rest[min(i, len(rest) - 1)] if rest else ""
        self.save()
        self.render_tree()
        self.render_viewer()
        self.toast("Deleted.")

    # -- materials editing
    def edit_material(self, material_id: str | None):
        m = next((x for x in self.ws["materials"] if x["id"] == material_id), None) if material_id else None
        dlg = MaterialDialog(self.ws, self, m)
        if dlg.exec() != QDialog.DialogCode.Accepted:
            return
        mats = self.ws["materials"]
        if dlg.deleted:
            if self.confirm(f"Delete the link “{m['title']}”?"):
                mats.remove(m)
        else:
            data = dlg.result_material
            if m and m["category"] == data["category"]:
                m.update(data)
            else:
                if m:
                    mats.remove(m)
                    m.update(data)
                    data = m
                else:
                    data["id"] = store.new_id()
                last = max((i for i, x in enumerate(mats) if x["category"] == data["category"]), default=-1)
                mats.insert(last + 1 if last >= 0 else len(mats), data)
        self.save()
        self.render_materials()

    def move_material(self, material_id: str, d: int):
        mats = self.ws["materials"]
        i = next(i for i, x in enumerate(mats) if x["id"] == material_id)
        j = i + d
        while 0 <= j < len(mats) and mats[j]["category"] != mats[i]["category"]:
            j += d
        if 0 <= j < len(mats):
            mats[i], mats[j] = mats[j], mats[i]
            self.save()
            self.render_materials()

    # -- workspace
    def confirm(self, text: str) -> bool:
        return QMessageBox.question(self, self.ws["name"], text,
                                    QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
                                    QMessageBox.StandardButton.Cancel) == QMessageBox.StandardButton.Yes

    def open_render(self):
        if self.render_dlg is None:
            from .render_dialog import RenderDialog
            self.render_dlg = RenderDialog(self)
            self.render_dlg.busy_text.connect(lambda t: self.render_btn.setText(t or "Render…"))
        self.render_dlg.show()
        self.render_dlg.raise_()
        self.render_dlg.activateWindow()

    def open_workspace(self):
        WorkspaceDialog(self).exec()

    def replace_workspace(self, ws: dict, message: str):
        self.ws = ws
        self.selected = ""
        self.settings.setValue("collapsed", [])
        self.save()
        self.render_all()
        self.toast(message)

    def resizeEvent(self, e):
        super().resizeEvent(e)
        if self.black:
            self.black_cover.setGeometry(self.centralWidget().rect())
        # the subtitle is the first thing to go when the header gets crowded
        self.brand_sub.setVisible(self.width() >= (1100 if self.mode == "developer" else 960))

    def _restore_layout(self):
        """Window size and position, and where the list/viewer divider sits, from last time."""
        geometry, split = self.settings.value("geometry"), self.settings.value("splitter")
        if isinstance(geometry, QByteArray) and not geometry.isEmpty():
            self.restoreGeometry(geometry)  # Qt moves it back on screen if that screen is gone
        if isinstance(split, QByteArray) and not split.isEmpty():
            self.splitter.restoreState(split)
        if self.isFullScreen():  # never come back in full screen without the presenting state
            self.showNormal()

    def _save_layout(self):
        if not self.presenting:  # in full screen, keep what was saved on the way in
            self.settings.setValue("geometry", self.saveGeometry())
        self.settings.setValue("splitter", self.splitter.saveState())

    def closeEvent(self, e):
        if self.save_failed and not self.save() and QMessageBox.question(
                self, "Couldn't save",
                "Your latest changes still couldn't be saved and will be lost. Quit anyway?",
                QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
                QMessageBox.StandardButton.Cancel) != QMessageBox.StandardButton.Yes:
            e.ignore()
            return
        if self.render_dlg is not None and self.render_dlg.running():
            if QMessageBox.question(self, "Render still running", "A render is still running. Stop it and quit?",
                                    QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
                                    QMessageBox.StandardButton.Cancel) != QMessageBox.StandardButton.Yes:
                e.ignore()
                return
            self.render_dlg.stop_now()
        self._save_layout()
        if self.presenter is not None:
            self.presenter.close()
        if self.player is not None:
            self.player.stop(wait=1.0)
        super().closeEvent(e)


class WorkspaceDialog(QDialog):
    def __init__(self, win: Window):
        super().__init__(win)
        self.win = win
        self.setWindowTitle("Workspace")
        self.setMinimumWidth(500)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 20, 24, 18)
        lay.setSpacing(8)

        def lab(text, obj):
            x = QLabel(text)
            x.setObjectName(obj)
            x.setWordWrap(True)
            return x

        lay.addWidget(lab("Workspace", "sheetTitle"))
        lay.addSpacing(6)
        lay.addWidget(lab("Name", "fieldLabel"))
        self.name = QLineEdit(win.ws["name"])
        self.name.setMaxLength(60)
        lay.addWidget(self.name)
        lay.addSpacing(10)
        lay.addWidget(hline())
        lay.addWidget(lab("Your copy", "fieldLabel"))
        lay.addWidget(lab(f"Saved on this computer in {store.workspace_file()}. Export a copy to back it up or to move it to "
                          "another computer, then import it there.", "hint"))
        row = QHBoxLayout()
        for text, fn in (("Export…", self.export), ("Import…", self.import_), ("Show folder", self.reveal)):
            row.addWidget(button(text, "bordered", fn))
        row.addStretch(1)
        lay.addLayout(row)
        lay.addSpacing(10)
        lay.addWidget(hline())
        lay.addWidget(lab("Start over", "fieldLabel"))
        lay.addWidget(lab("Go back to the original template. This deletes your changes.", "hint"))
        row = QHBoxLayout()
        row.addWidget(button("Reset to template", "danger", self.reset))
        row.addStretch(1)
        lay.addLayout(row)
        self.error = lab("", "error")
        self.error.hide()
        lay.addWidget(self.error)
        lay.addSpacing(8)
        actions = QHBoxLayout()
        actions.addStretch(1)
        actions.addWidget(button("Close", "quiet", self.reject))
        save = button("Save name", "", self.save_name)
        save.setDefault(True)
        actions.addWidget(save)
        lay.addLayout(actions)

    def save_name(self):
        name = self.name.text().strip()
        if not name:
            self.error.setText("Give your workspace a name.")
            self.error.show()
            return
        self.win.ws["name"] = name[:60]
        self.win.save()
        self.win.render_all()
        self.accept()

    def export(self):
        slug = "".join(c if c.isalnum() else "-" for c in self.win.ws["name"].lower()).strip("-") or "workspace"
        default = str(Path.home() / "Downloads" / f"{slug}-{date.today().isoformat()}.json")
        path, _ = QFileDialog.getSaveFileName(self, "Export workspace", default, "Workspace (*.json)")
        if path:
            try:
                store.export_to(self.win.ws, Path(path))
                self.win.toast("Exported.")
            except OSError as e:
                self.error.setText(f"Couldn't write the file: {e}")
                self.error.show()

    def import_(self):
        path, _ = QFileDialog.getOpenFileName(self, "Import workspace", str(Path.home()), "Workspace (*.json)")
        if not path:
            return
        try:
            ws = store.import_from(Path(path))
        except ValueError as e:
            self.error.setText(str(e))
            self.error.show()
            return
        n = sum(len(f["items"]) for f in ws["folders"])
        if self.win.confirm(f"Replace everything here with “{ws['name']}” ({len(ws['folders'])} folders, {n} items, "
                            f"{len(ws['materials'])} links)?"):
            self.win.replace_workspace(ws, "Imported.")
            self.accept()

    def reveal(self):
        QDesktopServices.openUrl(QUrl.fromLocalFile(str(store.data_dir())))

    def reset(self):
        if self.win.confirm("Reset to the template? Your folders, items and links will be replaced."):
            self.win.replace_workspace(store.from_template(), "Reset to the template.")
            self.accept()


def _text(s: str) -> str:
    import html
    return html.escape(s)


def _attr(s: str) -> str:
    import html
    return html.escape(s, quote=True)
