import numpy as np


def dropout_forward(x, p, train, rng):
    if not train:
        return x, None
    keep = rng.random(x.shape) >= p
    return x * keep / (1 - p), keep


def dropout_backward(dout, mask, p):
    return dout * mask / (1 - p)
