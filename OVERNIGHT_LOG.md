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
