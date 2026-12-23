rules(imports=["numpy"])

NAMES = ["probabilities", "log_probabilities", "per_example_loss", "loss", "gradient"]


@sample("The example")
def _(s):
    same(s, "weighted_softmax_loss", np.array([[0.0, 0.0]]), np.array([0]), np.array([2.0, 1.0]), names=NAMES)


@sample("Two examples with smoothing 0.3")
def _(s):
    same(s, "weighted_softmax_loss", np.array([[1.0, 2.0, 0.0], [0.0, 0.0, 3.0]]), np.array([1, 0]), np.array([1.0, 1.0, 1.0]), smoothing=0.3, names=NAMES)


@check("Logits above 1,000 don't overflow")
def _(s):
    logits = np.array([[2000.0, 1999.0, -3000.0], [-5000.0, -5001.0, -5002.0], [0.0, 1500.0, 0.0]])
    same(s, "weighted_softmax_loss", logits, np.array([1, 0, 2]), np.array([1.0, 2.0, 0.5]), smoothing=0.1, names=NAMES)


@check("A class with weight 0 gives no loss and no gradient")
def _(s):
    rng = np.random.default_rng(1)
    same(s, "weighted_softmax_loss", rng.normal(size=(6, 3)), np.array([0, 1, 2, 1, 0, 1]), np.array([1.0, 0.0, 3.0]), smoothing=0.2, names=NAMES)


@check("The mean is over the examples, not over the class weights")
def _(s):
    rng = np.random.default_rng(2)
    same(s, "weighted_softmax_loss", rng.normal(size=(10, 4)), rng.integers(0, 4, 10), np.array([5.0, 0.1, 2.0, 1.0]), names=NAMES)


@check("The gradient agrees with small steps of the loss")
def _(s):
    rng = np.random.default_rng(3)
    logits, labels, w = rng.normal(size=(4, 3)), np.array([2, 0, 1, 1]), np.array([1.5, 0.5, 2.0])
    grad = same(s, "weighted_softmax_loss", logits, labels, w, smoothing=0.25, names=NAMES)[4]
    for i, j in [(0, 0), (1, 2), (3, 1)]:
        up, down = logits.copy(), logits.copy()
        up[i, j] += 1e-5
        down[i, j] -= 1e-5
        slope = (call(s, "weighted_softmax_loss", up, labels, w, smoothing=0.25)[3] - call(s, "weighted_softmax_loss", down, labels, w, smoothing=0.25)[3]) / 2e-5
        equal(grad[i, j], slope, f"gradient[{i}, {j}]", 1e-6)


@check("loss is a Python float")
def _(s):
    loss = call(s, "weighted_softmax_loss", np.zeros((2, 2)), np.array([0, 1]), np.ones(2))[3]
    if type(loss) is not float:
        raise Fail(f"`loss` should be a Python float: `float(...)`. It is {a_kind(loss)}.")
