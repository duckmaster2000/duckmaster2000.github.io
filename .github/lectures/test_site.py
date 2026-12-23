"""Tests for site.py:  python3 .github/lectures/test_site.py

They copy the repository's lecture code into a temporary folder and use a plain folder in place of the
GitHub release.  The render tests need a Python that has manim: set MANIM_PYTHON to it (they are skipped
otherwise), e.g.  MANIM_PYTHON=~/Downloads/"Manim Teaching"/.venv/bin/python
"""
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
REAL_REPO = HERE.parents[1]
SITE_PY = HERE / "site.py"
MANIM_PYTHON = os.path.expanduser(os.environ.get("MANIM_PYTHON", ""))
DEMO = "gradient_descent_intro"

BROKEN = '''import sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from manim import *
from utils.slides import BeatLecture


class BrokenLecture(BeatLecture):
    def main(self):
        self.beat("Only beat", self.beat_0)

    def beat_0(self):
        self.play(Write(Text("hi")))
        raise ValueError("deliberate mistake on line 16")
'''


class SiteTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="lectures_test_"))
        self.repo = self.tmp / "repo"
        self.release = self.tmp / "release"
        self.repo.mkdir()
        (self.repo / "index.html").write_text("<p>home</p>")
        (self.repo / "css").mkdir()
        (self.repo / "css" / "app.css").write_text("body{}")
        (self.repo / ".github").mkdir()
        (self.repo / ".github" / "secret.txt").write_text("not for the site")
        (self.repo / "IMPROVEMENTS_LOG.md").write_text("notes kept in the repository, not on the site")
        shutil.copytree(REAL_REPO / "manim-teaching", self.repo / "manim-teaching",
                        ignore=shutil.ignore_patterns("build", "rendered", "media", "__pycache__", "manim.cfg"))
        # the big lecture would take minutes to render: keep only the demo
        shutil.rmtree(self.repo / "manim-teaching" / "lectures" / "linear_regression")

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    # -- helpers ---------------------------------------------------------------------------------------
    def run_site(self, *args, python=None, ref="refs/heads/main", **env):
        out = self.tmp / "github_output"
        out.write_text("")
        e = dict(os.environ, LECTURES_REPO=str(self.repo), LECTURES_RELEASE_DIR=str(self.release),
                 GITHUB_OUTPUT=str(out), GITHUB_REF=ref, GITHUB_REF_NAME=ref.rsplit("/", 1)[-1],
                 GITHUB_SHA="abc123", GITHUB_REPOSITORY="owner/site", GITHUB_SERVER_URL="https://github.com",
                 GITHUB_RUN_ID="42", **env)
        e.pop("GITHUB_STEP_SUMMARY", None)
        p = subprocess.run([python or sys.executable, str(SITE_PY), *args], env=e, capture_output=True, text=True)
        outputs = dict(line.split("=", 1) for line in out.read_text().splitlines() if "=" in line)
        return p, outputs

    def plan(self, **env):
        p, o = self.run_site("plan", **env)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        return {j["slug"]: j for j in json.loads(o["matrix"])}

    def meta(self, slug):
        return self.repo / "manim-teaching" / "lectures" / slug / "meta.json"

    def set_meta(self, slug, **changes):
        m = json.loads(self.meta(slug).read_text())
        m.update(changes)
        self.meta(slug).write_text(json.dumps(m))

    def add_lecture(self, slug, text, **meta):
        d = self.repo / "manim-teaching" / "lectures" / slug
        d.mkdir()
        (d / "__init__.py").write_text("")
        (d / "lecture.py").write_text(text)
        (d / "meta.json").write_text(json.dumps(dict({"title": slug, "scene": "BrokenLecture", "website": True}, **meta)))

    def fake_render(self, slug, job, ok=True):
        """What a render job leaves in out/, without running manim."""
        out = self.repo / "out"
        out.mkdir(exist_ok=True)
        if ok:
            src = self.tmp / "fake" / slug
            (src / "thumbs").mkdir(parents=True, exist_ok=True)
            (src / "clips" / "720p").mkdir(parents=True, exist_ok=True)
            (src / "clips" / "720p" / "000.mp4").write_bytes(b"video")
            (src / "thumbs" / "000.jpg").write_bytes(b"jpg")
            (src / "manifest.json").write_text(json.dumps({
                "slug": slug, "title": "Old title", "author": "", "description": "",
                "variants": {"720p": {"bytes": 5, "dir": "clips/720p"}}, "beats": [{"index": 0, "slide": 0, "title": "B"}],
                "slides": [{"i": 0, "beat": 0, "duration": 90.0}]}))
            with tarfile.open(out / f"{slug}.tar", "w") as t:
                t.add(src, arcname=slug)
        result = {"slug": slug, "quality": job["quality"], "hash": job["hash"], "commit": "abc123", "at": "now",
                  "seconds": 1, "ok": ok, "bytes": 10}
        if not ok:
            result["error"] = "ValueError: boom"
        (out / f"{slug}.result.json").write_text(json.dumps(result))

    def publish(self, ref="refs/heads/main"):
        p, _ = self.run_site("publish", ref=ref)
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        shutil.rmtree(self.repo / "out", ignore_errors=True)
        site = self.repo / "_site" / "lectures"
        return (json.loads((site / "rendered" / "index.json").read_text()),
                json.loads((site / "status.json").read_text())["lectures"])

    # -- tests ---------------------------------------------------------------------------------------------
    def test_first_plan_renders_every_website_lecture(self):
        jobs = self.plan()
        self.assertEqual(list(jobs), [DEMO])
        self.assertEqual(jobs[DEMO]["quality"], "m")

    def test_lectures_not_on_the_website_are_left_alone(self):
        self.set_meta(DEMO, website=False)
        self.assertEqual(self.plan(), {})
        index, status = self.publish()
        self.assertEqual(index, [])
        self.assertEqual(status[DEMO]["state"], "hidden")

    def test_render_publish_and_up_to_date(self):
        job = self.plan()[DEMO]
        self.fake_render(DEMO, job)
        index, status = self.publish()
        self.assertEqual([e["slug"] for e in index], [DEMO])
        self.assertEqual(index[0]["title"], "Gradient Descent in Three Steps")   # meta.json wins over the manifest
        self.assertEqual(index[0]["minutes"], 1.5)
        self.assertTrue(index[0]["source"].endswith(f"/owner/site/blob/main/manim-teaching/lectures/{DEMO}/lecture.py"))
        self.assertEqual(status[DEMO]["state"], "published")
        self.assertTrue((self.release / f"{DEMO}.tar").is_file())
        site = self.repo / "_site"
        self.assertTrue((site / "index.html").is_file() and (site / "css" / "app.css").is_file())
        self.assertFalse((site / ".github").exists() or (site / "manim-teaching").exists())
        self.assertFalse((site / "IMPROVEMENTS_LOG.md").exists())
        self.assertTrue((site / "lectures" / "rendered" / DEMO / "clips" / "720p" / "000.mp4").is_file())
        self.assertIn("class MyTalkLecture(BeatLecture)", (site / "lectures" / "template.py").read_text())
        # nothing changed: nothing to render, and the next site still has the lecture (from the release)
        self.assertEqual(self.plan(), {})
        index, _ = self.publish()
        self.assertEqual([e["slug"] for e in index], [DEMO])

    def add_problem(self, pid, **changes):
        SiteTest.numbers = getattr(SiteTest, "numbers", 0) + 1
        p = {"id": pid, "number": SiteTest.numbers, "title": f"Problem {pid}", "statement": "What is \\(2+2\\)?", "topics": ["arithmetic"],
             "difficulty": 1, "type": "number", "answer": {"parts": [{"label": "Sum", "kind": "number", "value": 4,
             "tolerance": 0}]}, "hints": [], "explanation": "", "source": "hand-written", "status": "approved"}
        p.update(changes)
        (self.repo / "problems").mkdir(exist_ok=True)
        (self.repo / "problems" / f"{pid}.json").write_text(json.dumps(p))

    def test_problem_bank_and_lecture_problems(self):
        self.add_problem("two-plus-two")
        self.add_problem("fixed-by-teacher", difficulty=4, status="unreviewed")
        self.add_problem("no-topics", topics=[])
        self.add_problem("wrong-id", id="something-else")
        self.add_problem("no-number", number=None)
        self.add_problem("zz-same-number", number=json.loads((self.repo / "problems" / "two-plus-two.json").read_text())["number"])
        (self.repo / "problems" / "broken.json").write_text("{ not json")
        self.set_meta(DEMO, problems=[{"id": "two-plus-two", "section": 0}, "fixed-by-teacher",
                                      {"id": "no-topics"}, {"id": "gone"}, {"id": "two-plus-two"}])
        self.fake_render(DEMO, self.plan()[DEMO])
        index, _ = self.publish()
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        self.assertEqual(sorted(p["id"] for p in bank["problems"]), ["fixed-by-teacher", "two-plus-two"])
        left = json.loads((self.repo / "_site" / "lectures" / "status.json").read_text())["problems"]
        self.assertEqual(left["count"], 2)
        self.assertEqual(sorted(e["file"] for e in left["left_out"]), ["broken.json", "no-number.json", "no-topics.json", "wrong-id.json", "zz-same-number.json"])
        self.assertIn("already used by two-plus-two.json", next(e["error"] for e in left["left_out"] if e["file"] == "zz-same-number.json"))
        # unknown and left-out problems are dropped, duplicates kept once, a plain id has no section
        self.assertEqual(index[0]["problems"], [{"id": "two-plus-two", "section": 0}, {"id": "fixed-by-teacher", "section": None}])
        # attaching problems is a meta.json change that needs no new render
        self.assertEqual(self.plan(), {})

    def test_a_coding_problem_needs_its_files(self):
        def add(pid, code, leave_out=()):
            self.add_problem(pid, type="program", answer={}, code=code)
            at = self.repo / "problems" / "code" / pid
            for f in ("starter.py", "solution.py", "checks.py", "samples.json", "files/a.csv", "hidden/a.csv"):
                if f not in leave_out:
                    (at / f).parent.mkdir(parents=True, exist_ok=True)
                    (at / f).write_text("{}")
        full = {"packages": ["numpy", "scikit-learn"], "files": ["a.csv"], "hidden": ["a.csv"], "seconds": 60}
        add("fine", full)
        add("fine-without-data", {"packages": []})
        add("no-code", None)
        add("packages-as-text", {"packages": "numpy"})
        add("file-outside", {"packages": [], "files": ["../../secret"]})
        add("no-checks", full, leave_out=("checks.py",))
        add("no-samples", full, leave_out=("samples.json",))
        add("no-hidden-data", full, leave_out=("hidden/a.csv",))
        add("seconds-as-text", {"packages": [], "seconds": "60"})
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        self.assertEqual(sorted(p["id"] for p in bank["problems"]), ["fine", "fine-without-data"])
        self.assertEqual(next(p for p in bank["problems"] if p["id"] == "fine")["code"], full)
        # the page reads them from the site
        for f in ("checks.py", "files/a.csv", "hidden/a.csv"):
            self.assertTrue((self.repo / "_site" / "problems" / "code" / "fine" / f).is_file(), f)
        left = {e["file"]: e["error"] for e in json.loads((self.repo / "_site" / "lectures" / "status.json").read_text())["problems"]["left_out"]}
        self.assertEqual(sorted(left), ["file-outside.json", "no-checks.json", "no-code.json", "no-hidden-data.json", "no-samples.json",
                                        "packages-as-text.json", "seconds-as-text.json"])
        self.assertIn("problems/code/no-checks/checks.py is missing", left["no-checks.json"])

    def test_odd_problem_entries_in_meta_are_tidied_and_reported(self):
        # meta.json is edited by hand as well as by the website: a section that isn't a whole number from 0 counts
        # as the whole lecture, an entry that names no problem is left out, and "problems" must be a list
        for pid in ("p-true", "p-negative", "p-fraction", "p-text", "p-good"):
            self.add_problem(pid)
        self.set_meta(DEMO, problems=[{"id": "p-true", "section": True}, {"id": "p-negative", "section": -1},
                                      {"id": "p-fraction", "section": 2.5}, {"id": "p-text", "section": "1"},
                                      {"id": ["p-good"]}, None, 7, {"section": 1}, {"id": "p-good", "section": 3}])
        self.fake_render(DEMO, self.plan()[DEMO])
        p, _ = self.run_site("publish")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        shutil.rmtree(self.repo / "out", ignore_errors=True)
        index = json.loads((self.repo / "_site" / "lectures" / "rendered" / "index.json").read_text())
        self.assertEqual(index[0]["problems"], [{"id": pid, "section": None} for pid in ("p-true", "p-negative", "p-fraction", "p-text")]
                         + [{"id": "p-good", "section": 3}])
        self.assertEqual(p.stdout.count(f"::warning title={DEMO}%3A unknown problem::"), 4, p.stdout)
        # not a list: no problems, and said
        self.set_meta(DEMO, problems={"id": "p-good"})
        p, _ = self.run_site("publish")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        index = json.loads((self.repo / "_site" / "lectures" / "rendered" / "index.json").read_text())
        self.assertEqual(index[0]["problems"], [])
        self.assertIn(f'::warning title={DEMO}%3A problems::"problems" in meta.json must be a list.', p.stdout)

    def test_a_problem_with_nan_is_left_out_so_the_bank_stays_valid_json(self):
        self.add_problem("two-plus-two")
        self.add_problem("odd-value")
        path = self.repo / "problems" / "odd-value.json"
        path.write_text(path.read_text().rstrip().rstrip("}") + ', "notes": NaN}')
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        text = (self.repo / "_site" / "problems" / "bank.json").read_text()
        strict = json.loads(text, parse_constant=lambda name: self.fail(f"bank.json holds {name}"))
        self.assertEqual([p["id"] for p in strict["problems"]], ["two-plus-two"])
        left = json.loads((self.repo / "_site" / "lectures" / "status.json").read_text())["problems"]["left_out"]
        self.assertEqual([e["file"] for e in left], ["odd-value.json"])
        self.assertIn("NaN is not allowed in JSON", left[0]["error"])

    def test_problem_round(self):
        self.add_problem("round-two", round=2)
        self.add_problem("no-round")
        self.add_problem("round-four", round=4)
        self.add_problem("round-true", round=True)
        self.add_problem("round-text", round="2")
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        # 1, 2 or 3, or no round at all (a Round 1 problem); anything else is left out
        self.assertEqual(sorted(p["id"] for p in bank["problems"]), ["no-round", "round-two"])
        left = json.loads((self.repo / "_site" / "lectures" / "status.json").read_text())["problems"]["left_out"]
        self.assertEqual(sorted(e["file"] for e in left), ["round-four.json", "round-text.json", "round-true.json"])

    def test_class_folders_go_into_the_bank(self):
        self.add_problem("two-plus-two")
        self.add_problem("three-plus-three")
        (self.repo / "problemset").mkdir(exist_ok=True)
        (self.repo / "problemset" / "folders.json").write_text(json.dumps({"folders": [
            {"name": "Week 1", "problems": ["two-plus-two", "gone", "two-plus-two"]},
            {"name": "Week 1", "problems": ["three-plus-three"]},
            {"name": " ", "problems": []},
            {"name": "Empty"},
        ]}))
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        # unknown problems are left out, repeats kept once, a nameless folder dropped, two names kept apart
        self.assertEqual(bank["folders"], [
            {"id": "week-1", "name": "Week 1", "problems": ["two-plus-two"]},
            {"id": "week-1-2", "name": "Week 1", "problems": ["three-plus-three"]},
            {"id": "empty", "name": "Empty", "problems": []},
        ])
        (self.repo / "problemset" / "folders.json").write_text("[1, 2")
        self.publish()
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        self.assertEqual(bank["folders"], [])
        self.assertEqual(len(bank["problems"]), 2)

    def test_a_class_folder_entry_that_is_not_an_id_is_left_out(self):
        self.add_problem("two-plus-two")
        self.add_problem("three-plus-three")
        (self.repo / "problemset").mkdir(exist_ok=True)
        (self.repo / "problemset" / "folders.json").write_text(json.dumps({"folders": [
            {"name": "Week 1", "problems": [{"id": "two-plus-two"}, ["x"], 3, None, "three-plus-three"]},
        ]}))
        self.fake_render(DEMO, self.plan()[DEMO])
        p, _ = self.run_site("publish", ref="refs/heads/main")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertIn('{"id": "two-plus-two"} was left out: a folder lists problem ids', p.stdout)
        bank = json.loads((self.repo / "_site" / "problems" / "bank.json").read_text())
        self.assertEqual(bank["folders"], [{"id": "week-1", "name": "Week 1", "problems": ["three-plus-three"]}])

    def test_the_real_class_folders_name_real_problems(self):
        folders = json.loads((REAL_REPO / "problemset" / "folders.json").read_text())["folders"]
        for f in folders:
            for pid in f["problems"]:
                self.assertTrue((REAL_REPO / "problems" / f"{pid}.json").is_file(), pid)

    @unittest.skipUnless(shutil.which("node"), "needs Node.js")
    def test_a_problem_can_be_a_link_to_one_online(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("site_for_links", SITE_PY)
        site = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(site)
        p = {"id": "watermelon", "number": 900001, "title": "Watermelon", "statement": "", "topics": ["math"],
             "difficulty": 1, "type": "explain", "answer": {"parts": []}, "source": "olympiad", "status": "approved",
             "link": "https://codeforces.com/problemset/problem/4/A"}
        self.assertIsNone(site.problem_error(p, "watermelon"))
        for bad in ("javascript:alert(1)", "codeforces.com/4/A", "https://", 7, "https://" + "x" * 500):
            self.assertIn('"link"', site.problem_error(dict(p, link=bad), "watermelon"), bad)
        without = dict(p)
        del without["link"]
        self.assertIn('"statement"', site.problem_error(without, "watermelon"))

    def test_the_browser_keeps_every_problem_the_build_keeps(self):
        # The build checks problems in Python, the browser again in JavaScript (problemset/problems.js) and drops
        # what it rejects: a problem the build keeps but the browser rejects would vanish from the site unseen.
        import copy
        import importlib.util
        spec = importlib.util.spec_from_file_location("site_for_parity", SITE_PY)
        site = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(site)
        real = [json.loads(f.read_text()) for f in sorted((REAL_REPO / "problems").glob("*.json"))]
        num = next(p for p in real if any(x.get("kind") == "number" for x in p["answer"].get("parts", [])))
        cho = next(p for p in real if any(x.get("kind") == "choice" for x in p["answer"].get("parts", [])))
        txt = copy.deepcopy(num)
        txt["answer"]["parts"].append({"label": "Word", "kind": "text", "accept": ["yes"]})
        part = lambda p, kind: next(i for i, x in enumerate(p["answer"]["parts"]) if x["kind"] == kind)
        cases = list(real)

        def vary(base, path, *values, delete=False):
            for v in (None,) if delete else values:
                p = copy.deepcopy(base)
                o = p
                for k in path[:-1]:
                    o = o[k]
                if delete:
                    o.pop(path[-1], None)
                else:
                    o[path[-1]] = v
                cases.append(p)
        vary(num, ["number"], 1.0, "5", True, 0, 1000000, None)
        vary(num, ["difficulty"], 2.0, "2", True, 0, 6)
        vary(num, ["topics"], [" "], ["x", 3], "x", [])
        vary(num, ["answer", "parts", part(num, "number"), "tolerance"], -1, "0.1", True, None)
        vary(num, ["answer", "parts", part(num, "number"), "value"], True, "3", None)
        vary(num, ["answer", "parts", part(num, "number"), "label"], " ", None)
        vary(cho, ["answer", "parts", part(cho, "choice"), "correct"], True, 1.0, -1, 99, "0")
        vary(cho, ["answer", "parts", part(cho, "choice"), "options"], [" "], [3], "x")
        vary(txt, ["answer", "parts", part(txt, "text"), "accept"], [" "], [], "x")
        vary(num, ["hints"], None, [""], [" x"], "x")
        vary(num, ["explanation"], None, 5)
        vary(num, ["answer", "text"], None, 5, "")
        vary(num, ["link"], "https://codeforces.com/problemset/problem/4/A", "javascript:alert(1)", "ftp://a.b/c", 5, "", None)
        online = copy.deepcopy(num)                  # on another site: no text or answers of its own
        online.update(link="https://www.kaggle.com/competitions/titanic", statement="", answer={"parts": []})
        cases.append(online)
        vary(online, ["statement"], "   ")
        vary(online, ["link"], delete=True)          # without its link it needs them again
        vary(num, ["answer", "parts"], None)
        vary(num, ["title"], "", "  ")
        pro = next(p for p in real if p["type"] == "program" and p["code"].get("hidden"))
        vary(pro, ["code"], None, [], "numpy")
        vary(pro, ["code", "packages"], None, [], "numpy", [3], [""], ["../x"])
        vary(pro, ["code", "optional"], None, [], "torch", ["torch"], ["../x"], [3])
        vary(pro, ["code", "files"], None, [], "a.csv", ["../a.csv"], ["a b.csv"], [3])
        vary(pro, ["code", "hidden"], None, [], "a.csv", ["../a.csv"])
        vary(pro, ["code", "seconds"], None, 0, -5, "60", True, 1.5, 60, 1000000)
        vary(pro, ["code"], delete=True)
        vary(pro, ["answer"], None, [], {"parts": []})
        for k in ("status", "hints", "explanation", "source"):
            vary(num, [k], delete=True)
        # names every JavaScript object has: the browser must not take them for a type or a source either, or a
        # teacher could publish a problem that the build then leaves off the site
        both_drop = len(cases)
        vary(num, ["type"], "constructor", "toString", "__proto__")
        vary(num, ["source"], "constructor", "hasOwnProperty")
        vary(num, ["answer", "parts", part(num, "number"), "kind"], "constructor")
        both_drop = range(both_drop, len(cases))
        texts = [json.dumps(p) for p in cases]
        script = ("globalThis.window = {};"
                  f"const P = await import({json.dumps((REAL_REPO / 'problemset' / 'problems.js').as_uri())});"
                  "const texts = JSON.parse((await import('fs')).readFileSync(0, 'utf8'));"
                  "console.log(JSON.stringify(texts.map(t => { const p = JSON.parse(t); return P.problemError(p, p.id); })));")
        r = subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps(texts), capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        in_browser = json.loads(r.stdout.strip().splitlines()[-1])
        for k, (text, js) in enumerate(zip(texts, in_browser)):
            p = json.loads(text)
            if site.problem_error(p, p["id"]) is None:
                self.assertIsNone(js, f"the build keeps this problem but the browser drops it ({js}): {text[:200]}")
            elif k in both_drop:
                self.assertIsNotNone(js, f"the browser keeps this problem but the build drops it "
                                         f"({site.problem_error(p, p['id'])}): {text[:200]}")

    def test_the_pytorch_file_is_the_one_its_readme_names(self):
        # it is someone else's build, checked once: another file must not take its place unnoticed
        import hashlib
        folder = REAL_REPO / "js" / "vendor" / "torch"
        wheels = list(folder.glob("*.whl"))
        self.assertEqual(len(wheels), 1)
        self.assertIn(hashlib.sha256(wheels[0].read_bytes()).hexdigest(), (folder / "README.md").read_text())
        self.assertIn(wheels[0].name, (REAL_REPO / "problemset" / "coding" / "worker.js").read_text())

    def test_every_problem_in_the_real_bank_is_valid(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("site_for_bank", SITE_PY)
        site = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(site)
        site.PROBLEMS = REAL_REPO / "problems"
        good, bad = site.load_problems()
        self.assertEqual(bad, [])
        self.assertGreater(len(good), 0)

    def test_title_edit_needs_no_render_but_code_edit_does(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        self.set_meta(DEMO, title="A New Title", description="new words")
        self.assertEqual(self.plan(), {})
        index, _ = self.publish()
        self.assertEqual((index[0]["title"], index[0]["description"]), ("A New Title", "new words"))
        man = json.loads((self.repo / "_site/lectures/rendered" / DEMO / "manifest.json").read_text())
        self.assertEqual(man["title"], "A New Title")
        lecture = self.repo / "manim-teaching/lectures" / DEMO / "lecture.py"
        lecture.write_text(lecture.read_text() + "\n# changed\n")
        self.assertEqual(list(self.plan()), [DEMO])

    def test_quality_and_shared_code_count(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        self.set_meta(DEMO, web_quality="1080p")         # the long names are accepted too
        self.assertEqual(self.plan()[DEMO]["quality"], "h")
        self.set_meta(DEMO, web_quality="m")
        self.assertEqual(self.plan(), {})
        style = self.repo / "manim-teaching/utils/style.py"
        style.write_text(style.read_text() + "\n")
        self.assertEqual(list(self.plan()), [DEMO])

    def test_bad_meta_is_reported_not_rendered(self):
        self.set_meta(DEMO, web_quality="4k")
        p, o = self.run_site("plan")
        self.assertEqual(json.loads(o["matrix"]), [])
        self.assertIn("::error title=gradient_descent_intro cannot be rendered::web_quality", p.stdout)
        _, status = self.publish()
        self.assertEqual(status[DEMO]["state"], "problem")
        self.meta(DEMO).write_text("{ not json")
        _, status = self.publish()
        self.assertIn("cannot be read", status[DEMO]["error"])

    def test_meta_values_of_the_wrong_type_are_reported_not_crashed_on(self):
        job = self.plan()[DEMO]
        self.fake_render(DEMO, job)
        self.publish()
        cases = [({"title": 5}, '"title" must be text'), ({"author": ["a"]}, '"author" must be text'),
                 ({"description": {"x": 1}}, '"description" must be text'), ({"scene": 7}, '"scene" must be'),
                 ({"scene": None, "scenes": "AScene"}, '"scenes" must be a list'),
                 ({"scene": None, "scenes": ["A", 3]}, '"scenes" must be a list'),
                 ({"requires": "_pkg"}, '"requires" must be a list'),
                 ({"scenes_excluded": 3}, '"scenes_excluded" must be'),
                 ({"scenes_excluded": "Outro"}, '"scenes_excluded" must be'),
                 ({"scenes_excluded": ["Outro"]}, '"scenes_excluded" must be'),
                 ({"website": "false"}, '"website" must be true or false, without quotes, not "false"'),
                 ({"website": 1}, '"website" must be true or false')]
        for change, said in cases:
            with self.subTest(change=change):
                good = json.loads(self.meta(DEMO).read_text())
                self.set_meta(DEMO, **change)
                p, o = self.run_site("plan")
                self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
                self.assertEqual(json.loads(o["matrix"]), [])
                self.assertIn(said, p.stdout)
                index, status = self.publish()    # the rest of the site is still built
                self.assertEqual(status[DEMO]["state"], "problem")
                self.assertIn(said, status[DEMO]["error"])
                self.assertEqual(index, [])
                self.meta(DEMO).write_text(json.dumps(good))

    def test_a_damaged_state_file_stops_the_run_with_a_clear_message(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        for damaged in ('{"version": 1, "lectures": {', '[1, 2]', '{"lectures": []}'):
            with self.subTest(damaged=damaged):
                (self.release / "state.json").write_text(damaged)
                p, _ = self.run_site("plan")
                self.assertNotEqual(p.returncode, 0)
                self.assertIn("state.json in the", p.stderr)
                self.assertIn("is damaged", p.stderr)
                self.assertIn("Delete it from the release", p.stderr)
                self.assertNotIn("Traceback", p.stderr)

    def test_a_damaged_lecture_record_in_state_renders_that_lecture_again(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        path = self.release / "state.json"
        good = path.read_text()
        for record in ('"rendered"', '{"ok": "yes"}', '{"failed": [1]}'):
            with self.subTest(record=record):
                state = json.loads(good)
                state["lectures"][DEMO] = json.loads(record)
                path.write_text(json.dumps(state))
                p, o = self.run_site("plan")
                self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
                self.assertIn(f"state.json had damaged records for {DEMO}; it renders again.", p.stdout)
                self.assertIn(DEMO, [j["slug"] for j in json.loads(o["matrix"])])
        path.write_text(good)

    def test_failure_is_kept_and_not_retried_until_the_code_changes(self):
        job = self.plan()[DEMO]
        self.fake_render(DEMO, job)
        self.publish()
        lecture = self.repo / "manim-teaching/lectures" / DEMO / "lecture.py"
        lecture.write_text(lecture.read_text() + "\n# broken now\n")
        job = self.plan()[DEMO]
        self.fake_render(DEMO, job, ok=False)
        index, status = self.publish()
        self.assertEqual(status[DEMO]["state"], "failed")
        self.assertEqual(status[DEMO]["error"], "ValueError: boom")
        self.assertTrue(status[DEMO]["live"], "the last good render stays on the website")
        self.assertEqual([e["slug"] for e in index], [DEMO])
        self.assertEqual(self.plan(), {})                             # same code: not tried again
        self.assertEqual(list(self.plan(FORCE="true")), [DEMO])       # ... unless asked
        self.assertEqual(list(self.plan(LECTURE=DEMO, FORCE="true")), [DEMO])

    def test_removed_lecture_leaves_the_release(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        self.set_meta(DEMO, website=False)
        index, _ = self.publish()
        self.assertEqual(index, [])
        self.assertFalse((self.release / f"{DEMO}.tar").exists())
        state = json.loads((self.release / "state.json").read_text())
        self.assertNotIn(DEMO, state["lectures"])

    def test_missing_asset_renders_again(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        self.publish()
        (self.release / f"{DEMO}.tar").unlink()
        index, status = self.publish()
        self.assertEqual(index, [])
        self.assertEqual(status[DEMO]["state"], "waiting")
        self.assertEqual(list(self.plan()), [DEMO])

    def test_a_damaged_render_renders_again_and_the_site_is_still_built(self):
        # a .tar cut short on the way, or one whose manifest.json is damaged: that lecture waits for a new
        # render; the rest of the site is built as usual
        good = {"title": "T", "variants": {"720p": {"bytes": 5, "dir": "clips/720p"}},
                "beats": [{"index": 0, "slide": 0, "title": "B"}], "slides": [{"i": 0, "beat": 0, "duration": 1.0}]}
        shapes = {"manifest of the wrong shape": {"slides": "x", "beats": [], "variants": {}},
                  "a title that isn't text": {"title": 7, "slides": [], "beats": [], "variants": {}},
                  "no slides": {**good, "slides": []},          # the player would have nothing to show
                  "no qualities": {**good, "variants": {}},    # or no clips to play
                  "a quality without its folder": {**good, "variants": {"720p": {"bytes": 5}}}}
        for damage in ("cut short", "bad manifest", *shapes):
            with self.subTest(damage):
                shutil.rmtree(self.release, ignore_errors=True)
                self.fake_render(DEMO, self.plan()[DEMO])
                self.publish()
                tar = self.release / f"{DEMO}.tar"
                if damage == "cut short":
                    tar.write_bytes(tar.read_bytes()[:700])
                else:
                    src = self.tmp / "damaged" / DEMO
                    shutil.rmtree(src.parent, ignore_errors=True)
                    src.mkdir(parents=True)
                    (src / "manifest.json").write_text("{ not json" if damage == "bad manifest" else json.dumps(shapes[damage]))
                    with tarfile.open(tar, "w") as t:
                        t.add(src, arcname=DEMO)
                index, status = self.publish()
                self.assertEqual(index, [])
                self.assertEqual(status[DEMO]["state"], "waiting")
                self.assertFalse(status[DEMO]["live"])
                self.assertFalse((self.repo / "_site" / "lectures" / "rendered" / DEMO).exists(), "nothing half unpacked")
                self.assertTrue((self.repo / "_site" / "index.html").is_file(), "the rest of the site is built")
                self.assertEqual(list(self.plan()), [DEMO], "it renders again")

    def test_a_damaged_result_file_is_left_out_and_the_site_is_still_built(self):
        # a render job's result file cut short, or not a result at all: that render is not counted, the rest of
        # the site is built, and the lecture renders again on the next run
        for damage in ('{"slug": "', '[1, 2]', '{"ok": true}'):
            with self.subTest(damage):
                shutil.rmtree(self.release, ignore_errors=True)
                self.fake_render(DEMO, self.plan()[DEMO])
                (self.repo / "out" / f"{DEMO}.result.json").write_text(damage)
                p, _ = self.run_site("publish")
                self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
                self.assertIn("could not be read", p.stdout + p.stderr)
                shutil.rmtree(self.repo / "out", ignore_errors=True)
                status = json.loads((self.repo / "_site" / "lectures" / "status.json").read_text())["lectures"]
                self.assertEqual(status[DEMO]["state"], "waiting")
                self.assertTrue((self.repo / "_site" / "index.html").is_file())
                self.assertEqual(list(self.plan()), [DEMO], "it renders again")

    def test_other_branches_never_write_the_release(self):
        self.fake_render(DEMO, self.plan()[DEMO])
        index, _ = self.publish(ref="refs/heads/lecture-site")
        self.assertEqual([e["slug"] for e in index], [DEMO])
        self.assertFalse(self.release.exists())
        self.assertIn("/blob/lecture-site/", index[0]["source"])

    def test_unknown_lecture_in_a_manual_run(self):
        p, _ = self.run_site("plan", LECTURE="nope")
        self.assertEqual(p.returncode, 1)
        self.assertIn("no lecture folder called 'nope'", p.stdout)

    def test_render_runs_publish_and_name_no_tool_job(self):
        p, o = self.run_site("plan")
        self.assertEqual((o["publish"], o["tool"], o["tool_count"]), ("true", "[]", "0"))

    def test_a_missing_or_misnamed_support_package_is_warned_about_before_rendering(self):
        pkg = self.repo / "manim-teaching" / "lectures" / "_shared"
        pkg.mkdir()
        (pkg / "__init__.py").write_text("")
        self.set_meta(DEMO, requires=["_shared", "_gone", "../escape"])
        p, o = self.run_site("plan")
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertEqual([j["slug"] for j in json.loads(o["matrix"])], [DEMO])  # still rendered: it may not import it
        self.assertIn(f"::warning title={DEMO}%3A support package::\"requires\" names \"_gone\", "
                      "but there is no folder manim-teaching/lectures/_gone.", p.stdout)
        self.assertIn('names "../escape", which is not a package folder name', p.stdout)
        self.assertNotIn('names "_shared"', p.stdout)
        p, _ = self.run_site("plan", MODE="check", LECTURE=DEMO)                  # a check says so too
        self.assertIn('names "_gone", but there is no folder', p.stdout)
        self.set_meta(DEMO, requires=["_shared"])
        p, _ = self.run_site("plan")
        self.assertNotIn("support package", p.stdout)

    def test_check_and_draft_plans(self):
        def tool(**env):
            p, o = self.run_site("plan", **env)
            return p, o
        p, _ = tool(MODE="check")
        self.assertEqual(p.returncode, 1)
        self.assertIn("Name the lecture to check", p.stdout)
        p, _ = tool(MODE="sing", LECTURE=DEMO)
        self.assertEqual(p.returncode, 1)
        self.assertIn("render, check or draft", p.stdout)
        self.set_meta(DEMO, website=False)            # a lecture need not be on the website to be checked
        p, o = tool(MODE="check", LECTURE=DEMO)
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertEqual((o["count"], o["matrix"], o["publish"], o["tool_count"]), ("0", "[]", "false", "1"))
        job = json.loads(o["tool"])[0]
        self.assertEqual((job["slug"], job["mode"], job["verb"], job["quality"]), (DEMO, "check", "Check", "l"))
        p, o = tool(MODE="draft", LECTURE=DEMO, BEATS=" 1, 2 ", QUALITY="m")
        self.assertEqual(p.returncode, 0, p.stdout)
        job = json.loads(o["tool"])[0]
        self.assertEqual((job["mode"], job["beats"], job["scenes"], job["quality"], job["verb"]), ("draft", "1,2", "", "m", "Draft of"))
        scene = json.loads(self.meta(DEMO).read_text())["scene"]
        p, o = tool(MODE="draft", LECTURE=DEMO, SCENES=scene)
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertEqual(json.loads(o["tool"])[0]["scenes"], scene)
        for env, words in ((dict(BEATS="two"), "Beats are numbers"), (dict(SCENES="Nope"), "has no scene called Nope"),
                           (dict(SCENES="a b;c"), "Scenes are class names"), (dict(QUALITY="z"), "must be l, m, h or p")):
            p, _ = tool(MODE="draft", LECTURE=DEMO, **env)
            self.assertEqual(p.returncode, 1, env)
            self.assertIn(words, p.stdout)
        self.set_meta(DEMO, scenes_excluded={"Outro": "crashes"})   # a scene left out can still be drafted
        p, o = tool(MODE="draft", LECTURE=DEMO, SCENES="Outro")
        self.assertEqual(p.returncode, 0, p.stdout)
        self.assertEqual(json.loads(o["tool"])[0]["scenes"], "Outro")
        for bad in (3, "Outro"):                      # named a scene: reported, not crashed on or read letter by letter
            self.set_meta(DEMO, scenes_excluded=bad)
            p, _ = tool(MODE="draft", LECTURE=DEMO, SCENES="O")
            self.assertEqual(p.returncode, 1, p.stdout + p.stderr)
            self.assertIn('"scenes_excluded" must be', p.stdout)
        self.set_meta(DEMO, scenes_excluded=None)
        self.add_lecture("bad_meta", BROKEN, scene="")
        p, _ = tool(MODE="check", LECTURE="bad_meta")
        self.assertEqual(p.returncode, 1)
        self.assertIn("does not name the lecture's class", p.stdout)

    def test_a_tool_request_is_checked_again_when_it_runs(self):
        p, _ = self.run_site("tool", DEMO, MODE="draft", BEATS="1;rm")
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("bad tool request", p.stderr)

    @unittest.skipUnless(MANIM_PYTHON and Path(MANIM_PYTHON).exists(), "set MANIM_PYTHON to a Python with manim")
    def test_real_check_and_draft(self):
        p, _ = self.run_site("tool", DEMO, MODE="check", python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 0, p.stdout[-3000:] + p.stderr[-3000:])
        self.assertIn("::notice title=The lecture builds::All 1 scene of", p.stdout)
        self.add_lecture("broken_one", BROKEN)
        p, _ = self.run_site("tool", "broken_one", MODE="check", python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 1)
        self.assertIn("::error title=BrokenLecture does not build::BrokenLecture: ValueError: deliberate mistake", p.stdout)
        p, _ = self.run_site("tool", DEMO, MODE="draft", BEATS="1", python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 0, p.stdout[-3000:] + p.stderr[-3000:])
        clips = list((self.repo / "out" / "draft" / DEMO).glob("*.mp4"))
        self.assertEqual(len(clips), 1, clips)
        self.assertGreater(clips[0].stat().st_size, 1000)
        self.assertIn("::notice title=Draft ready::1 video", p.stdout)
        p, _ = self.run_site("tool", "broken_one", MODE="draft", python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 1)
        self.assertIn("::error title=The draft of broken_one did not render::", p.stdout)
        self.assertIn("deliberate mistake", p.stdout)

    def test_unsafe_tar_is_refused(self):
        job = self.plan()[DEMO]
        self.fake_render(DEMO, job)
        out = self.repo / "out"
        with tarfile.open(out / f"{DEMO}.tar", "w") as t:
            (self.tmp / "evil.txt").write_text("x")
            t.add(self.tmp / "evil.txt", arcname="../evil.txt")
        p, _ = self.run_site("publish")
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("unexpected file", p.stdout + p.stderr)

    @unittest.skipUnless(MANIM_PYTHON and Path(MANIM_PYTHON).exists(), "set MANIM_PYTHON to a Python with manim")
    def test_real_render_and_real_failure(self):
        job = self.plan()[DEMO]
        p, _ = self.run_site("render", DEMO, "l", job["hash"], python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 0, p.stdout[-3000:] + p.stderr[-3000:])
        result = json.loads((self.repo / "out" / f"{DEMO}.result.json").read_text())
        self.assertTrue(result["ok"])
        with tarfile.open(self.repo / "out" / f"{DEMO}.tar") as t:
            names = t.getnames()
        self.assertIn(f"{DEMO}/manifest.json", names)
        self.assertIn(f"{DEMO}/clips/480p/000.mp4", names)

        self.add_lecture("broken_one", BROKEN)
        job = self.plan()["broken_one"]
        p, _ = self.run_site("render", "broken_one", job["quality"], job["hash"], python=MANIM_PYTHON)
        self.assertEqual(p.returncode, 1)
        result = json.loads((self.repo / "out" / "broken_one.result.json").read_text())
        self.assertFalse(result["ok"])
        self.assertIn("deliberate mistake", result["error"])
        self.assertIn("::error title=broken_one did not render::", p.stdout)
        index, status = self.publish()
        self.assertEqual([e["slug"] for e in index], [DEMO])
        self.assertEqual(status["broken_one"]["state"], "failed")
        self.assertIn("deliberate mistake", status["broken_one"]["error"])


class CodeCheckerTest(unittest.TestCase):
    """The Model builder's "write the code" checker (js/builder/pycheck.js), run here so that one command
    tests it too: what it says about typical and odd PyTorch code, and on which line."""

    H = "import torch\nimport torch.nn as nn\nimport torch.nn.functional as F\n"

    @classmethod
    def net(cls, init, forward):
        ind = lambda text, n: "\n".join(" " * n + line for line in text.split("\n"))
        return (cls.H + "class Net(nn.Module):\n    def __init__(self):\n        super().__init__()\n"
                + ind(init, 8) + "\n\n    def forward(self, x):\n" + ind(forward, 8) + "\n\nmodel = Net()")

    @unittest.skipUnless(shutil.which("node"), "needs Node.js")
    def test_what_the_checker_says(self):
        H, net = self.H, self.net
        seq = lambda body: H + f"model = nn.Sequential(nn.Flatten(), {body})"
        # (code, number of blocks it builds or None, None for no problem or (line, text the problem contains))
        cases = [
            (seq("nn.Linear(784, 128), nn.ReLU(), nn.Linear(128, 10)"), 5, None),
            (net("self.conv1 = nn.Conv2d(1, 6, 5)\nself.pool = nn.MaxPool2d(2, 2)\nself.fc1 = nn.Linear(6 * 12 * 12, 10)",
                 "x = self.pool(F.relu(self.conv1(x)))\nx = torch.flatten(x, 1)\nreturn self.fc1(x)"), 6, None),
            (net("self.fc = nn.Linear(784, 10)", "x = x.view(x.size(0), -1)\nreturn self.fc(x)"), 3, None),
            (net("self.c = nn.Conv2d(1, 1, 3, padding=1)\nself.fc = nn.Linear(784, 10)",
                 "x = x + self.c(x)\nreturn self.fc(torch.flatten(x, 1))"), 5, None),
            (net("self.a = nn.Conv2d(1, 2, 3, padding=1)\nself.b = nn.Conv2d(1, 2, 3, padding=1)\nself.fc = nn.Linear(4*28*28, 10)",
                 "x = torch.cat([self.a(x), self.b(x)], dim=1)\nreturn self.fc(torch.flatten(x, 1))"), 6, None),
            (H + "model = nn.Sequential(  # (a comment with a bracket\n    nn.Flatten(),\n    nn.Linear(784, 10),\n)", 3, None),
            (seq("nn.Linear(784, int(784 / 2)), nn.ReLU(), nn.Linear(392, 10)"), 5, None),
            # mistakes, on the line where they are
            (H + "model = nn.Sequential(\n    nn.Flatten(),\n    nn.Linear(100, 10),\n)", 3, (6, "in_features=100, but the tensor arriving is (784,)")),
            (net("self.fc = nn.Linear(784, 10)", "x = self.fc(torch.flatten(x, 1))"), None, (9, "should return a tensor, but it has no return")),
            (H + "model = nn.Sequential(nn.Flatten(), nn.Linear(784, 10)))", None, (4, "closing bracket with no opening bracket")),
            (seq("nn.Linear(784, 785 / 2)"), None, (4, "out_features should be a whole number of at least 1, not 392.5")),
            (net("pass", "return self.forward(x)"), None, (10, "forward calls itself too many times")),
            ("", None, (1, "I can’t find a model")),
            # names every JavaScript object has, and the checker's own limits
            (H + "model = nn.constructor(1)", None, (4, "nn.constructor isn't one of the builder's blocks")),
            (seq("nn.Linear(784, 10, bias=toString)"), None, (4, "“toString” isn't defined")),
            (H + "model = nn.Sequential(" + "nn.Sequential(" * 3000 + "nn.ReLU()" + ")" * 3001, None, (1, "nested too deeply")),
            (seq("nn.Linear(784, int(nn.ReLU()))"), None, (4, "int() can't make a whole number from a module")),
        ]
        script = ("globalThis.window = {};"
                  f"const C = await import({json.dumps((REAL_REPO / 'js' / 'builder' / 'pycheck.js').as_uri())});"
                  "const codes = JSON.parse((await import('fs')).readFileSync(0, 'utf8'));"
                  "console.log(JSON.stringify(codes.map(c => { const r = C.readCode(c, [1, 28, 28]);"
                  " return { nodes: r.graph ? r.graph.nodes.length : null, problems: r.problems.map(p => [p.line, p.text]) }; })));")
        r = subprocess.run(["node", "--input-type=module", "-e", script], input=json.dumps([c for c, _, _ in cases]),
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        said = json.loads(r.stdout.strip().splitlines()[-1])
        for (code, nodes, want), got in zip(cases, said):
            with self.subTest(code=code[len(H):][:80]):
                if want is None:
                    self.assertEqual(got["problems"], [])
                else:
                    self.assertTrue(got["problems"], "a problem")
                    line, text = got["problems"][0]
                    self.assertIn(want[1], text)
                    self.assertEqual(line, want[0], text)
                if nodes is not None:
                    self.assertEqual(got["nodes"], nodes)


class StampTest(unittest.TestCase):
    """Pages name their scripts and stylesheets with ?v=<fingerprint>, so a new page never runs an old script."""

    def setUp(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("site_under_test", SITE_PY)
        self.site = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.site)
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        files = {
            "index.html": '<link rel="stylesheet" href="css/app.css"><script src="js/app.js"></script>'
                          '<script src="https://cdn.example.com/x.js"></script><a href="builder.html">b</a>'
                          '<script src="js/missing.js"></script>',
            "css/app.css": "body {}",
            "js/app.js": "var a = 1;",
            "lectures/index.html": '<link rel="stylesheet" href="lectures.css"><script type="module" src="teach.js"></script>'
                                   '<a href="../js/app.js">same file</a>',
            "lectures/lectures.css": "p {}",
            "lectures/teach.js": "import { x } from './github.js';\nimport { y } from \"./lib/file.js\";\n",
            "lectures/github.js": "import { y } from './lib/file.js';\nexport const x = 1;",
            "lectures/lib/file.js": "export const y = 2;",
        }
        for name, text in files.items():
            (self.root / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / name).write_text(text)

    def read(self, name):
        return (self.root / name).read_text()

    def test_local_files_get_fingerprints_and_the_rest_is_left_alone(self):
        self.site.stamp_versions(self.root)
        page = self.read("index.html")
        self.assertRegex(page, r'href="css/app.css\?v=[0-9a-f]{10}"')
        self.assertRegex(page, r'src="js/app.js\?v=[0-9a-f]{10}"')
        self.assertIn('src="https://cdn.example.com/x.js"', page)
        self.assertIn('href="builder.html"', page)
        self.assertIn('src="js/missing.js"', page)
        # the same file has the same address from every page
        v = page.split("js/app.js?v=")[1][:10]
        self.assertIn(f'href="../js/app.js?v={v}"', self.read("lectures/index.html"))
        # module imports are stamped too, alike from every module
        teach, github = self.read("lectures/teach.js"), self.read("lectures/github.js")
        self.assertRegex(teach, r"from './github.js\?v=[0-9a-f]{10}'")
        lib = github.split("lib/file.js?v=")[1][:10]
        self.assertIn(f'from "./lib/file.js?v={lib}"', teach)

    def test_a_change_deep_down_changes_every_address_above_it(self):
        self.site.stamp_versions(self.root)
        before_page, before_css = self.read("lectures/index.html"), self.read("index.html")
        # build again from the original files, with only the innermost module changed
        self.setUp()
        (self.root / "lectures/lib/file.js").write_text("export const y = 3;")
        self.site.stamp_versions(self.root)
        self.assertNotEqual(before_page.split("teach.js?v=")[1][:10], self.read("lectures/index.html").split("teach.js?v=")[1][:10])
        # files that did not change keep their address
        self.assertEqual(before_css.split("app.css?v=")[1][:10], self.read("index.html").split("app.css?v=")[1][:10])

    def test_stamping_twice_changes_nothing_more(self):
        self.site.stamp_versions(self.root)
        once = {p: p.read_text() for p in self.root.rglob("*") if p.is_file()}
        self.assertEqual(len([p for p in once if "?v=" in once[p]]), 4)
        self.site.stamp_versions(self.root)
        self.assertEqual(once, {p: p.read_text() for p in self.root.rglob("*") if p.is_file()})


if __name__ == "__main__":
    unittest.main()
