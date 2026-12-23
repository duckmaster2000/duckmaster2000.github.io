import numpy as np


def weighted_softmax_loss(logits, labels, class_weights, smoothing=0.0):
    n, c = logits.shape
    # Taking away the row's maximum keeps every exponential at 1 or below.
    z = logits - logits.max(axis=1, keepdims=True)
    log_probabilities = z - np.log(np.exp(z).sum(axis=1, keepdims=True))
    probabilities = np.exp(log_probabilities)

    q = np.full((n, c), smoothing / c)
    q[np.arange(n), labels] += 1 - smoothing

    a = class_weights[labels].astype(float)
    per_example_loss = -a * (q * log_probabilities).sum(axis=1)
    loss = float(per_example_loss.mean())
    gradient = a[:, None] * (probabilities - q) / n
    return probabilities, log_probabilities, per_example_loss, loss, gradient
