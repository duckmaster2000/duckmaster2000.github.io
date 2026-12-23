import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class SampleWeightedLogisticRegression:
    def __init__(self, learning_rate, steps, regularization=0.0):
        self.learning_rate = learning_rate
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y, sample_weight):
        n, d = X.shape
        if sample_weight.shape != (n,):
            raise ValueError("give one weight for each example")
        if (sample_weight < 0).any() or sample_weight.sum() <= 0:
            raise ValueError("the weights must be 0 or more, and not all 0")
        share = sample_weight / sample_weight.sum()

        self.weights = np.zeros(d)
        self.bias = 0.0
        for _ in range(self.steps):
            error = share * (sigmoid(X @ self.weights + self.bias) - y)
            grad_w = X.T @ error + self.regularization * self.weights
            grad_b = error.sum()
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
