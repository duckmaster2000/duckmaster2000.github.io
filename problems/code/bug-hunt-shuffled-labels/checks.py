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

rules(imports=["torch"])


def compare(s, n, bs, seed):
    X = torch.arange(n * 2, dtype=torch.float32).reshape(n, 2)
    y = torch.arange(n) * 10
    want = ref.batches(X, y, bs, seed)
    case(f"batches(X of {n} examples, y, batch_size={bs}, seed={seed})",
         "\n".join(f"x = {show(a.numpy())}  y = {show(b.numpy())}" for a, b in want[:3]))
    got = list(s.get("batches")(X, y, bs, seed))
    case(got="\n".join(f"x = {show(a.numpy())}  y = {show(b.numpy())}" for a, b in got[:3]))
    if len(got) != len(want):
        raise Fail(f"There should be {len(want)} batches. There are {len(got)}.")
    for k, ((a, b), (c, d)) in enumerate(zip(got, want)):
        tensor(a, c, f"x of batch {k}")
        tensor(b, d, f"y of batch {k}")


@sample("Six examples in batches of 4")
def _(s):
    compare(s, 6, 4, 0)


@check("Every label stays with its example")
def _(s):
    X = torch.randn(50, 3, generator=torch.Generator().manual_seed(1))
    y = (X.sum(1) * 1000).round()
    for a, b in s.get("batches")(X, y, 8, 3):
        if not torch.equal((a.sum(1) * 1000).round(), b):
            raise Fail("Some labels are paired with the wrong examples.")


@check("Batches of 7 from 30, another seed")
def _(s):
    compare(s, 30, 7, 5)
