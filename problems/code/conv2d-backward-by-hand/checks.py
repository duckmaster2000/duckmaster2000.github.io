rules(imports=["numpy"], ban=["np.convolve", "np.correlate"])

NAMES = ["dx", "dw", "db"]


def out_shape(x, w, stride, pad):
    return (x.shape[0], w.shape[0], (x.shape[2] + 2 * pad - w.shape[2]) // stride + 1, (x.shape[3] + 2 * pad - w.shape[3]) // stride + 1)


def data(seed, n, c, h, w_, f, kh, kw, stride=1, pad=0):
    rng = np.random.default_rng(seed)
    x, w, b = rng.normal(size=(n, c, h, w_)), rng.normal(size=(f, c, kh, kw)), rng.normal(size=f)
    return rng.normal(size=out_shape(x, w, stride, pad)), x, w, b


@sample("One 3x3 image, one 2x2 filter, dout all ones")
def _(s):
    x = np.arange(9.0).reshape(1, 1, 3, 3)
    w = np.array([[[[1.0, 0.0], [0.0, -1.0]]]])
    same(s, "conv2d_backward", np.ones((1, 1, 2, 2)), x, w, np.array([0.5]), names=NAMES)


@check("Several channels and filters")
def _(s):
    same(s, "conv2d_backward", *data(1, 2, 3, 5, 5, 4, 3, 3), names=NAMES)


@check("Padding 1")
def _(s):
    same(s, "conv2d_backward", *data(2, 2, 2, 4, 5, 3, 3, 3, pad=1), pad=1, names=NAMES)


@check("Stride 2, where windows overlap less")
def _(s):
    same(s, "conv2d_backward", *data(3, 1, 2, 7, 7, 2, 3, 3, stride=2, pad=1), stride=2, pad=1, names=NAMES)


@check("dx agrees with small steps of x")
def _(s):
    dout, x, w, b = data(4, 1, 2, 5, 5, 2, 3, 3, pad=1)

    def forward(v):
        vp = np.pad(v, ((0, 0), (0, 0), (1, 1), (1, 1)))
        out = np.zeros(dout.shape)
        for i in range(out.shape[2]):
            for j in range(out.shape[3]):
                out[:, :, i, j] = np.tensordot(vp[:, :, i:i + 3, j:j + 3], w, axes=([1, 2, 3], [1, 2, 3]))
        return (out * dout).sum()
    dx = call(s, "conv2d_backward", dout, x, w, b, pad=1)[0]
    for at in [(0, 0, 0, 0), (0, 1, 2, 3), (0, 0, 4, 4)]:
        vals = []
        for h in (1e-6, -1e-6):
            v = x.copy()
            v[at] += h
            vals.append(forward(v))
        equal(dx[at], (vals[0] - vals[1]) / 2e-6, f"dx[{', '.join(map(str, at))}]", 1e-5)
