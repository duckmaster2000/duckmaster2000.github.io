import json

import numpy as np
from sklearn.kernel_ridge import KernelRidge
from sklearn.model_selection import GridSearchCV, KFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

with open("train.json") as f:
    train = json.load(f)
with open("valid.json") as f:
    valid = json.load(f)

x_train = np.asarray(train["x"], dtype=float)
y_train = np.asarray(train["y"], dtype=float)
x_valid = np.asarray(valid["x"], dtype=float)
y_valid = np.asarray(valid["y"], dtype=float)

# 100 validation rows are few when the noise is large, so the settings are chosen by cross-validation on all 500.
x_all, y_all = np.vstack([x_train, x_valid]), np.concatenate([y_train, y_valid])
center = y_all.mean()
search = GridSearchCV(
    make_pipeline(StandardScaler(), KernelRidge(kernel="rbf")),
    {"kernelridge__alpha": [0.1, 0.3, 1, 3], "kernelridge__gamma": [0.03, 0.1, 0.3]},
    scoring="neg_mean_squared_error", cv=KFold(5, shuffle=True, random_state=0),
)
search.fit(x_all, y_all - center)
print(search.best_params_, "cross-validation MSE", -search.best_score_)


def predict(test_path):
    with open(test_path) as f:
        x = np.asarray(json.load(f)["x"], dtype=float)
    return (search.predict(x) + center).tolist()
