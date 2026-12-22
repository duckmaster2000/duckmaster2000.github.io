"""Editor dialogs (Developer mode)."""

from __future__ import annotations

from pathlib import Path

from PySide6.QtCore import Qt
from PySide6.QtWidgets import (QButtonGroup, QComboBox, QDialog, QFileDialog, QHBoxLayout, QLabel,
                               QLineEdit, QPlainTextEdit, QPushButton, QRadioButton,
                               QVBoxLayout, QWidget)

from . import store

NEW_FOLDER = "__new__"


def _label(text: str, obj: str = "fieldLabel") -> QLabel:
    lab = QLabel(text)
    lab.setObjectName(obj)
    lab.setWordWrap(True)
    return lab


class Sheet(QDialog):
    """Base: title, fields, error line, [Delete] … [Cancel] [Save]."""

    def __init__(self, title: str, parent=None, can_delete: bool = False):
        super().__init__(parent)
        self.setWindowTitle(title)
        self.setModal(True)
        self.deleted = False
        self.body = QVBoxLayout()
        self.body.setSpacing(6)
        head = _label(title, "sheetTitle")
        self.error = _label("", "error")
        self.error.hide()
        self.delete_btn = QPushButton("Delete")
        self.delete_btn.setObjectName("danger")
        self.delete_btn.clicked.connect(self._delete)
        cancel = QPushButton("Cancel")
        cancel.setObjectName("quiet")
        cancel.clicked.connect(self.reject)
        self.save_btn = QPushButton("Save")
        self.save_btn.setDefault(True)
        self.save_btn.clicked.connect(self._save)
        actions = QHBoxLayout()
        actions.addWidget(self.delete_btn)
        actions.addStretch(1)
        actions.addWidget(cancel)
        actions.addWidget(self.save_btn)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(24, 20, 24, 18)
        lay.setSpacing(12)
        lay.addWidget(head)
        lay.addLayout(self.body)
        lay.addWidget(self.error)
        lay.addSpacing(4)
        lay.addLayout(actions)
        # only now: showing a widget that has no parent yet opens it as its own window
        self.delete_btn.setVisible(can_delete)
        self.setMinimumWidth(520)

    def field(self, label: str, widget: QWidget, hint: str = "") -> QWidget:
        self.body.addSpacing(4)
        self.body.addWidget(_label(label))
        self.body.addWidget(widget)
        if hint:
            self.body.addWidget(_label(hint, "hint"))
        return widget

    def fail(self, message: str, focus: QWidget | None = None):
        self.error.setText(message)
        self.error.show()
        if focus is not None:
            focus.setFocus()

    def _save(self):
        if self.validate():
            self.accept()

    def _delete(self):
        self.deleted = True
        self.accept()

    def validate(self) -> bool:  # override
        return True


class FolderDialog(Sheet):
    def __init__(self, parent=None, name: str = "", editing: bool = False):
        super().__init__("Edit folder" if editing else "New folder", parent, can_delete=editing)
        self.name = self.field("Name", QLineEdit(name))
        self.name.setMaxLength(80)
        self.setMinimumWidth(380)

    def validate(self):
        if not self.name.text().strip():
            self.fail("Give the folder a name.", self.name)
            return False
        return True

    def value(self) -> str:
        return self.name.text().strip()[:80]


