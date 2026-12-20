"""Colours, fonts and the Qt stylesheet."""

from pathlib import Path
from PySide6.QtGui import QFontDatabase

C = {
    "bg": "#121211",
    "raised": "#1a1a18",
    "sunken": "#0c0c0b",
    "line": "#2b2a27",
    "line_strong": "#3a3935",
    "ink": "#ece9e3",
    "ink2": "#c3bfb6",
    "muted": "#8e8a81",
    "faint": "#66635c",
    "accent": "#e2a65a",
    "danger": "#e58a78",
    "paper": "#f6f2e9",
    "paper_ink": "#22201b",
}

_serif = None


def serif_family() -> str:
    global _serif
    if _serif is None:
        available = set(QFontDatabase.families())
        _serif = next((f for f in ("Source Serif 4", "Iowan Old Style", "Charter", "Georgia", "Times New Roman")
                       if f in available), "serif")
    return _serif


CHEVRON = (Path(__file__).parent / "assets" / "chevron.svg").as_posix()
CHECK = (Path(__file__).parent / "assets" / "check.svg").as_posix()


def stylesheet() -> str:
    s = serif_family()
    return f"""
* {{ outline: none; }}
QWidget {{ background: {C['bg']}; color: {C['ink']}; font-size: 14px; }}
QToolTip {{ background: {C['raised']}; color: {C['ink']}; border: 1px solid {C['line_strong']}; padding: 4px 6px; }}

#header {{ border-bottom: 1px solid {C['line']}; }}
#header QLabel, #header QFrame, #header QPushButton#tab {{ background: transparent; }}
#brand {{ font-family: '{s}'; font-size: 19px; font-weight: 600; }}
#brandSub {{ color: {C['faint']}; font-size: 12px; }}

QPushButton#tab {{ background: transparent; border: none; border-bottom: 2px solid transparent;
    color: {C['muted']}; padding: 18px 10px 16px 10px; font-size: 14px; }}
QPushButton#tab:hover {{ color: {C['ink2']}; }}
QPushButton#tab:checked {{ color: {C['ink']}; border-bottom-color: {C['accent']}; }}

#modeSwitch {{ border: 1px solid {C['line_strong']}; border-radius: 14px; }}
QPushButton#mode {{ background: transparent; border: none; border-radius: 11px; color: {C['muted']};
    padding: 4px 12px; font-size: 12px; }}
QPushButton#mode:hover {{ color: {C['ink2']}; }}
QPushButton#mode:checked {{ background: {C['ink']}; color: {C['bg']}; }}

QPushButton {{ background: {C['ink']}; color: {C['bg']}; border: none; border-radius: 6px;
    padding: 7px 14px; font-weight: 600; }}
QPushButton:hover {{ background: #ffffff; }}
QPushButton:disabled {{ background: {C['line_strong']}; color: {C['faint']}; }}
QPushButton#quiet {{ background: transparent; color: {C['ink2']}; font-weight: 400; padding: 6px 9px; }}
QPushButton#quiet:hover {{ background: {C['raised']}; color: {C['ink']}; }}
QPushButton#quiet:disabled {{ background: transparent; color: {C['faint']}; }}
QPushButton#bordered {{ background: transparent; color: {C['ink2']}; font-weight: 400;
    border: 1px solid {C['line_strong']}; padding: 6px 13px; }}
QPushButton#bordered:hover {{ color: {C['ink']}; background: {C['raised']}; }}
QPushButton#danger {{ background: transparent; color: {C['danger']}; font-weight: 400; padding: 6px 9px; }}
QPushButton#danger:hover {{ background: rgba(229,138,120,0.12); }}
QPushButton#link {{ background: transparent; color: {C['ink2']}; font-weight: 400; padding: 0;
    text-decoration: underline; }}
QPushButton#link:hover {{ color: {C['accent']}; }}

#devBar {{ border-bottom: 1px dashed {C['line_strong']}; }}
#muted {{ color: {C['muted']}; font-size: 12px; }}
#faint {{ color: {C['faint']}; font-size: 12px; }}
#meta {{ color: {C['muted']}; font-size: 12px; }}
#viewerTitle {{ font-family: '{s}'; font-size: 24px; font-weight: 600; }}
#notes {{ color: {C['ink2']}; font-size: 14px; }}
#emptyTitle {{ font-family: '{s}'; font-size: 20px; }}
#message {{ background: {C['sunken']}; border: 1px solid {C['line']}; border-radius: 8px; }}
#message QLabel {{ background: transparent; }}
#msg {{ color: {C['ink2']}; font-size: 15px; }}
#navLine {{ background: {C['line']}; max-height: 1px; min-height: 1px; }}

QTreeWidget {{ background: transparent; border: none; font-size: 13px; show-decoration-selected: 0; }}
QTreeWidget::item {{ padding: 5px 4px; border: none; color: {C['muted']}; }}
QTreeWidget::item:hover {{ color: {C['ink']}; background: {C['raised']}; }}
QTreeWidget::item:selected {{ color: {C['ink']}; background: {C['raised']}; border-left: 2px solid {C['accent']}; }}
QTreeView::branch, QTreeView::branch:selected, QTreeView::branch:hover {{ background: transparent; border: none; }}

QScrollArea {{ border: none; background: transparent; }}
QSplitter::handle {{ background: transparent; image: none; }}
QScrollBar:vertical {{ background: {C['bg']}; width: 10px; margin: 0; }}
QScrollBar::handle:vertical {{ background: {C['line_strong']}; border-radius: 4px; min-height: 30px; margin: 2px; }}
QScrollBar:horizontal {{ background: {C['bg']}; height: 10px; margin: 0; }}
QScrollBar::handle:horizontal {{ background: {C['line_strong']}; border-radius: 4px; min-width: 30px; margin: 2px; }}
QScrollBar::add-line, QScrollBar::sub-line {{ height: 0; width: 0; }}
QScrollBar::add-page, QScrollBar::sub-page {{ background: none; }}

#groupTitle {{ font-family: '{s}'; font-size: 17px; font-weight: 600; padding-top: 18px; padding-bottom: 6px;
    border-bottom: 1px solid {C['line']}; }}
#material {{ border-bottom: 1px solid {C['line']}; }}
#materialTitle {{ font-size: 14px; }}
#materialNote {{ color: {C['muted']}; font-size: 13px; }}
QToolButton {{ background: transparent; color: {C['muted']}; border: none; border-radius: 4px; padding: 2px 6px; font-size: 12px; }}
QToolButton:hover {{ background: {C['line']}; color: {C['ink']}; }}
QToolButton:disabled {{ color: {C['line_strong']}; }}

QDialog {{ background: {C['raised']}; }}
QDialog QWidget {{ background: {C['raised']}; }}
QDialog QPushButton {{ background: {C['ink']}; color: {C['bg']}; }}
QDialog QPushButton:hover {{ background: #ffffff; }}
#sheetTitle {{ font-family: '{s}'; font-size: 20px; font-weight: 600; }}
#fieldLabel {{ color: {C['ink2']}; font-size: 12px; font-weight: 600; }}
#hint {{ color: {C['muted']}; font-size: 12px; }}
#error {{ color: {C['danger']}; font-size: 13px; }}
QLineEdit, QPlainTextEdit, QComboBox {{ background: {C['sunken']}; color: {C['ink']};
    border: 1px solid {C['line_strong']}; border-radius: 6px; padding: 6px 8px; selection-background-color: #6b5530; }}
QLineEdit:focus, QPlainTextEdit:focus, QComboBox:focus {{ border-color: {C['accent']}; }}
QComboBox::drop-down {{ border: none; width: 22px; }}
QComboBox::down-arrow {{ image: url({CHEVRON}); width: 10px; height: 10px; }}
QComboBox QAbstractItemView {{ background: {C['raised']}; color: {C['ink']}; border: 1px solid {C['line_strong']};
    selection-background-color: {C['line_strong']}; }}
QRadioButton {{ background: transparent; color: {C['ink2']}; spacing: 8px; }}
QRadioButton::indicator {{ width: 12px; height: 12px; border: 1px solid {C['muted']}; border-radius: 7px;
    background: {C['sunken']}; }}
QRadioButton::indicator:checked {{ background: {C['accent']}; border: 3px solid {C['sunken']}; }}
QRadioButton#typePill {{ background: transparent; border: 1px solid {C['line_strong']}; border-radius: 13px; spacing: 0;
    padding: 4px 12px; color: {C['ink2']}; }}
QRadioButton#typePill::indicator, QRadioButton#typePill::indicator:checked {{ width: 0; height: 0; border: none;
    background: transparent; margin: 0; }}
QRadioButton#typePill:checked {{ background: {C['ink']}; color: {C['bg']}; border-color: {C['ink']}; }}
QMessageBox {{ background: {C['raised']}; }}
QMenu {{ background: {C['raised']}; color: {C['ink']}; border: 1px solid {C['line_strong']}; padding: 4px; }}
QMenu::item {{ padding: 5px 16px; border-radius: 4px; }}
QMenu::item:selected {{ background: {C['line_strong']}; }}
QCheckBox {{ background: transparent; color: {C['ink2']}; spacing: 8px; }}
QCheckBox:disabled {{ color: {C['faint']}; }}
QCheckBox::indicator {{ width: 14px; height: 14px; border: 1px solid {C['muted']}; border-radius: 3px;
    background: {C['sunken']}; }}
QCheckBox::indicator:checked {{ background: {C['accent']}; border-color: {C['accent']}; image: url({CHECK}); }}
QCheckBox::indicator:disabled {{ border-color: {C['line_strong']}; }}
#command {{ color: {C['muted']}; font-size: 12px; background: {C['sunken']}; border: 1px solid {C['line']};
    border-radius: 6px; padding: 6px 8px; }}
#renderState {{ font-size: 15px; }}
#renderLog {{ color: {C['ink2']}; }}
QProgressBar#renderBar {{ background: {C['sunken']}; border: none; border-radius: 2px; min-height: 4px; max-height: 4px; }}
QProgressBar#renderBar::chunk {{ background: {C['accent']}; border-radius: 2px; }}
#search {{ padding: 5px 8px; font-size: 13px; }}
#talkClock {{ color: {C['muted']}; font-size: 12px; }}
#blackCover {{ background: #000000; }}
#presenter {{ background: {C['bg']}; }}
#presLabel {{ color: {C['faint']}; font-size: 11px; font-weight: 600; letter-spacing: 1px; }}
#presSection {{ font-family: '{s}'; font-size: 22px; font-weight: 600; }}
#presClock {{ font-size: 40px; font-weight: 600; }}
#presWall {{ color: {C['ink2']}; font-size: 22px; }}
#presNotes {{ background: {C['sunken']}; border: 1px solid {C['line']}; border-radius: 6px; padding: 8px;
    color: {C['ink2']}; font-size: 15px; }}
QListWidget#beatList {{ background: {C['sunken']}; border: 1px solid {C['line_strong']}; border-radius: 6px;
    font-size: 14px; }}
QListWidget#beatList::item {{ padding: 5px 6px; }}
QListWidget#beatList::item:selected {{ background: {C['line_strong']}; color: {C['ink']}; }}
#toast {{ background: {C['ink']}; color: {C['bg']}; border-radius: 6px; padding: 8px 14px; font-size: 13px; }}
"""


def apply(app) -> None:
    """Fusion style, dark palette and the stylesheet."""
    from PySide6.QtGui import QColor, QPalette
    app.setStyle("Fusion")
    pal = QPalette()
    for role, color in ((QPalette.ColorRole.Window, C["bg"]), (QPalette.ColorRole.WindowText, C["ink"]),
                        (QPalette.ColorRole.Base, C["sunken"]), (QPalette.ColorRole.Text, C["ink"]),
                        (QPalette.ColorRole.Button, C["raised"]), (QPalette.ColorRole.ButtonText, C["ink"]),
                        (QPalette.ColorRole.Highlight, C["line_strong"]), (QPalette.ColorRole.HighlightedText, C["ink"]),
                        (QPalette.ColorRole.ToolTipBase, C["raised"]), (QPalette.ColorRole.ToolTipText, C["ink"]),
                        (QPalette.ColorRole.Link, C["ink"])):
        pal.setColor(role, QColor(color))
    app.setPalette(pal)
    app.setStyleSheet(stylesheet())
