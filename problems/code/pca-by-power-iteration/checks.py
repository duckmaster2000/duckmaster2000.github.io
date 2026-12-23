rules(imports=["numpy"], ban=["np.linalg.eig", "np.linalg.eigh", "np.linalg.svd", "np.linalg.eigvals", "np.linalg.eigvalsh", "np.linalg.svdvals", "np.cov"])

NAMES = ["mean", "components", "eigenvalues", "scores", "reconstruction", "ratios"]


def data(seed, n=60, d=5, sizes=(5, 3, 1.5, 0.7, 0.2)):
    rng = np.random.default_rng(seed)
    turn = np.linalg.qr(rng.normal(size=(d, d)))[0]
    return rng.normal(size=(n, d)) * np.resize(np.array(sizes), d) @ turn + rng.normal(size=d) * 3


def look(s, X, k, tol=1e-5, zeros=0, **kw):
    """Compares with an exact eigendecomposition. zeros: the last components are free (nothing is left to explain)."""
    n, d = X.shape
    got = call(s, "pca_decompose", X, k, **kw)
    returned(got, (0,) * 6, "pca_decompose", NAMES)
    mean, comp, val, scores, rec, ratios = got
    shapes = [(d,), (d, k), (k,), (n, k), (n, d), (k,)]
    for name, v, shape in zip(NAMES, got, shapes):
        if not isinstance(v, np.ndarray) or v.shape != shape:
            raise Fail(f"`{name}` should be an array of shape {shape}. It is {a_kind(v)}.")
        if not np.isfinite(v).all():
            raise Fail(f"`{name}` has nan or inf in it.")
    Xc = X - X.mean(axis=0)
    w, V = np.linalg.eigh(Xc.T @ Xc / (n - 1))
    w, V = np.maximum(w[::-1][:k], 0), V[:, ::-1][:, :k]
    V = V * np.where(V[np.argmax(np.abs(V), axis=0), np.arange(k)] < 0, -1, 1)
    known = k - zeros
    case(shown_call("pca_decompose", (X, k), kw), f"eigenvalues = {show(w)}\ncomponents =\n{show(V[:, :known])}", f"eigenvalues = {show(val)}\ncomponents =\n{show(comp)}")
    equal(mean, X.mean(axis=0), "mean")
    equal(comp.T @ comp, np.eye(k), "components.T @ components", 1e-7)
    if (np.diff(val) > 1e-9).any():
        raise Fail("`eigenvalues` should go from the largest to the smallest.")
    big = comp[np.argmax(np.abs(comp), axis=0), np.arange(k)]
    if (big < 0).any():
        raise Fail("The largest coordinate of each component (by size) should not be negative: flip the sign of that column.")
    equal(val, w, "eigenvalues", tol)
    equal(comp[:, :known], V[:, :known], "components", tol)
    equal(scores, Xc @ comp, "scores", 1e-7)
    equal(rec, mean + scores @ comp.T, "reconstruction", 1e-7)
    total = (Xc ** 2).sum() / (n - 1)
    equal(ratios, w / total if total > 0 else np.zeros(k), "ratios", tol)
    return got


@sample("Points along a line: one component explains everything")
def _(s):
    look(s, np.array([[1.0, 2.0], [2.0, 4.0], [3.0, 6.0], [6.0, 12.0]]), 1)


@sample("Six points, two components")
def _(s):
    look(s, np.array([[2.0, 0.0], [-2.0, 0.0], [0.0, 1.0], [0.0, -1.0], [3.0, 0.0], [-3.0, 0.0]]), 2)


@check("Five correlated features, the top 3")
def _(s):
    look(s, data(1), 3)


@check("All five components rebuild the data")
def _(s):
    X = data(2)
    got = look(s, X, 5)
    equal(got[4], X, "reconstruction", 1e-6)


@check("The components come out in order")
def _(s):
    for seed in range(3, 7):
        look(s, data(seed, sizes=(4, 3.2, 2, 1, 0.3)), 4, seed=seed)


@check("Fewer directions than components: the rest have eigenvalue 0")
def _(s):
    rng = np.random.default_rng(8)
    X = rng.normal(size=(20, 2)) * [4, 2] @ np.linalg.qr(rng.normal(size=(4, 4)))[0][:2]
    look(s, X, 4, zeros=2)


@check("A constant dataset gives finite values")
def _(s):
    look(s, np.full((5, 3), 2.5), 2, zeros=2)


@check("The same seed gives the same answer, and NumPy's global random numbers are left alone")
def _(s):
    X = data(9)
    with global_random_kept():
        a = call(s, "pca_decompose", X, 2, seed=4)
        b = call(s, "pca_decompose", X, 2, seed=4)
    equal(a[1], b[1], "components of the second call", 0)


@check("The covariance matrix is never made (1200 features)")
def _(s):
    X = np.random.default_rng(10).normal(size=(30, 1200))
    X[:, 0] *= 60
    with peak_memory("The covariance of 1200 features is a 1200 by 1200 matrix. Multiply by Xc, then by its transpose, instead.", 8e6):
        call(s, "pca_decompose", X, 1, steps=50)
