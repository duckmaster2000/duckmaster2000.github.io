import torch


def standardize(train_X, test_X):
    mean, std = train_X.mean(dim=0), train_X.std(dim=0)
    return (train_X - mean) / std, (test_X - mean) / std
