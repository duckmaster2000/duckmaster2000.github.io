"""The tests of the problems where a network, with weights set by hand, counts patterns in rows of 0s and 1s."""

import itertools

import numpy as np

import grader as g
import tinytorch

tinytorch.install()
import torch  # noqa: E402  (the stand-in)

ALLOWED = ["torch", "torch.nn"]


def _run(model, rows, name):
    images = torch.tensor(rows, dtype=torch.int32)
    before = images.numpy().copy()
    out = model(images)
    if not np.array_equal(before, images.numpy()):
        raise g.Fail("`forward` changed `images`. Work on a copy: `images.float()` makes one.")
    if out is None:
        raise g.Fail("`forward` returned nothing (None). Does it end with `return`?")
    if not isinstance(out, torch.Tensor):
        raise g.Fail(f"`forward` should return a tensor. It returned {g.a_kind(out)}.")
    if out.shape != (len(rows),):
        raise g.Fail(f"For {len(rows)} rows, the result should have shape ({len(rows)},): one count for each. It has shape {tuple(out.shape)}.")
    if out.dtype is not torch.int32:
        raise g.Fail(f"The result should have dtype torch.int32. It has {out.dtype}. Round it, then turn it into int32.")
    return out.detach().numpy()


def counting(cls, truth, shortest, example, answer, what):
    """what: the thing counted, for the messages. truth(rows): the right counts of an array of rows."""

    def right(s, rows, model=None):
        rows = np.asarray(rows)
        model = model or s.get(cls)()
        got, want = _run(model, rows, cls), truth(rows)
        bad = np.flatnonzero(got != want)
        if len(bad):
            i = bad[0]
            row = rows[i].tolist()
            text = str(row) if len(row) <= 24 else f"{str(row[:24])[:-1]}, …] ({len(row)} long)"
            raise g.Fail(f"The row {text} has {want[i]} {what}. The model says {got[i]}." + (f" ({len(bad)} of {len(rows)} rows are wrong.)" if len(rows) > 1 else ""))
        return model

    def shown(s, rows, want):
        g.case(f"model = {cls}()\nmodel(torch.tensor({g.show(np.array(rows))}, dtype=torch.int32))", f"tensor({want}, dtype=torch.int32)")
        model = s.get(cls)()
        got = _run(model, np.array(rows), cls)
        g.case(got=f"tensor({got.tolist()}, dtype=torch.int32)")
        right(s, rows, model)

    assert truth(np.array(example)).tolist() == answer, "the example in checks.py is wrong"

    @g.sample("The example")
    def _(s):
        shown(s, example, answer)

    @g.sample(f"Every row of {shortest} pixel{'s' if shortest > 1 else ''}")
    def _(s):
        rows = [list(r) for r in itertools.product([0, 1], repeat=shortest)]
        shown(s, rows, truth(np.array(rows)).tolist())

    @g.check("Every possible row of up to 11 pixels")
    def _(s):
        model = s.get(cls)()
        for n in range(shortest, 12):
            right(s, list(itertools.product([0, 1], repeat=n)), model)

    @g.check("Long rows, and batches of different sizes")
    def _(s):
        rng = np.random.default_rng(1)
        for batch, n in ((1, 64), (7, 100), (64, 256), (3, 1000)):
            right(s, (rng.random((batch, n)) < rng.uniform(0.2, 0.8)).astype(int))

    @g.check("All zeros, all ones, and alternating rows")
    def _(s):
        n = 40
        right(s, [[0] * n, [1] * n, [i % 2 for i in range(n)], [1 - i % 2 for i in range(n)], [i // 2 % 2 for i in range(n)]])

    @g.check("Layers do the counting, with weights set by hand in the constructor")
    def _(s):
        a, b = s.get(cls)(), s.get(cls)()
        if not isinstance(a, torch.nn.Module):
            raise g.Fail(f"`{cls}` should be an `nn.Module`.")
        pa, pb = a.state_dict(), b.state_dict()
        if not any(isinstance(m, (torch.nn.Conv1d, torch.nn.Linear)) for m in a.modules()):
            raise g.Fail("The model has no Conv1d or Linear layer.")
        for k in pa:
            if not np.array_equal(pa[k].numpy(), pb[k].numpy()):
                raise g.Fail(f"Two models have different values in `{k}`: it still has its random starting values. Set it in the constructor.")

    @g.check("Using the model doesn't change it")
    def _(s):
        model = s.get(cls)()
        was = {k: v.numpy().copy() for k, v in model.state_dict().items()}
        rows = np.random.default_rng(2).integers(0, 2, (5, 30))
        first = _run(model, rows, cls).copy()
        _run(model, rows[:, :9], cls)
        if not np.array_equal(first, _run(model, rows, cls)):
            raise g.Fail("The second time, the same rows gave other counts.")
        for k, v in model.state_dict().items():
            if not np.array_equal(v.numpy(), was[k]):
                raise g.Fail(f"`{k}` changed while the model was used.")
