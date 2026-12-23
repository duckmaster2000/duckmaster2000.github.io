import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class StandardizedLogisticRegression:
    def __init__(self, learning_rate, steps, regularization=0.0):
        self.learning_rate = learning_rate
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y):
        n, d = X.shape
        self.mean = X.mean(axis=0)
        self.scale = X.std(axis=0)
        self.scale[self.scale == 0] = 1.0              # a constant column: only its mean is taken away
        Z = (X - self.mean) / self.scale

        self.weights = np.zeros(d)
        self.bias = 0.0
        for _ in range(self.steps):
            error = sigmoid(Z @ self.weights + self.bias) - y
            grad_w = Z.T @ error / n + self.regularization * self.weights
            grad_b = error.mean()
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        # The training mean and scale, whatever X is.
        return sigmoid((X - self.mean) / self.scale @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
