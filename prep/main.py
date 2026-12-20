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

    from .window import Window  # after QApplication exists (data folder, fonts)

    win = Window()
    win.show()
    return app.exec()


if __name__ == "__main__":
    sys.exit(main())
