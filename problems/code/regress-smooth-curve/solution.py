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

LOW, HIGH = x_train.min(), x_train.max()


def features(x, degree):
    """Chebyshev polynomials: powers of x, in a form that stays accurate at high degrees."""
    return np.polynomial.chebyshev.chebvander(2 * (x - LOW) / (HIGH - LOW) - 1, degree)


def fit(x, y, degree):
    return np.linalg.lstsq(features(x, degree), y, rcond=None)[0]


def mse(w, x, y):
    return np.mean((features(x, len(w) - 1) @ w - y) ** 2)


# The degree is chosen on the validation data.
errors = {d: mse(fit(x_train, y_train, d), x_valid, y_valid) for d in range(1, 21)}
degree = min(errors, key=errors.get)
print("degree", degree, "validation MSE", errors[degree], "; a straight line gives", errors[1])
w = fit(x_train, y_train, degree)


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(x, degree) @ w).tolist()
