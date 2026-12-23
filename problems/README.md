# The problem bank

Every practice problem on the site's **Problemset** tab is one JSON file in this folder, `problems/<id>.json`.
Lectures, folders and mock tests refer to problems by id, so a problem changed here changes everywhere it is used.

The easiest way to add or change a problem is the Problemset tab itself: switch to **Edit**, open a folder and choose
**Add problems → Write a new problem**, or **Edit** on any problem. A teacher signed in on the Teacher page saves to
this folder (a commit to `main`); anyone else saves only in their own browser.

When the site is published (`.github/lectures/site.py publish`), every valid file here goes into one file,
`problems/bank.json`, that the pages load. A file that breaks the rules below is left out, and the run shows a
warning naming the file and what is wrong.

## A problem

```json
{
  "id": "one-gradient-descent-step",
  "number": 1061,
  "title": "One Gradient-Descent Step",
  "statement": "A model has loss \\(L(w)=(w-3)^2\\) and starts at \\(w=0\\). ...",
  "topics": ["optimization"],
  "difficulty": 1,
  "round": 1,
  "type": "number",
  "answer": {
    "parts": [
      { "label": "New w", "kind": "number", "value": 0.6, "tolerance": 0.001 }
    ]
  },
  "hints": ["The gradient is \\(2(w-3)\\)."],
  "explanation": "At \\(w=0\\) the gradient is \\(-6\\), so \\(w \\leftarrow 0 - 0.1 \\cdot (-6) = 0.6\\).",
  "source": "hand-written",
  "origin": "",
  "status": "approved",
  "added": "2026-12-20"
}
```

| Field | What it holds |
|---|---|
| `id` | The file name without `.json`: lower-case letters, digits and `-`, at most 80 characters. |
| `number` | The problem's number on the site, unique across the bank: its page is `problemset/?p=1061`. Take the next number after the highest one in use, and never reuse or change a number once it is published, since links and tests point to it. The Problemset editor numbers new problems itself. |
| `title` | A short name, shown in lists. |
| `statement` | The problem, in Markdown (below). |
| `topics` | At least one topic. Tests balance by topic, and results link weak topics to practice and to lectures. Reuse the topics already in the bank where you can. |
| `difficulty` | 1 Warm-up, 2 Easy, 3 Medium, 4 Hard, 5 Very hard. A timed test counts 2, 3, 5, 8 and 12 minutes for them, and three times as long for a coding problem. |
| `round` | The USAAIO round the problem prepares for: 1, 2 or 3. A problem without it counts as Round 1. Practice, folders and mock tests can be filtered by round. |
| `type` | `number`, `choice`, `code` (what code prints), `formula`, `explain`, or `program` (a coding problem, shown as “Coding”: see below). It describes the problem; how it is marked comes from `answer`, and for `program` from its tests. |
| `answer` | Parts the site can check, a model answer `text`, or both (below). |
| `hints` | Optional, gentlest first. Practice shows them one at a time; tests never do. |
| `explanation` | Optional. How to get the answer, shown with the solution. |
| `source` | `hand-written`, `olympiad` (a past olympiad problem: put which one in `origin`) or `ai` (written by an AI). |
| `origin` | Optional. Where the problem comes from. |
| `status` | `approved` once a teacher has checked the answer, else `unreviewed`. Unreviewed problems are marked “Answer not checked yet”, and a test can leave them out. |
| `added` | Optional. The date it was added. |

### Answers

`answer.parts` is a list; each part has a `label` and a `kind`:

| Kind | Fields | A student's answer is right when |
|---|---|---|
| `number` | `value`, `tolerance` (default 0), `percent` (optional, true) | it is within `tolerance` of `value`. Students may type expressions: `2/3`, `sqrt(6)`, `ln 2`, `3pi/4`, `1e-4`, `1,200`. With `percent`, a value of 0.42 also accepts `42` and `42%`. |
| `vector` | `values`, `tolerance` | it has as many numbers, each within `tolerance`. Commas, spaces, brackets, `tensor([...])` and `torch.Size([...])` are all fine. |
| `choice` | `options` (two or more), `correct` (the index of the right one, from 0) | the right option is picked. |
| `text` | `accept` (a list) | it matches one of them, ignoring case, spaces and a final full stop. |

`answer.text` is a model answer in Markdown. A problem with no parts (a proof, an explanation) must have one:
in practice the student compares their answer with it and says whether they had it; in a test they mark it
themselves on the results page.

### Writing maths and code

The statement, hints, explanation and model answer are Markdown: a blank line starts a new paragraph, `**bold**`,
`*italic*`, `` `code` ``, `- ` and `1. ` lists, `| tables |` (a `--:` column is right-aligned), fenced code blocks
with three backticks, and `#` headings.

Maths is LaTeX between `\(` and `\)` in a line, or `\[` and `\]` for a line of its own. In JSON every backslash is
written twice: `"\\(x^2\\)"`.

## Coding problems

A problem with `"type": "program"` is solved by writing Python in an editor on its page. **Run** runs the file, shows
what it prints and tries the samples; **Check** runs every test and says what went wrong: what was called, what was
expected and what the code gave. The code is kept in the visitor's browser.

