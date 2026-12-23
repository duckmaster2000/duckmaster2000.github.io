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


def compare(s, shape, seed=None):
    x = torch.arange(int(np.prod(shape)), dtype=torch.float32).reshape(shape) if seed is None else torch.randn(shape, generator=torch.Generator().manual_seed(seed))
    want = ref.to_channels_first(x.clone())
    case(f"to_channels_first(images of shape {tuple(shape)})", show(want.numpy()))
    got = s.get("to_channels_first")(x.clone())
    case(got=show(got.numpy()))
    tensor(got, want, "the result")


@sample("One 2x2 image with 3 channels")
def _(s):
    compare(s, (1, 2, 2, 3))


@check("A batch of 4 images, 5x3 pixels, RGB")
def _(s):
    compare(s, (4, 5, 3, 3), 1)


@check("One channel only")
def _(s):
    compare(s, (2, 4, 4, 1), 2)
