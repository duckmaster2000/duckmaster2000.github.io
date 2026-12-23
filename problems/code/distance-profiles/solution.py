import numpy as np


def distance_profiles(X, Y, k, radius, block_size):
    m = X.shape[0]
    indices = np.zeros((m, k), dtype=int)
    distances = np.zeros((m, k))
    radius_counts = np.zeros(m, dtype=int)
    y_squares = (Y ** 2).sum(axis=1)

    for start in range(0, m, block_size):
        block = X[start:start + block_size]
        stop = start + len(block)
        squared = (block ** 2).sum(axis=1)[:, None] + y_squares[None, :] - 2 * (block @ Y.T)
        d = np.sqrt(np.maximum(squared, 0))

        # A stable sort keeps the smaller reference index first on a tie.
        order = np.argsort(d, axis=1, kind="stable")[:, :k]
        indices[start:stop] = order
        distances[start:stop] = np.take_along_axis(d, order, axis=1)
        radius_counts[start:stop] = (d <= radius).sum(axis=1)

    return indices, distances, distances.mean(axis=1), radius_counts
