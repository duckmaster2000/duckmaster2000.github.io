rules(imports=["numpy"])

NAMES = ["batches", "class_values", "class_counts"]


def look(s, labels, batch_size, **kw):
    """The order inside a batch depends on how the generator is used, so what is compared is what each batch holds."""
    labels = np.array(labels)
    want = ref.stratified_batches(labels, batch_size, **kw)
    case(shown_call("stratified_batches", (labels, batch_size), kw), f"class_values = {show(want[1])}\nclass_counts = {show(want[2])}")
    got = call(s, "stratified_batches", labels, batch_size, **kw)
    returned(got, want, "stratified_batches", NAMES)
    batches, values, counts = got
    case(got=f"batches = {show(batches)}\nclass_values = {show(values)}\nclass_counts = {show(counts)}")
    equal(values, want[1], "class_values")
    equal(counts, want[2], "class_counts")
    if not isinstance(batches, list) or len(batches) != len(want[0]):
        raise Fail(f"`batches` should be a list of {len(want[0])} arrays. It is {a_kind(batches)}" + (f" of {len(batches)}." if isinstance(batches, list) else "."))
    for i, b in enumerate(batches):
        if not isinstance(b, np.ndarray) or b.ndim != 1 or b.dtype.kind not in "iu":
            raise Fail(f"`batches[{i}]` should be a one-dimensional array of whole numbers. It is {a_kind(b)}.")
        here = np.array([(labels[b] == c).sum() for c in values])
        if not np.array_equal(here, want[2][i]):
            raise Fail(f"`batches[{i}]` holds {here.tolist()} examples of the classes {values.tolist()}, but `class_counts[{i}]` should be {want[2][i].tolist()}.")
    used = np.concatenate(batches) if batches else np.array([], dtype=int)
    if len(np.unique(used)) != len(used):
        raise Fail("An index is in the batches more than once.")
    if not kw.get("drop_last") and len(used) != len(labels):
        raise Fail(f"{len(labels) - len(used)} indices are in no batch.")
    return got


@sample("Six of one class and three of another, in batches of 3")
def _(s):
    look(s, [0, 0, 1, 0, 0, 1, 0, 1, 0], 3)


@sample("drop_last leaves out the short batch")
def _(s):
    look(s, [5, 5, 2, 5, 2, 5, 5], 3, drop_last=True)


@check("The leftover places go to the largest remainders, then to the smaller label")
def _(s):
    look(s, [7] * 5 + [3] * 5 + [9] * 5, 4)
    look(s, [1] * 10 + [2] * 3 + [4] * 1, 5)


@check("Labels that are negative or far apart")
def _(s):
    look(s, [-4, 100, 100, -4, 7, 100, 7, 100, 100, -4, 100], 4)


@check("A very unbalanced dataset")
def _(s):
    rng = np.random.default_rng(2)
    look(s, (rng.random(500) < 0.04).astype(int) + 3 * (rng.random(500) < 0.01), 32)


@check("The last batch is smaller; every index is used once")
def _(s):
    look(s, np.arange(23) % 3, 5)


@check("A batch bigger than the dataset")
def _(s):
    look(s, [1, 0, 1], 10)
    look(s, [1, 0, 1], 10, drop_last=True)


@check("The same seed gives the same batches; another seed gives others")
def _(s):
    labels = np.arange(60) % 4
    with global_random_kept():
        a, b, c = (call(s, "stratified_batches", labels, 8, seed=k)[0] for k in (3, 3, 4))
    if not all(np.array_equal(x, y) for x, y in zip(a, b)):
        raise Fail("Two calls with seed=3 gave different batches.")
    if all(np.array_equal(x, y) for x, y in zip(a, c)):
        raise Fail("seed=3 and seed=4 gave the same batches. Use the seed.")


@check("A batch is shuffled: the classes are not in blocks")
def _(s):
    labels = np.arange(400) % 2
    batches = call(s, "stratified_batches", labels, 40, seed=1)[0]
    if all((np.diff(labels[b]) != 0).sum() <= 1 for b in batches):
        raise Fail("In every batch, one class comes after the other. Shuffle the batch once it is put together.")
