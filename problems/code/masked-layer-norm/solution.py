import numpy as np


def masked_layer_norm_forward(X, mask, gamma, beta, eps=1e-5):
    mean = X.mean(axis=2, keepdims=True)
    var = X.var(axis=2, keepdims=True)               # population variance: divided by the number of features
    std = np.sqrt(var + eps)
    X_hat = (X - mean) / std
    m = mask[:, :, None]
    Y = np.where(m, gamma * X_hat + beta, 0.0)
    return Y, (X_hat, std, gamma, m)


def masked_layer_norm_backward(dout, cache):
    X_hat, std, gamma, m = cache
    d = np.where(m, dout, 0.0)                       # a padded token sends nothing back
    dgamma = (d * X_hat).sum(axis=(0, 1))
    dbeta = d.sum(axis=(0, 1))

    # Through the normalization: the mean and the variance depend on every feature of the token.
    g = d * gamma
    dX = (g - g.mean(axis=2, keepdims=True) - X_hat * (g * X_hat).mean(axis=2, keepdims=True)) / std
    return dX, dgamma, dbeta
