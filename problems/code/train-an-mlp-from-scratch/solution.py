import numpy as np


def train(X, y, seed=0, hidden=100, steps=3000, lr=1.0, reg=1e-3):
    rng = np.random.default_rng(seed)
    W1, b1 = 0.01 * rng.normal(size=(2, hidden)), np.zeros(hidden)
    W2, b2 = 0.01 * rng.normal(size=(hidden, 3)), np.zeros(3)
    n = len(y)
    for _ in range(steps):
        h = np.maximum(0, X @ W1 + b1)
        scores = h @ W2 + b2
        scores -= scores.max(axis=1, keepdims=True)
        p = np.exp(scores)
        p /= p.sum(axis=1, keepdims=True)
        d = p
        d[np.arange(n), y] -= 1
        d /= n
        dW2, db2 = h.T @ d + reg * W2, d.sum(axis=0)
        dh = d @ W2.T
        dh[h <= 0] = 0
        dW1, db1 = X.T @ dh + reg * W1, dh.sum(axis=0)
        W1 -= lr * dW1
        b1 -= lr * db1
        W2 -= lr * dW2
        b2 -= lr * db2
    return {"W1": W1, "b1": b1, "W2": W2, "b2": b2}


def predict(params, X):
    h = np.maximum(0, X @ params["W1"] + params["b1"])
    return np.argmax(h @ params["W2"] + params["b2"], axis=1)
