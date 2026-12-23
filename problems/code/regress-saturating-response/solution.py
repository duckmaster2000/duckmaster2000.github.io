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


def features(x, degree):
    """Powers of log(x): on a log scale the inputs are spread evenly."""
    z = (np.log(x) - np.log(x_train).mean()) / np.log(x_train).std()
    return np.vander(z, degree + 1)


def fit(degree, strength=1e-3):
    A = features(x_train, degree)
    return np.linalg.solve(A.T @ A + strength * len(A) * np.eye(degree + 1), A.T @ y_train)


errors = {d: np.mean((features(x_valid, d) @ fit(d) - y_valid) ** 2) for d in range(1, 10)}
degree = min(errors, key=errors.get)
w = fit(degree)
print("degree", degree, "validation MSE", errors[degree])
low, high = np.log(x_train.min()), np.log(x_train.max())


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(np.exp(np.clip(np.log(x), low, high)), degree) @ w).tolist()
