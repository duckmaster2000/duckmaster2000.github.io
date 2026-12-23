import torch


def accuracy(logits, labels):
    preds = logits.argmax(dim=1)
    return (preds == labels).float().mean().item()


def binary_accuracy(probs, targets, threshold=0.5):
    preds = (probs.squeeze(1) >= threshold).long()
    return (preds == targets).float().mean().item()
