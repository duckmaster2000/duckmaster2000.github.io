import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class LogisticRegressionNewton:
    def __init__(self, steps, regularization=1e-4):
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y):
        n, d = X.shape
        A = np.hstack([X, np.ones((n, 1))])            # the last column is for the bias
        penalty = np.full(d + 1, float(self.regularization))
        penalty[-1] = 0.0                              # the bias is not regularized
        theta = np.zeros(d + 1)
        for _ in range(self.steps):
            p = sigmoid(A @ theta)
            gradient = A.T @ (p - y) / n + penalty * theta
            hessian = (A * (p * (1 - p))[:, None]).T @ A / n + np.diag(penalty)
            theta = theta - np.linalg.solve(hessian, gradient)
        self.weights = theta[:-1]
        self.bias = float(theta[-1])
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
