import numpy as np


def batchnorm_forward(x, gamma, beta, running_mean, running_var, train, momentum=0.1, eps=1e-5):
    # Your code
    return out, cache, new_running_mean, new_running_var


def batchnorm_backward(dout, cache):
    # Your code
    return dx, dgamma, dbeta
