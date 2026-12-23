rules(imports=["numpy"], ban=["np.linalg"])


def data(seed, n=45, d=3, c=4):
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, d))
    return X, (X @ rng.normal(size=(d, c)) * 2 + rng.normal(size=(n, c))).argmax(axis=1), rng.normal(size=(12, d))


TINY = np.array([[0.0, 1.0], [1.0, 0.0], [2.0, 2.0]]), np.array([0, 1, 2])


@sample("Two steps on three examples, three classes")
def _(s):
    X, y = TINY
    both(s, "SoftmaxRegressionGD", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y, 3).attrs("W", "b")


@sample("Its probabilities and labels")
def _(s):
    X, y = TINY
    m = both(s, "SoftmaxRegressionGD", learning_rate=0.4, steps=2, regularization=0.5).fit(X, y, 3)
    case("model = " + m._made + "\nmodel.fit(X, y, 3)\nmodel.predict_proba(X), model.predict(X)", "predict_proba(X) = " + show(m.ref.predict_proba(X)) + "\npredict(X) = " + show(m.ref.predict(X)))
    p, labels = m.call("predict_proba", X), m.call("predict", X)
    case(got="predict_proba(X) = " + show(p) + "\npredict(X) = " + show(labels))


@check("Four classes, more steps")
def _(s):
    X, y, Q = data(1)
    m = both(s, "SoftmaxRegressionGD", learning_rate=0.3, steps=60, regularization=0.05).fit(X, y, 4).attrs("W", "b")
    m.call("predict_proba", Q)
    m.call("predict", Q)


@check("A class with no examples still gets a column")
def _(s):
    X, y, Q = data(2, c=3)
    both(s, "SoftmaxRegressionGD", learning_rate=0.3, steps=20).fit(X, y, 5).attrs("W", "b").call("predict_proba", Q)


@check("A second fit starts again from zero, also with another number of classes")
def _(s):
    X, y, _ = data(3)
    X2, y2, Q = data(4, n=20, c=2)
    both(s, "SoftmaxRegressionGD", learning_rate=0.3, steps=15).fit(X, y, 4).fit(X2, y2, 2).attrs("W", "b")


@check("Ties go to the smaller class, and the bias is not regularized")
def _(s):
    X, y, Q = data(5)
    both(s, "SoftmaxRegressionGD", learning_rate=0.3, steps=0).fit(X, y, 4).call("predict", Q)
    both(s, "SoftmaxRegressionGD", learning_rate=0.5, steps=40, regularization=1.5).fit(X, y, 4).attrs("b")


@check("Very large inputs don't overflow")
def _(s):
    X, y = TINY
    m = both(s, "SoftmaxRegressionGD", learning_rate=0.5, steps=20).fit(X, y, 3)
    m.call("predict_proba", np.array([[1e5, -1e5], [-3e5, 2e5]]))


@check("ValueError for a label outside 0 .. num_classes - 1")
def _(s):
    X, y = TINY
    for labels in (np.array([0, 1, 3]), np.array([-1, 0, 2])):
        case(f"model.fit(X, {show(labels)}, 3)", "raises ValueError")
        try:
            s.get("SoftmaxRegressionGD")(0.1, 2).fit(X, labels, 3)
        except ValueError:
            continue
        raise Fail(f"`fit` should raise ValueError for the labels {show(labels)} with num_classes=3.")
