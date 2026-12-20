# `utils/` - function and class index

Reusable pieces for building lectures that Manim does not provide (it has no LaTeX
here, so even formulas are built from these).  **Import from the module that owns the
thing**, e.g. `from utils.plots2d import Plot, StackBar`.  `utils/__init__.py`
deliberately re-exports nothing (so `utils.tempo.smooth` never shadows Manim's `smooth`).

If you add a helper, put it in the file whose category fits and add its name here.
Names starting with `_` are private to their file and not listed.

| I want to...                                   | Look in            |
|-------------------------------------------------|--------------------|
| write the lecture itself (beats, main)          | `slides.py`        |
| change colours, make text, fit to width         | `style.py`         |
| change global speed / easing                    | `tempo.py`         |
| fade / move things in custom ways               | `animation.py`     |
| make something redraw itself every frame        | `live.py`          |
| scatter plots, stacked bars (2-D)               | `plots2d.py`       |
| 3-D surfaces, boxes, scatter, residuals         | `plots3d.py`       |
| formulas, fractions, symbols, formula morphs    | `text.py`          |
| keep sub/superscripts on one baseline           | `alignment.py`     |
| vectors, matrices, brackets, labelled boxes     | `matrices.py`      |
| fisheye timeline with pictures                  | `timeline.py`      |
| recap slide layout                              | `recap.py`         |
| images from the lecture's `assets/` folder      | `images.py`        |
| folder locations                                | `paths.py`         |

---

## Lecture framework

### `slides.py`
- **`BeatLecture`** - base class of every lecture (a `manim_slides.Slide` + `MovingCameraScene`).
  - `main()` - override: call `self.beat("Title", self.beat_00_title)` ... in order.
  - `beat(title, method)` - runs one beat (honours `LECTURE_BEATS=2,3` for partial renders), starts a new slide
    and records the title for the player's beat menu.
  - `self.shared` - dict for handing objects from one beat to the next.
  - Writes `build/<slug>/slides/<Scene>.json` and `<Scene>.beats.json` (read by `tools/package.py`).
  - `speed`, `min_run` - class attributes for the tempo of this lecture.

### `paths.py`
`ROOT`, `LECTURES`, `BUILD`, `RENDERED` (folders) - `lecture_dir(slug)`, `build_dir(slug)`, `rendered_dir(slug)`.

### `fastimage.py` - fast `ImageMobject` drawing
Installed by `fastcache.install_speedups()`. Replaces `Camera.display_multiple_image_mobjects`: culls off-screen pictures,
resizes only the visible region, caches resized copies and faded versions, shares read-only pixel arrays between copies.
`RESAMPLE_OVERRIDE` (e.g. `Image.BILINEAR`) swaps the resize filter; live mode sets it.

### `fastcache.py` - speed-ups that do not change a pixel
Installed automatically when `utils.slides` is imported (so for `render.py` and for live mode alike); you never call it.
- `install()` - identical `Text(...)` / `MarkupText(...)` objects are built once, then copied.
- `install_speedups()` - `Mobject.__deepcopy__` (every `.copy()`, `Transform`, `FadeIn(...)` start; ~50x faster: shares
  immutable members such as colours and SVG path objects), `Mobject.get_family` (one pass), `Camera.set_cairo_context_path`
  (vectorised), and shapes entirely outside the frame are not drawn.

---

## Look and feel

### `style.py` - palette and tiny helpers
- Colours: `BG`, `FG`, `MUTED`, `FAINT`, `BLUE`, `ORANGE`, `RED`, `MINT`, `GOLD`, `PURPLE`
- `BASE_W` - the scene's frame width
- `T(s, size, color)` - shorthand for `Text`
- `fit_width(mob, w)` - scale a mobject down to at most width `w`

### `tempo.py` - global speed and easing
- `smooth(t)` - the lecture's easing curve
- `SPEED`, `MIN_RUN` - default speed multiplier and shortest allowed animation

### `images.py` - pictures from the lecture folder
- `set_asset_dir(path)` - call once at the top of a lecture
- `asset(name)` - path of a file in `assets/`, or `None`
- `image_or(name, builder, width)` - the image if present, otherwise `builder()` (vector fallback)

---

## Animation

### `animation.py` - custom animations
- `SetAlpha` - fade a family to a visibility level without disturbing updaters
- `ShiftBy` - move by a vector (opacity untouched)
- `StretchLine` - animate a horizontal line's end-points
- `set_vis(mob, v)` - set visibility instantly (0..1) for a whole family

### `live.py` - per-frame ("live") mobjects
- `Dyn` - container rebuilt every frame by `builder()`
- `static_copy(mob)` - frozen, updater-free copy (safe to `FadeOut`)
- `hard_remove(scene, *mobs)` - remove for good (drop updaters, empty `Dyn`s, remove from the scene)

---

## Plots and diagrams

### `plots2d.py`
- `Plot` - framed scatter-plot canvas with ticks and labels
- `StackBar` - live bar made of one slab per data point
- `box_clip(xr, yr, p, d)` - clip a line to a box

### `plots3d.py` - hand-rolled orthographic 3-D engine
- Scene and rig: `Stage3D`, `Rig3D`, `Box3D`
- Coordinates: `Win` (data -> box coordinates, view window), `win_curve`, `vis_curve`, `dense_line`, `dense_curve`
- Things to draw: `Surface3D`, `Scatter3D`, `Residuals3D`, `LiveLine`, `ProjPath`, `ProjPoly`, `Dash3D`
- Labels: `Tag3D`, `AxisLabel3D`, `EndLabel3D`
- `fade3d(parts, v)` - fade a live 3-D rig without freezing it

### `timeline.py`
- `TimeScale` - fisheye year -> x map
- `Milestone` - a labelled dot / picture on the timeline

### `recap.py`
- `Comp` - a picture (2-D parts + 3-D stages) shrunk and moved as one thing
- `rtext(lines1, lines2, size)` - the two sentences of a recap block
- Layout constants: `REC_ROW_Y`, `REC_PLOT_CX`, `REC_PLOT_H`, `REC_TEXT_X`, `REC_TEXT_SIZE`, `REC_FULL`

---

## Text, formulas, matrices

### `text.py` - text and formulas without LaTeX
- `MK(markup, size, color)` - markup text (`<sub>`, `<sup>`, `<span foreground=...>`)
- `TM(markup, size, color)` - `MK` with tildes (`~` after a letter puts a tilde over it)
- `sym(name, sub, color, size)` - one coloured symbol (w₁, x₂, b ...)
- `make_frac(top, bottom, pad, stroke, color)` - a fraction
- `tilde_over(glyph, color)` - hand-drawn tilde above a glyph
- `place_left(g, x, y)` - pin a group's left edge to `x`
- `text_units(mob, markup)` - split a formula into its terms
- `diff_morph(scene, old, new)` - morph one formula into another, keeping unchanged terms

### `alignment.py` - baseline alignment
- `baseline_of(mob)` - y of a text mobject's baseline
- `align_baselines(items)` - make baselines agree (fractions: their rule)
- Importing the package also patches `Mobject.arrange` so sub/superscripts and fractions line up automatically.

### `matrices.py`
- `Mat` - bracketed matrix of mobjects
- `make_vec(entries, col, gap)` - bracketed vector (column or row)
- `bracket_pair(g, pad, arm, color, stroke)` - `[ ]` hugging a group
- `hdots`, `vdots`, `ddots` - horizontal / vertical / diagonal ellipsis
- `lab_rect(w, h, label, ...)` - solid rectangle with a centred label

---

## Imported 3Blue1Brown lectures

### `gl_compat.py` - ManimGL names on Manim CE
Used only by lectures converted with `tools/import_3b1b.py` (`from utils.gl_compat import *`). Not for new lectures.
- **`InteractiveScene`** - a `BeatLecture` whose whole `construct()` is one beat; `embed()` = a click (`next_slide()`).
  Has `frame`, `file_writer` (stub), and no-op `checkpoint*`, `add_sound`, `wait_until`.
- **`Tex`, `TexText`, `Text`** - formulas as Unicode text (`latex_to_text`); `tex["part"]`, `get_part_by_tex`,
  `set_color_by_tex`, `t2c`, `tex_to_color_map`. If a part cannot be matched, the whole expression is used.
- **`DecimalNumber`, `Integer`, `ChangeDecimalToValue`, `CountInFrom`, `Variable`** - LaTeX-free numbers.
- **`NumberLine`, `UnitInterval`, `Axes`, `NumberPlane`** - GL argument names (`width`, `height`, `unit_size`);
  numbers use `DecimalNumber`.
- **`Rectangle(width, height)`, `RoundedRectangle`, `Brace`, `ArrowTip`, `TrueDot`, `GlowDot`, `random_bright_color`,
  `color_gradient(..., interp_by_hsl)`**
- **Animations**: `LaggedStartMap`, `LaggedStart` (accepts lists/generators), `FlashAround`, `FlashUnder`, `FadeIn(shift=)`,
  `time_span=(a, b)` on any animation, `.animate.set_anim_args(run_time=...)`.
- **Missing art**: `ImageMobject`, `SVGMobject`, `VideoMobject` return labelled placeholders when the file is not in the
  repo; `PiCreature`, `Randolph`, `Mortimer`, `TeacherStudentsScene` are simple stand-ins.
- **`missing_module(name)`** - stand-in for optional libraries (e.g. `torch`) so the module still imports.
- Mobject extras: `get_grid`, `replicate`, `set_backstroke`, `always`/`f_always`, `set_width`/`get_width`, `pfp`,
  `make_3d`, `align_data_and_family`, `set_opacity` on groups.

### `slides.py` - multi-scene lectures
A lecture's `meta.json` may list several scenes (`"scenes": [...]`); `render.py` renders them in one `manim` call and
`tools/package.py` joins them into one lecture, renumbering beats.
