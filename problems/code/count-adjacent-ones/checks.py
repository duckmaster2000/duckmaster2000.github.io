from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-1] == 1) & (r[:, 1:] == 1)).sum(axis=1)


counting("AdjacentOnesModel", truth, 2, [
    [1, 1, 1, 0, 1, 1],
    [1, 0, 1, 0, 1, 0],
    [0, 0, 0, 0, 0, 0],
], [3, 0, 0], "pairs 1, 1")
