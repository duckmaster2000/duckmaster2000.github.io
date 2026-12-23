rules(imports=["numpy"])


def data(seed, b, t, d):
    rng = np.random.default_rng(seed)
    return (rng.normal(size=(b, t, d)), *(rng.normal(size=(d, d)) / np.sqrt(d) for _ in range(4)))


@sample("One sequence of 3 tokens, D = 4, 2 heads")
def _(s):
    same(s, "mha_forward", *data(0, 1, 3, 4), 2, names=["out"])


@check("A batch, 4 heads")
def _(s):
    same(s, "mha_forward", *data(1, 2, 5, 8), 4, names=["out"])


@check("One head is plain attention")
def _(s):
    same(s, "mha_forward", *data(2, 2, 4, 6), 1, names=["out"])


@check("Causal: later tokens don't change earlier outputs")
def _(s):
    x, *W = data(3, 1, 6, 8)
    same(s, "mha_forward", x, *W, 2, causal=True, names=["out"])
    a = call(s, "mha_forward", x, *W, 2, causal=True)
    y = x.copy()
    y[0, 4:] += 5.0
    b = call(s, "mha_forward", y, *W, 2, causal=True)
    if not np.allclose(a[0, :4], b[0, :4]):
        raise Fail("With `causal=True`, changing tokens 4 and 5 changed the outputs of tokens 0 to 3.")
