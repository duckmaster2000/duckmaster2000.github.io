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
    both(s, "StandardizedLogisticRegression", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y).attrs("mean", "scale", "weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "StandardizedLogisticRegression", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    X, y, Q = data(1)
    m = both(s, "StandardizedLogisticRegression", learning_rate=0.3, steps=50, regularization=0.1).fit(X, y).attrs("mean", "scale", "weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, Q = data(2)
    X2, y2, _ = data(3, n=25)
    both(s, "StandardizedLogisticRegression", learning_rate=0.3, steps=50, regularization=0.1).fit(X, y).fit(X2, y2).attrs("mean", "scale", "weights", "bias")


@check("No steps at all: the weights stay zero")
def _(s):
    X, y, Q = data(4)
    m = both(s, "StandardizedLogisticRegression", learning_rate=0.3, steps=0, regularization=0.1).fit(X, y).attrs("mean", "scale", "weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "StandardizedLogisticRegression", learning_rate=0.5, steps=30, regularization=0.01).fit(X, y)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))


@check("Features on very different scales")
def _(s):
    X, y, Q = data(6)
    size = np.array([1000.0, 0.001, 5.0])
    both(s, "StandardizedLogisticRegression", learning_rate=0.5, steps=40).fit(X * size + 7, y).attrs("mean", "scale", "weights", "bias").call("predict_proba", Q * size + 7)


@check("A constant column has a scale of 1")
def _(s):
    X, y, Q = data(7)
    X[:, 1] = 4.0
    both(s, "StandardizedLogisticRegression", learning_rate=0.5, steps=20).fit(X, y).attrs("scale", "weights").call("predict_proba", Q)


@check("Prediction uses the training mean and scale, also for one row or shifted data")
def _(s):
    X, y, Q = data(8)
    m = both(s, "StandardizedLogisticRegression", learning_rate=0.5, steps=20).fit(X, y)
    m.call("predict_proba", Q[:1])
    m.call("predict_proba", Q * 3 + 10)
    m.attrs("mean", "scale")
