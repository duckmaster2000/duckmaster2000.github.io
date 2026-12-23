from counting import counting

rules(imports=["torch", "torch.nn"])


def truth(r):
    return (r[:, :-1] != r[:, 1:]).sum(axis=1)


counting("TransitionCountModel", truth, 2, [
    [0, 0, 1, 1, 0, 1],
    [1, 1, 1, 1, 1, 1],
    [0, 1, 0, 1, 0, 1],
], [3, 0, 5], "places where the value changes")
