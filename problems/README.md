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
| `difficulty` | 1 Warm-up, 2 Easy, 3 Medium, 4 Hard, 5 Very hard. A timed test counts 2, 3, 5, 8 and 12 minutes for them. |
| `round` | The USAAIO round the problem prepares for: 1, 2 or 3. A problem without it counts as Round 1. Practice, folders and mock tests can be filtered by round. |
| `type` | `number`, `choice`, `code` (what code prints), `formula` or `explain`. It describes the problem; how it is marked comes from `answer`. |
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
