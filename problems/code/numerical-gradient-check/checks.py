rules(imports=["numpy"])


def grad_of(s, f, x, text, **kw):
    want = ref.numerical_gradient(f, x.copy(), **kw)
    case(text, f"grad = {show(want)}")
    mine = x.copy()
    got = s.get("numerical_gradient")(f, mine, **kw)
    if got is None:
        raise Fail("`numerical_gradient` returned nothing (None). Does it end with `return`?")
    case(got=f"grad = {show(np.asarray(got))}")
    if not np.allclose(mine, x):
        raise Fail("`numerical_gradient` left `x` changed. Put each entry back after measuring.")
    equal(np.asarray(got, dtype=float), want, "grad", 1e-5)


@sample("f(x) = sum of x squared, whose gradient is 2x")
def _(s):
    grad_of(s, lambda v: float((v ** 2).sum()), np.array([1.0, -2.0, 0.5]), "numerical_gradient(lambda v: (v ** 2).sum(), [1, -2, 0.5])")


@check("A matrix, and a function that mixes its entries")
def _(s):
    A = np.random.default_rng(1).normal(size=(3, 4))
    x = np.random.default_rng(2).normal(size=(3, 4))
    grad_of(s, lambda v: float((np.sin(v) * A).sum() + (v[0] @ v[1])), x, "numerical_gradient(f, x), x of shape (3, 4)")


@check("A 3-D array and another step size")
def _(s):
    x = np.random.default_rng(3).normal(size=(2, 2, 3))
    grad_of(s, lambda v: float(np.exp(v).sum()), x, "numerical_gradient(exp-sum, x, h=1e-4)", h=1e-4)


@check("relative_error")
def _(s):
    for a, b in [(np.array([1.0, 2.0]), np.array([1.0, 2.0])), (np.array([1.0, 2.0]), np.array([1.1, 2.0])),
                 (np.zeros(3), np.zeros(3)), (np.array([[1e-3, -2.0]]), np.array([[2e-3, -2.0]]))]:
        want = ref.relative_error(a, b)
        case(shown_call("relative_error", (a, b), {}), show(want))
        got = call(s, "relative_error", a, b)
        case(got=show(got))
        equal(got, want, "relative_error", 1e-9)
