from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-2] == 0) & (r[:, 1:-1] == 1) & (r[:, 2:] == 0)).sum(axis=1)


counting("Pattern010Model", truth, 3, [
    [0, 1, 0, 1, 0, 0],
    [0, 1, 0, 0, 1, 0],
    [1, 1, 1, 1, 1, 1],
], [2, 2, 0], "times the pattern 0, 1, 0")
