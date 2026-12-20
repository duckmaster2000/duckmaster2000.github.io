"""What the viewer shows: slides, Manim slideshows, and preview cards for
YouTube videos, web pages and recordings (those open in the browser / video player)."""

from __future__ import annotations

import html
import os
import re
import threading
import time
from collections import OrderedDict
from pathlib import Path

import av
import shiboken6
from PySide6.QtCore import QObject, QPointF, QRectF, QSize, Qt, QTimer, QUrl, Signal, Slot
from PySide6.QtGui import (QAbstractTextDocumentLayout, QColor, QDesktopServices, QFont, QImage, QPainter, QPalette,
                           QPen, QTextDocument)
from PySide6.QtNetwork import QNetworkAccessManager, QNetworkReply, QNetworkRequest
from PySide6.QtWidgets import (QComboBox, QHBoxLayout, QLabel, QPushButton, QSizePolicy,
                               QVBoxLayout, QWidget)

from . import store
from .style import C, serif_family


# ---------------------------------------------------------------- helpers


def frame_to_qimage(frame) -> QImage:
    rgb = frame.reformat(format="rgb24")
    plane = rgb.planes[0]
    return QImage(bytes(plane), rgb.width, rgb.height, plane.line_size, QImage.Format.Format_RGB888).copy()


def first_frame(path: str) -> QImage | None:
    try:
        with av.open(path) as c:
            for frame in c.decode(video=0):
                return frame_to_qimage(frame)
    except Exception:  # noqa: BLE001  (any unreadable file: no preview)
        return None
    return None


class _MainThread(QObject):
    """Runs callables sent from worker threads on the main (GUI) thread."""
    call = Signal(object)

    def __init__(self):
        super().__init__()
        self.call.connect(self._run)  # receiver lives on the main thread, so this is queued

    @Slot(object)
    def _run(self, fn):
        fn()


_main_thread: _MainThread | None = None


def first_frame_async(path: str, done, owner: QObject) -> None:
    """Decode a video's first frame in a worker thread, so a big file or a slow disk doesn't
    freeze the window, then call done(QImage) on the main thread unless `owner` is gone."""
    global _main_thread
    if _main_thread is None:
        _main_thread = _MainThread()
    try:
        key = f"file:{path}:{os.stat(path).st_mtime_ns}"
    except OSError:
        return
    cached = _images.get(key)
    if cached is not None:
        _images.move_to_end(key)
        done(cached)
        return
    poster = _main_thread

    def work():
        img = first_frame(path)
        if img is None:
            return

        def deliver():
            _images[key] = img
            while len(_images) > 64:
                _images.popitem(last=False)
            if shiboken6.isValid(owner):
                done(img)
        poster.call.emit(deliver)

    threading.Thread(target=work, name="first-frame", daemon=True).start()


def fit_rect(img_w: int, img_h: int, box: QRectF) -> QRectF:
    if img_w <= 0 or img_h <= 0:
        return box
    s = min(box.width() / img_w, box.height() / img_h)
    w, h = img_w * s, img_h * s
    return QRectF(box.x() + (box.width() - w) / 2, box.y() + (box.height() - h) / 2, w, h)


_net: QNetworkAccessManager | None = None


_images: OrderedDict[str, QImage] = OrderedDict()  # downloaded images, most recent last


def fetch_image(url: str, done, owner: QObject) -> None:
    """Download an image in the background and call done(QImage) on success, unless `owner`
    has been deleted by then (the user moved on). Recent images come from memory at once."""
    global _net
    cached = _images.get(url)
    if cached is not None:
        _images.move_to_end(url)
        done(cached)
        return
    if _net is None:
        _net = QNetworkAccessManager()
    reply = _net.get(QNetworkRequest(QUrl(url)))

    def finished():
        try:
            if reply.error() != QNetworkReply.NetworkError.NoError:
                return
            img = QImage()
            if not img.loadFromData(bytes(reply.readAll())):
                return
            _images[url] = img
            while len(_images) > 64:
                _images.popitem(last=False)
            if shiboken6.isValid(owner):
                done(img)
        finally:
            reply.deleteLater()

    reply.finished.connect(finished)


