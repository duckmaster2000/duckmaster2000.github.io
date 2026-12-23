rules(imports=["numpy"])

NAMES = ["kept_indices", "kept_boxes", "kept_scores"]


def go(s, boxes, scores, labels, h=100, w=100, iou=0.5, low=0.0, most=100):
    same(s, "batched_nms", np.array(boxes, dtype=float).reshape(-1, 4), np.array(scores, dtype=float), np.array(labels, dtype=int), h, w, iou, low, most, names=NAMES)


@sample("Two boxes on the same thing, and one somewhere else")
def _(s):
    go(s, [[10, 10, 50, 50], [12, 12, 52, 52], [60, 60, 90, 90]], [0.8, 0.9, 0.7], [0, 0, 0])


@sample("The same boxes, but of different classes")
def _(s):
    go(s, [[10, 10, 50, 50], [12, 12, 52, 52], [60, 60, 90, 90]], [0.8, 0.9, 0.7], [0, 1, 0])


@check("Boxes are cut to the image: x to its width, y to its height")
def _(s):
    go(s, [[-20, -10, 30, 40], [50, 20, 300, 90], [10, 10, 20, 400]], [0.5, 0.6, 0.7], [0, 1, 2], h=60, w=200)


@check("Boxes with nothing left after cutting are dropped")
def _(s):
    go(s, [[120, 10, 150, 40], [10, -30, 40, 0], [5, 5, 5, 9], [0, 0, 10, 10]], [0.9, 0.9, 0.9, 0.2], [0, 0, 0, 0])


@check("An overlap equal to the threshold is kept")
def _(s):
    go(s, [[0, 0, 10, 10], [0, 0, 10, 5], [0, 0, 5, 5]], [0.9, 0.8, 0.7], [3, 3, 3], iou=0.5)


@check("A score equal to the score threshold is kept")
def _(s):
    go(s, [[0, 0, 10, 10], [20, 0, 30, 10], [40, 0, 50, 10]], [0.25, 0.5, 0.2], [0, 0, 0], low=0.25)


@check("Equal scores: the smaller index first")
def _(s):
    go(s, [[0, 0, 10, 10], [1, 0, 11, 10], [50, 50, 60, 60], [50, 51, 60, 61]], [0.5, 0.5, 0.5, 0.5], [1, 1, 0, 0])


@check("At most max_per_class for each class")
def _(s):
    go(s, [[i * 12, 0, i * 12 + 10, 10] for i in range(8)], [0.1, 0.8, 0.3, 0.7, 0.6, 0.5, 0.9, 0.2], [0, 0, 0, 0, 1, 1, 1, 2], most=2)


@check("A box that was suppressed doesn't suppress others")
def _(s):
    go(s, [[0, 0, 10, 10], [4, 0, 14, 10], [8, 0, 18, 10]], [0.9, 0.8, 0.7], [0, 0, 0], iou=0.3)


@check("Nothing survives, or nothing to start with: empty arrays of the right shape")
def _(s):
    go(s, [[0, 0, 10, 10]], [0.1], [0], low=0.5)
    go(s, [], [], [])


@check("400 random boxes")
def _(s):
    rng = np.random.default_rng(1)
    at, size = rng.uniform(-10, 100, (400, 2)), rng.uniform(1, 40, (400, 2))
    go(s, np.hstack([at, at + size]), rng.random(400), rng.integers(0, 5, 400), h=90, w=110, iou=0.4, low=0.1, most=12)
