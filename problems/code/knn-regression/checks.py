rules(imports=["numpy"])

NAMES = ["predictions", "neighbor_indices", "neighbor_distances", "uncertainty"]


@sample("The example: an exact match, and a query between two rows")
def _(s):
    same(s, "knn_regression", np.array([[0.0], [1.0], [2.0]]), np.array([2.0, 4.0, 8.0]), np.array([[0.0], [1.5]]), k=2, names=NAMES)


@sample("Three neighbours, power 1")
def _(s):
    same(s, "knn_regression", np.array([[0.0, 0.0], [3.0, 4.0], [0.0, 1.0]]), np.array([1.0, 5.0, 3.0]), np.array([[0.0, 2.0]]), k=3, power=1, names=NAMES)


@check("Several exact matches share the weight equally")
def _(s):
    X = np.array([[1.0, 1.0], [0.0, 0.0], [1.0, 1.0], [5.0, 5.0], [1.0, 1.0]])
    same(s, "knn_regression", X, np.array([2.0, 100.0, 6.0, -3.0, 10.0]), np.array([[1.0, 1.0]]), k=4, names=NAMES)


@check("Only the exact matches that are among the k neighbours count")
def _(s):
    X = np.array([[1.0], [1.0], [1.0], [2.0]])
    same(s, "knn_regression", X, np.array([0.0, 6.0, 90.0, 5.0]), np.array([[1.0]]), k=2, names=NAMES)


@check("tol: a distance equal to it is an exact match")
def _(s):
    same(s, "knn_regression", np.array([[0.0], [0.75], [2.0]]), np.array([1.0, 3.0, 9.0]), np.array([[0.25], [1.5]]), k=2, tol=0.25, names=NAMES)


@check("Ties go to the smaller training index")
def _(s):
    X = np.array([[2.0], [0.0], [1.0], [0.0], [2.0]])
    same(s, "knn_regression", X, np.arange(5.0), np.array([[1.0], [-1.0]]), k=3, names=NAMES)


@check("Other powers, more features")
def _(s):
    rng = np.random.default_rng(5)
    for power in (0.5, 1, 3):
        same(s, "knn_regression", rng.normal(size=(60, 4)), rng.normal(size=60), rng.normal(size=(25, 4)), k=7, power=power, names=NAMES)


@check("No queries at all (m = 0)")
def _(s):
    same(s, "knn_regression", np.ones((3, 2)), np.arange(3.0), np.zeros((0, 2)), k=2, names=NAMES)


@check("k = n uses every training row")
def _(s):
    rng = np.random.default_rng(6)
    same(s, "knn_regression", rng.normal(size=(8, 2)), rng.normal(size=8), rng.normal(size=(5, 2)), k=8, names=NAMES)
