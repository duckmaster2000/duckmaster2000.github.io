import json

import numpy as np

with open("train.json") as f:
    train = json.load(f)
with open("valid.json") as f:
    valid = json.load(f)

x_train = np.asarray(train["x"], dtype=float)
y_train = np.asarray(train["y"], dtype=float)
x_valid = np.asarray(valid["x"], dtype=float)
y_valid = np.asarray(valid["y"], dtype=float)


def features(x, a, b):
    return np.column_stack([np.ones_like(x), np.exp(-x / a), np.exp(-x / b)])


def fit(a, b):
    A = features(x_train, a, b)
    w = np.linalg.lstsq(A, y_train, rcond=None)[0]
    return w, np.mean((A @ w - y_train) ** 2)


# Two scales, tried on a grid; for each pair, the best weights are a least-squares problem.
scales = np.geomspace(0.1, 40, 50)
a, b = min(((a, b) for i, a in enumerate(scales) for b in scales[i + 1:]), key=lambda s: fit(*s)[1])
w = fit(a, b)[0]
print("scales", a, b, "validation MSE", np.mean((features(x_valid, a, b) @ w - y_valid) ** 2))


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(x, a, b) @ w).tolist()
