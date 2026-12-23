rules(imports=["numpy"])


def both_ways(s, x, seed=0):
    want, cache = ref.relu_forward(x)
    case(shown_call("relu_forward", (x,), {}), f"out = {show(want)}")
    got = call(s, "relu_forward", x)
    returned(got, (0, 0), "relu_forward", ["out", "cache"])
    case(got=f"out = {show(got[0])}")
    equal(got[0], want, "out")
    dout = np.random.default_rng(seed).normal(size=x.shape)
    dx = s.get("relu_backward")(dout.copy(), got[1])
    equal(np.asarray(dx, dtype=float), ref.relu_backward(dout, cache), "dx")


@sample("Negative, zero and positive")
def _(s):
    both_ways(s, np.array([[-2.0, 0.0, 3.0], [1.5, -0.5, 0.0]]))


@check("A batch of images (N, C, H, W)")
def _(s):
    both_ways(s, np.random.default_rng(1).normal(size=(2, 3, 4, 4)), 2)


@check("Every value negative")
def _(s):
    both_ways(s, -np.abs(np.random.default_rng(3).normal(size=(5, 2))) - 0.1, 4)


@check("Exactly zero gets no gradient")
def _(s):
    x = np.zeros((3, 3))
    _, cache = call(s, "relu_forward", x)
    dx = np.asarray(s.get("relu_backward")(np.ones((3, 3)), cache), dtype=float)
    equal(dx, np.zeros((3, 3)), "dx")
