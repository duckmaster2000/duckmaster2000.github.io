import numpy as np


def sigmoid(z):
    # 1 / (1 + e^-z), written so that no exponential overflows.
    out = np.empty(z.shape, dtype=float)
    pos = z >= 0
    out[pos] = 1 / (1 + np.exp(-z[pos]))
    e = np.exp(z[~pos])
    out[~pos] = e / (1 + e)
    return out


class MiniBatchLogisticRegression:
    def __init__(self, learning_rate, epochs, batch_size, regularization=0.0, seed=0):
        self.learning_rate = learning_rate
        self.epochs = epochs
        self.batch_size = batch_size
        self.regularization = regularization
        self.seed = seed

    def _objective(self, X, y):
        z = X @ self.weights + self.bias
        # -log p for a 1 is log(1 + e^-z), and -log(1 - p) for a 0 is log(1 + e^z).
        data_loss = np.logaddexp(0, np.where(y == 1, -z, z)).mean()
        return data_loss + self.regularization / 2 * (self.weights ** 2).sum()

    def fit(self, X, y):
        n, d = X.shape
        self.weights = np.zeros(d)
        self.bias = 0.0
        self.loss_history = []
        rng = np.random.default_rng(self.seed)
        for _ in range(self.epochs):
            order = rng.permutation(n)
            for start in range(0, n, self.batch_size):
                batch = order[start:start + self.batch_size]
                error = sigmoid(X[batch] @ self.weights + self.bias) - y[batch]
                grad_w = X[batch].T @ error / len(batch) + self.regularization * self.weights
                grad_b = error.mean()
                self.weights = self.weights - self.learning_rate * grad_w
                self.bias = self.bias - self.learning_rate * grad_b
            self.loss_history.append(float(self._objective(X, y)))
        return self

    def predict_proba(self, X):
        return sigmoid(X @ self.weights + self.bias)

    def predict(self, X):
        return (self.predict_proba(X) >= 0.5).astype(int)
