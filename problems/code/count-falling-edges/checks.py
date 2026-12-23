from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-1] == 1) & (r[:, 1:] == 0)).sum(axis=1)


counting("FallingTransitionModel", truth, 2, [
    [1, 1, 0, 1, 0, 0],
    [0, 0, 0, 0, 0, 0],
    [1, 1, 1, 1, 1, 1],
    [1, 0, 1, 0, 1, 0],
], [2, 0, 0, 3], "places where a 1 is followed by a 0")
