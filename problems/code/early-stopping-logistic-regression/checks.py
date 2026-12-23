rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


ATTRS = "weights", "bias", "best_step", "best_validation_loss"
VALID = np.array([[0.5], [1.5], [2.5]]), np.array([0, 1, 0])


def split(seed, n=30, noise=False):
    X, y, _ = data(seed, n=2 * n, d=4)
    if noise:
        y = np.random.default_rng(seed).permutation(y)         # nothing to learn: the validation loss soon goes up
    return X[:n], y[:n], X[n:], y[n:]


@sample("Up to 5 steps, patience 2")
def _(s):
    both(s, "EarlyStoppingLogisticRegression", learning_rate=0.4, max_steps=5, patience=2).fit(*TINY, *VALID).attrs(*ATTRS)


@sample("Its probabilities and labels")
def _(s):
    X = TINY[0]
    m = both(s, "EarlyStoppingLogisticRegression", learning_rate=0.4, max_steps=5, patience=2).fit(*TINY, *VALID)
    case("model = " + m._made + "\nmodel.fit(X, y, X_valid, y_valid)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("The loss keeps getting better: all the steps are used")
def _(s):
    both(s, "EarlyStoppingLogisticRegression", learning_rate=0.1, max_steps=25, patience=3).fit(*split(1)).attrs(*ATTRS)


@check("It stops after `patience` steps without an improvement, and goes back to the best weights")
def _(s):
    for patience in (1, 4):
        both(s, "EarlyStoppingLogisticRegression", learning_rate=0.8, max_steps=200, patience=patience).fit(*split(2, noise=True)).attrs(*ATTRS)


@check("min_delta: a smaller improvement doesn't count")
def _(s):
    both(s, "EarlyStoppingLogisticRegression", learning_rate=0.1, max_steps=300, patience=5, min_delta=0.002).fit(*split(3)).attrs(*ATTRS)


@check("An improvement starts the waiting again")
def _(s):
    # a large step size makes the loss jump up and down
    both(s, "EarlyStoppingLogisticRegression", learning_rate=9.0, max_steps=60, patience=3).fit(*split(6)).attrs(*ATTRS)


@check("With regularization, the validation loss is still without the penalty")
def _(s):
    both(s, "EarlyStoppingLogisticRegression", learning_rate=0.3, max_steps=40, patience=3, regularization=0.5).fit(*split(5)).attrs(*ATTRS)


@check("A second fit starts again")
def _(s):
    both(s, "EarlyStoppingLogisticRegression", learning_rate=0.3, max_steps=20, patience=3).fit(*split(6)).fit(*split(7, noise=True)).attrs(*ATTRS)


@check("ValueError for patience below 1")
def _(s):
    raises(s, "EarlyStoppingLogisticRegression", 0.1, 10, 0, why=" for patience=0")
