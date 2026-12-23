import copy

import torch
import torch.nn as nn


def tensor(got, want, name, tol=1e-5):
    if not isinstance(got, torch.Tensor):
        raise Fail(f"`{name}` should be a tensor. It is {a_kind(got)}.")
    equal(got.detach().double().numpy(), want.detach().double().numpy(), name, tol)


def seeded(make, seed=0):
    torch.manual_seed(seed)
    return make()

import warnings

rules(imports=["torch", "torch.nn", "torch.optim"])


def data(seed, n=40, d=3):
    g = torch.Generator().manual_seed(seed)
    X = torch.randn(n, d, generator=g)
    return X, X @ torch.tensor([1.5, -2.0, 0.5])[:d] + 0.7


def run(s, seed, steps=300):
    X, y = data(seed)
    model = seeded(lambda: nn.Linear(3, 1))
    mine, theirs = copy.deepcopy(model), copy.deepcopy(model)
    want = ref.fit(theirs, X, y, steps=steps)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        got = s.get("fit")(mine, X, y, steps=steps)
    if got is None:
        raise Fail("`fit` returned nothing (None). Does it end with `return losses`?")
    case(f"fit(nn.Linear(3, 1), X, y, steps={steps})", f"final loss = {want[-1]:.6f}", f"final loss = {float(got[-1]):.6f}")
    return mine, theirs, got, want


@sample("Exactly linear data: the loss should reach about 0")
def _(s):
    _, _, got, want = run(s, 0)
    equal(float(got[-1]), want[-1], "the final loss", 1e-4)


@check("The weights match a correct fit")
def _(s):
    mine, theirs, _, _ = run(s, 1)
    tensor(mine.weight, theirs.weight, "model.weight")
    tensor(mine.bias, theirs.bias, "model.bias")


@check("Every loss along the way")
def _(s):
    _, _, got, want = run(s, 2, steps=50)
    equal(np.array(got, dtype=float), np.array(want), "losses", 1e-5)
