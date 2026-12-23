rules(imports=["numpy"])


def data(seed, n=6, d=4):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(n, d)) * 2 + 1, rng.normal(size=d), rng.normal(size=d), rng.normal(size=d) * 0.1, rng.random(d) + 0.5


def forward(s, x, g, b, rm, rv, train, **kw):
    want = ref.batchnorm_forward(x, g, b, rm, rv, train, **kw)
    case(shown_call("batchnorm_forward", (x, g, b, rm, rv, train), kw),
         f"out = {show(want[0])}\nnew_running_mean = {show(want[2])}\nnew_running_var = {show(want[3])}")
    got = call(s, "batchnorm_forward", x, g, b, rm, rv, train, **kw)
    returned(got, (0, 0, 0, 0), "batchnorm_forward", ["out", "cache", "new_running_mean", "new_running_var"])
    case(got=f"out = {show(got[0])}\nnew_running_mean = {show(got[2])}\nnew_running_var = {show(got[3])}")
    equal(got[0], want[0], "out")
    equal(got[2], want[2], "new_running_mean")
    equal(got[3], want[3], "new_running_var")
    return got


@sample("Training on a batch of 3 with 2 features")
def _(s):
    x = np.array([[1.0, 2.0], [3.0, 6.0], [5.0, 4.0]])
    forward(s, x, np.ones(2), np.zeros(2), np.zeros(2), np.ones(2), True)


@check("Training: output and running statistics")
def _(s):
    forward(s, *data(1), True, momentum=0.2)


@check("Evaluation uses the running statistics")
def _(s):
    forward(s, *data(2), False)


@check("The backward pass")
def _(s):
    x, g, b, rm, rv = data(3, 8, 5)
    got = forward(s, x, g, b, rm, rv, True)
    _, cache, _, _ = ref.batchnorm_forward(x, g, b, rm, rv, True)
    dout = np.random.default_rng(9).normal(size=x.shape)
    grads = s.get("batchnorm_backward")(dout.copy(), got[1])
    returned(grads, (0, 0, 0), "batchnorm_backward", ["dx", "dgamma", "dbeta"])
    for n, mine, want in zip(["dx", "dgamma", "dbeta"], grads, ref.batchnorm_backward(dout, cache)):
        equal(mine, want, n)


@check("dx agrees with small steps of x")
def _(s):
    x, g, b, rm, rv = data(4, 5, 3)
    dout = np.random.default_rng(5).normal(size=x.shape)
    cache = call(s, "batchnorm_forward", x, g, b, rm, rv, True)[1]
    dx = s.get("batchnorm_backward")(dout.copy(), cache)[0]
    for at in [(0, 0), (4, 2), (2, 1)]:
        vals = []
        for h in (1e-6, -1e-6):
            v = x.copy()
            v[at] += h
            vals.append((ref.batchnorm_forward(v, g, b, rm, rv, True)[0] * dout).sum())
        equal(dx[at], (vals[0] - vals[1]) / 2e-6, f"dx[{at[0]}, {at[1]}]", 1e-5)
