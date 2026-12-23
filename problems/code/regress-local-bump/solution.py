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


def features(x, center, width):
    """A smooth background (a cubic) and one bump."""
    return np.column_stack([np.ones_like(x), x, x ** 2, x ** 3, np.exp(-((x - center) / width) ** 2)])


def fit(center, width):
    A = features(x_train, center, width)
    w = np.linalg.lstsq(A, y_train, rcond=None)[0]
    return w, np.mean((A @ w - y_train) ** 2)


centers = np.linspace(x_train.min(), x_train.max(), 80)
center, width = min(((c, s) for c in centers for s in [0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5]), key=lambda p: fit(*p)[1])
w = fit(center, width)[0]
print("the bump is near", center, "with width", width, "; validation MSE", np.mean((features(x_valid, center, width) @ w - y_valid) ** 2))


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(x, center, width) @ w).tolist()
