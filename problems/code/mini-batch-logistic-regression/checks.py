rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=40, d=3, share=0.5):
    """n examples of d features, whose labels follow a line with some noise."""
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    z = X @ rng.normal(size=d) * 2 + rng.normal(size=n)
    y = (z > np.quantile(z, 1 - share)).astype(int)
    return X, y, rng.normal(size=(15, d))


TINY = np.array([[0.0], [1.0], [2.0], [3.0]]), np.array([0, 0, 1, 1])


@sample("Two epochs on four examples")
def _(s):
    X, y = TINY
    both(s, "MiniBatchLogisticRegression", learning_rate=0.4, epochs=2, batch_size=2, seed=1).fit(X, y).attrs("weights", "bias", "loss_history")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "MiniBatchLogisticRegression", learning_rate=0.4, epochs=2, batch_size=2, seed=1).fit(X, y)
    case("model = " + m._made + "\nmodel.fit(X, y)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Several features and more epochs")
def _(s):
    X, y, Q = data(1)
    m = both(s, "MiniBatchLogisticRegression", learning_rate=0.2, epochs=12, batch_size=8, regularization=0.05, seed=3).fit(X, y).attrs("weights", "bias", "loss_history")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A second fit starts again from zero")
def _(s):
    X, y, Q = data(2)
    X2, y2, _ = data(3, n=25)
    both(s, "MiniBatchLogisticRegression", learning_rate=0.2, epochs=12, batch_size=8, regularization=0.05, seed=3).fit(X, y).fit(X2, y2).attrs("weights", "bias", "loss_history")


@check("No epochs at all: the weights stay zero")
def _(s):
    X, y, Q = data(4)
    m = both(s, "MiniBatchLogisticRegression", learning_rate=0.3, epochs=0, batch_size=4).fit(X, y).attrs("weights", "bias", "loss_history")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("Very large inputs give probabilities of 0 and 1, never nan")
def _(s):
    X, y = TINY
    m = both(s, "MiniBatchLogisticRegression", learning_rate=0.5, epochs=30, batch_size=2).fit(X, y)
    m.call("predict_proba", np.array([[-1e5], [1e5], [1.0]]))


@check("The last batch is smaller, and its mean is over its own examples")
def _(s):
    X, y, Q = data(8, n=23)
    both(s, "MiniBatchLogisticRegression", learning_rate=0.3, epochs=5, batch_size=10, seed=2).fit(X, y).attrs("weights", "bias", "loss_history")


@check("A batch size bigger than the dataset")
def _(s):
    X, y, Q = data(9, n=12)
    both(s, "MiniBatchLogisticRegression", learning_rate=0.3, epochs=4, batch_size=100, regularization=0.2).fit(X, y).attrs("weights", "bias", "loss_history")


@check("Another seed gives other weights, and NumPy's global random numbers are left alone")
def _(s):
    X, y, Q = data(10)
    with global_random_kept():
        a = both(s, "MiniBatchLogisticRegression", learning_rate=0.3, epochs=2, batch_size=7, seed=1).fit(X, y).attrs("weights")
        b = both(s, "MiniBatchLogisticRegression", learning_rate=0.3, epochs=2, batch_size=7, seed=2).fit(X, y).attrs("weights")
