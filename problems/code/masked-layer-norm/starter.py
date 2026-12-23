import numpy as np


def masked_layer_norm_forward(X, mask, gamma, beta, eps=1e-5):
    # Your code
    return Y, cache


def masked_layer_norm_backward(dout, cache):
    # Your code
    return dX, dgamma, dbeta
