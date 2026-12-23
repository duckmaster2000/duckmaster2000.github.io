import torch


def standardize(train_X, test_X):
    all_X = torch.cat([train_X, test_X])
    mean, std = all_X.mean(dim=0), all_X.std(dim=0)
    return (train_X - mean) / std, (test_X - mean) / std
