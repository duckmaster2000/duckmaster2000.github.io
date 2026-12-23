rules(imports=["numpy"])


def data(seed, lead, tq, tk, d, dv):
    rng = np.random.default_rng(seed)
    return rng.normal(size=(*lead, tq, d)), rng.normal(size=(*lead, tk, d)), rng.normal(size=(*lead, tk, dv))


@sample("Two queries, three keys")
def _(s):
    Q = np.array([[1.0, 0.0], [0.0, 1.0]])
    K = np.array([[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]])
    V = np.array([[1.0], [2.0], [3.0]])
    same(s, "attention", Q, K, V, names=["out", "A"])


@check("A batch of 2 with 3 heads")
def _(s):
    same(s, "attention", *data(1, (2, 3), 4, 5, 8, 6), names=["out", "A"])


@check("causal_mask(4)")
def _(s):
    want = ref.causal_mask(4)
    case("causal_mask(4)", show(want))
    got = np.asarray(call(s, "causal_mask", 4))
    case(got=show(got))
    equal(got.astype(bool), want, "mask")


@check("A causal mask: no weight on the future")
def _(s):
    Q, K, V = data(2, (2,), 5, 5, 4, 3)
    same(s, "attention", Q, K, V, ref.causal_mask(5), names=["out", "A"])


@check("Large scores stay finite")
def _(s):
    Q, K, V = data(3, (), 3, 4, 2, 2)
    got = call(s, "attention", Q * 300, K * 300, V)
    returned(got, (0, 0), "attention", ["out", "A"])
    if not np.all(np.isfinite(got[0])):
        raise Fail("`out` has `inf` or `nan` when the scores are large. Subtract each row's maximum before `exp`.")
    same(s, "attention", Q * 300, K * 300, V, names=["out", "A"])
