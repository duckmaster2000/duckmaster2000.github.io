import torch


def evaluate(model, X, y, batch_size=32):
    was = model.training
    model.eval()
    correct = 0
    with torch.no_grad():
        for i in range(0, len(X), batch_size):
            out = model(X[i:i + batch_size])
            correct += (out.argmax(dim=1) == y[i:i + batch_size]).sum().item()
    model.train(was)
    return correct / len(X)
