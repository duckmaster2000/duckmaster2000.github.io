"""Start the app:  python app.py   (or  python -m prep)"""

from __future__ import annotations

import sys

from PySide6.QtWidgets import QApplication

from .style import apply as apply_style


def _unhide_qt_plugins() -> None:
    """macOS can mark a new virtualenv's files "hidden" (UF_HIDDEN); Qt then skips its own plugins
    and fails with "Could not find the Qt platform plugin". Clear the flag on PySide6's plugins."""
    if sys.platform != "darwin":
        return
    import os
    import stat
    from pathlib import Path

    import PySide6
    for f in (Path(PySide6.__file__).parent / "Qt" / "plugins").rglob("*"):
        try:
            flags = f.lstat().st_flags
            if flags & stat.UF_HIDDEN:
                os.chflags(f, flags & ~stat.UF_HIDDEN, follow_symlinks=False)
        except OSError:
            pass


def single_instance_lock(path):
    """Hold a lock file so a second copy of the app can't overwrite this one's changes.
    Returns the lock (keep it alive) or None if another running copy holds it. A lock left by a
    copy that crashed is noticed (its process is gone) and taken over."""
    from PySide6.QtCore import QLockFile
    lock = QLockFile(str(path))
    lock.setStaleLockTime(0)  # never expire by age: only a dead owner frees it
    return lock if lock.tryLock(200) else None


def main(argv=None) -> int:
    _unhide_qt_plugins()
    app = QApplication(sys.argv if argv is None else argv)
    app.setOrganizationName("USAAIO Prep")
    app.setApplicationName("USAAIO Prep")
    # Scan the remaining plugin folders now, while _unhide_qt_plugins' fix is fresh (iCloud can re-hide them).
    from PySide6.QtGui import QImageReader
    from PySide6.QtNetwork import QSslSocket
    QImageReader.supportedImageFormats()
    QSslSocket.supportsSsl()
    apply_style(app)

    from . import store
    lock = single_instance_lock(store.data_dir() / "app.lock")
    if lock is None:
        from PySide6.QtWidgets import QMessageBox
        QMessageBox.information(None, "USAAIO Prep", "USAAIO Prep is already open.\n\n"
                                "Switch to that window; two copies would overwrite each other's changes.")
        return 0

    from .window import Window  # after QApplication exists (data folder, fonts)

    win = Window()
    win.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
