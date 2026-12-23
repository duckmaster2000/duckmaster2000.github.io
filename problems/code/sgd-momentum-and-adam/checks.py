rules(imports=["numpy"])


@sample("One SGD-with-momentum step")
def _(s):
    same(s, "sgd_momentum", np.array([1.0, -2.0]), np.array([0.5, 0.5]), np.array([0.1, 0.0]), lr=0.1, names=["w_new", "v_new"])


@sample("The first Adam step")
def _(s):
    same(s, "adam", np.array([1.0, -2.0]), np.array([0.5, -0.25]), np.zeros(2), np.zeros(2), 1, lr=0.1, names=["w_new", "m_new", "v_new"])


@check("Ten momentum steps on a bowl")
def _(s):
    A = np.diag([1.0, 10.0])
    w, v = np.array([3.0, -2.0]), np.zeros(2)
    rw, rv = w.copy(), v.copy()
    for i in range(10):
        w, v = call(s, "sgd_momentum", w, A @ w, v, lr=0.05, momentum=0.8)
        rw, rv = ref.sgd_momentum(rw, A @ rw, rv, lr=0.05, momentum=0.8)
    case("ten steps of sgd_momentum on f(w) = w·Aw/2, from w = [3, -2]", f"w = {show(rw)}")
    case(got=f"w = {show(w)}")
    equal(w, rw, "w after 10 steps")
    equal(v, rv, "v after 10 steps")


@check("Adam: later steps, other settings")
def _(s):
    rng = np.random.default_rng(1)
    w, m, v = rng.normal(size=(3, 2)), rng.normal(size=(3, 2)) * 0.1, rng.random((3, 2)) * 0.01
    same(s, "adam", w, rng.normal(size=(3, 2)), m, v, 7, lr=0.01, beta1=0.8, beta2=0.99, names=["w_new", "m_new", "v_new"])


@check("Adam minimizes a function step by step")
def _(s):
    w, m, v = np.array([2.0, -3.0, 0.5]), np.zeros(3), np.zeros(3)
    rw, rm, rv = w.copy(), m.copy(), v.copy()
    for t in range(1, 51):
        w, m, v = call(s, "adam", w, 2 * w, m, v, t, lr=0.1)
        rw, rm, rv = ref.adam(rw, 2 * rw, rm, rv, t, lr=0.1)
    equal(w, rw, "w after 50 steps")
