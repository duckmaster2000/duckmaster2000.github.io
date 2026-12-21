# Improvements log

Small fixes made one at a time on the `small-improvements` branch. Each line says what changed and what could
not be fixed. This file stays in the repository; the website build leaves it out.

## Changes

1. **Teacher page, Export:** a title or description with a backslash (`C:\Notes`, `\x`, `\N`) made the exported
   `.py` file invalid Python, so the desktop app could not import it. Backslashes are now doubled in the
   file's docstring (the `TITLE` line was already safe), and a test checks such a file parses without warnings.
   Not fixed: `manim-teaching/app/lecture_io.py` (the desktop app's own exporter, copied here) has the same bug;
   it should be fixed in Manim Teaching itself and copied over, not changed only here.

2. **Lectures page and player:** when the list of lectures or a lecture's manifest could not be loaded (offline,
   a server error, a damaged file), the page said "No lectures are published yet" or "This lecture is not on the
   website yet". It now says which it was: no connection, an error number, or a damaged file; only a real 404
   keeps the old wording. Same notice element, no visual change.

## Ideas for bigger or visible changes (not made)

- Fix the backslash-in-docstring bug in Manim Teaching's `app/lecture_io.py` export (see change 1), then copy
  the fixed file into `manim-teaching/`.
- The Lessons tab loads Tailwind from `cdn.tailwindcss.com`, which warns in the console that it is not meant for
  production, and makes the page depend on that site being up. Building the CSS once with the Tailwind CLI and
  committing it would fix both, but must be checked carefully so nothing looks different.
- The browser test suites (Lessons, folders, player, Teacher page, Problemset) live outside the repository.
  Moving them into it, with a small script to run them, would let anyone run them before a merge.
