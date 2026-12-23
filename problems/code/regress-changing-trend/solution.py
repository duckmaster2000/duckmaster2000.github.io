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


def features(x, knot):
    """A quadratic on each side of the knot, and no jump at it."""
    right = np.maximum(x - knot, 0)
    return np.column_stack([np.ones_like(x), x, x ** 2, right, right ** 2])


def fit(knot):
    return np.linalg.lstsq(features(x_train, knot), y_train, rcond=None)[0]


# Try many places for the change, and keep the one that fits the training data best.
knots = np.linspace(*np.quantile(x_train, [0.05, 0.95]), 200)
errors = [np.mean((features(x_train, k) @ fit(k) - y_train) ** 2) for k in knots]
knot = knots[int(np.argmin(errors))]
w = fit(knot)
print("the trend changes near", knot, "; validation MSE", np.mean((features(x_valid, knot) @ w - y_valid) ** 2))


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(x, knot) @ w).tolist()
