import json

import numpy as np
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import PolynomialFeatures, StandardScaler

with open("train.json") as f:
    train = json.load(f)
with open("valid.json") as f:
    valid = json.load(f)

x_train = np.asarray(train["x"], dtype=float)
y_train = np.asarray(train["y"], dtype=float)
x_valid = np.asarray(valid["x"], dtype=float)
y_valid = np.asarray(valid["y"], dtype=float)


def prepare(x):
    """The first feature runs over several powers of ten, so its logarithm is used."""
    x = x.copy()
    x[:, 0] = np.log(x[:, 0])
    return x



def make(degree, alpha):
    """Every product of up to `degree` features. The pipeline learns each scale from the training data only."""
    return make_pipeline(StandardScaler(), PolynomialFeatures(degree), StandardScaler(), Ridge(alpha=alpha))


best = None
for degree in [1, 2, 3, 4]:
    for alpha in [0.01, 0.1, 1, 10, 100]:
        candidate = make(degree, alpha).fit(prepare(x_train), y_train)
        error = np.mean((candidate.predict(prepare(x_valid)) - y_valid) ** 2)
        if best is None or error < best[0]:
            best = error, degree, alpha, candidate
error, degree, alpha, model = best
print("degree", degree, "alpha", alpha, "validation MSE", error)


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return model.predict(prepare(x)).tolist()
