rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=50):
    """Points inside a circle are 1, the ones around it 0: no straight line separates them."""
    rng = np.random.default_rng(seed)
    X = rng.uniform(-1.5, 1.5, size=(n, 2))
    return X, ((X ** 2).sum(axis=1) < 1.2).astype(int), rng.uniform(-1.5, 1.5, size=(15, 2))


TINY = np.array([[1.0, 2.0], [0.0, 1.0], [-1.0, 0.5]]), np.array([1, 0, 1])


@sample("Degree 2, one step: one weight for each of x2, x1, x2², x1·x2, x1²")
def _(s):
    X, y = TINY
    both(s, "PolynomialLogisticRegression", degree=2, learning_rate=0.5, steps=1).fit(X, y).attrs("weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "PolynomialLogisticRegression", degree=2, learning_rate=0.5, steps=1).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Degree 1 is ordinary logistic regression, with x2 first")
def _(s):
    X, y, Q = data(1)
    both(s, "PolynomialLogisticRegression", degree=1, learning_rate=0.3, steps=30, regularization=0.1).fit(X, y).attrs("weights", "bias").call("predict", Q)


@check("Degree 2 finds the circle")
def _(s):
    X, y, Q = data(2)
    m = both(s, "PolynomialLogisticRegression", degree=2, learning_rate=0.8, steps=300).fit(X, y).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Degree 4: fourteen terms in the right order")
def _(s):
    X, y, Q = data(3)
    both(s, "PolynomialLogisticRegression", degree=4, learning_rate=0.1, steps=25, regularization=0.05).fit(X, y).attrs("weights", "bias").call("predict_proba", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, _ = data(4)
    X2, y2, _ = data(5, n=20)
    both(s, "PolynomialLogisticRegression", degree=3, learning_rate=0.2, steps=20).fit(X, y).fit(X2, y2).attrs("weights", "bias")


@check("The bias is not regularized")
def _(s):
    X, y, _ = data(6)
    both(s, "PolynomialLogisticRegression", degree=2, learning_rate=0.3, steps=40, regularization=1.5).fit(X, y).attrs("bias", "weights")


@check("ValueError for a degree below 1")
def _(s):
    raises(s, "PolynomialLogisticRegression", 0, 0.1, 5, why=" for degree=0")
