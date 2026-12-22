# Lectures on the website

The website's **Lectures** page (`/lectures/`) plays Manim lectures one animation at a time. The lectures
are not rendered on anyone's computer: GitHub renders them whenever a lecture is added or changed, and
publishes them with the rest of the site.

This folder holds the lectures' code (`lectures/<name>/`) and a copy of Manim Teaching's render engine
(`render.py`, `utils/`, `tools/`, parts of `app/`), so GitHub can render exactly as Manim Teaching does.

## One-time setup on GitHub

1. Merge the branch that adds this into `main`.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
   From then on the whole site (homepage included) is published by the *Lectures* workflow on every push
   to `main`, instead of straight from the branch.
3. Check that Actions are switched on: **Settings → Actions → General** (they are unless someone turned them off).

The first run renders every lecture marked for the website, so it takes longest.

## Adding or changing a lecture

**Teacher page** (`/lectures/teach.html`): connect with a GitHub token, choose a `.py` file, pick a
quality and click *Upload and render*. The page follows the render and shows the error if it fails. It
also lists every lecture with *Render again*, *Details*, *Edit* (title, author, description, quality, on the
website or not), *Problems* and *Delete*. Only people who can push to the repository can use it.
*Start from the template* makes a new lecture from `tools/scaffold.py`'s template, as `render.py --new` does.

*Details* shows a lecture's length, size and last render, and does what Manim Teaching's render window does
besides rendering, on GitHub's machines:

* *Check* builds every scene without rendering anything (`tools/smoke.py`), so mistakes show up in a minute or two;
* *Draft* renders only the ticked sections (or scenes) at the chosen quality (480p unless changed), as
  `render.py --beats … --no-package` does. The video is the run's `draft-<name>` artifact, kept for 7 days;
  the website does not change;
* *Export* downloads the lecture as one `.py` file, the same file Manim Teaching's *Export…* writes.

*Present live* needs Manim on the presenter's own computer, so it stays in the desktop app.
The top of the page explains what a Manim lecture file is, with a short example, for people new to Manim.

It accepts:

* a plain lecture file: a `.py` file with a class based on `BeatLecture` (download the template from
  the teacher page, or make one with `python render.py --new my_talk "My Talk"` in Manim Teaching);
* an exported lecture: Manim Teaching's *Export…* (or `python render.py my_talk --export my_talk.lecture.py`)
  writes one `.py` file holding the whole lecture folder, pictures and support packages included.

**Without the teacher page:** add the folder `manim-teaching/lectures/<name>/` with `lecture.py`,
`__init__.py` (empty) and `meta.json`, by `git push` or GitHub's *Add file → Upload files*.

`meta.json`:

| Key | Meaning |
|---|---|
| `title`, `author`, `description` | shown on the Lectures page |
| `scene` (or `scenes`, a list) | the lecture's class name(s) |
| `requires` | support packages it imports, e.g. `["_compression_is_intelligence"]` |
| `website` | `true` to render it and show it on the website |
| `web_quality` | `"l"` 480p, `"m"` 720p (default), `"h"` 1080p, `"p"` 1440p (1080p and 1440p also make a 720p copy) |

## Putting a lecture in a lesson folder

Once a lecture is on the Lectures page, it can also go into the **Lessons** tab like a slide or a video:
switch to *Developer*, click *Add slide or video* (or *+* on a folder), choose the type **Manim** and pick
the lecture. The lesson shows the lecture's own player (*Next*, *Back*, *Sections*, quality, full
screen). While the player has the focus, the arrow keys step through the lecture; click outside it to
move between lesson items again. Lesson folders are saved in each visitor's browser, like everything
else in the Lessons tab.

## What the workflow does

`.github/workflows/lectures.yml` runs on every push and when started by hand (Actions tab → Lectures →
*Run workflow*, or *Render again* on the teacher page). A run started with the mode *check* or *draft* (the
teacher page's *Check* and *Draft*) does only that, for one lecture, and builds and publishes nothing. Otherwise:

1. **Find changed lectures**: a lecture is rendered again when its folder, the shared code it uses
   (`utils/`, `render.py`, `tools/package.py`, `requirements.txt`, its support packages), its class name or
   its quality changes. A new title or description is applied without rendering.
2. **Render** each of them, on its own machine, with the same package versions as Manim Teaching
   (`requirements.txt`).
3. **Build the website**: the site's own files plus every rendered lecture.
4. **Publish to GitHub Pages** (only on `main`; on other branches the built site is kept as the run's
   `github-pages` artifact, to download and look at).

Finished renders are kept in the repository's **lecture-renders** release (one `.tar` per lecture, and
`state.json`), not in git, so videos never bloat the repository. Don't edit that release by hand; deleting a
lecture's `.tar` there makes it render again on the next run.

If a render fails, the lecture's last good version stays on the website. The error is shown on the teacher
page and on the run's page under Actions. The same code is not tried again until it changes (or someone
clicks *Render again*).

## Things to know

* **Size:** GitHub Pages allows 1 GB for the whole site. At 720p *Linear Regression* is about 55 MB;
  1080p roughly doubles that. The workflow warns at 800 MB and refuses to publish more than 1 GB.
* **Time:** each run spends a couple of minutes installing manim before it renders. Short lectures take a
  few minutes in all; long ones take longer. A render is stopped after 3 hours.
* **Fonts:** text that names no font is set in Liberation Serif, which has the letter widths of the Times New
  Roman used on macOS and Windows, so slides keep their layout. A lecture that names another font needs that
  font installed in the workflow.
* **Public:** in a public repository anyone can read the lectures' code. The player links to it (*Code*).
* **Keeping in step with Manim Teaching:** this is a copy. When Manim Teaching's `utils/` or `render.py`
  change, copy them here; every lecture then renders again.

## Tests

```
python3 .github/lectures/test_site.py               # the workflow's helper (plan, render, publish)
node .github/lectures/test_lecture_file.mjs         # reading lecture files in the browser, against lecture_io.py
```

`MANIM_PYTHON=<a Python with manim>` adds a real render to the first; `MANIM_TEACHING=<Manim Teaching folder>`
adds an exported lecture with a support package to the second.
