from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-2] + r[:, 1:-1] + r[:, 2:]) == 1).sum(axis=1)


counting("ExactlyOneInThreeModel", truth, 3, [
    [1, 0, 0, 1, 1, 0],
    [1, 1, 0, 0, 0, 1],
    [0, 0, 0, 0, 0, 0],
], [2, 2, 0], "windows with exactly one 1")
