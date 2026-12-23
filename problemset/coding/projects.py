"""The tests of the regression projects: the visitor's file trains a model on train.json and valid.json, and defines
predict(test_path), which is scored on data it hasn't seen."""

import builtins
import json
import os

import numpy as np

import grader as g

PASS = 85
STANDARD = ["json", "math", "os", "pathlib", "itertools", "functools", "collections", "random", "statistics", "warnings", "time", "pickle", "dataclasses", "typing"]


def _load(path):
    with builtins.open(path, encoding="utf-8") as f:
        return json.load(f)


def project():
    g.rules(imports=["numpy", "pandas", "sklearn", "scipy", "torch", *STANDARD])
    # Read now: a program could change its own copies.
    train, valid, test = _load("train.json"), _load("valid.json"), _load("hidden/test.json")
    mean = float(np.mean(train["y"]))

    def ask(s, x):
        """predict on a file with these inputs, checked for its form."""
        path = "/tmp/test.json"
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"x": x}, f)
        out = s.get("predict")(path)
        if out is None:
            raise g.Fail("`predict` returned nothing (None). Does it end with `return`?")
        if isinstance(out, np.ndarray):
            raise g.Fail("`predict` should return a plain list. It returned a NumPy array: end with `.tolist()`.")
        if not isinstance(out, list):
            raise g.Fail(f"`predict` should return a list. It returned {g.a_kind(out)}.")
        if len(out) != len(x):
            raise g.Fail(f"`predict` should return one number for each input: {len(x)} here. It returned {len(out)}.")
        for i, v in enumerate(out):
            if not g._is_number(v):
                raise g.Fail(f"`predict` should return numbers. Item {i} is {g.a_kind(v)}" + (": the predictions need one dimension, not two (`.ravel()`)." if isinstance(v, (list, np.ndarray)) else "."))
            if not np.isfinite(v):
                raise g.Fail(f"Prediction {i} is {v}. Every prediction must be a finite number.")
        return np.array(out, dtype=float)

    def score(s, data, name):
        got, y = ask(s, data["x"]), np.array(data["y"])
        mse, base = np.mean((got - y) ** 2), np.mean((mean - y) ** 2)
        points = 100 * max(0.0, 1 - mse / base)
        text = f"Score on the {name}: {points:.1f} of 100 (mean squared error {mse:.4g}; always answering the training mean gives {base:.4g})."
        if points < PASS:
            raise g.Fail(f"{text}\n{PASS} passes.")
        return text

    @g.sample("One number for each input")
    def _(s):
        x, y = valid["x"][:5], valid["y"][:5]
        g.case(f"predict(path)        # a file with {json.dumps({'x': x})}", f"5 numbers. The measured ones are {g.show([float(v) for v in y])}")
        got = ask(s, x)
        g.case(got=g.show([float(v) for v in got]))

    @g.sample(f"A score of at least {PASS} on valid.json")
    def _(s):
        g.case("predict(path)        # a file with the 100 inputs of valid.json", f"a score of at least {PASS}")
        return score(s, valid, "validation data")

    @g.check(f"A score of at least {PASS} on 200 inputs you haven't seen")
    def _(s):
        return score(s, test, "hidden data")

    @g.check("Each prediction depends only on its own input")
    def _(s):
        x = test["x"][:40]
        whole = ask(s, x)
        for part, right, how in ((x[::-1], whole[::-1], "in the opposite order"), (x[:1], whole[:1], "one at a time")):
            if not np.allclose(ask(s, part), right, rtol=1e-6, atol=1e-6):
                raise g.Fail(f"With the same inputs {how}, the predictions are different. Is something (a mean, a scale) worked out from the test inputs? Use the training data's.")

    @g.check("It works in another folder, without the training files, and gives the same answers again")
    def _(s):
        x = test["x"][:40]
        before = ask(s, x)
        os.makedirs("/tmp/elsewhere", exist_ok=True)
        kept = {}
        for name in ("train.json", "valid.json"):
            if os.path.exists(f"/work/{name}"):
                with open(f"/work/{name}", encoding="utf-8") as f:
                    kept[name] = f.read()
                os.remove(f"/work/{name}")
        os.chdir("/tmp/elsewhere")
        try:
            after = ask(s, x)
        except OSError as e:
            raise g.Fail(f"`predict` needs a file it won't have: {e}. Do the training once, outside `predict`.")
        finally:
            os.chdir("/work")
            for name, text in kept.items():
                with open(f"/work/{name}", "w", encoding="utf-8") as f:
                    f.write(text)
        if not np.allclose(before, after, rtol=1e-9, atol=1e-9):
            raise g.Fail("The second time, the same inputs gave other predictions.")
