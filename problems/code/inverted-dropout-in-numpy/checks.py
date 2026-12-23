rules(imports=["numpy"])


def forward(s, x, p, train, seed):
    want = ref.dropout_forward(x, p, train, np.random.default_rng(seed))
    case(f"dropout_forward(x, p={p}, train={train}, rng=np.random.default_rng({seed}))", f"out = {show(want[0])}")
    got = s.get("dropout_forward")(x.copy(), p, train, np.random.default_rng(seed))
    returned(got, (0, 0), "dropout_forward", ["out", "mask"])
    case(got=f"out = {show(got[0])}")
    equal(np.asarray(got[0], dtype=float), want[0], "out")
    return got, want


@sample("p = 0.5 on a 2x4 array")
def _(s):
    forward(s, np.arange(1.0, 9.0).reshape(2, 4), 0.5, True, 0)


@check("Training, and the backward pass")
def _(s):
    x = np.random.default_rng(1).normal(size=(5, 6))
    got, want = forward(s, x, 0.3, True, 7)
    dout = np.random.default_rng(2).normal(size=x.shape)
    dx = s.get("dropout_backward")(dout.copy(), got[1], 0.3)
    if dx is None:
        raise Fail("`dropout_backward` returned nothing (None). Does it end with `return`?")
    equal(np.asarray(dx, dtype=float), ref.dropout_backward(dout, want[1], 0.3), "dx")


@check("Evaluation: nothing dropped, nothing drawn")
def _(s):
    x = np.random.default_rng(3).normal(size=(3, 3))
    rng = np.random.default_rng(4)
    got = s.get("dropout_forward")(x.copy(), 0.5, False, rng)
    returned(got, (0, 0), "dropout_forward", ["out", "mask"])
    equal(np.asarray(got[0], dtype=float), x, "out")
    if rng.random() != np.random.default_rng(4).random():
        raise Fail("In evaluation, `dropout_forward` shouldn't draw anything from `rng`.")


@check("p = 0 keeps everything")
def _(s):
    forward(s, np.random.default_rng(5).normal(size=(4, 2)), 0.0, True, 6)


@check("On average the output equals the input")
def _(s):
    x = np.ones((200, 200))
    out = s.get("dropout_forward")(x, 0.4, True, np.random.default_rng(8))[0]
    m = float(np.mean(out))
    if abs(m - 1) > 0.02:
        raise Fail(f"The mean of the output is {m:.3f}; with inverted dropout it should be close to 1, the mean of the input.")