class ItemDialog(Sheet):
    """Add / edit a slide, YouTube video, recording, web page or Manim slideshow."""

    def __init__(self, ws: dict, parent=None, item: dict | None = None, folder_id: str | None = None):
        editing = bool(item and item.get("id"))  # an item without an id is a filled-in new one
        super().__init__("Edit item" if editing else "Add a slide or video", parent, can_delete=editing)
        self.item = item or {}
        t = self.item.get("type", "slide")

        # type pills
        self.types = QButtonGroup(self)
        pills = QHBoxLayout()
        pills.setSpacing(6)
        for key, label in store.TYPES.items():
            b = QRadioButton({"manim": "Manim"}.get(key, label))
            b.setObjectName("typePill")
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.setProperty("key", key)
            self.types.addButton(b)
            pills.addWidget(b)
            if key == t:
                b.setChecked(True)
        pills.addStretch(1)
        self.body.addWidget(_label("Type"))
        self.body.addLayout(pills)

        self.title = self.field("Title", QLineEdit(self.item.get("title", "")))
        self.title.setMaxLength(140)

        self.folder = QComboBox()
        for f in ws["folders"]:
            self.folder.addItem(f["name"], f["id"])
        self.folder.addItem("New folder…", NEW_FOLDER)
        idx = self.folder.findData(folder_id) if folder_id else 0
        self.folder.setCurrentIndex(max(0, idx) if ws["folders"] else self.folder.count() - 1)
        self.field("Folder", self.folder)
        self.new_folder = QLineEdit()
        self.new_folder.setPlaceholderText("New folder name")
        self.body.addWidget(self.new_folder)
        self.folder.currentIndexChanged.connect(self._sync_folder)

        # per-type fields
        # a plain box, not a QStackedWidget: that sizes itself to its tallest page, which left big
        # gaps on the short pages
        self.stack = QWidget()
        stack_lay = QVBoxLayout(self.stack)
        stack_lay.setContentsMargins(0, 0, 0, 0)
        self.pages = {}
        for key in store.TYPES:
            page = QWidget()
            v = QVBoxLayout(page)
            v.setContentsMargins(0, 0, 0, 0)
            v.setSpacing(6)
            self.pages[key] = (page, v)
            stack_lay.addWidget(page)
        self.body.addWidget(self.stack)

        v = self.pages["slide"][1]
        self.slide_body = QPlainTextEdit(self.item.get("body", "") if t == "slide" else "")
        self.slide_body.setMinimumHeight(130)
        v.addWidget(_label("Slide text"))
        v.addWidget(self.slide_body)
        v.addWidget(_label("Leave a blank line between paragraphs. Start a line with “## ” for a subheading, “- ” for a "
                           "bullet or “1. ” for a numbered list. **bold** and `code` work too.", "hint"))
        v.addWidget(_label("Image (optional): a file on this computer or a web address"))
        self.slide_image = QLineEdit(self.item.get("image", "") if t == "slide" else "")
        v.addLayout(self._with_browse(self.slide_image, "Choose image", "Images (*.png *.jpg *.jpeg *.gif *.webp)"))

        v = self.pages["youtube"][1]
        v.addWidget(_label("YouTube link"))
        self.youtube = QLineEdit(self.item.get("url", "") if t == "youtube" else "")
        self.youtube.setPlaceholderText("https://www.youtube.com/watch?v=…")
        v.addWidget(self.youtube)
        v.addWidget(_label("Opens in your browser. A link with a start time (…&t=90) starts there.", "hint"))

        v = self.pages["video"][1]
        v.addWidget(_label("Video file on this computer"))
        self.video_path = QLineEdit(self.item.get("path", "") if t == "video" else "")
        v.addLayout(self._with_browse(self.video_path, "Choose recording", "Videos (*.mp4 *.mov *.m4v *.webm *.mkv)"))
        v.addWidget(_label("Or a link to a video file (optional)"))
        self.video_url = QLineEdit(self.item.get("url", "") if t == "video" else "")
        v.addWidget(self.video_url)
        v.addWidget(_label("Plays in your video player, with sound.", "hint"))

        v = self.pages["link"][1]
        v.addWidget(_label("Address"))
        self.link = QLineEdit(self.item.get("url", "") if t == "link" else "")
        self.link.setPlaceholderText("https://…")
        v.addWidget(self.link)
        v.addWidget(_label("Opens in your browser.", "hint"))

        v = self.pages["manim"][1]
        v.addWidget(_label("Slideshow folder"))
        self.manim = QLineEdit(self.item.get("url", "") if t == "manim" else "")
        self.manim.setPlaceholderText("manim/linear_regression")
        v.addLayout(self._with_browse(self.manim, "Choose slideshow folder", None, folder=True))
        v.addWidget(_label("A lecture rendered by Manim Teaching: its rendered/<lecture> folder, which holds manifest.json.",
                           "hint"))

        self.notes = self.field("Notes (optional)", QPlainTextEdit(self.item.get("notes", "")))
        self.notes.setFixedHeight(70)

        self.types.buttonToggled.connect(lambda *_: self._sync_type())
        self._sync_type()
        self._sync_folder()
        self.title.setFocus()
        self.result_item: dict | None = None
        self.result_folder: str | None = None
        self.result_new_folder: str = ""

    def _with_browse(self, edit: QLineEdit, caption: str, filt: str | None, folder: bool = False):
        row = QHBoxLayout()
        row.addWidget(edit, 1)
        b = QPushButton("Choose…")
        b.setObjectName("bordered")

        def pick():
            if folder:
                path = QFileDialog.getExistingDirectory(self, caption, str(store.ROOT))
            else:
                path, _ = QFileDialog.getOpenFileName(self, caption, str(Path.home()), filt or "")
            if path:
                p = Path(path)
                try:  # keep paths inside the app folder relative, so the app folder can move
                    path = str(p.relative_to(store.ROOT))
                except ValueError:
                    pass
                edit.setText(path)
                if not self.title.text().strip() and not folder:
                    self.title.setText(p.stem.replace("_", " ").replace("-", " ").strip())

        b.clicked.connect(pick)
        row.addWidget(b)
        return row

    def type_key(self) -> str:
        b = self.types.checkedButton()
        return b.property("key") if b else "slide"

    def _sync_type(self):
        for key, (page, _) in self.pages.items():
            page.setVisible(key == self.type_key())
        self.stack.adjustSize()
        self.adjustSize()

    def _sync_folder(self):
        self.new_folder.setVisible(self.folder.currentData() == NEW_FOLDER)

    def validate(self) -> bool:
        t = self.type_key()
        title = self.title.text().strip()
        if not title:
            return self._no("Give it a title.", self.title)
        folder = self.folder.currentData()
        if folder == NEW_FOLDER and not self.new_folder.text().strip():
            return self._no("Name the new folder.", self.new_folder)
        item = {"id": self.item.get("id") or store.new_id(), "type": t, "title": title[:140],
                "notes": self.notes.toPlainText().strip()[:4000]}
        if t == "slide":
            item["body"] = self.slide_body.toPlainText()[:8000]
            item["image"] = self.slide_image.text().strip()
            img = item["image"]
            if img and not store.safe_url(img) and not store.resolve_folder(img).is_file():
                return self._no("The image isn't a file on this computer or a web address.", self.slide_image)
            if img and store.safe_url(img) and not store.resolve_folder(img).is_file():
                item["image"] = store.safe_url(img)
        elif t == "youtube":
            if not store.youtube_info(self.youtube.text()):
                return self._no("That doesn’t look like a YouTube video link.", self.youtube)
            item["url"] = store.safe_url(self.youtube.text())
        elif t == "video":
            path, url = self.video_path.text().strip(), self.video_url.text().strip()
            if not path and not url:
                return self._no("Choose a video file, or paste a link to one.", self.video_path)
            if path and not store.resolve_folder(path).is_file():
                return self._no("That video file doesn't exist.", self.video_path)
            if url and not store.safe_url(url):
                return self._no("The video link doesn’t look like a web address.", self.video_url)
            item["path"], item["url"] = path, store.safe_url(url) or ""
        elif t == "link":
            if not store.safe_url(self.link.text()):
                return self._no("That doesn’t look like a web address.", self.link)
            item["url"] = store.safe_url(self.link.text())
        elif t == "manim":
            folder_path = store.manim_folder(self.manim.text())
            if not folder_path:
                return self._no("Choose the folder that holds the slideshow’s manifest.json.", self.manim)
            try:
                store.load_manifest(folder_path)
            except ValueError as e:
                return self._no(f"No slideshow there. {e}", self.manim)
            item["url"] = folder_path
        self.result_item = item
        self.result_folder = folder
        self.result_new_folder = self.new_folder.text().strip()[:80]
        return True

    def _no(self, msg: str, w: QWidget) -> bool:
        self.fail(msg, w)
        return False


