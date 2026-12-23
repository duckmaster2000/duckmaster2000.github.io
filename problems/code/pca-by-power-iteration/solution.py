import numpy as np


def pca_decompose(X, k, steps=1000, tol=1e-10, seed=0):
    n, d = X.shape
    rng = np.random.default_rng(seed)
    mean = X.mean(axis=0)
    Xc = X - mean

    def cov_times(v):                     # the covariance times v, without making the covariance
        return Xc.T @ (Xc @ v) / (n - 1)

    components = np.zeros((d, k))
    eigenvalues = np.zeros(k)

    def without_found(v, j):              # v minus its part along the first j components (twice, for accuracy)
        found = components[:, :j]
        for _ in range(2):
            v = v - found @ (found.T @ v)
        return v

    def completion(j):                    # a unit vector orthogonal to the first j components
        for i in range(d):
            e = np.zeros(d)
            e[i] = 1.0
            e = without_found(e, j)
            size = np.sqrt((e ** 2).sum())
            if size > 1e-6:
                return e / size

    for j in range(k):
        v = without_found(rng.normal(size=d), j)
        v = v / np.sqrt((v ** 2).sum())
        for _ in range(steps):
            new = without_found(cov_times(v), j)
            size = np.sqrt((new ** 2).sum())
            if size <= tol:               # nothing is left to explain
                v = completion(j)
                break
            new = new / size
            moved = min(np.sqrt(((new - v) ** 2).sum()), np.sqrt(((new + v) ** 2).sum()))
            v = new
            if moved <= tol:
                break
        if v[np.argmax(np.abs(v))] < 0:
            v = -v
        components[:, j] = v
        eigenvalues[j] = v @ cov_times(v)

    eigenvalues[eigenvalues <= tol] = 0.0
    order = np.argsort(-eigenvalues, kind="stable")
    components, eigenvalues = components[:, order], eigenvalues[order]

    scores = Xc @ components
    reconstruction = mean + scores @ components.T
    total = (Xc ** 2).sum() / (n - 1)
    ratios = eigenvalues / total if total > 0 else np.zeros(k)
    return mean, components, eigenvalues, scores, reconstruction, ratios
