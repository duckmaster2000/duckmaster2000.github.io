import torch


def batches(X, y, batch_size, seed=0):
    g = torch.Generator().manual_seed(seed)
    order = torch.randperm(len(X), generator=g)
    out = []
    for i in range(0, len(X), batch_size):
        out.append((X[order[i:i + batch_size]], y[order[i:i + batch_size]]))
    return out
