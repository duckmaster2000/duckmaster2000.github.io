import torch


def batches(X, y, batch_size, seed=0):
    g = torch.Generator().manual_seed(seed)
    order_x = torch.randperm(len(X), generator=g)
    order_y = torch.randperm(len(y), generator=g)
    out = []
    for i in range(0, len(X), batch_size):
        out.append((X[order_x[i:i + batch_size]], y[order_y[i:i + batch_size]]))
    return out
