import torch


def to_channels_first(images):
    N, H, W, C = images.shape
    return images.view(N, C, H, W)
