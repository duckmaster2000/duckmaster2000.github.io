rules(imports=["numpy"])


def look(s, X, mask, gamma, beta, seed=0, **kw):
    want, keep = ref.masked_layer_norm_forward(X, mask, gamma, beta, **kw)
    case(shown_call("masked_layer_norm_forward", (X, mask, gamma, beta), kw), f"Y = {show(want)}")
    got = call(s, "masked_layer_norm_forward", X, mask, gamma, beta, **kw)
    returned(got, (0, 0), "masked_layer_norm_forward", ["Y", "cache"])
    case(got=f"Y = {show(got[0])}")
    equal(got[0], want, "Y")
    dout = np.random.default_rng(seed).normal(size=X.shape)
    was = dout.copy()
    grads = s.get("masked_layer_norm_backward")(dout, got[1])
    returned(grads, (0, 0, 0), "masked_layer_norm_backward", ["dX", "dgamma", "dbeta"])
    if not np.array_equal(was, dout):
        raise Fail("`masked_layer_norm_backward` changed `dout`. Work on a copy.")
    for n, g, w in zip(["dX", "dgamma", "dbeta"], grads, ref.masked_layer_norm_backward(dout, keep)):
        equal(g, w, n)


def data(seed, b=3, t=4, f=5):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(b, t, f)) * 3 + 1, np.arange(t)[None, :] < rng.integers(1, t + 1, b)[:, None], rng.normal(size=f), rng.normal(size=f)


@sample("One real token and one padded token")
def _(s):
    X, mask = np.array([[[1.0, 2.0, 3.0], [9.0, 9.0, 0.0]]]), np.array([[True, False]])
    gamma, beta = np.array([1.0, 1.0, 2.0]), np.array([0.0, 0.5, 0.0])
    want = ref.masked_layer_norm_forward(X, mask, gamma, beta)[0]
    case(shown_call("masked_layer_norm_forward", (X, mask, gamma, beta), {}), f"Y = {show(want)}")
    got = call(s, "masked_layer_norm_forward", X, mask, gamma, beta)
    returned(got, (0, 0), "masked_layer_norm_forward", ["Y", "cache"])
    case(got=f"Y = {show(got[0])}")
    equal(got[0], want, "Y")


@check("Sequences of different lengths: forward and backward")
def _(s):
    look(s, *data(1))
    look(s, *data(2, b=5, t=7, f=8), seed=3)


@check("Every token real")
def _(s):
    X, mask, g, b = data(3)
    look(s, X, np.ones_like(mask), g, b)


@check("Every token padded: all zeros, and no gradients")
def _(s):
    X, mask, g, b = data(4)
    look(s, X, np.zeros_like(mask), g, b)


@check("A token whose features are all equal, and another eps")
def _(s):
    X, mask, g, b = data(5)
    X[0, 0] = 2.0
    look(s, X, np.ones_like(mask), g, b, eps=1e-2)


@check("Padding in the middle of a sequence")
def _(s):
    X, mask, g, b = data(6)
    look(s, X, np.array([[True, False, True, True], [False, False, True, False], [True, True, False, True]]), g, b)


@check("dX agrees with small steps of the output")
def _(s):
    X, mask, g, b = data(7)
    mask[0, 0] = True
    Y, cache = call(s, "masked_layer_norm_forward", X, mask, g, b)
    dout = np.random.default_rng(2).normal(size=X.shape)
    dX = s.get("masked_layer_norm_backward")(dout.copy(), cache)[0]
    for j in range(3):
        out = []
        for step in (1e-5, -1e-5):
            Z = X.copy()
            Z[0, 0, j] += step
            out.append((call(s, "masked_layer_norm_forward", Z, mask, g, b)[0] * dout).sum())
        equal(dX[0, 0, j], (out[0] - out[1]) / 2e-5, f"dX[0, 0, {j}]", 1e-5)
