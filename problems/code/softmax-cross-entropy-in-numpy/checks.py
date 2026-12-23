rules(imports=["numpy"])


def both(s, logits, y):
    same(s, "softmax_cross_entropy", logits, y, names=["loss", "dlogits"])


@sample("Two examples, three classes")
def _(s):
    both(s, np.array([[2.0, 1.0, 0.1], [0.5, 2.5, 0.0]]), np.array([0, 2]))


@check("A batch of 6, 5 classes")
def _(s):
    rng = np.random.default_rng(1)
    both(s, rng.normal(size=(6, 5)) * 3, rng.integers(0, 5, 6))


@check("Huge and very negative logits stay finite")
def _(s):
    logits = np.array([[1000.0, 0.0, -1000.0], [-1000.0, -1000.0, -999.0], [500.0, 500.0, 500.0]])
    y = np.array([2, 0, 1])
    got = call(s, "softmax_cross_entropy", logits, y)
    returned(got, (0, 0), "softmax_cross_entropy", ["loss", "dlogits"])
    if not np.isfinite(got[0]) or not np.all(np.isfinite(got[1])):
        raise Fail("The loss or the gradient has `inf` or `nan` for logits like ±1000. Subtract each row's maximum first.")
    both(s, logits, y)


@check("The gradient agrees with small steps of the logits")
def _(s):
    rng = np.random.default_rng(2)
    logits, y = rng.normal(size=(4, 3)), rng.integers(0, 3, 4)
    d = call(s, "softmax_cross_entropy", logits, y)[1]
    for i, j in [(0, 0), (3, 2), (1, 1)]:
        vals = []
        for h in (1e-6, -1e-6):
            L = logits.copy()
            L[i, j] += h
            vals.append(call(s, "softmax_cross_entropy", L, y)[0])
        equal(d[i, j], (vals[0] - vals[1]) / 2e-6, f"dlogits[{i}, {j}]", 1e-5)
