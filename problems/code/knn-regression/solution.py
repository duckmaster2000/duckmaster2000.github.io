import numpy as np


def knn_regression(X_train, y_train, X_query, k, power=2, tol=1e-12):
    # Differences rather than the expanded square, so that an exact match is exactly 0.
    squared = ((X_query[:, None, :] - X_train[None, :, :]) ** 2).sum(axis=2)
    neighbor_indices = np.argsort(squared, axis=1, kind="stable")[:, :k]
    neighbor_distances = np.sqrt(np.take_along_axis(squared, neighbor_indices, axis=1))

    # Exact matches share the weight; without one, weight by inverse distance.
    zero = neighbor_distances <= tol
    has_zero = zero.any(axis=1, keepdims=True)
    safe = np.where(zero, 1.0, neighbor_distances)
    w = np.where(has_zero, zero.astype(float), 1.0 / safe ** power)
    w = w / w.sum(axis=1, keepdims=True)

    y = y_train[neighbor_indices]
    predictions = (w * y).sum(axis=1)
    uncertainty = (w * (y - predictions[:, None]) ** 2).sum(axis=1)
    return predictions, neighbor_indices, neighbor_distances, uncertainty
