import numpy as np


def stratified_batches(labels, batch_size, seed=0, drop_last=False):
    rng = np.random.default_rng(seed)
    n = len(labels)
    class_values = np.unique(labels)
    pools = [rng.permutation(np.flatnonzero(labels == c)) for c in class_values]
    used = np.zeros(len(class_values), dtype=int)
    remaining = np.array([len(p) for p in pools])

    batches, counts = [], []
    left = n
    while left > 0:
        b = min(batch_size, left)
        if drop_last and b < batch_size:
            break
        # In whole numbers: b * r_c / left is quota, and the remainder says how far it is from the next one.
        quota = b * remaining // left
        rest = b * remaining % left
        order = np.lexsort((class_values, -rest))              # the largest remainder first, then the smaller label
        while quota.sum() < b:
            for c in order:
                if quota.sum() < b and quota[c] < remaining[c]:
                    quota[c] += 1

        batch = np.concatenate([p[u:u + q] for p, u, q in zip(pools, used, quota)])
        batches.append(rng.permutation(batch))
        counts.append(quota)
        used += quota
        remaining = remaining - quota
        left -= b

    class_counts = np.array(counts, dtype=int).reshape(len(batches), len(class_values))
    return batches, class_values, class_counts
