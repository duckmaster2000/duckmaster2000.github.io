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
from PySide6.QtCore import QEvent, QObject, QPointF, QRectF, QSettings, QSize, Qt, QTimer, QUrl, Signal, Slot
from PySide6.QtGui import (QAbstractTextDocumentLayout, QColor, QDesktopServices, QFont, QImage, QPainter, QPalette,
                           QPen, QTextDocument)
from PySide6.QtNetwork import QNetworkAccessManager, QNetworkReply, QNetworkRequest
from PySide6.QtWidgets import (QComboBox, QDialog, QHBoxLayout, QLabel, QLineEdit, QListWidget, QListWidgetItem,
                               QPushButton, QSizePolicy,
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
#
# Same navigation as Manim Teaching's own player. `pos` = slides played, at rest. Next plays clip
# `pos` forward; Back plays clip `pos-1` BACKWARDS, decoded on the fly (the clips are packaged
# with short closed GOPs, so any stretch can be decoded on its own). A key during an animation
# never waits for it:
#
#     next  while playing forward   -> skip to its end and start the next clip
#     next  while playing backward  -> turn around and play forward from here
#     back  while playing forward   -> turn around and play backward from here
#     back  while playing backward  -> skip to its start and reverse the clip before


class _Signals(QObject):
    frame = Signal(int, QImage, float)  # token, image, its time in the clip
    done = Signal(int)                  # token: clip finished playing
    failed = Signal(int, str)
    preview = Signal(int, QImage)       # slide index, its end state (for the presenter view)


class Screen(QWidget):
    """Draws the current frame, letterboxed. Can go black, and says when it is paused."""

    clicked = Signal()

    def __init__(self, bg: str, parent=None):
        super().__init__(parent)
        self.bg = QColor(bg)
        self.image: QImage | None = None
        self.hint = ""  # drawn over the frame, e.g. before the first step
        self.black = False
        self.paused = False
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def set_hint(self, text: str):
        if text != self.hint:
            self.hint = text
            self.update()

    def set_image(self, img: QImage | None):
        self.image = img
        self.update()

    def set_state(self, black: bool, paused: bool):
        if (black, paused) != (self.black, self.paused):
            self.black, self.paused = black, paused
            self.update()

    def mouseReleaseEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton:
            self.clicked.emit()

    def paintEvent(self, e):
        p = QPainter(self)
        if self.black:
            p.fillRect(self.rect(), QColor("#000000"))
            p.end()
            return
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        p.fillRect(self.rect(), self.bg)
        if self.image is not None:
            p.drawImage(fit_rect(self.image.width(), self.image.height(), QRectF(self.rect())), self.image)
        f = QFont(self.font())
        f.setPixelSize(max(12, min(16, self.height() // 28)))
        p.setFont(f)
        if self.hint:
            p.setPen(QColor(255, 255, 255, 150))
            p.drawText(QRectF(self.rect()).adjusted(0, 0, 0, -self.height() * 0.06),
                       Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignBottom, self.hint)
        if self.paused:
            p.setPen(QColor(255, 255, 255, 190))
            p.drawText(QRectF(self.rect()).adjusted(14, 10, 0, 0),
                       Qt.AlignmentFlag.AlignLeft | Qt.AlignmentFlag.AlignTop, "Paused")
        p.end()


class ProgressBar(QWidget):
    seek = Signal(float)  # 0..1

    def __init__(self, parent=None):
        super().__init__(parent)
        self.fraction = 0.0
        self.ticks: list[float] = []
        self.setFixedHeight(16)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setToolTip("Jump to a point in the lecture (near a mark: the start of that section)")

    def set_fraction(self, f: float):
        f = max(0.0, min(1.0, f))
        if f != self.fraction:
            self.fraction = f
            self.update()

    def mouseReleaseEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton and self.width() > 0:
            x = e.position().x()
            for t in self.ticks:  # within 6 px of a section mark: snap to it
                if abs(t * self.width() - x) < 6:
                    self.seek.emit(t)
                    return
            self.seek.emit(max(0.0, min(1.0, x / self.width())))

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
    """Start and end frames of recently shown clips, shared with worker threads.
    Key i = the last frame of clip i, -(i + 1) = its first frame."""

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


class _Clip:
    """One slide's video held in memory as packets, split into GOPs, so it can be decoded from any
    point, forwards or backwards. (After Manim Teaching's app/engine.py.)"""

    def __init__(self, path: str):
        with av.open(path) as con:
            st = con.streams.video[0]
            cc = st.codec_context
            self.codec = cc.name
            self.extradata = bytes(cc.extradata or b"")
            self.tb = float(st.time_base)
            self.packets = [(bytes(p), p.pts, p.dts, p.is_keyframe) for p in con.demux(st) if p.size]
        if not self.packets or any(pk[1] is None for pk in self.packets):
            raise ValueError("no video frames")
        self.gops: list[list[int]] = []
        for i, pk in enumerate(self.packets):
            if pk[3] or not self.gops:
                self.gops.append([i, i + 1])
            else:
                self.gops[-1][1] = i + 1
        pts = sorted(pk[1] for pk in self.packets)
        self.pts0 = pts[0]
        self.t_last = (pts[-1] - self.pts0) * self.tb
        self.nbytes = sum(len(pk[0]) for pk in self.packets)

    def _ctx(self):
        ctx = av.CodecContext.create(self.codec, "r")
        if self.extradata:
            ctx.extradata = self.extradata
        ctx.open()
        return ctx

    def _packet(self, pk):
        p = av.Packet(pk[0])
        p.pts, p.dts = pk[1], pk[2]
        return p

    def t_of(self, frame) -> float:
        return (frame.pts - self.pts0) * self.tb

    def decode_gop(self, g: int) -> list:
        a, b = self.gops[g]
        ctx = self._ctx()
        frames = []
        for pk in self.packets[a:b]:
            frames.extend(ctx.decode(self._packet(pk)))
        frames.extend(ctx.decode(None))
        frames.sort(key=lambda f: f.pts)
        return frames

    def gop_at(self, t: float) -> int:
        pts = t / self.tb + self.pts0
        best = 0
        for g, (a, _b) in enumerate(self.gops):
            if self.packets[a][1] <= pts + 1e-6:
                best = g
        return best

    def forward(self, start_t: float):
        for g in range(self.gop_at(start_t), len(self.gops)):
            for f in self.decode_gop(g):
                t = self.t_of(f)
                if t >= start_t - 1e-6:
                    yield t, f

    def backward(self, start_t: float):
        for g in range(self.gop_at(start_t), -1, -1):
            for f in reversed(self.decode_gop(g)):
                t = self.t_of(f)
                if t <= start_t + 1e-6:
                    yield t, f

    def first_frame(self):
        return self.decode_gop(0)[0]

    def last_frame(self):
        return self.decode_gop(len(self.gops) - 1)[-1]


class _ClipStore:
    """The last few clips read from disk, shared by the player's threads."""

    def __init__(self, size: int = 8):
        self.size = size
        self.lock = threading.Lock()
        self.clips: OrderedDict[str, _Clip] = OrderedDict()

    def get(self, path: str) -> _Clip:
        with self.lock:
            c = self.clips.get(path)
            if c is not None:
                self.clips.move_to_end(path)
                return c
        c = _Clip(path)
        with self.lock:
            self.clips[path] = c
            while len(self.clips) > self.size:
                self.clips.popitem(last=False)
        return c


class _Pacer:
    """Real-time clock for one clip's playback that can be paused (from the main thread)."""

    def __init__(self):
        self.lock = threading.Lock()
        self.t0: float | None = None
        self.paused_at: float | None = None
        self.shift = 0.0

    @property
    def paused(self) -> bool:
        return self.paused_at is not None

    def pause(self):
        with self.lock:
            if self.paused_at is None:
                self.paused_at = time.monotonic()

    def resume(self):
        with self.lock:
            if self.paused_at is not None:
                self.shift += time.monotonic() - self.paused_at
                self.paused_at = None

    def wait(self, offset: float, stop: threading.Event) -> float | None:
        """Wait until `offset` seconds into the playback (paused time not counted).
        Returns how late that is, or None if stopped."""
        while True:
            if stop.is_set():
                return None
            with self.lock:
                paused = self.paused_at is not None
                if not paused:
                    now = time.monotonic()
                    if self.t0 is None:
                        self.t0 = now - offset
                    delay = self.t0 + self.shift + offset - now
            if paused:
                stop.wait(0.02)
            elif delay <= 0:
                return -delay
            else:
                stop.wait(min(delay, 0.05))


def _play_clip(i: int, path: str, direction: int, start_t: float | None, pacer: _Pacer, clips: _ClipStore,
               sig: _Signals, cache: _FrameCache, token: int, stop: threading.Event):
    """Play clip i forward (direction 1) or backward (-1) from start_t (None: from its start or end),
    in real time, emitting each frame. Frames that are already late are skipped, never the last one.
    Runs in the decoder thread."""
    try:
        clip = clips.get(path)
        if start_t is None:
            start_t = 0.0 if direction > 0 else clip.t_last
        start_t = max(0.0, min(start_t, clip.t_last))
        frames = clip.forward(start_t) if direction > 0 else clip.backward(start_t)
        last = last_t = img = None
        for t, f in frames:
            late = pacer.wait(abs(t - start_t), stop)
            if late is None:
                return
            last, last_t, img = f, t, None
            if late > 0.06:  # behind: drop this frame rather than slow the animation down
                continue
            img = frame_to_qimage(f)
            sig.frame.emit(token, img, t)
        if last is None:
            raise ValueError("no frames")
        if img is None:
            img = frame_to_qimage(last)
            sig.frame.emit(token, img, last_t)
        cache.put(i if direction > 0 else -(i + 1), img)
    except Exception as e:  # noqa: BLE001  (missing or broken clip)
        if not stop.is_set():
            sig.failed.emit(token, f"Couldn't play clip {i:03d}: {e}")
        return
    if not stop.is_set():
        sig.done.emit(token)


def _rest_frame(i: int, path: str, at_end: bool, clips: _ClipStore, sig: _Signals, cache: _FrameCache,
                token: int, stop: threading.Event):
    """Emit the first (or last) frame of clip i. Runs in the decoder thread."""
    key = i if at_end else -(i + 1)
    img = cache.get(key)
    if img is None:
        try:
            clip = clips.get(path)
            img = frame_to_qimage(clip.last_frame() if at_end else clip.first_frame())
            cache.put(key, img)
        except Exception as e:  # noqa: BLE001
            if not stop.is_set():
                sig.failed.emit(token, f"Couldn't open clip {i:03d}: {e}")
            return
    if not stop.is_set():
        sig.frame.emit(token, img, -1.0)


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


def _variant_height(v: dict) -> int:
    h = v.get("height")
    return h if isinstance(h, int) and not isinstance(h, bool) and h > 0 else 10 ** 6


def available_variants(folder: Path, variants: dict) -> list[str]:
    """The qualities whose clips are there, sharpest first."""
    have = [k for k in variants if (folder / str(variants[k].get("dir", "")).strip("/")).is_dir()] or list(variants)
    return sorted(have, key=lambda k: -_variant_height(variants[k]))


def pick_variant(folder: Path, variants: dict, prefer: str = "") -> str:
    """The copy to play: `prefer` if it's there, else the sharpest one up to 720p (software decoding
    keeps up with it), else the smallest. Manim Teaching's high-quality renders list 1080p60 first
    and add a 720p30 copy for exactly this."""
    have = available_variants(folder, variants)
    if prefer in have:
        return prefer
    small = [k for k in have if _variant_height(variants[k]) <= 720]
    return max(small, key=lambda k: _variant_height(variants[k])) if small else have[-1]


def lecture_facts(manifest: dict) -> str:
    """"355 slides · 12 min · 54 MB" for a rendered lecture."""
    n = len(manifest.get("slides", []))
    secs = sum(s.get("duration", 0) for s in manifest.get("slides", [])
               if isinstance(s.get("duration", 0), (int, float)) and not isinstance(s.get("duration"), bool))
    parts = [f"{n} slide{'' if n == 1 else 's'}"]
    if secs:
        parts.append(f"{secs / 60:.0f} min" if secs >= 90 else f"{secs:.0f} s")
    sizes = [v.get("bytes") for v in manifest.get("variants", {}).values()]
    sizes = [b for b in sizes if isinstance(b, int) and not isinstance(b, bool) and b > 0]
    if sizes:
        parts.append(f"{sum(sizes) / 1e6:.0f} MB")
    return " · ".join(parts)


class BeatDialog(QDialog):
    """Go to a section: type its number or pick it, then Enter."""

    def __init__(self, beats: list[dict], current: int, prefill: str = "", parent=None):
        super().__init__(parent)
        self.setWindowTitle("Go to section")
        self.chosen: int | None = None
        self.resize(440, 520)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(18, 16, 18, 16)
        lay.setSpacing(8)
        head = QLabel("Go to section")
        head.setObjectName("sheetTitle")
        lay.addWidget(head)
        self.edit = QLineEdit(prefill)
        self.edit.setPlaceholderText("Number or part of the name, then Enter")
        lay.addWidget(self.edit)
        self.list = QListWidget()
        self.list.setObjectName("beatList")
        for i, b in enumerate(beats):
            it = QListWidgetItem(f"{b.get('index', i):>3}    {b.get('title') or 'Section'}")
            it.setData(Qt.ItemDataRole.UserRole, i)
            it.setData(Qt.ItemDataRole.UserRole + 1, (str(b.get("index", i)), (b.get("title") or "").lower()))
            self.list.addItem(it)
        lay.addWidget(self.list, 1)
        self.list.setCurrentRow(max(0, min(current, self.list.count() - 1)))
        self.edit.textChanged.connect(self._typed)
        self.edit.returnPressed.connect(self._accept)
        self.list.itemActivated.connect(lambda _it: self._accept())
        self.edit.installEventFilter(self)
        if prefill:
            self._typed(prefill)
        self.edit.setFocus()
        self.edit.setCursorPosition(len(prefill))

    def eventFilter(self, obj, e):
        # arrows in the field move through the list
        if obj is self.edit and e.type() == QEvent.Type.KeyPress and e.key() in (Qt.Key.Key_Up, Qt.Key.Key_Down):
            row = self.list.currentRow() + (1 if e.key() == Qt.Key.Key_Down else -1)
            if 0 <= row < self.list.count():
                self.list.setCurrentRow(row)
            return True
        return super().eventFilter(obj, e)

    def _typed(self, text: str):
        text = text.strip().lower()
        if not text:
            for i in range(self.list.count()):
                self.list.item(i).setHidden(False)
            return
        first = exact = None
        for i in range(self.list.count()):
            it = self.list.item(i)
            number, title = it.data(Qt.ItemDataRole.UserRole + 1)
            hit = number.startswith(text) if text.isdigit() else text in title
            it.setHidden(not hit)
            if hit and first is None:
                first = i
            if hit and number == text and exact is None:
                exact = i
        target = exact if exact is not None else first
        if target is not None:
            self.list.setCurrentRow(target)

    def _accept(self):
        it = self.list.currentItem()
        if it is not None and not it.isHidden():
            self.chosen = it.data(Qt.ItemDataRole.UserRole)
            self.accept()


class ManimPlayer(QWidget):
    """Plays a lecture rendered by Manim Teaching: one clip per slide (variant dir/NNN.mp4)."""

    started = Signal()                 # a clip started playing (the talk clock starts on this)
    changed = Signal()                 # position, playing, paused or black changed
    shown = Signal(QImage)             # the picture on screen changed (the presenter view mirrors it)
    preview_ready = Signal(int, QImage)  # end state of a slide, asked for with request_preview

    def __init__(self, item: dict, parent=None):
        super().__init__(parent)
        self.manifest, self.folder = store.load_manifest(item["url"])  # raises ValueError
        m = self.manifest
        self.n = len(m["slides"])
        self.variants = available_variants(self.folder, m["variants"])
        self.variant = pick_variant(self.folder, m["variants"], str(QSettings().value("manim/quality", "") or ""))
        self.clip_dir = self.folder / str(m["variants"][self.variant].get("dir", "")).strip("/")
        bg = m.get("background") if isinstance(m.get("background"), str) and re.fullmatch(r"#[0-9a-fA-F]{3,8}", m.get("background", "")) else "#000000"
        self.bg = bg
        self.pos = 0          # slides played, at rest
        self.k = 0            # the clip playing (while playing)
        self.dir = 1          # its direction
        self.last_t: float | None = None  # time of the last frame shown of that clip
        self.token = 0
        self.playing = False
        self.paused = False
        self.black = False
        self.pacer = _Pacer()
        self.cache = _FrameCache()  # first and last frames of recently played clips
        self.clips = _ClipStore()
        self.decoder: _Decoder | None = None
        self.sig = _Signals()
        self.sig.frame.connect(self._on_frame)
        self.sig.done.connect(self._on_done)
        self.sig.failed.connect(self._on_failed)
        self.sig.preview.connect(self.preview_ready)

        self.screen = Screen(bg)
        self.screen.clicked.connect(self.next)
        self.progress = ProgressBar()
        self.beat_list = list(m["beats"])
        self.progress.ticks = [b["slide"] / self.n for b in self.beat_list]
        self.progress.seek.connect(lambda f: self.jump_to(min(self.n - 1, int(round(f * self.n, 6)))))
        self.back_btn = QPushButton("← Back")
        self.next_btn = QPushButton("Play next →")
        for b in (self.back_btn, self.next_btn):
            b.setObjectName("quiet")
            b.setCursor(Qt.CursorShape.PointingHandCursor)
            b.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.back_btn.setToolTip("Play the slide backwards  (←)")
        self.next_btn.setToolTip("Play the next slide  (→)")
        self.back_btn.clicked.connect(self.back)
        self.next_btn.clicked.connect(self.next)
        self.info = QLabel()
        self.info.setObjectName("muted")
        self.beats = QComboBox()
        self.beats.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.beats.setMaximumWidth(300)
        self.beats.setToolTip("Jump to a section  (G, or type its number)")
        for b in self.beat_list:
            self.beats.addItem(b.get("title") or f"Section {b.get('index', 0) + 1}")
        self.beats.activated.connect(lambda i: self.jump_to(self.beat_list[i]["slide"]))
        self.quality = QComboBox()
        self.quality.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.quality.setToolTip("Video quality. The app plays 720p by default: it stays smooth on any computer.")
        for k in self.variants:
            self.quality.addItem(k, k)
        self.quality.setCurrentIndex(max(0, self.quality.findData(self.variant)))
        self.quality.activated.connect(lambda i: self.set_variant(self.quality.itemData(i)))

        self.stage = Stage(self.screen)
        row = QHBoxLayout()
        row.setContentsMargins(0, 0, 0, 0)
        row.addWidget(self.back_btn)
        row.addWidget(self.next_btn)
        row.addSpacing(6)
        row.addWidget(self.info)
        row.addStretch(1)
        row.addWidget(self.beats)
        row.addWidget(self.quality)
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(6)
        lay.addWidget(self.stage, 1)
        lay.addWidget(self.progress)
        lay.addLayout(row)
        # only now: showing a widget that has no parent yet opens it as its own window
        self.beats.setVisible(bool(self.beat_list))
        self.quality.setVisible(len(self.variants) > 1)
        self.show_at(0)

    # -- clips
    # Clips decode on one _Decoder thread. A job never touches this widget: it gets the clip path,
    # the signal object, a stop event and a token, and the main thread drops results whose
    # token is stale. Signals cross threads as queued events, so slots run on the main thread.
    def clip(self, i: int) -> str:
        return str(self.clip_dir / f"{i:03d}.mp4")

    def _submit(self, fn, *args):
        self.token += 1
        if self.decoder is None or self.decoder.closed:
            self.decoder = _Decoder()
        self.decoder.submit(fn, (*args, self.sig, self.cache, self.token), threading.Event())

    def _play(self, k: int, direction: int, start_t: float | None = None):
        self.k, self.dir, self.last_t = k, direction, start_t
        self.playing, self.paused = True, False
        self.pacer = _Pacer()
        self._submit(_play_clip, k, self.clip(k), direction, start_t, self.pacer, self.clips)
        self.started.emit()
        self._update()

    def _rest(self):
        if self.pos > 0:
            self._submit(_rest_frame, self.pos - 1, self.clip(self.pos - 1), True, self.clips)
        else:
            self._submit(_rest_frame, 0, self.clip(0), False, self.clips)

    def _on_frame(self, token: int, img: QImage, t: float):
        if token == self.token:
            self.screen.set_image(img)
            if self.playing and t >= 0:
                self.last_t = t
            self.shown.emit(img)

    def _on_done(self, token: int):
        if token != self.token:
            return
        self.playing = self.paused = False
        self.pos = self.k + 1 if self.dir > 0 else self.k
        if self.dir < 0 and self.pos > 0:
            self._rest()  # the exact resting picture (the same frame, from the cache)
        self._update()

    def _on_failed(self, token: int, msg: str):
        if token == self.token:
            if self.playing:
                self.pos = self.k + 1 if self.dir > 0 else self.k
            self.playing = self.paused = False
            self._update()
            self.info.setText(msg)

    # -- navigation
    def show_at(self, p: int):
        """Rest after `p` slides, without playing."""
        self.pos = max(0, min(p, self.n))
        self.playing = self.paused = False
        self._rest()
        self._update()

    def next(self) -> bool:
        """Play the next slide (see the rules above). False at the very end, at rest."""
        self.black = False
        if self.playing:
            if self.dir > 0:  # skip the rest of this one, start the next
                self.pos = self.k + 1
                if self.pos >= self.n:
                    self.show_at(self.n)
                else:
                    self._play(self.pos, 1)
            else:  # turn around
                self._play(self.k, 1, self.last_t)
            return True
        if self.pos >= self.n:
            self._update()
            return False
        self._play(self.pos, 1)
        return True

    def back(self) -> bool:
        """Play the slide before backwards (see the rules above). False at the very start, at rest."""
        self.black = False
        if self.playing:
            if self.dir > 0:  # turn around
                self._play(self.k, -1, self.last_t)
            elif self.k > 0:  # skip to its start, reverse the one before
                self.pos = self.k
                self._play(self.k - 1, -1)
            else:
                self.show_at(0)
            return True
        if self.pos == 0:
            self._update()
            return False
        self._play(self.pos - 1, -1)
        return True

    def jump_to(self, slide: int):
        """Go to `slide` and play it."""
        self.black = False
        self.pos = max(0, min(slide, self.n))
        if self.pos < self.n:
            self._play(self.pos, 1)
        else:
            self.show_at(self.n)

    def go_home(self):
        self.black = False
        self.show_at(0)

    def go_end(self):
        self.black = False
        self.show_at(self.n)

    def toggle_pause(self) -> bool:
        if not self.playing:
            return False
        self.paused = not self.paused
        self.pacer.pause() if self.paused else self.pacer.resume()
        self._update()
        return True

    def toggle_black(self):
        self.black = not self.black
        self._update()

    def beat_menu(self, prefill: str = "", parent=None):
        if not self.beat_list:
            return
        dlg = BeatDialog(self.beat_list, self.current_beat(), prefill, parent or self.window())
        if dlg.exec() == QDialog.DialogCode.Accepted and dlg.chosen is not None:
            self.jump_to(self.beat_list[dlg.chosen]["slide"])

    def set_variant(self, key: str):
        if key not in self.variants or key == self.variant:
            return
        self.variant = key
        self.clip_dir = self.folder / str(self.manifest["variants"][key].get("dir", "")).strip("/")
        self.cache = _FrameCache()
        QSettings().setValue("manim/quality", key)
        self.quality.setCurrentIndex(max(0, self.quality.findData(key)))
        self.show_at(self.pos)

    # -- what's on screen
    def current_slide(self) -> int:
        """The slide on screen, or being played."""
        return self.k if self.playing else min(max(self.pos - 1, 0), self.n - 1)

    def current_beat(self) -> int:
        """Index into beat_list of the section on screen (-1 if the lecture has none)."""
        s = self.manifest["slides"][self.current_slide()] if self.n else {}
        for i, b in enumerate(self.beat_list):
            if b.get("index") == s.get("beat"):
                return i
        best = -1
        for i, b in enumerate(self.beat_list):  # no beat numbers on the slides: go by where sections start
            if b["slide"] <= self.current_slide():
                best = i
        return best

    def state_text(self) -> str:
        if self.paused:
            return "paused"
        if self.playing:
            return "playing" if self.dir > 0 else "playing backwards"
        return "at the end" if self.pos >= self.n else "ready"

    def request_preview(self, slide: int):
        """The end state of `slide`, delivered by preview_ready (from a thread of its own)."""
        if not 0 <= slide < self.n:
            return
        img = self.cache.get(slide)
        if img is not None:
            self.preview_ready.emit(slide, img)
            return
        path, clips, cache, sig = self.clip(slide), self.clips, self.cache, self.sig

        def work():
            try:
                im = frame_to_qimage(clips.get(path).last_frame())
            except Exception:  # noqa: BLE001  (no preview then)
                return
            cache.put(slide, im)
            try:
                sig.preview.emit(slide, im)
            except RuntimeError:  # the player is gone
                pass

        threading.Thread(target=work, name="manim-preview", daemon=True).start()

    def _update(self):
        cur = self.current_slide()
        self.progress.set_fraction(((cur + 0.5) if self.playing else self.pos) / self.n)
        state = {"paused": "  ·  Paused", "playing backwards": "  ·  Backwards"}.get(self.state_text(), "")
        self.info.setText(f"Slide {max(self.pos, 1) if not self.playing else cur + 1} of {self.n}" + state
                          + ("  ·  Screen black (B)" if self.black else ""))
        self.screen.set_hint("Click or press → to start" if self.pos == 0 and not self.playing else "")
        self.screen.set_state(self.black, self.paused)
        bi = self.current_beat()
        if bi >= 0:
            self.beats.blockSignals(True)
            self.beats.setCurrentIndex(bi)
            self.beats.blockSignals(False)
        self.back_btn.setEnabled(self.pos > 0 or self.playing)
        self.next_btn.setEnabled(self.pos < self.n or self.playing)
        self.next_btn.setText("End" if self.pos >= self.n and not self.playing else "Play next →")
        self.changed.emit()

    def stop(self, wait: float = 0.0):
        """Stop decoding and end the decoder thread. With wait > 0, wait up to that many seconds
        for it (used when the app closes, so nothing is mid-decode at interpreter shutdown)."""
        self.token += 1
        self.playing = self.paused = False
        if self.decoder is not None:
            self.decoder.close(wait)

    def busy(self) -> bool:
        """True while a clip is playing or a frame is being decoded."""
        d = self.decoder
        if d is None:
            return False
        with d.cond:
            return d.pending is not None or d.running_stop is not None
