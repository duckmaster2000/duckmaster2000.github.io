rules(imports=["numpy"])

NAMES = ["filtered_logits", "keep_mask", "probabilities"]


def go(s, logits, k, p):
    same(s, "top_k_top_p_filter", np.array(logits, dtype=float), k, p, names=NAMES)


@sample("Four tokens: top 3, then 80% of the probability")
def _(s):
    go(s, [[np.log([4.0, 1.0, 3.0, 2.0])]], 3, 0.7)


@sample("p = 1 keeps all k tokens")
def _(s):
    go(s, [[[0.0, 2.0, 1.0, -1.0]]], 2, 1.0)


@check("Equal logits: the smaller token index first, also at the edge of the top k")
def _(s):
    go(s, [[[1.0, 3.0, 1.0, 1.0, 1.0]]], 3, 1.0)
    go(s, [[[2.0, 2.0, 2.0, 2.0]]], 3, 0.5)


@check("The token that reaches p is kept")
def _(s):
    go(s, [[[0.0, 0.0, 0.0, 0.0]]], 4, 0.5)
    go(s, [[[0.0, 0.0, 0.0, 0.0]]], 4, 0.51)


@check("At least one token stays, however small p is")
def _(s):
    go(s, [[[0.1, 0.2, 0.3]]], 3, 1e-9)


@check("k = 1 and k = the whole vocabulary")
def _(s):
    x = np.random.default_rng(1).normal(size=(2, 3, 6))
    go(s, x, 1, 0.9)
    go(s, x, 6, 0.9)


@check("Logits above 1,000 don't overflow")
def _(s):
    go(s, [[[5000.0, 4999.0, 4990.0, -5000.0], [-4000.0, -4001.0, -4000.5, -9000.0]]], 3, 0.95)


@check("p applies to the probabilities of the top k only")
def _(s):
    go(s, [[[1.0, 0.9, 0.8] + [0.7] * 40]], 3, 0.6)


@check("Batches of sequences")
def _(s):
    rng = np.random.default_rng(2)
    for k, p in ((5, 0.8), (20, 0.95), (3, 0.3)):
        go(s, rng.normal(size=(3, 4, 50)) * 2, k, p)


@check("The whole vocabulary is never sorted")
def _(s):
    longest = [0]
    real = np.sort, np.argsort, np.lexsort

    def watch(f):
        def g(a, *args, **kw):
            longest[0] = max(longest[0], np.asarray(a).shape[-1] if np.ndim(a) else 0)
            return f(a, *args, **kw)
        return g
    x = np.random.default_rng(3).normal(size=(1, 2, 5000))
    np.sort, np.argsort, np.lexsort = map(watch, real)
    try:
        call(s, "top_k_top_p_filter", x, 10, 0.9)
    finally:
        np.sort, np.argsort, np.lexsort = real
    if longest[0] >= 5000:
        raise Fail("This sorts all 5000 tokens to find 10. Find the top k with `np.partition` or `np.argpartition`, then sort only those.")
