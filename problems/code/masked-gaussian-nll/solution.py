import numpy as np


def masked_gaussian_nll(target, mean, log_variance, mask=None):
    if mask is None:
        mask = np.ones(target.shape, dtype=bool)
    N = int(mask.sum())
    if N == 0:
        raise ValueError("no coordinate is observed")

    error = target - mean
    precision = np.exp(-log_variance)
    each = 0.5 * (np.log(2 * np.pi) + log_variance + error ** 2 * precision)
    each = np.where(mask, each, 0.0)

    loss = float(each.sum() / N)
    in_row = mask.sum(axis=1)
    per_example = each.sum(axis=1) / np.maximum(in_row, 1)          # a row with nothing observed gives 0
    grad_mean = np.where(mask, -error * precision / N, 0.0)
    grad_log_variance = np.where(mask, (1 - error ** 2 * precision) / (2 * N), 0.0)
    return loss, per_example, grad_mean, grad_log_variance
