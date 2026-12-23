rules(imports=["numpy"], ban=["np.linalg.inv", "np.linalg.pinv", "np.linalg.lstsq"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


@sample("Two Newton steps on four examples")
def _(s):
    X, y = TINY
    both(s, "LogisticRegressionNewton", steps=2, regularization=0.5).fit(X, y).attrs("weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "LogisticRegressionNewton", steps=2, regularization=0.5).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    X, y, Q = data(1)
    m = both(s, "LogisticRegressionNewton", steps=6, regularization=0.1).fit(X, y).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, Q = data(2)
    X2, y2, _ = data(3, n=25)
    both(s, "LogisticRegressionNewton", steps=6, regularization=0.1).fit(X, y).fit(X2, y2).attrs("weights", "bias")


@check("No steps at all: the weights stay zero")
def _(s):
    X, y, Q = data(4)
    m = both(s, "LogisticRegressionNewton", steps=0, regularization=0.1).fit(X, y).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "LogisticRegressionNewton", steps=8, regularization=0.01).fit(X, y)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))


@check("One step only")
def _(s):
    X, y, _ = data(6)
    both(s, "LogisticRegressionNewton", steps=1, regularization=0.3).fit(X, y).attrs("weights", "bias")


@check("The bias is not regularized, in the gradient or in the Hessian")
def _(s):
    X, y, _ = data(7, share=0.85)
    both(s, "LogisticRegressionNewton", steps=3, regularization=2.0).fit(X, y).attrs("bias", "weights")


@check("After enough steps the gradient is zero")
def _(s):
    X, y, _ = data(8)
    m = both(s, "LogisticRegressionNewton", steps=12, regularization=0.05).fit(X, y)
    m.attrs("weights", "bias")
    p = m.mine.predict_proba(X)
    equal(X.T @ (p - y) / len(y) + 0.05 * m.mine.weights, np.zeros(3), "the gradient", 1e-8)