class Stage(QWidget):
    """Keeps its single child at 16:9, centred."""

    def __init__(self, child: QWidget, parent=None):
        super().__init__(parent)
        self.child = child
        child.setParent(self)
        self.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Expanding)
        self.setMinimumSize(320, 180)

    def sizeHint(self):
        return QSize(800, 450)

    def resizeEvent(self, e):
        w, h = self.width(), self.height()
        cw = min(w, int(h * 16 / 9))
        ch = int(cw * 9 / 16)
        self.child.setGeometry((w - cw) // 2, (h - ch) // 2, cw, ch)


# ---------------------------------------------------------------- slide


def _inline(text: str) -> str:
    out = []
    for part in re.split(r"(`[^`]+`|\*\*[^*]+\*\*)", text):
        if not part:
            continue
        if len(part) > 2 and part[0] == part[-1] == "`":
            out.append(f"<code>{html.escape(part[1:-1])}</code>")
        elif len(part) > 4 and part.startswith("**") and part.endswith("**"):
            out.append(f"<b>{html.escape(part[2:-2])}</b>")
        else:
            out.append(html.escape(part))
    return "".join(out)


def slide_html(body: str) -> str:
    """Blank line = paragraph break, "## " subheading, "- " bullets, "1. " numbered, **bold**, `code`."""
    blocks, kind, buf = [], None, []

    def flush():
        nonlocal kind, buf
        if not buf:
            return
        if kind == "p":
            blocks.append("<p>" + "<br>".join(buf) + "</p>")
        else:
            blocks.append(f"<{kind}>" + "".join(f"<li>{x}</li>" for x in buf) + f"</{kind}>")
        kind, buf = None, []

    for raw in (body or "").replace("\r", "").split("\n"):
        line = raw.strip()
        if not line:
            flush()
            continue
        h = re.match(r"^#{1,3}\s+(.*)$", line)  # the slide title is the only top heading; any # level is a subheading
        if h:
            flush()
            blocks.append(f"<h2>{_inline(h.group(1))}</h2>")
            continue
        b = re.match(r"^[-*•]\s+(.*)$", line)
        n = re.match(r"^\d+[.)]\s+(.*)$", line)
        want = "ul" if b else "ol" if n else "p"
        if want != kind:
            flush()
            kind = want
        buf.append(_inline((b or n).group(1) if (b or n) else line))
    flush()
    return "".join(blocks)


class SlideView(QWidget):
    """A paper-coloured 16:9 slide. Text shrinks until it fits."""

    def __init__(self, item: dict, parent=None):
        super().__init__(parent)
        self.title = item.get("title", "")
        self.body = slide_html(item.get("body", ""))
        self.image: QImage | None = None
        src = item.get("image") or ""
        if src:
            p = store.resolve_folder(src) if not re.match(r"^https?://", src) else None
            if p is not None and p.is_file():
                img = QImage(str(p))
                self.image = img if not img.isNull() else None
            elif store.safe_url(src):
                fetch_image(store.safe_url(src), self._got_image, self)

    def _got_image(self, img: QImage):
        self.image = img
        self.update()

    def _document(self, width: float, scale: float) -> QTextDocument:
        w = self.width()
        body_px = max(9.0, w * 0.0215 * scale)
        title_px = max(14.0, w * 0.042 * scale)
        doc = QTextDocument()
        doc.setDocumentMargin(0)
        doc.setDefaultStyleSheet(
            f"body {{ color: {C['paper_ink']}; }}"
            f"h1 {{ font-family: '{serif_family()}'; font-size: {title_px:.1f}px; font-weight: 600; margin: 0 0 {title_px * 0.6:.1f}px 0; }}"
            f"h2 {{ font-family: '{serif_family()}'; font-size: {body_px * 1.18:.1f}px; font-weight: 600; margin: {body_px * 0.6:.1f}px 0 {body_px * 0.4:.1f}px 0; }}"
            f"p {{ margin: 0 0 {body_px * 0.7:.1f}px 0; }}"
            f"ul, ol {{ margin: 0 0 {body_px * 0.7:.1f}px 0; -qt-list-indent: 1; }}"
            f"li {{ margin-bottom: {body_px * 0.3:.1f}px; }}"
            f"code {{ font-family: Menlo, Consolas, monospace; background: #e9e3d6; }}"
        )
        f = QFont(self.font())
        f.setPixelSize(int(round(body_px)))
        doc.setDefaultFont(f)
        doc.setHtml(f"<h1>{html.escape(self.title)}</h1>{self.body}")
        doc.setTextWidth(width)
        return doc

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        r = QRectF(self.rect())
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(C["paper"]))
        p.drawRoundedRect(r, 8, 8)
        pad_x, pad_y = r.width() * 0.075, r.width() * 0.065
        inner = r.adjusted(pad_x, pad_y, -pad_x, -pad_y)
        text_rect = QRectF(inner)
        if self.image is not None:
            img_w = inner.width() * 0.42
            text_rect.setWidth(inner.width() - img_w - r.width() * 0.04)
            img_box = QRectF(inner.right() - img_w, inner.top(), img_w, inner.height())
            p.drawImage(fit_rect(self.image.width(), self.image.height(), img_box), self.image)
        scale = 1.0
        doc = self._document(text_rect.width(), scale)
        while doc.size().height() > text_rect.height() and scale > 0.5:
            scale -= 0.05
            doc = self._document(text_rect.width(), scale)
        p.translate(text_rect.topLeft())
        p.setClipRect(QRectF(0, 0, text_rect.width(), text_rect.height()))
        # Paint with dark ink: the app palette's Text colour is light (for the dark UI), and
        # QTextDocument falls back to it for any text without an explicit colour.
        ctx = QAbstractTextDocumentLayout.PaintContext()
        ctx.palette.setColor(QPalette.ColorRole.Text, QColor(C["paper_ink"]))
        doc.documentLayout().draw(p, ctx)
        p.end()


