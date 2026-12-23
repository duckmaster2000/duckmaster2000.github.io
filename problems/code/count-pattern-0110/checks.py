from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return ((r[:, :-3] == 0) & (r[:, 1:-2] == 1) & (r[:, 2:-1] == 1) & (r[:, 3:] == 0)).sum(axis=1)


counting("Pattern0110Model", truth, 4, [
    [0, 1, 1, 0, 0, 1, 1, 0],
    [0, 1, 1, 1, 0, 0, 0, 0],
    [1, 1, 1, 1, 1, 1, 1, 1],
], [2, 0, 0], "times the pattern 0, 1, 1, 0")
