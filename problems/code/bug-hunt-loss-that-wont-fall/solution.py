import torch
import torch.nn as nn


def fit(model, X, y, steps=300, lr=0.05):
    opt = torch.optim.SGD(model.parameters(), lr=lr)
    loss_fn = nn.MSELoss()
    losses = []
    for _ in range(steps):
        opt.zero_grad()
        pred = model(X).squeeze(1)
        loss = loss_fn(pred, y)
        loss.backward()
        opt.step()
        losses.append(loss.item())
    return losses
