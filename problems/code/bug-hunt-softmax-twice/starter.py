import torch
import torch.nn as nn


class Classifier(nn.Module):
    def __init__(self, d, classes):
        super().__init__()
        self.net = nn.Sequential(nn.Linear(d, 32), nn.ReLU(), nn.Linear(32, classes), nn.Softmax(dim=1))

    def forward(self, x):
        return self.net(x)


def loss_of(model, x, y):
    return nn.CrossEntropyLoss()(model(x), y)
