from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-1] == 0) & (r[:, 1:] == 0)).sum(axis=1)


counting("AdjacentZerosModel", truth, 2, [
    [0, 0, 0, 1, 0, 0],
    [1, 0, 1, 0, 1, 0],
    [1, 1, 1, 1, 1, 1],
], [3, 0, 0], "pairs 0, 0")
