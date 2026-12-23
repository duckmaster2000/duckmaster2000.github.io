rules(imports=["numpy"], ban=["einsum", "tensordot", "np.convolve", "np.correlate"])


def try_both(s, X, filters, bias, seed=0, **kw):
    want, want_cache = ref.conv1d_forward(X, filters, bias, **kw)
    dout = np.random.default_rng(seed).normal(size=want.shape)
    dout_was = dout.copy()
    grads = ref.conv1d_backward(dout, want_cache)
    case(shown_call("conv1d_forward", (X, filters, bias), kw), f"Y = {show(want)}")
    got = call(s, "conv1d_forward", X, filters, bias, **kw)
    returned(got, (0, 0), "conv1d_forward", ["Y", "cache"])
    case(got=f"Y = {show(got[0])}")
    equal(got[0], want, "Y")
    back = s.get("conv1d_backward")(dout, got[1])
    returned(back, (0, 0, 0), "conv1d_backward", ["dX", "dfilters", "dbias"])
    if not np.array_equal(dout, dout_was):
        raise Fail("`conv1d_backward` changed `dout`. Work on a copy.")
    for name, g, w in zip(["dX", "dfilters", "dbias"], back, grads):
        equal(g, w, name)


def arrays(seed, batch, ins, outs, length, size, groups=1):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(batch, ins, length)), rng.normal(size=(outs, ins // groups, size)), rng.normal(size=outs)


@sample("The example")
def _(s):
    X, f = np.array([[[1.0, 3.0, 2.0]]]), np.array([[[1.0, 2.0]]])
    want = np.array([[[7.0, 7.0]]])
    case(shown_call("conv1d_forward", (X, f, np.zeros(1)), {}), f"Y = {show(want)}")
    got = call(s, "conv1d_forward", X, f, np.zeros(1))
    returned(got, (0, 0), "conv1d_forward", ["Y", "cache"])
    case(got=f"Y = {show(got[0])}")
    equal(got[0], want, "Y")


@sample("The example's gradients, for dout = [1, 1]")
def _(s):
    X, f = np.array([[[1.0, 3.0, 2.0]]]), np.array([[[1.0, 2.0]]])
    want = np.array([[[1.0, 3.0, 2.0]]]), np.array([[[4.0, 5.0]]]), np.array([2.0])
    names = ["dX", "dfilters", "dbias"]
    case("Y, cache = conv1d_forward(X, filters, bias)\nconv1d_backward(np.ones((1, 1, 2)), cache)", _names(want, names))
    Y, cache = call(s, "conv1d_forward", X, f, np.zeros(1))
    got = s.get("conv1d_backward")(np.ones((1, 1, 2)), cache)
    returned(got, want, "conv1d_backward", names)
    case(got=_names(tuple(got), names))
    for n, g, w in zip(names, got, want):
        equal(g, w, n)


@check("Several channels and a batch")
def _(s):
    try_both(s, *arrays(1, 3, 2, 4, 9, 3))


@check("Stride 2, where the last inputs are not reached")
def _(s):
    try_both(s, *arrays(2, 2, 2, 2, 10, 3), stride=2)
    try_both(s, *arrays(3, 2, 1, 2, 11, 2), stride=3)


@check("Padding, which must not show up in dX")
def _(s):
    try_both(s, *arrays(4, 2, 2, 3, 6, 3), padding=2)


@check("Dilation")
def _(s):
    try_both(s, *arrays(5, 2, 2, 2, 12, 3), dilation=3)


@check("Groups: each group sees only its own channels")
def _(s):
    try_both(s, *arrays(6, 2, 4, 6, 8, 3, groups=2), groups=2)
    try_both(s, *arrays(7, 2, 3, 3, 8, 2, groups=3), groups=3)


@check("Everything at once")
def _(s):
    try_both(s, *arrays(8, 3, 6, 4, 15, 4, groups=2), stride=2, padding=3, dilation=2, groups=2)


@check("The gradients agree with small steps of the output")
def _(s):
    X, f, b = arrays(9, 1, 2, 2, 7, 3)
    kw = dict(stride=1, padding=1, dilation=2)
    Y, cache = call(s, "conv1d_forward", X, f, b, **kw)
    dout = np.random.default_rng(1).normal(size=Y.shape)
    grads = s.get("conv1d_backward")(dout.copy(), cache)
    for which, name in enumerate(["dX", "dfilters", "dbias"]):
        at = tuple(np.random.default_rng(which).integers(0, m) for m in (X, f, b)[which].shape)
        out = []
        for step in (1e-5, -1e-5):
            args = [X.copy(), f.copy(), b.copy()]
            args[which][at] += step
            out.append((call(s, "conv1d_forward", *args, **kw)[0] * dout).sum())
        equal(grads[which][at], (out[0] - out[1]) / 2e-5, f"{name}[{', '.join(map(str, at))}]", 1e-5)
