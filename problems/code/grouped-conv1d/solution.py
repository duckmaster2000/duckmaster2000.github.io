import numpy as np


def conv1d_forward(X, filters, bias, stride=1, padding=0, dilation=1, groups=1):
    batch, channels, length = X.shape
    out_channels, per_group, size = filters.shape
    padded = np.zeros((batch, channels, length + 2 * padding))
    padded[:, :, padding:padding + length] = X

    reach = dilation * (size - 1) + 1
    out_length = (length + 2 * padding - reach) // stride + 1
    outs = out_channels // groups
    Y = np.zeros((batch, out_channels, out_length))
    for g in range(groups):
        ins = slice(g * per_group, (g + 1) * per_group)
        for t in range(out_length):
            at = t * stride + dilation * np.arange(size)
            window = padded[:, ins][:, :, at]                      # (batch, per_group, size)
            for c in range(g * outs, (g + 1) * outs):
                Y[:, c, t] = (window * filters[c]).sum(axis=(1, 2)) + bias[c]
    cache = (X.shape, padded, filters, stride, padding, dilation, groups)
    return Y, cache


def conv1d_backward(dout, cache):
    shape, padded, filters, stride, padding, dilation, groups = cache
    out_channels, per_group, size = filters.shape
    outs = out_channels // groups
    dpadded = np.zeros(padded.shape)
    dfilters = np.zeros(filters.shape)
    for g in range(groups):
        channels = np.arange(g * per_group, (g + 1) * per_group)
        for t in range(dout.shape[2]):
            at = t * stride + dilation * np.arange(size)
            window = padded[:, channels][:, :, at]
            for c in range(g * outs, (g + 1) * outs):
                d = dout[:, c, t][:, None, None]
                dfilters[c] += (d * window).sum(axis=0)
                # the positions in `at` are all different, so += adds each of them once
                dpadded[:, channels[:, None], at] += d * filters[c]
    dX = dpadded[:, :, padding:padding + shape[2]]
    dbias = dout.sum(axis=(0, 2))
    return dX, dfilters, dbias
