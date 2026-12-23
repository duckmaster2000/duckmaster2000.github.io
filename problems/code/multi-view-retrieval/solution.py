import numpy as np

TOL = 1e-9


def _unit(A):
    """Every view divided by its length, and which views are there at all."""
    length = np.sqrt((A ** 2).sum(axis=2))
    there = length > TOL
    unit = np.zeros(A.shape, dtype=float)
    unit[there] = A[there] / length[there][:, None]
    return unit, there


def multi_view_retrieval(Q, D, view_weights, k, allowed=None):
    m, h, _ = Q.shape
    n = D.shape[0]
    Qu, q_there = _unit(Q)
    Du, d_there = _unit(D)

    # One view at a time, so nothing of shape (m, n, h, d) is ever made.
    top = np.zeros((m, n))
    bottom = np.zeros((m, n))
    shared = np.zeros((m, n), dtype=bool)
    for v in range(h):
        both = q_there[:, v][:, None] & d_there[:, v][None, :]
        top += view_weights[v] * (Qu[:, v] @ Du[:, v].T)
        bottom += view_weights[v] * both
        shared |= both

    available = shared & (bottom > 0)
    if allowed is not None:
        available &= allowed
    if (available.sum(axis=1) < k).any():
        raise ValueError("a query has fewer than k available documents")

    scores = np.full((m, n), -np.inf)
    scores[available] = top[available] / bottom[available]
    top_indices = np.argsort(-scores, axis=1, kind="stable")[:, :k]
    top_scores = np.take_along_axis(scores, top_indices, axis=1)
    best = top_scores[:, 0].copy()
    margin = top_scores[:, 0] - top_scores[:, 1]
    return scores, top_indices, top_scores, best, margin
