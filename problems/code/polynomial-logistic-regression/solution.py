import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class PolynomialLogisticRegression:
    def __init__(self, degree, learning_rate, steps, regularization=0.0):
        if degree < 1:
            raise ValueError("degree must be at least 1")
        self.learning_rate = learning_rate
        self.steps = steps
        self.regularization = regularization
        # The powers (a, b) of every term, by total degree, then by a.
        self.terms = [(a, total - a) for total in range(1, degree + 1) for a in range(total + 1)]

    def _features(self, X):
        return np.stack([X[:, 0] ** a * X[:, 1] ** b for a, b in self.terms], axis=1)

    def fit(self, X, y):
        F = self._features(X)
        n = len(F)
        self.weights = np.zeros(F.shape[1])
        self.bias = 0.0
        for _ in range(self.steps):
            error = sigmoid(F @ self.weights + self.bias) - y
            grad_w = F.T @ error / n + self.regularization * self.weights
            grad_b = error.mean()
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        return sigmoid(self._features(X) @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
