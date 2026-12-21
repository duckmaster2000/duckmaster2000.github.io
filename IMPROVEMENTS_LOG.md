# Improvements log

Small fixes made one at a time on the `small-improvements` branch. Each line says what changed and what could
not be fixed. This file stays in the repository; the website build leaves it out.

## Changes

1. **Teacher page, Export:** a title or description with a backslash (`C:\Notes`, `\x`, `\N`) made the exported
   `.py` file invalid Python, so the desktop app could not import it. Backslashes are now doubled in the
   file's docstring (the `TITLE` line was already safe), and a test checks such a file parses without warnings.
   Not fixed: `manim-teaching/app/lecture_io.py` (the desktop app's own exporter, copied here) has the same bug;
   it should be fixed in Manim Teaching itself and copied over, not changed only here.

## Ideas for bigger or visible changes (not made)

- Fix the backslash-in-docstring bug in Manim Teaching's `app/lecture_io.py` export (see change 1), then copy
  the fixed file into `manim-teaching/`.