# ---------------------------------------------------------------- preview card


class PreviewCard(QWidget):
    """Picture (thumbnail / first frame) with a caption; click to open."""

    def __init__(self, caption: str, open_target: QUrl, image_url: str | None = None,
                 local_video: str | None = None, parent=None):
        super().__init__(parent)
        self.caption = caption
        self.target = open_target
        self.image: QImage | None = None
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        if image_url:
            fetch_image(image_url, self._got, self)
        elif local_video:
            first_frame_async(local_video, self._got, self)

    def _got(self, img: QImage):
        self.image = img
        self.update()

    def mouseReleaseEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton:
            QDesktopServices.openUrl(self.target)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        r = QRectF(self.rect())
        p.setPen(QPen(QColor(C["line"]), 1))
        p.setBrush(QColor(C["sunken"]))
        p.drawRoundedRect(r.adjusted(0.5, 0.5, -0.5, -0.5), 8, 8)
        if self.image is not None and not self.image.isNull():
            p.save()
            p.setClipRect(r.adjusted(1, 1, -1, -1))
            ir = self.image.rect()
            # cover the stage
            s = max(r.width() / ir.width(), r.height() / ir.height())
            w, h = ir.width() * s, ir.height() * s
            p.drawImage(QRectF(r.center().x() - w / 2, r.center().y() - h / 2, w, h), self.image)
            p.fillRect(r, QColor(0, 0, 0, 90))
            p.restore()
        # play / open badge
        c = r.center()
        rad = min(r.width(), r.height()) * 0.09
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(236, 233, 227, 235))
        p.drawEllipse(c, rad, rad)
        p.setBrush(QColor(C["bg"]))
        tri = [QPointF(c.x() - rad * 0.32, c.y() - rad * 0.45), QPointF(c.x() - rad * 0.32, c.y() + rad * 0.45),
               QPointF(c.x() + rad * 0.48, c.y())]
        p.drawPolygon(tri)
        # caption
        f = QFont(self.font())
        f.setPixelSize(max(12, int(r.width() * 0.02)))
        p.setFont(f)
        p.setPen(QColor(C["ink"]))
        p.drawText(r.adjusted(0, c.y() + rad * 1.4, 0, 0).translated(0, 0), Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignTop,
                   self.caption)
        p.end()


class Message(QWidget):
    def __init__(self, text: str, detail: str = "", parent=None):
        super().__init__(parent)
        lay = QVBoxLayout(self)
        lay.addStretch(1)
        for t, cls in ((text, "msg"), (detail, "faint")):
            if t:
                lab = QLabel(t)
                lab.setObjectName(cls)
                lab.setWordWrap(True)
                lab.setAlignment(Qt.AlignmentFlag.AlignCenter)
                lay.addWidget(lab)
        lay.addStretch(1)
        self.setObjectName("message")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)


# ---------------------------------------------------------------- Manim slideshow


class _Signals(QObject):
    frame = Signal(int, QImage)        # token, image
    done = Signal(int)                 # token: clip finished playing
    failed = Signal(int, str)


