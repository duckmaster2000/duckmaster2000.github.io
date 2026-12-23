rules(imports=["numpy"])

NAMES = ["loss", "per_example", "grad_mean", "grad_log_variance"]


def data(seed, n=6, d=4):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(n, d)), rng.normal(size=(n, d)), rng.normal(size=(n, d)), rng.random((n, d)) < 0.6


@sample("One coordinate, off by 1, with variance 1")
def _(s):
    same(s, "masked_gaussian_nll", np.array([[1.0]]), np.array([[0.0]]), np.array([[0.0]]), names=NAMES)


@sample("A missing coordinate")
def _(s):
    same(s, "masked_gaussian_nll", np.array([[1.0, 2.0], [0.0, 3.0]]), np.array([[1.0, 0.0], [0.5, 1.0]]), np.array([[0.0, 1.0], [-1.0, 0.0]]), mask=np.array([[True, True], [True, False]]), names=NAMES)


@check("No mask: every coordinate counts")
def _(s):
    y, m, v, _ = data(1)
    same(s, "masked_gaussian_nll", y, m, v, names=NAMES)


@check("The mean is over the coordinates that are there, not over the rows")
def _(s):
    y, m, v, mask = data(2)
    mask[0] = [True, False, False, False]
    mask[1] = True
    same(s, "masked_gaussian_nll", y, m, v, mask=mask, names=NAMES)


@check("A row with nothing observed has loss 0")
def _(s):
    y, m, v, mask = data(3)
    mask[2] = False
    mask[3, 0] = True
    same(s, "masked_gaussian_nll", y, m, v, mask=mask, names=NAMES)


@check("Very small and very large variances")
def _(s):
    y, m, v, mask = data(4)
    same(s, "masked_gaussian_nll", y, m, v * 6, mask=mask, names=NAMES)


@check("ValueError when nothing at all is observed")
def _(s):
    y, m, v, mask = data(5)
    raises(s, "masked_gaussian_nll", y, m, v, mask=np.zeros_like(mask), why=" when no coordinate is observed")


@check("The gradients agree with small steps of the loss")
def _(s):
    y, m, v, mask = data(6)
    mask[1, 2] = True
    got = call(s, "masked_gaussian_nll", y, m, v, mask=mask)
    returned(got, (0,) * 4, "masked_gaussian_nll", NAMES)
    for which, name in ((1, "grad_mean"), (2, "grad_log_variance")):
        out = []
        for step in (1e-5, -1e-5):
            args = [y, m.copy(), v.copy()]
            args[which][1, 2] += step
            out.append(call(s, "masked_gaussian_nll", *args, mask=mask)[0])
        equal(got[which + 1][1, 2], (out[0] - out[1]) / 2e-5, f"{name}[1, 2]", 1e-6)


@check("loss is a Python float")
def _(s):
    loss = call(s, "masked_gaussian_nll", np.zeros((1, 2)), np.ones((1, 2)), np.zeros((1, 2)))[0]
    if type(loss) is not float:
        raise Fail(f"`loss` should be a Python float: `float(...)`. It is {a_kind(loss)}.")
