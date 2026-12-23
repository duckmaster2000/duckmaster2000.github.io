rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


ATTRS = "weights", "bias", "threshold"
VALID = np.array([[0.5], [1.0], [1.5], [2.5]]), np.array([0, 1, 1, 1])


def split(seed, share=0.5):
    X, y, Q = data(seed, n=70, share=share)
    return (X[:40], y[:40], X[40:], y[40:]), Q


@sample("Two steps, and the threshold with the best F1")
def _(s):
    both(s, "ThresholdLogisticRegression", learning_rate=0.4, steps=2).fit(*TINY, *VALID).attrs(*ATTRS)


@sample("Its probabilities and labels")
def _(s):
    X = TINY[0]
    m = both(s, "ThresholdLogisticRegression", learning_rate=0.4, steps=2).fit(*TINY, *VALID)
    case("model = " + m._made + "\nmodel.fit(X, y, X_valid, y_valid)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    for seed in (1, 2):
        sets, Q = split(seed, 0.3)
        m = both(s, "ThresholdLogisticRegression", learning_rate=0.3, steps=50, regularization=0.1).fit(*sets).attrs(*ATTRS)
        m.call("predict_proba", Q)
        m.call("predict", Q)


@check("The best F1 at two thresholds: the larger one")
def _(s):
    # with labels 1 0 0 1 from the highest probability down, taking one gives F1 = 2/3, and so does taking all four
    valid = np.array([[4.0], [3.0], [2.0], [1.0]]), np.array([1, 0, 0, 1])
    both(s, "ThresholdLogisticRegression", learning_rate=0.4, steps=5).fit(*TINY, *valid).attrs(*ATTRS)


@check("No positive in the validation set: every F1 is 0, so the threshold is just above the largest probability")
def _(s):
    m = both(s, "ThresholdLogisticRegression", learning_rate=0.4, steps=5).fit(*TINY, VALID[0], np.zeros(4, dtype=int)).attrs(*ATTRS)
    m.call("predict", VALID[0])


@check("Several examples with the same probability")
def _(s):
    valid = np.array([[2.0], [2.0], [1.0], [1.0], [0.0]]), np.array([1, 0, 1, 1, 0])
    both(s, "ThresholdLogisticRegression", learning_rate=0.4, steps=5).fit(*TINY, *valid).attrs(*ATTRS)


@check("predict doesn't depend on the other rows it is given")
def _(s):
    sets, Q = split(3)
    m = both(s, "ThresholdLogisticRegression", learning_rate=0.3, steps=30).fit(*sets)
    for row in Q[:6]:
        m.call("predict", row[None, :])


@check("A second fit starts again")
def _(s):
    both(s, "ThresholdLogisticRegression", learning_rate=0.3, steps=20).fit(*split(4)[0]).fit(*split(5, 0.2)[0]).attrs(*ATTRS)
