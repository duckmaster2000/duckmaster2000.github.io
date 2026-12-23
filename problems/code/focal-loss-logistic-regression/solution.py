import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class FocalLogisticRegression:
    def __init__(self, learning_rate, steps, gamma=2.0, alpha=0.25, regularization=0.0):
        self.learning_rate = learning_rate
        self.steps = steps
        self.gamma = gamma
        self.alpha = alpha
        self.regularization = regularization

    def fit(self, X, y):
        n, d = X.shape
        self.weights = np.zeros(d)
        self.bias = 0.0
        sign = np.where(y == 1, 1.0, -1.0)
        alpha_t = np.where(y == 1, self.alpha, 1 - self.alpha)
        for _ in range(self.steps):
            # p_t = sigmoid(m), where m is z for a 1 and -z for a 0. With q = 1 - p_t = sigmoid(-m):
            #   d/dm [ -q^g log p_t ] = g q^g p_t log p_t - q^(g + 1)
            m = sign * (X @ self.weights + self.bias)
            p_t, q = sigmoid(m), sigmoid(-m)
            log_p_t = -np.logaddexp(0, -m)
            slope = self.gamma * q ** self.gamma * p_t * log_p_t - q ** (self.gamma + 1)
            error = alpha_t * sign * slope             # the loss by z, for each example
            grad_w = X.T @ error / n + self.regularization * self.weights
            grad_b = error.mean()
            self.weights = self.weights - self.learning_rate * grad_w
            self.bias = self.bias - self.learning_rate * grad_b
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
