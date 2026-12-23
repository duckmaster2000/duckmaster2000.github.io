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

rules(imports=["torch", "torch.nn"])


def make():
    return nn.Sequential(nn.Linear(5, 16), nn.BatchNorm1d(16), nn.ReLU(), nn.Dropout(0.5), nn.Linear(16, 3))


def data(seed, n=100):
    g = torch.Generator().manual_seed(seed)
    return torch.randn(n, 5, generator=g), torch.randint(0, 3, (n,), generator=g)


def trained():
    model = seeded(make)
    X, y = data(9, 200)
    opt = torch.optim.SGD(model.parameters(), lr=0.1)
    for _ in range(20):
        opt.zero_grad()
        nn.functional.cross_entropy(model(X), y).backward()
        opt.step()
    return model


@sample("The accuracy, the same as a correct evaluate")
def _(s):
    model = trained()
    X, y = data(1)
    want = ref.evaluate(copy.deepcopy(model), X, y)
    case("evaluate(model, X, y)", show(want))
    got = s.get("evaluate")(copy.deepcopy(model), X, y)
    case(got=show(got))
    equal(got, want, "evaluate(model, X, y)", 1e-9)


@check("Twice in a row: the same answer")
def _(s):
    model = trained()
    X, y = data(2)
    a = s.get("evaluate")(model, X, y)
    b = s.get("evaluate")(model, X, y)
    case("evaluate(model, X, y) twice", "the same accuracy both times", f"{show(a)}, then {show(b)}")
    if a != b:
        raise Fail(f"The first call gave {a} and the second {b}. Dropout is still dropping units at random.")


@check("The model is left as it was")
def _(s):
    model = trained()
    model.train()
    before = copy.deepcopy(model.state_dict())
    s.get("evaluate")(model, *data(3))
    for name, value in model.state_dict().items():
        if not torch.equal(value, before[name]):
            raise Fail(f"Evaluating changed `{name}`. In training mode BatchNorm updates its running statistics with every batch.")
    if not model.training:
        raise Fail("After `evaluate` the model is still in evaluation mode. Put it back the way it was: `model.train(was)`.")
    model.eval()
    s.get("evaluate")(model, *data(4))
    if model.training:
        raise Fail("A model that was in evaluation mode is in training mode after `evaluate`. Put back the mode it had, not always training.")


@check("No gradients are tracked")
def _(s):
    model = trained()
    seen = []
    model[0].register_forward_hook(lambda m, i, o: seen.append(o.requires_grad))
    s.get("evaluate")(model, *data(5))
    if any(seen):
        raise Fail("The forward passes inside `evaluate` record gradients. Run them inside `with torch.no_grad():`.")
