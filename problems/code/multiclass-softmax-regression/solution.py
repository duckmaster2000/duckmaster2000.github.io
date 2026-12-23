import numpy as np


def softmax(Z):
    # Taking away the row's maximum keeps every exponential at 1 or below.
    E = np.exp(Z - Z.max(axis=1, keepdims=True))
    return E / E.sum(axis=1, keepdims=True)


class SoftmaxRegressionGD:
    def __init__(self, learning_rate, steps, regularization=0.0):
        self.learning_rate = learning_rate
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y, num_classes):
        if len(y) and (y.min() < 0 or y.max() >= num_classes):
            raise ValueError("a label is not in 0 .. num_classes - 1")
        n, d = X.shape
        self.W = np.zeros((d, num_classes))
        self.b = np.zeros(num_classes)
        Y = np.zeros((n, num_classes))
        Y[np.arange(n), y] = 1
        for _ in range(self.steps):
            error = softmax(X @ self.W + self.b) - Y
            grad_W = X.T @ error / n + self.regularization * self.W
            grad_b = error.mean(axis=0)
            self.W = self.W - self.learning_rate * grad_W
            self.b = self.b - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        return softmax(X @ self.W + self.b)

    def predict(self, X):
        return self.predict_proba(X).argmax(axis=1)
