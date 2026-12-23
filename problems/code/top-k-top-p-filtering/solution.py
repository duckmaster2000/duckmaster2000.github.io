import numpy as np


def top_k_top_p_filter(logits, k, p):
    vocabulary = logits.shape[-1]
    rows = logits.reshape(-1, vocabulary)
    filtered = np.full(rows.shape, -np.inf)
    keep = np.zeros(rows.shape, dtype=bool)
    probabilities = np.zeros(rows.shape)

    for i, row in enumerate(rows):
        # The k-th largest logit, without sorting the row. Everything above it is in; the tokens equal to it
        # fill the places that are left, the smallest indices first.
        smallest = np.partition(row, vocabulary - k)[vocabulary - k]
        above = np.flatnonzero(row > smallest)
        equal = np.flatnonzero(row == smallest)[:k - len(above)]
        tokens = np.concatenate([above, equal])
        tokens = tokens[np.lexsort((tokens, -row[tokens]))]

        z = np.exp(row[tokens] - row[tokens[0]])
        total = np.cumsum(z / z.sum())
        # The first place where the running total reaches p; all k when roundoff keeps it just below.
        count = min(int(np.searchsorted(total, p)) + 1, k) if p < 1 else k

        tokens = tokens[:count]
        filtered[i, tokens] = row[tokens]
        keep[i, tokens] = True
        probabilities[i, tokens] = z[:count] / z[:count].sum()

    shape = logits.shape
    return filtered.reshape(shape), keep.reshape(shape), probabilities.reshape(shape)
