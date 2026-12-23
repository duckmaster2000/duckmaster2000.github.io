rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


@sample("Three steps on four examples")
def _(s):
    X, y = TINY
    both(s, "CosineScheduleLogisticRegression", peak_lr=0.5, min_lr=0.1, steps=3).fit(X, y).attrs("learning_rates", "weights", "bias")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "CosineScheduleLogisticRegression", peak_lr=0.5, min_lr=0.1, steps=3).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more steps")
def _(s):
    X, y, Q = data(1)
    m = both(s, "CosineScheduleLogisticRegression", peak_lr=0.6, min_lr=0.05, steps=60, regularization=0.1).fit(X, y).attrs("learning_rates", "weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, Q = data(2)
    X2, y2, _ = data(3, n=25)
    both(s, "CosineScheduleLogisticRegression", peak_lr=0.6, min_lr=0.05, steps=60, regularization=0.1).fit(X, y).fit(X2, y2).attrs("learning_rates", "weights", "bias")


@check("No steps at all: the weights stay zero")
def _(s):
    X, y, Q = data(4)
    m = both(s, "CosineScheduleLogisticRegression", peak_lr=0.3, min_lr=0.1, steps=0).fit(X, y).attrs("learning_rates", "weights", "bias")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "CosineScheduleLogisticRegression", peak_lr=0.5, min_lr=0.1, steps=30).fit(X, y)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))


@check("One step uses the peak learning rate")
def _(s):
    X, y, _ = data(6)
    both(s, "CosineScheduleLogisticRegression", peak_lr=0.7, min_lr=0.1, steps=1).fit(X, y).attrs("learning_rates", "weights", "bias")


@check("Two steps: the peak, then the minimum")
def _(s):
    X, y, _ = data(7)
    both(s, "CosineScheduleLogisticRegression", peak_lr=0.7, min_lr=0.0, steps=2).fit(X, y).attrs("learning_rates", "weights", "bias")


@check("The bias is not regularized")
def _(s):
    X, y, _ = data(8, share=0.9)
    both(s, "CosineScheduleLogisticRegression", peak_lr=0.5, min_lr=0.1, steps=40, regularization=1.5).fit(X, y).attrs("bias", "weights")
