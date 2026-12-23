import torch
import torch.nn as nn


class EqualPairCountModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Conv1d(1, 2, kernel_size=2)
        self.relu = nn.ReLU()
        # a + b - 1 is 1 only for the pair 1, 1, and 1 - a - b only for the pair 0, 0.
        with torch.no_grad():
            self.conv.weight.copy_(torch.tensor([[1.0, 1.0], [-1.0, -1.0]]).unsqueeze(1))
            self.conv.bias.copy_(torch.tensor([-1.0, 1.0]))

    def forward(self, images):
        x = images.float().unsqueeze(1)                # (B, 1, L): one channel
        hits = self.relu(self.conv(x))
        return hits.sum(dim=(1, 2)).round().to(torch.int32)
