import time

rules(imports=["numpy"], ban=["np.convolve", "np.correlate"])


def slow(x, w, b, stride=1, pad=0):
    xp = np.pad(x, ((0, 0), (0, 0), (pad, pad), (pad, pad)))
    F, _, KH, KW = w.shape
    Ho, Wo = (xp.shape[2] - KH) // stride + 1, (xp.shape[3] - KW) // stride + 1
    out = np.zeros((x.shape[0], F, Ho, Wo))
    for i in range(Ho):
        for j in range(Wo):
            out[:, :, i, j] = np.tensordot(xp[:, :, i * stride:i * stride + KH, j * stride:j * stride + KW], w, axes=([1, 2, 3], [1, 2, 3]))
    return out + b[None, :, None, None]


def data(seed, n, c, h, w_, f, kh, kw):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(n, c, h, w_)), rng.normal(size=(f, c, kh, kw)), rng.normal(size=f)


@sample("One 3x3 image, one 2x2 filter")
def _(s):
    x = np.arange(9.0).reshape(1, 1, 3, 3)
    w = np.array([[[[1.0, 0.0], [0.0, -1.0]]]])
    same(s, "conv2d_fast", x, w, np.array([0.5]), names=["out"])


@check("Several channels and filters, padding 1")
def _(s):
    x, w, b = data(1, 2, 3, 6, 5, 4, 3, 3)
    same(s, "conv2d_fast", x, w, b, pad=1, names=["out"], want=slow(x, w, b, pad=1))


@check("Stride 2, a 2x3 filter")
def _(s):
    x, w, b = data(2, 3, 2, 7, 8, 3, 2, 3)
    same(s, "conv2d_fast", x, w, b, stride=2, names=["out"], want=slow(x, w, b, stride=2))


@check("16 images of 3x32x32 and 16 filters, in under a second")
def _(s):
    x, w, b = data(3, 16, 3, 32, 32, 16, 3, 3)
    f = s.get("conv2d_fast")
    began = time.perf_counter()
    got = f(x, w, b, 1, 1)
    took = time.perf_counter() - began
    equal(got, ref.conv2d_fast(x, w, b, 1, 1), "out")
    if took > 1.0:
        raise Fail(f"That took {took:.1f} s. Gather the windows into one matrix and use a single matrix product.")
    return f"{took * 1000:.0f} ms"
