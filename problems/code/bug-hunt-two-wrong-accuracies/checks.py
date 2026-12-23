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


def one(s, name, *args, **kw):
    want = getattr(ref, name)(*[a.clone() for a in args], **kw)
    case(f"{name}(...)", show(want))
    got = s.get(name)(*[a.clone() for a in args], **kw)
    case(got=show(got))
    equal(float(got), want, name, 1e-6)


@sample("accuracy on four examples, three classes")
def _(s):
    logits = torch.tensor([[2.0, 0.1, 0.3], [0.2, 0.1, 3.0], [0.5, 1.5, 0.2], [1.0, 2.0, 0.0]])
    one(s, "accuracy", logits, torch.tensor([0, 2, 0, 1]))


@sample("binary_accuracy on four examples")
def _(s):
    one(s, "binary_accuracy", torch.tensor([[0.9], [0.2], [0.6], [0.4]]), torch.tensor([1, 0, 0, 0]))


@check("accuracy on a larger batch")
def _(s):
    g = torch.Generator().manual_seed(1)
    one(s, "accuracy", torch.randn(30, 5, generator=g), torch.randint(0, 5, (30,), generator=g))


@check("binary_accuracy with another threshold")
def _(s):
    g = torch.Generator().manual_seed(2)
    one(s, "binary_accuracy", torch.rand(25, 1, generator=g), torch.randint(0, 2, (25,), generator=g), threshold=0.3)
