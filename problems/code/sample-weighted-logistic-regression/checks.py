rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


W = np.array([1.0, 2.0, 1.0, 4.0])


@sample("Two steps on four examples with different weights")
def _(s):
    X, y = TINY
    both(s, "SampleWeightedLogisticRegression", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y, W).attrs("weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "SampleWeightedLogisticRegression", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y, W)
    case("model = " + m._made + "\nmodel.fit(X, y, sample_weight)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    X, y, Q = data(1)
    w = np.random.default_rng(1).exponential(size=len(y))
    m = both(s, "SampleWeightedLogisticRegression", learning_rate=0.3, steps=60, regularization=0.1).fit(X, y, w).attrs("weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Equal weights give ordinary logistic regression")
def _(s):
    X, y, _ = data(2)
    both(s, "SampleWeightedLogisticRegression", learning_rate=0.3, steps=30).fit(X, y, np.full(len(y), 5.0)).attrs("weights", "bias")


@check("Only the proportions of the weights matter, also next to the regularization")
def _(s):
    X, y, _ = data(3)
    w = np.random.default_rng(3).random(len(y))
    for size in (1.0, 1000.0):
        both(s, "SampleWeightedLogisticRegression", learning_rate=0.3, steps=30, regularization=0.5).fit(X, y, w * size).attrs("weights", "bias")


@check("Examples with weight 0 change nothing")
def _(s):
    X, y, _ = data(4)
    w = np.ones(len(y))
    w[10:] = 0
    X[10:] *= 50
    both(s, "SampleWeightedLogisticRegression", learning_rate=0.3, steps=30).fit(X, y, w).attrs("weights", "bias")


@check("A second fit starts again from zero")
def _(s):
    X, y, _ = data(5)
    X2, y2, _ = data(6, n=20)
    both(s, "SampleWeightedLogisticRegression", learning_rate=0.3, steps=20).fit(X, y, np.ones(40)).fit(X2, y2, np.arange(1.0, 21)).attrs("weights", "bias")


@check("ValueError for negative weights, all zeros, or the wrong number of them")
def _(s):
    X, y = TINY
    for w, why in ((np.array([1.0, -1.0, 1.0, 1.0]), "a negative weight"), (np.zeros(4), "weights that are all 0"), (np.ones(3), "3 weights for 4 examples")):
        case(f"model.fit(X, y, {show(w)})", "raises ValueError")
        try:
            s.get("SampleWeightedLogisticRegression")(0.1, 2).fit(X, y, w)
        except ValueError:
            continue
        raise Fail(f"`fit` should raise ValueError for {why}.")


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "SampleWeightedLogisticRegression", learning_rate=0.5, steps=30).fit(X, y, W)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))
