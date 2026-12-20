# Overnight log

Work on branch `overnight-improvements`. Nothing is pushed, and main is untouched.

- 2026-12-19, round 1: baseline commit of the Python desktop app, which replaces index.html, css/ and js/. Fixed before committing:
  - Qt couldn't find its plugins because iCloud marks venv files hidden. The venv now lives in `.venv.nosync`, and startup clears the hidden flag.
  - Old viewer widgets stayed on screen under the new one.
  - Slide text was light on the paper card.
  - Dialog Save buttons were invisible.
  - The header border line had gaps.
  - The mode switch filled the whole header height.
  - The tree selection showed a grey block.
  - The ManimPlayer frame cache now takes a lock, and back() is simpler.
  - Startup runs cleanly in a window and offscreen.
  - Not committed: `manim/` (52 MB of clips; the user should decide whether it belongs in git).
- 2026-12-19, round 2: made the Manim player thread-safe.
  - One decoder thread per player, which runs only the newest request.
  - Decode jobs no longer touch the widget.
  - The frame cache takes a lock.
  - Closing the app waits up to 1 s for the decoder.
  - Malformed manifests are rejected or cleaned: non-object variants, junk slides and beats, out-of-range beats.
  - Checked on manim/linear_regression: back, next, skip-to-end, back mid-animation, section jumps, progress-bar seek and both ends. After 300 random inputs the screen shows exactly the expected frame. Before this fix, mashing keys spawned up to 189 threads.
  - Nothing outstanding.
- 2026-12-19, round 3: checked modes, editing, materials and workspace actions, with 46 new checks on top of the earlier 60 flow checks. Fixed:
  - A hand-edited or odd settings value (e.g. tab = "junk") crashed startup. Settings are now read defensively.
  - A one-item "collapsed" list returned as a plain string (Windows registry, INI) was misread.
  - A workspace file with invalid UTF-8 crashed startup. It is now kept aside like other unreadable files.
  - A second unreadable file overwrote the first backup. Backups are now timestamped and never overwritten.
  - Verified with no changes needed: UI state survives a restart; Presenter mode blocks double-click editing and the context menu; shortcuts (arrows, PageUp/PageDown, F, Esc, Ctrl+E) work and are ignored on Study materials; edge moves are no-ops; cancelled confirmations change nothing; deleting everything leaves a clean empty state; template upgrades run once and respect deleted folders; bad imports are rejected.
  - Nothing outstanding.
- 2026-12-19, round 4: added `tests/` with 46 tests (unittest, offscreen, run with `.venv/bin/python -m unittest discover tests`, about 20 s). They cover store helpers, normalising, load and save, template upgrades, import and export, manifests, modes, shortcuts, items, folders, materials, workspace actions and the Manim player. The tests use their own data folder and settings. Writing them turned up two bugs, now fixed:
  - Showing the slideshow's section menu, and the dialogs' Delete button, before they had a parent opened each as a separate window for a moment. That window stole focus, so the arrow keys stopped working once a slideshow opened. The new tests fail on the old code.
  - A `templateVersion` of Infinity in a save file crashed loading with OverflowError.
  - Nothing outstanding.
- 2026-12-19, round 5: UI polish, checked with screenshots at 820, 1240 and 1600 px wide.
  - At narrow widths the Developer header squeezed the mode labels ("resente", "evelope"). The labels now keep their size and the subtitle hides first.
  - The add dialog stretched short pages (e.g. Manim) to the height of the slide page, leaving big gaps. It now fits the selected type.
  - The slideshow's status line repeated the section name shown in the menu beside it. Removed, and the menu is capped at 300 px.
  - A slideshow at rest on its first step showed only a dark box, because the first frame is empty background. It now shows a quiet "Click or press → to start".
  - The splitter's dotted grip is gone. The handle is still draggable.
  - New shortcuts: Space for next, Ctrl/⌘+1 and Ctrl/⌘+2 for the two tabs. The Previous/Next buttons have tooltips, and the README key table is updated.
  - Up/Down are left unmapped on purpose: a window-wide shortcut would steal scrolling from the Study materials list.
- 2026-12-19, round 6: checked the README by following it in a fresh clone of the branch. `app.py` and `python -m prep` both start, and the tests pass, with the 6 Manim tests skipped because `manim/` isn't in git. The code uses nothing newer than Python 3.10, which matches the README. Fixed the README:
  - It claimed the template's slideshow is included. It now explains that `manim/linear_regression` isn't in git and what a fresh copy shows.
  - Added "If something goes wrong": the iCloud hidden-file Qt plugin error, links that don't open, and damaged save files.
  - The README is the only change; reinstalling packages to check the setup steps would have gone over the 200 MB install limit, so I reused the existing venv.
