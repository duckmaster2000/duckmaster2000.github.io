rules(imports=["numpy"], ban=["np.linalg", "@", "dot", "matmul", "inner", "vdot", "tensordot", "einsum"])

NAMES = ["W", "lengths", "S", "nearest", "topk_indices", "topk_scores"]


@sample("The example")
def _(s):
    V = np.array([[3.0, 4.0], [0.0, 0.0], [4.0, 3.0], [-3.0, -4.0]])
    same(s, "cosine_neighbors", V, k=2, names=NAMES)


@sample("k = 1, three directions")
def _(s):
    same(s, "cosine_neighbors", np.array([[1.0, 0.0], [0.0, 2.0], [1.0, 1.0]]), k=1, names=NAMES)


@check("k has a default of 2")
def _(s):
    same(s, "cosine_neighbors", np.array([[1.0, 2.0], [2.0, 1.0], [0.0, 1.0], [5.0, 1.0]]), names=NAMES)


@check("Rows at or below the tolerance become zero, but keep their real length")
def _(s):
    V = np.array([[1e-9, 0.0], [3e-10, 4e-10], [2.0, 0.0], [1e-8, 0.0]])
    same(s, "cosine_neighbors", V, k=3, names=NAMES, within=1e-12)


@check("Ties go to the smaller index")
def _(s):
    V = np.array([[1.0, 0.0], [1.0, 0.0], [1.0, 0.0], [0.0, 1.0], [0.0, 1.0], [0.0, 0.0]])
    same(s, "cosine_neighbors", V, k=5, names=NAMES)


@check("A row is never its own neighbour, even when every other one points the other way")
def _(s):
    same(s, "cosine_neighbors", np.array([[1.0, 1.0], [-1.0, -1.0]]), k=1, names=NAMES)


@check("A larger table (150 rows, 20 columns)")
def _(s):
    V = np.random.default_rng(1).normal(size=(150, 20))
    V[[3, 40]] = 0
    same(s, "cosine_neighbors", V, k=10, names=NAMES)
