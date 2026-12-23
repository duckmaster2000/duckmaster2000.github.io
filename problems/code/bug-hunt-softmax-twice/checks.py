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

rules(imports=["torch", "torch.nn", "torch.nn.functional"])


def batch(seed, n=10, d=4, k=3):
    g = torch.Generator().manual_seed(seed)
    return torch.randn(n, d, generator=g), torch.randint(0, k, (n,), generator=g)


def outputs(s, seed):
    x, y = batch(seed)
    mine = seeded(lambda: s.get("Classifier")(4, 3))
    theirs = seeded(lambda: ref.Classifier(4, 3))
    case("model = Classifier(4, 3); model(x)", f"logits = {show(theirs(x).detach().numpy())}")
    got = mine(x)
    case(got=f"logits = {show(got.detach().numpy())}")
    tensor(got, theirs(x), "model(x)")
    return mine, theirs, x, y


@sample("The model gives logits")
def _(s):
    outputs(s, 0)


@check("The loss of a batch")
def _(s):
    mine, theirs, x, y = outputs(s, 1)
    want = ref.loss_of(theirs, x, y)
    case("loss_of(model, x, y)", show(float(want)))
    got = s.get("loss_of")(mine, x, y)
    case(got=show(float(got)))
    tensor(got, want, "loss_of(model, x, y)")


@check("Training on easy data gets the loss near 0")
def _(s):
    g = torch.Generator().manual_seed(3)
    x = torch.randn(60, 4, generator=g)
    y = (x[:, 0] > 0).long() + (x[:, 1] > 0).long()
    model = seeded(lambda: s.get("Classifier")(4, 3))
    opt = torch.optim.Adam(model.parameters(), lr=0.05)
    for _ in range(300):
        opt.zero_grad()
        loss = s.get("loss_of")(model, x, y)
        loss.backward()
        opt.step()
    final = float(loss)
    case("300 Adam steps on 60 easy points", "loss below 0.1", f"loss = {final:.3f}")
    if final > 0.1:
        raise Fail(f"After 300 steps the loss is still {final:.3f}. A correct classifier gets below 0.1 here.")
