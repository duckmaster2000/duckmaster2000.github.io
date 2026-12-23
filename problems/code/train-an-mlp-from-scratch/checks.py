import time

rules(imports=["numpy"])


def spirals(n_per, seed):
    rng = np.random.default_rng(seed)
    X, y = [], []
    for k in range(3):
        r = np.linspace(0.0, 1, n_per)
        t = np.linspace(k * 4, (k + 1) * 4, n_per) + rng.normal(size=n_per) * 0.2
        X.append(np.c_[r * np.sin(t), r * np.cos(t)])
        y.append(np.full(n_per, k))
    return np.concatenate(X), np.concatenate(y)


given("""The data: three spiral arms of 100 points each, made by

    r = np.linspace(0, 1, 100)
    t = np.linspace(4 * k, 4 * (k + 1), 100) + 0.2 * noise
    points = (r * sin(t), r * cos(t)),  label k = 0, 1, 2""")


def score(s, seed=0):
    X, y = spirals(100, 1)
    Xn, yn = spirals(100, 2)
    began = time.perf_counter()
    params = s.get("train")(X.copy(), y.copy(), seed=seed)
    took = time.perf_counter() - began
    pred = s.get("predict")(params, Xn.copy())
    pred = np.asarray(pred)
    if pred.shape != yn.shape:
        raise Fail(f"`predict` should return one label per point, shape {yn.shape}. It returned {a_kind(pred)}.")
    train_acc = float(np.mean(np.asarray(s.get("predict")(params, X.copy())) == y))
    acc = float(np.mean(pred == yn))
    case("params = train(X, y); predict(params, X_new)", "at least 90% of the new points right",
         f"{acc:.1%} of the new points right ({train_acc:.1%} of the training points), training took {took:.1f} s")
    return acc, train_acc, took


@sample("Training on 300 points and scoring on 300 new ones")
def _(s):
    acc, train_acc, took = score(s)
    if acc < 0.9:
        raise Fail(f"{acc:.1%} of the new points are right; at least 90% are needed." +
                   (" The training points aren't fit well either: train longer or with a larger learning rate." if train_acc < 0.9 else ""))
    if took > 30:
        raise Fail(f"Training took {took:.0f} s; it should take at most about 30 s.")
    return f"{acc:.1%} of the new points right"


@check("Another seed works too")
def _(s):
    acc, _, _ = score(s, seed=5)
    if acc < 0.88:
        raise Fail(f"With seed=5, {acc:.1%} of the new points are right. The result shouldn't depend on luck: try more hidden units or steps.")
