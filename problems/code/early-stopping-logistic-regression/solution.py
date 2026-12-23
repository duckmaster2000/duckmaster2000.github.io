import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


def cross_entropy(z, y):
    # -log p for a 1 is log(1 + e^-z), and -log(1 - p) for a 0 is log(1 + e^z).
    return float(np.logaddexp(0, np.where(y == 1, -z, z)).mean())


class EarlyStoppingLogisticRegression:
    def __init__(self, learning_rate, max_steps, patience, min_delta=0.0, regularization=0.0):
        if patience < 1:
            raise ValueError("patience must be at least 1")
        self.learning_rate = learning_rate
        self.max_steps = max_steps
        self.patience = patience
        self.min_delta = min_delta
        self.regularization = regularization

    def fit(self, X, y, X_valid, y_valid):
        n, d = X.shape
        w, b = np.zeros(d), 0.0
        best_w, best_b = w.copy(), b
        self.best_step = 0
        self.best_validation_loss = np.inf
        waited = 0
        for step in range(1, self.max_steps + 1):
            error = sigmoid(X @ w + b) - y
            grad_w = X.T @ error / n + self.regularization * w
            grad_b = error.mean()
            w = w - self.learning_rate * grad_w
            b = b - self.learning_rate * grad_b

            loss = cross_entropy(X_valid @ w + b, y_valid)
            if loss < self.best_validation_loss - self.min_delta:
                self.best_validation_loss = loss
                self.best_step = step
                best_w, best_b = w.copy(), b
                waited = 0
            else:
                waited += 1
                if waited >= self.patience:
                    break
        self.weights, self.bias = best_w, float(best_b)
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
