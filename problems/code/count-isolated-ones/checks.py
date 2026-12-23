from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r == 1) & (np.pad(r, ((0, 0), (1, 0)))[:, :-1] == 0) & (np.pad(r, ((0, 0), (0, 1)))[:, 1:] == 0)).sum(axis=1)


counting("IsolatedPixelModel", truth, 1, [
    [1, 0, 1, 1, 0, 1],
    [0, 1, 0, 0, 0, 0],
    [1, 1, 0, 0, 1, 1],
    [0, 0, 0, 0, 0, 0],
], [2, 1, 0, 0], "isolated ones")
