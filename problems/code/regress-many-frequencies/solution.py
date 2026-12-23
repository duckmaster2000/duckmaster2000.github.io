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


def features(x, frequencies):
    """A slow trend, and a sine and a cosine for each frequency: together they make any phase."""
    columns = [x ** p for p in range(3)]
    for f in frequencies:
        columns += [np.sin(f * x), np.cos(f * x)]
    return np.column_stack(columns)


def fit(frequencies):
    A = features(x_train, frequencies)
    w = np.linalg.lstsq(A, y_train, rcond=None)[0]
    return w, np.mean((A @ w - y_train) ** 2)


# Add one frequency at a time: the one that helps most. Stop when the validation error no longer gets clearly smaller.
grid = np.arange(0.5, 15, 0.05)
frequencies, w = [], fit([])[0]
error = np.mean((features(x_valid, []) @ w - y_valid) ** 2)
while len(frequencies) < 8:
    more = frequencies + [min(grid, key=lambda f: fit(frequencies + [f])[1])]
    w_more = fit(more)[0]
    error_more = np.mean((features(x_valid, more) @ w_more - y_valid) ** 2)
    if error_more > 0.97 * error:
        break
    frequencies, w, error = more, w_more, error_more
print("frequencies", np.round(frequencies, 2), "validation MSE", error)


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (features(x, frequencies) @ w).tolist()
