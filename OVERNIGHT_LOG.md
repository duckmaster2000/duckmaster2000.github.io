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
