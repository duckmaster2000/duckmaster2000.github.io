from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-1] == 0) & (r[:, 1:] == 1)).sum(axis=1)


counting("RisingTransitionModel", truth, 2, [
    [0, 1, 1, 0, 1, 0],
    [1, 1, 1, 1, 1, 1],
    [0, 0, 0, 0, 0, 0],
    [1, 0, 1, 0, 1, 0],
], [2, 0, 0, 2], "places where a 0 is followed by a 1")
