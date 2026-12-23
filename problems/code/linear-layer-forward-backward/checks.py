rules(imports=["numpy"])


def both_ways(s, x, W, b, seed=0):
    want, cache = ref.linear_forward(x, W, b)
    case(shown_call("linear_forward", (x, W, b), {}), f"out = {show(want)}")
    got = call(s, "linear_forward", x, W, b)
    returned(got, (0, 0), "linear_forward", ["out", "cache"])
    case(got=f"out = {show(got[0])}")
    equal(got[0], want, "out")
    dout = np.random.default_rng(seed).normal(size=want.shape)
    was = dout.copy()
    grads = s.get("linear_backward")(dout, got[1])
    returned(grads, (0, 0, 0), "linear_backward", ["dx", "dW", "db"])
    if not np.array_equal(dout, was):
        raise Fail("`linear_backward` changed `dout`. Work on a copy.")
    for n, g, w in zip(["dx", "dW", "db"], grads, ref.linear_backward(dout, cache)):
        equal(g, w, n)


def data(seed, n, d, m):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(n, d)), rng.normal(size=(d, m)), rng.normal(size=m)


@sample("Two inputs, two features, three outputs")
def _(s):
    x = np.array([[1.0, 2.0], [0.0, -1.0]])
    W = np.array([[1.0, 0.0, 2.0], [0.5, -1.0, 1.0]])
    b = np.array([0.0, 1.0, -1.0])
    want = ref.linear_forward(x, W, b)[0]
    case(shown_call("linear_forward", (x, W, b), {}), f"out = {show(want)}")
    got = call(s, "linear_forward", x, W, b)
    returned(got, (0, 0), "linear_forward", ["out", "cache"])
    case(got=f"out = {show(got[0])}")
    equal(got[0], want, "out")


@check("A batch of 5, forward and backward")
def _(s):
    both_ways(s, *data(1, 5, 4, 3))


@check("One input (N = 1)")
def _(s):
    both_ways(s, *data(2, 1, 6, 2), seed=1)


@check("One output feature (M = 1)")
def _(s):
    both_ways(s, *data(3, 7, 3, 1), seed=2)


@check("dW agrees with small steps of W")
def _(s):
    x, W, b = data(4, 4, 3, 2)
    out, cache = call(s, "linear_forward", x, W, b)
    dout = np.random.default_rng(5).normal(size=out.shape)
    dW = s.get("linear_backward")(dout, cache)[1]
    for i, j in [(0, 0), (2, 1)]:
        vals = []
        for h in (1e-6, -1e-6):
            V = W.copy()
            V[i, j] += h
            vals.append((call(s, "linear_forward", x, V, b)[0] * dout).sum())
        equal(dW[i, j], (vals[0] - vals[1]) / 2e-6, f"dW[{i}, {j}]", 1e-5)
