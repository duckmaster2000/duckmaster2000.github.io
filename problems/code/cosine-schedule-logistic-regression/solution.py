import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class CosineScheduleLogisticRegression:
    def __init__(self, peak_lr, min_lr, steps, regularization=0.0):
        self.peak_lr = peak_lr
        self.min_lr = min_lr
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y):
        n, d = X.shape
        self.weights = np.zeros(d)
        self.bias = 0.0
        t = np.arange(self.steps)
        half = (1 + np.cos(np.pi * t / max(self.steps - 1, 1))) / 2          # from 1 down to 0
        self.learning_rates = self.min_lr + (self.peak_lr - self.min_lr) * half
        for lr in self.learning_rates:
            error = sigmoid(X @ self.weights + self.bias) - y
            grad_w = X.T @ error / n + self.regularization * self.weights
            grad_b = error.mean()
            self.weights = self.weights - lr * grad_w
            self.bias = self.bias - lr * grad_b
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
