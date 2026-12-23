rules(imports=["numpy"])


def both_ways(s, x, seed=0, **kw):
    want, cache = ref.maxpool_forward(x, **kw)
    case(shown_call("maxpool_forward", (x,), kw), f"out = {show(want)}")
    got = call(s, "maxpool_forward", x, **kw)
    returned(got, (0, 0), "maxpool_forward", ["out", "cache"])
    case(got=f"out = {show(got[0])}")
    equal(got[0], want, "out")
    dout = np.random.default_rng(seed).normal(size=want.shape)
    dx = s.get("maxpool_backward")(dout.copy(), got[1])
    if dx is None:
        raise Fail("`maxpool_backward` returned nothing (None). Does it end with `return`?")
    equal(np.asarray(dx, dtype=float), ref.maxpool_backward(dout, cache), "dx")


@sample("One 4x4 image, 2x2 windows")
def _(s):
    x = np.array([[[[1.0, 3.0, 2.0, 0.0], [4.0, 2.0, 1.0, 5.0], [0.0, 1.0, 7.0, 2.0], [2.0, 6.0, 3.0, 1.0]]]])
    both_ways(s, x)


@check("A batch with several channels")
def _(s):
    both_ways(s, np.random.default_rng(1).normal(size=(2, 3, 6, 6)), 1)


@check("Ties: the first maximum in reading order gets the gradient")
def _(s):
    x = np.array([[[[2.0, 2.0, 1.0, 1.0], [2.0, 0.0, 1.0, 1.0]]]])
    both_ways(s, x, 2)


@check("3x3 windows with stride 2 overlap: gradients add")
def _(s):
    both_ways(s, np.random.default_rng(3).normal(size=(1, 2, 7, 7)), 3, size=3, stride=2)


@check("An odd size: the last row and column are left out")
def _(s):
    both_ways(s, np.random.default_rng(4).normal(size=(1, 1, 5, 5)), 4)
