import torch


def accuracy(logits, labels):
    preds = logits.argmax(dim=0)
    return (preds == labels).float().mean().item()


def binary_accuracy(probs, targets, threshold=0.5):
    preds = (probs >= threshold).long()
    return (preds == targets).float().mean().item()