class Screen(QWidget):
    """Draws the current frame, letterboxed."""

    clicked = Signal()

    def __init__(self, bg: str, parent=None):
        super().__init__(parent)
        self.bg = QColor(bg)
        self.image: QImage | None = None
        self.hint = ""  # drawn over the frame, e.g. before the first step
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def set_hint(self, text: str):
        if text != self.hint:
            self.hint = text
            self.update()

    def set_image(self, img: QImage):
        self.image = img
        self.update()

    def mouseReleaseEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton:
            self.clicked.emit()

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        p.fillRect(self.rect(), self.bg)
        if self.image is not None:
            p.drawImage(fit_rect(self.image.width(), self.image.height(), QRectF(self.rect())), self.image)
        if self.hint:
            f = QFont(self.font())
            f.setPixelSize(max(12, min(16, self.height() // 28)))
            p.setFont(f)
            p.setPen(QColor(255, 255, 255, 150))
            p.drawText(QRectF(self.rect()).adjusted(0, 0, 0, -self.height() * 0.06),
                       Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignBottom, self.hint)
        p.end()


class ProgressBar(QWidget):
    seek = Signal(float)  # 0..1

    def __init__(self, parent=None):
        super().__init__(parent)
        self.fraction = 0.0
        self.ticks: list[float] = []
        self.setFixedHeight(16)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setToolTip("Jump to a point in the lecture")

    def set_fraction(self, f: float):
        self.fraction = max(0.0, min(1.0, f))
        self.update()

    def mouseReleaseEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton and self.width() > 0:
            self.seek.emit(max(0.0, min(1.0, e.position().x() / self.width())))

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        h = 6 if self.underMouse() else 4
        track = QRectF(0, (self.height() - h) / 2, self.width(), h)
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(C["line"]))
        p.drawRoundedRect(track, 2, 2)
        p.setBrush(QColor(C["accent"]))
        p.drawRoundedRect(QRectF(track.x(), track.y(), track.width() * self.fraction, h), 2, 2)
        p.setPen(QPen(QColor(C["bg"]), 1))
        for t in self.ticks:
            x = round(t * self.width()) + 0.5
            p.drawLine(QPointF(x, track.top()), QPointF(x, track.bottom()))
        p.end()

    def enterEvent(self, e):
        self.update()

    def leaveEvent(self, e):
        self.update()


class _FrameCache:
    """Last frame of recently played clips, shared with worker threads."""

    def __init__(self, size: int = 24):
        self.size = size
        self.lock = threading.Lock()
        self.frames: OrderedDict[int, QImage] = OrderedDict()

    def get(self, i: int) -> QImage | None:
        with self.lock:
            img = self.frames.get(i)
            if img is not None:
                self.frames.move_to_end(i)
            return img

    def put(self, i: int, img: QImage) -> None:
        with self.lock:
            self.frames[i] = img
            self.frames.move_to_end(i)
            while len(self.frames) > self.size:
                self.frames.popitem(last=False)


def _play_clip(i: int, path: str, sig: "_Signals", cache: _FrameCache, token: int, stop: threading.Event):
    """Decode clip i in real time, emitting each frame. Runs in a worker thread."""
    last = None
    try:
        with av.open(path) as c:
            t0 = time.monotonic()
            for frame in c.decode(video=0):
                if stop.is_set():
                    return
                img = frame_to_qimage(frame)
                last = img
                delay = (frame.time or 0) - (time.monotonic() - t0)
                if delay > 0 and stop.wait(delay):
                    return
                sig.frame.emit(token, img)
    except Exception as e:  # noqa: BLE001  (missing or broken clip)
        if not stop.is_set():
            sig.failed.emit(token, f"Couldn't play clip {i:03d}: {e}")
        return
    if last is not None:
        cache.put(i, last)
    if not stop.is_set():
        sig.done.emit(token)


def _rest_frame(i: int, path: str, at_end: bool, sig: "_Signals", cache: _FrameCache, token: int,
                stop: threading.Event):
    """Emit the first (or last) frame of clip i. Runs in a worker thread."""
    img = cache.get(i) if at_end else None
    if img is None:
        try:
            with av.open(path) as c:
                last = None
                for frame in c.decode(video=0):
                    if stop.is_set():
                        return
                    last = frame
                    if not at_end:
                        break
                if last is not None:
                    img = frame_to_qimage(last)
                    if at_end:
                        cache.put(i, img)
        except Exception as e:  # noqa: BLE001
            if not stop.is_set():
                sig.failed.emit(token, f"Couldn't open clip {i:03d}: {e}")
            return
    if img is not None and not stop.is_set():
        sig.frame.emit(token, img)


class _Decoder:
    """One background thread per player. Only the newest request runs: submitting a request
    stops the one in progress (at its next frame) and drops any that were still waiting."""

    def __init__(self):
        self.cond = threading.Condition()
        self.pending = None          # (fn, args, stop) waiting to run
        self.running_stop: threading.Event | None = None
        self.closed = False
        self.thread = threading.Thread(target=self._loop, name="manim-decoder", daemon=True)
        self.thread.start()

    def submit(self, fn, args: tuple, stop: threading.Event) -> None:
        with self.cond:
            if self.pending is not None:
                self.pending[2].set()
            if self.running_stop is not None:
                self.running_stop.set()
            self.pending = (fn, args, stop)
            self.cond.notify()

    def close(self, wait: float = 0.0) -> None:
        with self.cond:
            self.closed = True
            if self.pending is not None:
                self.pending[2].set()
                self.pending = None
            if self.running_stop is not None:
                self.running_stop.set()
            self.cond.notify()
        if wait > 0:
            self.thread.join(wait)

    def alive(self) -> bool:
        return self.thread.is_alive()

    def _loop(self) -> None:
        while True:
            with self.cond:
                while self.pending is None and not self.closed:
                    self.cond.wait()
                if self.closed:
                    return
                fn, args, stop = self.pending
                self.pending = None
                self.running_stop = stop
            if not stop.is_set():
                fn(*args, stop)
            with self.cond:
                self.running_stop = None


def pick_variant(folder: Path, variants: dict) -> str:
    """The copy to play: the sharpest one up to 720p (software decoding keeps up with it), else the smallest.

    Manim Teaching's high-quality renders list 1080p60 first and add a 720p30 copy for exactly this.
    """
    def height(k):
        h = variants[k].get("height")
        return h if isinstance(h, int) and not isinstance(h, bool) and h > 0 else 10 ** 6

    have = [k for k in variants if (folder / str(variants[k].get("dir", "")).strip("/")).is_dir()] or list(variants)
    small = [k for k in have if height(k) <= 720]
    return max(small, key=height) if small else min(have, key=height)


class ManimPlayer(QWidget):
    """Plays a lecture rendered by Manim Teaching: one clip per slide (variant dir/NNN.mp4).

    `pos` = slides played. At rest the screen shows the last frame of clip pos-1
    (or the first frame of clip 0). Clips are decoded with PyAV in a thread.
    """

    def __init__(self, item: dict, parent=None):
        super().__init__(parent)
        self.manifest, self.folder = store.load_manifest(item["url"])  # raises ValueError
        m = self.manifest
        self.n = len(m["slides"])
        self.variant = pick_variant(self.folder, m["variants"])
        self.clip_dir = self.folder / str(m["variants"][self.variant].get("dir", "")).strip("/")
        bg = m.get("background") if isinstance(m.get("background"), str) and re.fullmatch(r"#[0-9a-fA-F]{3,8}", m.get("background", "")) else "#000000"
        self.pos = 0
        self.token = 0
        self.playing = False
        self.cache = _FrameCache()  # last frame of each recently played clip
        self.decoder: _Decoder | None = None
        self.sig = _Signals()
        self.sig.frame.connect(self._on_frame)
        self.sig.done.connect(self._on_done)
        self.sig.failed.connect(self._on_failed)

        self.screen = Screen(bg)
        self.screen.clicked.connect(self.next)
        self.progress = ProgressBar()
        self.progress.ticks = [b["slide"] / self.n for b in m["beats"]]
        self.progress.seek.connect(lambda f: self.jump_to(min(self.n - 1, int(f * self.n))))
        self.back_btn = QPushButton("← Back")
        self.next_btn = QPushButton("Play next →")
        for b in (self.back_btn, self.next_btn):
            b.setObjectName("quiet")
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.back_btn.clicked.connect(self.back)
        self.next_btn.clicked.connect(self.next)
        self.info = QLabel()
        self.info.setObjectName("muted")
        self.beats = QComboBox()
        self.beats.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.beats.setMaximumWidth(300)
        self.beats.setToolTip("Jump to a section")
        self.beat_list = list(m["beats"])
        for b in self.beat_list:
            self.beats.addItem(b.get("title") or f"Section {b.get('index', 0) + 1}")
        self.beats.activated.connect(lambda i: self.jump_to(self.beat_list[i]["slide"]))

        self.stage = Stage(self.screen)
        row = QHBoxLayout()
        row.setContentsMargins(0, 0, 0, 0)
        row.addWidget(self.back_btn)
        row.addWidget(self.next_btn)
        row.addSpacing(6)
        row.addWidget(self.info)
        row.addStretch(1)
        row.addWidget(self.beats)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(6)
        lay.addWidget(self.stage, 1)
        lay.addWidget(self.progress)
        lay.addLayout(row)
        # only now: showing a widget that has no parent yet opens it as its own window
        self.beats.setVisible(bool(self.beat_list))
        self.show_at(0)

    # -- clips
    # Clips decode on one _Decoder thread. A job never touches this widget: it gets the clip path,
    # the signal object, a stop event and a token, and the main thread drops results whose
    # token is stale. Signals cross threads as queued events, so slots run on the main thread.
    def clip(self, i: int) -> str:
        return str(self.clip_dir / f"{i:03d}.mp4")

    def _start(self, target, *args):
        self.token += 1
        if self.decoder is None or self.decoder.closed:
            self.decoder = _Decoder()
        self.decoder.submit(target, (*args, self.sig, self.cache, self.token), threading.Event())

    def _start_play(self, i: int):
        self._start(_play_clip, i, self.clip(i))

    def _start_rest(self, i: int, at_end: bool):
        self._start(_rest_frame, i, self.clip(i), at_end)

    def _on_frame(self, token: int, img: QImage):
        if token == self.token:
            self.screen.set_image(img)

    def _on_done(self, token: int):
        if token == self.token:
            self.playing = False
            self._update()

    def _on_failed(self, token: int, msg: str):
        if token == self.token:
            self.playing = False
            self.info.setText(msg)

    # -- navigation (same rules as Manim Teaching's player)
    def show_at(self, p: int):
        """Rest after `p` slides, without playing."""
        self.pos = max(0, min(p, self.n))
        self.playing = False
        if self.pos > 0:
            self._start_rest(self.pos - 1, True)
        else:
            self._start_rest(0, False)
        self._update()

    def next(self) -> bool:
        """Play the next clip; during an animation, jump to its end. False at the very end."""
        if self.playing:
            self.show_at(self.pos)
            return True
        if self.pos >= self.n:
            return False
        self.playing = True
        self._start_play(self.pos)
        self.pos += 1
        self._update()
        return True

    def back(self) -> bool:
        """Step back one slide (during an animation: back to where it started). False at the start."""
        if self.pos == 0:
            return False
        self.show_at(self.pos - 1)
        return True

    def jump_to(self, slide: int):
        self.show_at(slide)
        self.next()

    def _beat_of(self, slide_index: int):
        s = self.manifest["slides"][slide_index] if 0 <= slide_index < self.n else {}
        for i, b in enumerate(self.beat_list):
            if b.get("index") == s.get("beat"):
                return i, b
        return None, None

    def _update(self):
        self.progress.set_fraction(self.pos / self.n)
        bi, b = self._beat_of(max(0, self.pos - 1))
        # the section menu already names the section; name it here only when there is no menu
        title = b.get("title") if b and not self.beat_list else None
        self.info.setText(f"Slide {max(self.pos, 1)} of {self.n}" + (f"  ·  {title}" if title else ""))
        self.screen.set_hint("Click or press → to start" if self.pos == 0 and not self.playing else "")
        if bi is not None:
            self.beats.blockSignals(True)
            self.beats.setCurrentIndex(bi)
            self.beats.blockSignals(False)
        self.back_btn.setEnabled(self.pos > 0)
        self.next_btn.setEnabled(self.pos < self.n or self.playing)
        self.next_btn.setText("End" if self.pos >= self.n and not self.playing else "Play next →")

    def stop(self, wait: float = 0.0):
        """Stop decoding and end the decoder thread. With wait > 0, wait up to that many seconds
        for it (used when the app closes, so nothing is mid-decode at interpreter shutdown)."""
        self.token += 1
        self.playing = False
        if self.decoder is not None:
            self.decoder.close(wait)

    def busy(self) -> bool:
        """True while a clip is playing or a frame is being decoded."""
        d = self.decoder
        if d is None:
            return False
        with d.cond:
            return d.pending is not None or d.running_stop is not None
