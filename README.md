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
| →, Space, Page Down, ↓ or Enter | Next step or item |
| ←, Page Up, ↑ or Backspace | Previous step or item (in a Manim slideshow, plays the slide backwards) |
| P or K | Pause or resume a Manim slide |
| B or . | Black screen, and back |
| G, or type a number | Go to a section of a Manim slideshow |
| Home / End | Start or end of the slideshow (or the first or last item) |
| R | Restart the talk time |
| V | Presenter view |
| F or F11 | Full screen |
| Esc | Leave full screen |
| / or Ctrl+F | Search the lessons |
| Ctrl+E (⌘E on a Mac) | Switch between Presenter and Developer |
| Ctrl+1 / Ctrl+2 (⌘1 / ⌘2) | Lessons / Study materials |

In a Manim slideshow, a key never waits for an animation: → during an animation skips to its end and plays the next slide, and ← or → turns a playing slide around.

**Talk time** starts at your first step and shows under the viewer, next to the time of day.

**Presenter view** (V, or the button under the viewer) opens a second window for you. It shows:

- what the audience sees;
- what comes next (where the next Manim slide ends, or the next item);
- the section, your notes for the item, the talk time and the time of day;
- a progress bar with section marks, and the controls.

With a projector connected, the presenter view opens on your own screen and full screen (F) puts the main window on the other one. You can choose which screen the audience sees at the top of the presenter view.

**Developer mode** is for building. You can:

- add slides, YouTube videos, recordings (.mp4 and others), web pages and Manim slideshows
- sort them into folders, and edit, delete and reorder them; drag folders and items to move them, or right-click one for more options
- add, edit and reorder links on the Study materials page

Changes save automatically.

**Workspace** (Developer mode) renames your copy, exports it to a file, imports one, or resets to the template.

### What plays where

- Slides and Manim slideshows play inside the app.
- YouTube videos, web pages and recordings show a preview. Clicking it opens your browser or video player.

  Playing these inside the app would need the PySide6-Addons package, about 1 GB.

### Manim slideshows

A slideshow is a folder rendered by Manim Teaching, holding a `manifest.json` and one clip per step. The template's slideshow, Linear Regression and Basis Expansion, expects its folder at `manim/linear_regression`. That folder isn't in git (it is about 50 MB of video), so on a fresh copy the item says it couldn't be loaded until you put the rendered folder there.

To add your own, either render it from the app (below), or:

1. Copy the rendered lecture folder into `manim/`.
2. In Developer mode, add a Manim item and choose that folder.

When a lecture has more than one quality, the app plays the 720p copy, which software decoding keeps up with. The menu under the slideshow switches quality, and the app remembers your choice.

### Rendering lectures

In Developer mode, **Render…** opens a window that runs Manim Teaching's `render.py` for you, with all of its options. You need a working copy of Manim Teaching, with its own `.venv` that has manim installed. The app looks for it in `~/Downloads/Manim Teaching` and a few other usual places, or you can choose the folder. It renders with Manim Teaching's own Python, not this app's.

| Task | What it runs |
| --- | --- |
| Render | `render.py LECTURE -q l/m/h/p`, with optional beats, scenes, how many at once, and "don't package" |
| Package again | `render.py LECTURE --package-only` |
| New lecture | `render.py --new NAME TITLE` (author optional) |
| Import | `render.py --import FILE`, with `--name` and `--overwrite` |
| Export | `render.py LECTURE --export FILE` |
| Rebuild index | `render.py --index` |
| Present live | `app/live.py LECTURE`, with the detail (Auto, 1080p, 720p, 540p), the screen, full screen or not, and the scene to start at. It draws the lecture as you present, with nothing rendered first. |
| Check | `tools/smoke.py LECTURE`: builds every scene without drawing anything, to find the ones that would crash |
| Delete | The rendered video (and optionally `build/`), or the whole lecture. It uses Manim Teaching's own `app/library.py`, and lists what goes, with sizes, before anything is deleted. |

Under the lecture you see its folder, author, description, and the render's slides, length, size and qualities; **Open folder** opens it. The exact command is shown under the options, so you can also type it yourself. While it runs:

- The window shows the output and a progress bar: scenes done ("3 of 20") for lectures with several scenes, then clips packaged.
- A lecture with one scene (like Linear Regression) shows the animation it is on. From its second full render on, it also shows "of about N", using the count from the last render.
- **Stop** interrupts render.py and the manim processes it started.
- You can close the window and keep working; the **Render…** button shows the percentage. Quitting the app while a render runs asks first.

After a full render, **Add to lessons…** adds a Manim item that plays the lecture straight from `Manim Teaching/rendered/<lecture>`, so rendering it again updates the item.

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
| `prep/render.py` | Runs Manim Teaching's render.py and reads its progress |
| `prep/render_dialog.py` | The Render window |
| `prep/presenter.py` | The presenter view |
| `manim/` | Rendered Manim slideshows |
| `tests/` | Automated tests |

To change what new users start with, edit `prep/template.py` and raise its `version`. Existing copies then receive any new template folders the next time they open the app.
