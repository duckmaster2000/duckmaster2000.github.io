# USAAIO Prep

A desktop app for studying for the USA Artificial Intelligence Olympiad: slides, videos and Manim slideshows sorted into folders, plus a list of study materials.

Everyone starts from the same template. After that, each person's copy is their own: changes are saved on their own computer.

## Set up (once)

You need Python 3.10 or newer.

```sh
cd hlenlaw.github.io
python3 -m venv .venv.nosync
ln -s .venv.nosync .venv          # macOS / Linux
.venv/bin/pip install -r requirements.txt
```

The `.nosync` name stops iCloud from syncing the virtual environment when the folder is in Documents or Desktop. On Windows, run `python -m venv .venv` and use `.venv\Scripts\python` in place of `.venv/bin/python`.

## Run

```sh
.venv/bin/python app.py
```

## Using it

**Presenter mode** is for watching and teaching.

| Key | Action |
| --- | --- |
| → , Space or Page Down | Next step or item |
| ← or Page Up | Previous step or item |
| F or F11 | Full screen |
| Esc | Leave full screen |
| Ctrl+E (⌘E on a Mac) | Switch between Presenter and Developer |
| Ctrl+1 / Ctrl+2 (⌘1 / ⌘2) | Lessons / Study materials |

**Developer mode** is for building. You can:

- add slides, YouTube videos, recordings (.mp4 and others), web pages and Manim slideshows
- sort them into folders, and edit, delete and reorder them; right-click an item in the list for more options
- add, edit and reorder links on the Study materials page

Changes save automatically.

**Workspace** (Developer mode) renames your copy, exports it to a file, imports one, or resets to the template.

### What plays where

- Slides and Manim slideshows play inside the app.
- YouTube videos, web pages and recordings show a preview. Clicking it opens your browser or video player.

  Playing these inside the app would need the PySide6-Addons package, about 1 GB.

### Manim slideshows

A slideshow is a folder rendered by Manim Teaching, holding a `manifest.json` and one clip per step. The template's slideshow, Linear Regression and Basis Expansion, expects its folder at `manim/linear_regression`. That folder isn't in git (it is about 50 MB of video), so on a fresh copy the item says it couldn't be loaded until you put the rendered folder there.

To add your own:

1. Copy the rendered lecture folder into `manim/`.
2. In Developer mode, add a Manim item and choose that folder.

## Where your copy is saved

- macOS: `~/Library/Application Support/USAAIO Prep/USAAIO Prep/workspace.json`
- Windows: `%APPDATA%\USAAIO Prep\USAAIO Prep\workspace.json`
- Linux: `~/.local/share/USAAIO Prep/USAAIO Prep/workspace.json`

Workspace → Show folder opens it.

## If something goes wrong

**"Could not find the Qt platform plugin"** (macOS). iCloud can mark files in a synced folder as hidden, and Qt then skips them. The app clears the flag when it starts. If you still see this, the virtual environment is probably being synced: make it in `.venv.nosync` as shown above, or run `chflags -R nohidden .venv.nosync`.

**A video or web page doesn't open.** These open in your default browser or video player, so check that one is set.

**Your copy got damaged.** If the saved file can't be read, the app keeps it as `workspace.unreadable-<date>.json` in the data folder and starts from the template. Nothing is deleted.

## Tests

```sh
.venv/bin/python -m unittest discover tests
```

The tests run offscreen, so no windows appear. They use a separate data folder and settings, so your own copy is never touched. The Manim tests need `manim/linear_regression`; without it they are skipped.

## Files

| Path | What it is |
| --- | --- |
| `app.py` | Starts the app |
| `prep/window.py` | Main window: lessons, study materials, workspace |
| `prep/media.py` | Slides, previews, the Manim player |
| `prep/dialogs.py` | Add and edit dialogs |
| `prep/store.py` | Saving, loading, import and export |
| `prep/template.py` | The starting content everyone gets |
| `prep/style.py` | Colours, fonts and stylesheet |
| `manim/` | Rendered Manim slideshows |
| `tests/` | Automated tests |

To change what new users start with, edit `prep/template.py` and raise its `version`. Existing copies then receive any new template folders the next time they open the app.