The Python runs in the visitor's own browser ([Pyodide](https://pyodide.org), loaded from a public server the first
time), so there is nothing to install and no server of ours. That also means that the tests, the hidden data and the
answers are files anyone can find who looks for them: fine for practice, not for an exam.

Its JSON has `"answer": {}` and a `code` field:

```json
"code": { "packages": ["numpy", "pandas"], "files": ["orders.csv"], "hidden": ["orders.csv"], "seconds": 60 }
```

| Field | What it holds |
|---|---|
| `packages` | `numpy`, `pandas`, `scikit-learn` (brings SciPy), `torch`. A visitor downloads only what is named; PyTorch is about 40 MB with its Python. A problem that trains with PyTorch also needs `sympy`, which its optimizers import (added by itself when `torch` is `optional`). |
| `optional` | Optional. Packages that are loaded only when the visitor's code imports them, such as `torch`. |
| `files` | Optional. Data in `problems/code/<id>/files/`: shown on the page and next to the visitor's program. |
| `hidden` | Optional. Data in `problems/code/<id>/hidden/`, for the tests only. |
| `seconds` | Optional. How long the program may take before it is stopped, from 1 to 300 (10 if left out). |

The rest is in the folder `problems/code/<id>/`:

- `starter.py`: what the editor starts with.
- `solution.py`: a full solution, shown by **Show the answer**. The tests compare with what it gives.
- `checks.py`: the rules and the tests, for example:

  ```python
  rules(imports=["numpy"], ban=["np.linalg", "@"])

  @sample("Two rows")                      # shown on the page, tried by Run and by Check
  def _(s):
      same(s, "distances", np.array([[0.0, 0.0], [3.0, 4.0]]))

  @check("Rows that are equal")            # only tried by Check
  def _(s):
      same(s, "distances", np.ones((3, 2)))
  ```

  What can be used there is explained at the top of `problemset/coding/grader.py`. `counting.py` (fixed PyTorch
  models), `tables.py` (cleaning tables) and `projects.py` (regression with a score) next to it hold the tests that
  problems of one kind share.
- `samples.json`: the samples as the page shows them. It is written by the command below, not by hand.

After adding or changing one, run this from any folder where `npm install pyodide@0.29.0 pyodide-torch@npm:pyodide@314.0.2` was run:

```
node <this repository>/problems/code/check_all.mjs --samples             # all of them, about a minute
node <this repository>/problems/code/check_all.mjs cosine --samples      # those with "cosine" in the id
```

It checks that the solution passes every test and that the starter code does not, and writes `samples.json`.
`make_tables.py` and `make_regression.py` made the data files (always the same ones).

PyTorch is an unofficial build for the browser, kept in `js/vendor/torch/` (its README says where it is from and what it
can't do). It needs a newer Python than the other problems use, so a problem with `torch` in its `packages` runs in that
one. `check_all.mjs` does the same.

**Problemset → Python editor** (`problemset/?python`) runs any code, without a problem, with the packages it imports.

### Writing one on the website

**Add problems → Write a new problem** in a folder, with the type **Coding**, asks for the starter code, the solution
and the tests, and **Try it** runs the tests on both. A problem is saved only when its solution passes every test and
its starter code does not. The tests are written as inputs for one function, or as Python (`checks.py` itself), which is
needed for anything `same` with plain inputs can't say. Saved for oneself, the four files are kept in the browser, in
the problem's `code.sources`; saved to the bank, they are committed to `problems/code/<id>/` like the others, with
`samples.json` made from what the solution gave. Data files (`files`, `hidden`) can't be added there: put them in the
repository. A problem that has some keeps them when its code is changed.

`checks.py` files made this way start with a comment that says so. The form shows them as inputs again as long as
nothing else was added to them by hand.

### In a mock test

A coding problem has its editor in the test. Run tries the samples; the other tests run when the test is finished. The
mark is the part of them that passes (3 of 4 is 0.75), or nothing when a rule of the problem was broken.

## Where problems are used

- **Lectures**: a lecture's `meta.json` lists its problems, each pinned to a section (the beat's index) or to the
  whole lecture: `"problems": [{"id": "one-gradient-descent-step", "section": 8}, {"id": "...", "section": null}]`.
  Set them, signed in as a teacher on the Teacher page, from any of three places: the Problemset tab in Edit mode
  (**Add to a lecture** on a problem's page, or **Add problems** on a lecture's problem list); the Lessons tab in
  Developer mode (**Add problems** under a Manim lecture); or the Teacher page (**Problems** next to the lecture).
  Changing them needs no new render.
- **Lessons**: under a Manim lecture on the Lessons tab, the lecture's problems are listed. In Developer mode,
  anyone can add more to that lesson; like the rest of the Lessons tab, they are kept in that browser (and in its
  exports).
- **Class folders**: `problemset/folders.json`, `{"folders": [{"name": "...", "problems": ["id", ...]}]}`. Change
  them on the Problemset tab in Edit mode, signed in as a teacher, then **Publish**.
- **Mock tests** are made from the bank in the browser. A test's link lists its problems, so everyone who opens
  it gets the same test.
