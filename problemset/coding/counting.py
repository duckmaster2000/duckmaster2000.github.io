"""The tests of the problems where a network, with weights set by hand, counts patterns in rows of 0s and 1s."""

import itertools

import numpy as np

import torch
from torch.overrides import TorchFunctionMode, resolve_name

import grader as g

ALLOWED = ["torch", "torch.nn"]
LAYERS = (torch.nn.Conv1d, torch.nn.Linear, torch.nn.ReLU, torch.nn.Flatten, torch.nn.Identity)

# What `forward` may do outside the layers: change dtype or shape, add, sum, round, and pick entries by position.
FREELY = set("""to type type_as float double half int long short bool cpu detach clone contiguous requires_grad_
    reshape view flatten unflatten unsqueeze squeeze permute transpose swapaxes swapdims movedim moveaxis t T mT expand expand_as
    reshape_as view_as chunk split narrow select cat concat stack sum round
    size dim ndim numel nelement shape dtype device is_floating_point requires_grad __len__ __repr__ __format__ data
    zeros ones zeros_like ones_like tensor as_tensor new_zeros new_ones""".split())
SIGNS = {"sub": "-", "rsub": "-", "mul": "*", "rmul": "*", "truediv": "/", "div": "/", "rtruediv": "/", "rdiv": "/", "matmul": "@", "rmatmul": "@",
         "pow": "**", "rpow": "**", "neg": "-", "mod": "%", "rmod": "%", "floordiv": "//", "rfloordiv": "//", "and": "&", "or": "|", "xor": "^",
         "invert": "~", "eq": "==", "ne": "!=", "lt": "<", "le": "<=", "gt": ">", "ge": ">="}
READS = {"bool": "A branch that depends on pixel values", "iter": "A loop over the entries of a tensor", "int": "Reading a value as a Python number",
         "float": "Reading a value as a Python number", "index": "Reading a value as a Python number", "item": "Reading a value as a Python number",
         "tolist": "Reading values as Python numbers", "numpy": "Leaving PyTorch", "array": "Leaving PyTorch", "setitem": "Writing into a tensor"}
_layer = [0]            # > 0 inside one of the layers


def _enter(module, _):
    _layer[0] += type(module) in LAYERS


def _leave(module, *_):
    _layer[0] -= type(module) in LAYERS


torch.nn.modules.module.register_module_forward_pre_hook(_enter)
torch.nn.modules.module.register_module_forward_hook(_leave)


class _Forward(TorchFunctionMode):
    """While the visitor's `forward` runs: everything that is done to a tensor outside the layers passes here."""

    def __torch_function__(self, func, types, args=(), kwargs=None):
        if not _layer[0]:
            path = (resolve_name(func) or getattr(func, "__name__", str(func))).split(".")
            name = path[-2] if path[-1] in ("__get__", "__set__") and len(path) > 1 else path[-1]
            plain = name.strip("_")
            if name in FREELY or name == "__getitem__" and not _picks_by_value(args):
                pass
            elif plain in ("add", "radd", "iadd"):
                if not all(isinstance(a, torch.Tensor) or plain == "radd" and a == 0 for a in args[:2]):
                    raise _not_allowed("Adding a number in `forward` (use a bias)")
            elif name.startswith("__") and plain in READS or plain in ("item", "tolist", "numpy"):
                raise _not_allowed(f"{READS[plain]} in `forward`")
            elif name.startswith("__") and plain in SIGNS:
                raise _not_allowed(f"`{SIGNS[plain]}` in `forward`")
            else:
                raise _not_allowed(f"`{plain}` in `forward`")
        return func(*args, **(kwargs or {}))


def _picks_by_value(args):
    at = args[1] if isinstance(args[1], tuple) else (args[1],)
    return any(isinstance(i, torch.Tensor) for i in at)


def _not_allowed(what):
    return RuntimeError(f"{what} is not allowed in this problem. Outside the layers, only change dtype or shape, sum, and round.")


def _run(model, rows, name):
    images = torch.tensor(rows, dtype=torch.int32)
    before = images.numpy().copy()
    if isinstance(model, torch.nn.Module):
        for m in model.modules():
            if type(m).__module__.startswith("torch.") and type(m) not in (*LAYERS, torch.nn.Sequential):
                raise g.Fail(f"`nn.{type(m).__name__}` is not one of the layers this problem allows: Conv1d, Linear, ReLU, Flatten, Identity, Sequential.")
    _layer[0] = 0
    with _Forward():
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
