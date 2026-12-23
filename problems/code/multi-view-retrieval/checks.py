rules(imports=["numpy"])

NAMES = ["scores", "top_indices", "top_scores", "best", "margin"]


def data(seed, m=6, n=9, h=3, d=5):
    rng = np.random.default_rng(seed)
    Q, D = rng.normal(size=(m, h, d)), rng.normal(size=(n, h, d))
    return rng, Q, D


@sample("The example: only the shared view counts")
def _(s):
    Q = np.array([[[1.0, 0.0], [0.0, 0.0]]])
    D = np.array([[[0.0, 1.0], [1.0, 0.0]], [[1.0, 0.0], [0.0, 1.0]]])
    same(s, "multi_view_retrieval", Q, D, np.array([1.0, 1.0]), 2, names=NAMES)


@sample("Two shared views with different weights")
def _(s):
    Q = np.array([[[1.0, 0.0], [0.0, 2.0]]])
    D = np.array([[[2.0, 0.0], [1.0, 0.0]], [[0.0, 1.0], [0.0, 1.0]], [[1.0, 1.0], [0.0, 3.0]]])
    same(s, "multi_view_retrieval", Q, D, np.array([3.0, 1.0]), 2, names=NAMES)


@check("All views there")
def _(s):
    rng, Q, D = data(1)
    same(s, "multi_view_retrieval", Q, D, np.array([0.5, 2.0, 1.0]), 3, names=NAMES)


@check("Missing views: the weights are shared out over the views both have")
def _(s):
    rng, Q, D = data(2)
    Q[0, 1] = 0
    Q[3, 0] = 1e-10
    D[2, 1] = D[2, 2] = 0
    D[5, 0] = 0
    same(s, "multi_view_retrieval", Q, D, np.array([0.5, 2.0, 1.0]), 4, names=NAMES)


@check("A pair with no shared view gets -inf")
def _(s):
    Q = np.array([[[1.0, 0.0], [0.0, 0.0]]])
    D = np.array([[[0.0, 0.0], [1.0, 0.0]], [[-1.0, 0.0], [0.0, 1.0]], [[0.0, 5.0], [0.0, 0.0]]])
    same(s, "multi_view_retrieval", Q, D, np.array([1.0, 1.0]), 2, names=NAMES)


@check("Views with weight 0 can't be the only shared ones")
def _(s):
    Q = np.array([[[1.0, 0.0], [1.0, 0.0]]])
    D = np.array([[[1.0, 0.0], [0.0, 0.0]], [[1.0, 0.0], [0.0, 1.0]], [[1.0, 0.0], [1.0, 1.0]]])
    same(s, "multi_view_retrieval", Q, D, np.array([0.0, 2.0]), 2, names=NAMES)


@check("allowed: a document that may not be retrieved gets -inf")
def _(s):
    rng, Q, D = data(3)
    allowed = rng.random((6, 9)) < 0.6
    allowed[:, :3] = True
    same(s, "multi_view_retrieval", Q, D, np.array([1.0, 1.0, 1.0]), 3, allowed=allowed, names=NAMES)


@check("Ties go to the smaller document index")
def _(s):
    Q = np.array([[[1.0, 0.0]], [[0.0, 1.0]]])
    D = np.array([[[0.0, 1.0]], [[1.0, 0.0]], [[1.0, 0.0]], [[0.0, 1.0]]])
    same(s, "multi_view_retrieval", Q, D, np.array([2.0]), 4, names=NAMES)


@check("ValueError when a query has fewer than k documents")
def _(s):
    Q = np.array([[[1.0, 0.0]], [[0.0, 1.0]]])
    D = np.ones((3, 1, 2))
    allowed = np.array([[True, True, True], [True, False, False]])
    raises(s, "multi_view_retrieval", Q, D, np.array([1.0]), 2, allowed=allowed, why=" when a query has fewer than k available documents")


@check("No array of shape (m, n, h, d)")
def _(s):
    rng, Q, D = data(4, m=120, n=150, h=4, d=64)
    with peak_memory("An array of shape (m, n, h, d) is too big: work on one view at a time.", 20e6):
        call(s, "multi_view_retrieval", Q, D, np.ones(4), 5)
