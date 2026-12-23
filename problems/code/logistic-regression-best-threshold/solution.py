import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


def f1(y, predicted):
    tp = int(((predicted == 1) & (y == 1)).sum())
    wrong = int((predicted != y).sum())                # false positives and false negatives
    return 2 * tp / (2 * tp + wrong) if 2 * tp + wrong > 0 else 0.0


class ThresholdLogisticRegression:
    def __init__(self, learning_rate, steps, regularization=0.0):
        self.learning_rate = learning_rate
        self.steps = steps
        self.regularization = regularization

    def fit(self, X, y, X_valid, y_valid):
        n, d = X.shape
        self.weights = np.zeros(d)
        self.bias = 0.0
        for _ in range(self.steps):
            error = sigmoid(X @ self.weights + self.bias) - y
            grad_w = X.T @ error / n + self.regularization * self.weights
            grad_b = error.mean()
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b

        p = self.predict_proba(X_valid)
        candidates = np.append(np.unique(p), np.nextafter(p.max(), np.inf))
        best = -1.0
        for t in candidates:                           # from small to large, so >= keeps the largest on a tie
            score = f1(y_valid, (p >= t).astype(int))
            if score >= best:
                best, self.threshold = score, float(t)
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= self.threshold).astype(int)
