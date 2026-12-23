import numpy as np

TOL = 1e-9


def cosine_neighbors(V, k=2):
    n = V.shape[0]
    lengths = np.sqrt((V ** 2).sum(axis=1))

    # Rows that are too short to have a direction become all zeros.
    W = np.zeros(V.shape, dtype=float)
    ok = lengths > TOL
    W[ok] = V[ok] / lengths[ok, None]

    # S[i, j] is the sum over r of W[i, r] * W[j, r].
    S = (W[:, None, :] * W[None, :, :]).sum(axis=2)

    # A row is never its own neighbour. A stable sort keeps the smaller index first on a tie.
    others = S.copy()
    others[np.arange(n), np.arange(n)] = -np.inf
    order = np.argsort(-others, axis=1, kind="stable")
    topk_indices = order[:, :k]
    topk_scores = np.take_along_axis(S, topk_indices, axis=1)
    nearest = order[:, 0]
    return W, lengths, S, nearest, topk_indices, topk_scores
