import json

import numpy as np
from sklearn.kernel_ridge import KernelRidge

with open("train.json") as f:
    train = json.load(f)
with open("valid.json") as f:
    valid = json.load(f)

x_train = np.asarray(train["x"], dtype=float)
y_train = np.asarray(train["y"], dtype=float)
x_valid = np.asarray(valid["x"], dtype=float)
y_valid = np.asarray(valid["y"], dtype=float)

# An RBF kernel compares points by their distance in the plane, so the two coordinates work together.
center = y_train.mean()
best = None
for gamma in [0.1, 0.3, 1, 3]:
    for alpha in [0.01, 0.03, 0.1, 0.3, 1]:
        candidate = KernelRidge(kernel="rbf", gamma=gamma, alpha=alpha).fit(x_train, y_train - center)
        error = np.mean((candidate.predict(x_valid) + center - y_valid) ** 2)
        if best is None or error < best[0]:
            best = error, gamma, alpha, candidate
error, gamma, alpha, model = best
print("gamma", gamma, "alpha", alpha, "validation MSE", error)


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (model.predict(x) + center).tolist()
