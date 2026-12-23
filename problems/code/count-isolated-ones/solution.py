import torch
import torch.nn as nn


class IsolatedPixelModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Conv1d(1, 1, kernel_size=3, padding=1)
        self.relu = nn.ReLU()
        # this - left - right is 1 only for a 1 between two 0s. The zero padding is the missing neighbour at each end.
        with torch.no_grad():
            self.conv.weight.copy_(torch.tensor([[-1.0, 1.0, -1.0]]).unsqueeze(1))
            self.conv.bias.copy_(torch.tensor([0.0]))

    def forward(self, images):
        x = images.float().unsqueeze(1)                # (B, 1, L): one channel
        hits = self.relu(self.conv(x))
        return hits.sum(dim=(1, 2)).round().to(torch.int32)
