import numpy as np


def mha_forward(x, Wq, Wk, Wv, Wo, heads, causal=False):
    B, T, D = x.shape
    h = D // heads

    def split(z):
        return z.reshape(B, T, heads, h).transpose(0, 2, 1, 3)

    Q, K, V = split(x @ Wq), split(x @ Wk), split(x @ Wv)
    scores = Q @ K.swapaxes(-1, -2) / np.sqrt(h)
    if causal:
        scores = np.where(np.tril(np.ones((T, T), dtype=bool)), scores, -np.inf)
    scores -= scores.max(axis=-1, keepdims=True)
    A = np.exp(scores)
    A /= A.sum(axis=-1, keepdims=True)
    return (A @ V).transpose(0, 2, 1, 3).reshape(B, T, D) @ Wo
