import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class WeightedLogisticRegression:
    def __init__(self, learning_rate, steps, l2, positive_weight):
        if positive_weight <= 0:
            raise ValueError("positive_weight must be positive")
        if l2 < 0:
            raise ValueError("l2 can't be negative")
        self.learning_rate = learning_rate
        self.steps = steps
        self.l2 = l2
        self.positive_weight = positive_weight

    def fit(self, X, y):
        n, d = X.shape
        self.weights = np.zeros(d)
        self.bias = 0.0
        importance = np.where(y == 1, self.positive_weight, 1.0)
        for _ in range(self.steps):
            error = importance * (sigmoid(X @ self.weights + self.bias) - y)
            grad_w = X.T @ error / n + self.l2 * self.weights
            grad_b = error.sum() / n
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X, threshold=0.5):
        return (self.predict_proba(X) >= threshold).astype(int)
