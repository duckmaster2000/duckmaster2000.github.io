rules(imports=["numpy"], ban=["np.linalg"])

NAMES = ["indices", "distances", "mean_k", "radius_counts"]


@sample("The example")
def _(s):
    X = np.array([[0.0, 0.0], [2.0, 0.0]])
    Y = np.array([[1.0, 0.0], [0.0, 2.0], [3.0, 0.0]])
    same(s, "distance_profiles", X, Y, k=2, radius=1.0, block_size=1, names=NAMES)


@sample("One query, all neighbours")
def _(s):
    same(s, "distance_profiles", np.array([[1.0, 1.0]]), np.array([[4.0, 5.0], [1.0, 1.0], [1.0, 2.0]]), k=3, radius=2.0, block_size=4, names=NAMES)


@check("A distance equal to the radius is counted")
def _(s):
    X = np.array([[0.0], [10.0]])
    Y = np.array([[3.0], [-3.0], [4.0], [7.0]])
    same(s, "distance_profiles", X, Y, k=1, radius=3.0, block_size=2, names=NAMES)


@check("Ties go to the smaller reference index")
def _(s):
    X = np.array([[0.0, 0.0], [1.0, 1.0]])
    Y = np.array([[0.0, 2.0], [2.0, 0.0], [-2.0, 0.0], [0.0, 2.0], [0.0, 1.0]])
    same(s, "distance_profiles", X, Y, k=4, radius=2.0, block_size=2, names=NAMES)


@check("Roundoff below zero never becomes nan")
def _(s):
    X = np.random.default_rng(0).normal(size=(30, 25)) * 1e4
    got = call(s, "distance_profiles", X, X.copy(), 1, 1.0, 7)
    returned(got, (0,) * 4, "distance_profiles", NAMES)
    if np.isnan(got[1]).any():
        raise Fail("`distances` has nan: a squared distance can come out slightly below 0. Raise it to 0 before the square root.")
    equal(got[0], np.arange(30)[:, None], "indices")


@check("Every block size gives the same answer, also when the last block is smaller")
def _(s):
    rng = np.random.default_rng(3)
    X, Y = rng.normal(size=(23, 4)), rng.normal(size=(40, 4))
    for b in (1, 5, 23, 100):
        same(s, "distance_profiles", X, Y, k=6, radius=1.8, block_size=b, names=NAMES)


@check("No queries at all (m = 0)")
def _(s):
    same(s, "distance_profiles", np.zeros((0, 3)), np.ones((4, 3)), k=2, radius=1.0, block_size=8, names=NAMES)


@check("Only one block of distances in memory at a time")
def _(s):
    rng = np.random.default_rng(4)
    X, Y = rng.normal(size=(2000, 8)), rng.normal(size=(1500, 8))
    with peak_memory("Keep only the answers of a block, not all its distances.", 12e6):
        call(s, "distance_profiles", X, Y, 3, 1.0, 50)