- 2026-12-19, round 7 (bug hunt): moving on from a YouTube item before its thumbnail arrived made the late download call into the deleted preview, raising "Internal C++ object (PreviewCard) already deleted" for every such item. This is reproducible in a real event loop by stepping through the videos quickly. Late images for a closed item are now dropped, and up to 64 downloaded images are kept in memory, so revisiting a video shows its thumbnail at once without downloading it again. Added a regression test.
- 2026-12-19, round 8 (bug hunt): fuzzed the app in a real event loop, 800 random actions × 5 seeds, with no errors. Then fixed a full-screen state bug found by reading the code. Leaving full screen outside the app (macOS green button, Ctrl+Cmd+F, the window manager) left the header and list hidden in a normal window, and the button still read "Exit full screen". The window state is now watched and the chrome comes back. Leaving full screen also returns a maximized window to maximized instead of a normal window. Added a test, which fails on the old code.
- 2026-12-19, round 9 (usability): the window now remembers its size, position and divider position between launches. Closing while in full screen reopens as a normal window at the size it had before full screen. Bad stored values are ignored. The tests now give the offscreen platform a 1920×1200 screen (`tests/offscreen_screen.json`): the default 800×800 screen is smaller than the app's minimum size, and Qt shrinks restored windows to fit it. Added two tests.
- 2026-12-19, round 10 (usability): a slide line starting with "# " or "## " showed up literally (e.g. "# Heading"). Lines starting with one to three #s are now a subheading: serif, between body and title size. The add/edit dialog hint mentions it. Added `tests/test_slides.py` (5 tests): paragraphs, lists, subheadings, inline bold/code, HTML escaping, empty input, and a long slide that has to shrink to fit.
- 2026-12-19, round 11 (data safety): two copies of the app open at once each kept their own workspace in memory, and the last one to save silently overwrote the other's changes. The app now holds a lock file (`app.lock` in the data folder). A second copy says "USAAIO Prep is already open" and quits. A lock left by a copy that crashed or was killed is taken over, which I checked by killing the app and relaunching. Added 2 tests, including the dead-owner case.
  - Idea, not built: have the second launch bring the open window to the front instead of showing a message. That needs a QLocalServer channel between the copies.
- 2026-12-19, round 12 (responsiveness): a recording's preview frame was decoded on the UI thread when the item was selected, so a large or slow-disk video froze the window for that time. It now decodes in a background thread and arrives on the main thread. It's dropped if the item was closed meanwhile, and cached by path and modification time, so revisiting is instant. Added 2 tests. Event-loop fuzz with recordings in the workspace (800 actions × 2 seeds): no errors.
- 2026-12-19, round 13 (data safety): when saving failed (disk full, read-only folder), a warning box appeared on every change, and quitting lost the unsaved changes silently. Now the warning appears once, later failures show a small note, and the next successful save says "Saved again". Changes made in between are written then. On quit, the app tries once more and asks before quitting if saving still fails. Added a test.
- 2026-12-19, round 14 (final review): re-checked the main screens after all the changes, with no regressions. Fixed one alignment detail: the category headings on Study materials started 4 px right of the rows under them, because QLabel indents text when it has a border. They now line up (checked in pixels).

## Ideas for bigger changes (not built)

- **Play YouTube, web pages and recordings inside the app.** Needs PySide6-Addons (QtWebEngine and QtMultimedia, about 1 GB), which is over tonight's install limit. Previews open in the browser or video player instead.
- **Bring the open window forward on a second launch**, instead of the "already open" message. Needs a QLocalServer channel between the copies.
- **Drag and drop** to reorder items and folders in the lesson list, and to drop .mp4 files or rendered Manim folders straight onto it.
- **Undo** for deletes and moves: a short "Undo" in the toast, backed by a snapshot of the workspace.
- **Search or filter** for the lesson list and study materials, once there are many items.
- **Speaker notes on a second screen** in full screen: notes and the next item on the laptop, the slide on the projector.
- **Images in slides by drag and drop**, copied into the data folder so the workspace doesn't depend on where the file was.
- **Decide about `manim/` in git.** It is about 50 MB of clips; Git LFS or a release download would keep the repo small while making the template's slideshow work on a fresh copy.
- **Package as an app** (PyInstaller or Briefcase), so students don't need Python or a venv.
