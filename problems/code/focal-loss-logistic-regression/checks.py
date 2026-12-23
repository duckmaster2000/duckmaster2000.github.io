rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


@sample("Two steps on four examples")
def _(s):
    X, y = TINY
    both(s, "FocalLogisticRegression", learning_rate=2.0, steps=2).fit(X, y).attrs("weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "FocalLogisticRegression", learning_rate=2.0, steps=2).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    X, y, Q = data(1)
    m = both(s, "FocalLogisticRegression", learning_rate=1.0, steps=60, gamma=1.5, alpha=0.4, regularization=0.02).fit(X, y).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, Q = data(2)
    X2, y2, _ = data(3, n=25)
    both(s, "FocalLogisticRegression", learning_rate=1.0, steps=60, gamma=1.5, alpha=0.4, regularization=0.02).fit(X, y).fit(X2, y2).attrs("weights", "bias")


@check("No steps at all: the weights stay zero")
def _(s):
    X, y, Q = data(4)
    m = both(s, "FocalLogisticRegression", learning_rate=0.3, steps=0).fit(X, y).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "FocalLogisticRegression", learning_rate=2.0, steps=30).fit(X, y)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))


@check("gamma = 0 is cross-entropy weighted by alpha")
def _(s):
    X, y, _ = data(6)
    both(s, "FocalLogisticRegression", learning_rate=0.5, steps=40, gamma=0.0, alpha=0.3).fit(X, y).attrs("weights", "bias")


@check("Few positives")
def _(s):
    X, y, Q = data(7, n=90, share=0.08)
    both(s, "FocalLogisticRegression", learning_rate=1.0, steps=50, gamma=3.0, alpha=0.8).fit(X, y).attrs("weights", "bias").call("predict_proba", Q)


@check("Training on very large inputs gives finite weights")
def _(s):
    X = np.array([[-900.0], [-800.0], [850.0], [990.0], [700.0]])
    both(s, "FocalLogisticRegression", learning_rate=1.0, steps=10).fit(X, np.array([0, 0, 1, 1, 0])).attrs("weights", "bias")
