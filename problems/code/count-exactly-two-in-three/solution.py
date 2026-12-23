import torch
import torch.nn as nn


class ExactlyTwoInThreeModel(nn.Module):
    def __init__(self):
        super().__init__()
        self.conv = nn.Conv1d(1, 2, kernel_size=3)
        self.relu = nn.ReLU()
        self.combine = nn.Conv1d(2, 1, kernel_size=1, bias=False)
        # With s ones in the window, the two channels are ReLU(s - 1) and ReLU(s - 2).
        # ReLU(s - 1) - 2 ReLU(s - 2) is 0, 0, 1, 0 for s = 0, 1, 2, 3.
        with torch.no_grad():
            self.conv.weight.copy_(torch.tensor([[1.0, 1.0, 1.0], [1.0, 1.0, 1.0]]).unsqueeze(1))
            self.conv.bias.copy_(torch.tensor([-1.0, -2.0]))
            self.combine.weight.copy_(torch.tensor([[[1.0], [-2.0]]]))

    def forward(self, images):
        x = images.float().unsqueeze(1)                # (B, 1, L): one channel
        hits = self.combine(self.relu(self.conv(x)))
        return hits.sum(dim=(1, 2)).round().to(torch.int32)
