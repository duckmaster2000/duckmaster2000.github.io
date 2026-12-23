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


def data(seed, n, m, d):
    g = torch.Generator().manual_seed(seed)
    return torch.randn(n, d, generator=g) * 3 + 2, torch.randn(m, d, generator=g) * 5 - 1


def compare(s, a, b):
    want = ref.standardize(a.clone(), b.clone())
    case(f"standardize(train_X of shape {tuple(a.shape)}, test_X of shape {tuple(b.shape)})",
         f"train_scaled = {show(want[0].numpy())}\ntest_scaled = {show(want[1].numpy())}")
    got = s.get("standardize")(a.clone(), b.clone())
    returned(got, (0, 0), "standardize", ["train_scaled", "test_scaled"])
    case(got=f"train_scaled = {show(got[0].numpy())}\ntest_scaled = {show(got[1].numpy())}")
    tensor(got[0], want[0], "train_scaled")
    tensor(got[1], want[1], "test_scaled")


@sample("Training and test sets with different spreads")
def _(s):
    compare(s, *data(0, 6, 4, 2))


@check("More features")
def _(s):
    compare(s, *data(1, 20, 10, 5))


@check("The training set comes out with mean 0 and std 1")
def _(s):
    a, b = data(2, 30, 30, 3)
    tr = s.get("standardize")(a, b)[0]
    if not torch.allclose(tr.mean(0), torch.zeros(3), atol=1e-5) or not torch.allclose(tr.std(0), torch.ones(3), atol=1e-5):
        raise Fail("The scaled training set should have mean 0 and standard deviation 1 in every feature.")


@check("The test set doesn't change how the training set is scaled")
def _(s):
    a, b = data(3, 15, 5, 2)
    one = s.get("standardize")(a.clone(), b.clone())[0]
    two = s.get("standardize")(a.clone(), b.clone() * 100)[0]
    if not torch.allclose(one, two):
        raise Fail("Changing only the test set changed the scaled training set: the statistics still come partly from the test set.")
