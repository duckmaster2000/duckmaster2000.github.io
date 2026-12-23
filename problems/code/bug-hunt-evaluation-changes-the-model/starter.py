import torch


def evaluate(model, X, y, batch_size=32):
    correct = 0
    for i in range(0, len(X), batch_size):
        out = model(X[i:i + batch_size])
        correct += (out.argmax(dim=1) == y[i:i + batch_size]).sum().item()
    return correct / len(X)