class MaterialDialog(Sheet):
    def __init__(self, ws: dict, parent=None, material: dict | None = None):
        super().__init__("Edit link" if material else "Add a link", parent, can_delete=bool(material))
        m = material or {}
        self.url = self.field("Address", QLineEdit(m.get("url", "")))
        self.url.setPlaceholderText("https://…")
        self.title = self.field("Title", QLineEdit(m.get("title", "")))
        self.category = QComboBox()
        self.category.setEditable(True)
        cats = []
        for x in ws["materials"]:
            if x["category"] not in cats:
                cats.append(x["category"])
        self.category.addItems(cats)
        self.category.setCurrentText(m.get("category", ""))
        self.category.lineEdit().setPlaceholderText("Courses, Books, …")
        self.field("Category", self.category)
        self.note = self.field("Note (optional)", QPlainTextEdit(m.get("note", "")))
        self.note.setFixedHeight(60)
        self.result_material: dict | None = None
        self.url.setFocus()

    def validate(self):
        url = store.safe_url(self.url.text())
        if not url:
            self.fail("That doesn’t look like a web address.", self.url)
            return False
        self.result_material = {
            "title": self.title.text().strip()[:140] or store.host_of(url),
            "url": url,
            "category": self.category.currentText().strip()[:60] or "General",
            "note": self.note.toPlainText().strip()[:400],
        }
        return True
