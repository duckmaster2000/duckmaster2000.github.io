rules(imports=["numpy"], ban=["np.convolve", "np.correlate"])


def data(seed, n, c, h, w_, f, kh, kw):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(n, c, h, w_)), rng.normal(size=(f, c, kh, kw)), rng.normal(size=f)


@sample("One 3x3 image, one 2x2 filter")
def _(s):
    x = np.arange(9.0).reshape(1, 1, 3, 3)
    w = np.array([[[[1.0, 0.0], [0.0, -1.0]]]])
    same(s, "conv2d_forward", x, w, np.array([0.5]), names=["out"])


@check("Several channels and filters")
def _(s):
    same(s, "conv2d_forward", *data(1, 2, 3, 5, 6, 4, 3, 3), names=["out"])


@check("Padding 1, stride 1: same size out")
def _(s):
    same(s, "conv2d_forward", *data(2, 2, 2, 6, 6, 3, 3, 3), stride=1, pad=1, names=["out"])


@check("Stride 2 and padding 1")
def _(s):
    same(s, "conv2d_forward", *data(3, 1, 3, 7, 7, 2, 3, 3), stride=2, pad=1, names=["out"])


@check("A filter that isn't square (2x3)")
def _(s):
    same(s, "conv2d_forward", *data(4, 2, 1, 5, 6, 2, 2, 3), names=["out"])


@check("A 1x1 convolution mixes channels only")
def _(s):
    same(s, "conv2d_forward", *data(5, 3, 4, 4, 4, 2, 1, 1), names=["out"])
