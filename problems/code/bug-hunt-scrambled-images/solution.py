import torch


def to_channels_first(images):
    return images.permute(0, 3, 1, 2)
