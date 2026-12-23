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

rules(imports=["torch", "torch.nn", "torch.optim"])


def data(seed, n_batches, d=3):
    g = torch.Generator().manual_seed(seed)
    w = torch.randn(d, 1, generator=g)
    out = []
    for _ in range(n_batches):
        x = torch.randn(8, d, generator=g)
        out.append((x, x @ w + 0.1 * torch.randn(8, 1, generator=g)))
    return out


def compare(s, n_batches, seed=0, lr=0.1):
    model = seeded(lambda: nn.Linear(3, 1))
    mine, theirs = copy.deepcopy(model), copy.deepcopy(model)
    batches = data(seed, n_batches)
    want = ref.train_steps(theirs, batches, lr=lr)
    case(f"train_steps(nn.Linear(3, 1), {n_batches} batches of 8, lr={lr})", f"losses = {show([round(v, 4) for v in want])}")
    got = s.get("train_steps")(mine, batches, lr=lr)
    if got is None:
        raise Fail("`train_steps` returned nothing (None). Does it end with `return losses`?")
    case(got=f"losses = {show([round(float(v), 4) for v in got])}")
    equal(np.array(got, dtype=float), np.array(want), "losses", 1e-5)
    tensor(mine.weight, theirs.weight, "model.weight after training")
    tensor(mine.bias, theirs.bias, "model.bias after training")


@sample("Five batches")
def _(s):
    compare(s, 5)


@check("Twenty batches: the loss should go down")
def _(s):
    compare(s, 20, seed=1, lr=0.05)


@check("One batch")
def _(s):
    compare(s, 1, seed=2)
