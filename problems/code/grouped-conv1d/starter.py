import numpy as np


def conv1d_forward(X, filters, bias, stride=1, padding=0, dilation=1, groups=1):
    # Your code
    return Y, cache


def conv1d_backward(dout, cache):
    # Your code
    return dX, dfilters, dbias
