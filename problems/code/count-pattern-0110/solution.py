import torch
import torch.nn as nn


class Pattern0110Model(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Conv1d(1, 1, kernel_size=4)
        self.relu = nn.ReLU()
        # The match gives 2 - 1 = 1. Every other window has a pixel wrong, which takes away at least 1.
        with torch.no_grad():
            self.conv.weight.copy_(torch.tensor([[-1.0, 1.0, 1.0, -1.0]]).unsqueeze(1))
            self.conv.bias.copy_(torch.tensor([-1.0]))

    def forward(self, images):
        x = images.float().unsqueeze(1)                # (B, 1, L): one channel
        hits = self.relu(self.conv(x))
        return hits.sum(dim=(1, 2)).round().to(torch.int32)
