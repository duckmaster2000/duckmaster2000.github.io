"""Runs a visitor's code and the tests of a coding problem, in the browser (worker.js) and in the repository's own
check of the reference solutions (problems/code/check_all.mjs).

A problem's checks.py is run with everything in this file as its names, and says what to test:

    rules(imports=["numpy"], ban=["np.linalg", "@", "dot"])      what the code may use

    @sample("The example")                  shown before anything is run, and tried by Run
    @check("Ties go to the smaller index")  tried by Check, with the samples
    def _(s):                               s: the visitor's code.  Any failed assertion or Fail is the feedback.
        same(s, "f", V, k=2, names=["W", "lengths"])     calls s.f and the reference's f, and compares

The reference solution (solution.py) is `ref`.
"""

import ast
import builtins
import copy
import io
import json
import linecache
import math
import os
import shutil
import sys
import time
import traceback

import numpy as np

SOLUTION = "/work/solution.py"      # where the visitor's code is run; "solution.py" in messages
MAX_OUTPUT = 20000


class Fail(Exception):
    """A test that didn't pass, with what to tell the visitor."""


# ------------------------------------------------------------------------------------------------ showing values
def show(x, limit=600):
    if isinstance(x, np.ndarray):
        with np.printoptions(precision=5, suppress=True, threshold=60, edgeitems=3, linewidth=88):
            text = np.array2string(x, separator=", ")
        if x.size == 0:
            text = f"an empty array of shape {x.shape}"
    elif isinstance(x, (float, np.floating)):
        text = f"{float(x):.6g}"
    elif isinstance(x, (np.integer, np.bool_)):
        text = str(x.item())
    elif isinstance(x, tuple) and x and any(isinstance(v, np.ndarray) for v in x):
        text = "(" + ",\n ".join(show(v) for v in x) + ")"
    elif isinstance(x, list) and x and any(isinstance(v, np.ndarray) for v in x):
        text = "[" + ", ".join(show(v, 120) for v in x[:6]) + (", …" if len(x) > 6 else "") + "]"
    elif isinstance(x, list) and x and all(isinstance(v, (float, np.floating)) for v in x):
        text = "[" + ", ".join(show(v) for v in x[:12]) + (", …" if len(x) > 12 else "") + "]"
    elif isinstance(x, (list, tuple)) and any(isinstance(v, (np.generic, float)) for v in x):
        text = ("[{}]" if isinstance(x, list) else "({})").format(", ".join(show(v) for v in x[:12]) + (", …" if len(x) > 12 else ""))
    elif type(x).__name__ == "Tensor":
        text = f"{x!r}"
    else:
        text = repr(x)
    return text if len(text) <= limit else text[:limit].rstrip() + " …"


def a_kind(x):
    if isinstance(x, np.ndarray):
        return f"an array of shape {x.shape}"
    if x is None:
        return "None"
    name = type(x).__name__
    return f"{'an' if name[0].lower() in 'aeiou' else 'a'} {name}"


def shown_call(name, args, kwargs):
    parts = [show(a, 240) for a in args] + [f"{k}={show(v, 240)}" for k, v in kwargs.items()]
    text = f"{name}({', '.join(parts)})"
    if "\n" in text:
        text = f"{name}(\n" + ",\n".join("  " + p.replace("\n", "\n  ") for p in parts) + ")"
    return text if len(text) <= 900 else None        # too long to be of use: the test's name has to do


# ---------------------------------------------------------------------------------------------------- comparing
KINDS = {"f": "decimal numbers (float)", "i": "whole numbers (int)", "b": "True/False (bool)"}


def _is_number(x):
    return isinstance(x, (int, float, np.integer, np.floating)) and not isinstance(x, (bool, np.bool_))


def equal(got, want, name="The answer", tol=1e-6):
    """Fails with what is different unless got is want: the same shape, kind of number and values within tol."""
    if isinstance(want, np.ndarray):
        if not isinstance(got, np.ndarray):
            raise Fail(f"`{name}` should be a NumPy array of shape {want.shape}. It is {a_kind(got)}.")
        if got.shape != want.shape:
            raise Fail(f"`{name}` should have shape {want.shape}. It has shape {got.shape}.")
        kind = "i" if want.dtype.kind in "iu" else want.dtype.kind
        mine = "i" if got.dtype.kind in "iu" else got.dtype.kind
        if kind in KINDS and mine != kind:
            raise Fail(f"`{name}` should hold {KINDS[kind]}. Its dtype is {got.dtype}.")
        if want.size == 0:
            return
        if kind == "f":
            bad = ~np.isclose(got.astype(float), want, rtol=tol, atol=tol, equal_nan=True)
        else:
            bad = got != want
        if bad.any():
            at = tuple(int(i) for i in np.argwhere(bad)[0])
            where = f"{name}[{', '.join(map(str, at))}]" if at else name
            n = int(bad.sum())
            many = "" if want.size == 1 else f" ({n} of {want.size} values {'is' if n == 1 else 'are'} different.)"
            raise Fail(f"`{where}` should be {show(want[at])}. It is {show(got[at])}.{many}")
        return
    if _is_number(want):
        if isinstance(got, np.ndarray) and got.ndim == 0:
            got = got.item()
        if not _is_number(got):
            raise Fail(f"`{name}` should be a number. It is {a_kind(got)}.")
        if isinstance(want, (int, np.integer)) and float(got) != float(want):
            raise Fail(f"`{name}` should be {want}. It is {show(got)}.")
        if not np.isclose(float(got), float(want), rtol=tol, atol=tol, equal_nan=True):
            raise Fail(f"`{name}` should be {show(float(want))}. It is {show(float(got))}.")
        return
    if got != want:
        raise Fail(f"`{name}` should be {show(want)}. It is {show(got)}.")


def _inputs_kept(name, before, after):
    for b, a in zip(before, after):
        if isinstance(b, np.ndarray) and not (b.shape == a.shape and np.array_equal(b, a, equal_nan=b.dtype.kind == "f")):
            raise Fail(f"`{name}` changed one of its inputs. Work on a copy: `x = x.copy()`.")


_case = None       # what the running test shows with its result: the call, what was expected and what came


def case(call=None, expected=None, got=None):
    if _case is not None:
        if call is not None:
            _case["call"] = call
        if expected is not None:
            _case["expected"] = expected
        if got is not None:
            _case["got"] = got


def _names(values, names):
    if not names or not isinstance(values, tuple) or len(values) != len(names):
        return show(values)
    out = []
    for n, v in zip(names, values):
        t = show(v)
        out.append(f"{n} = " + t.replace("\n", "\n" + " " * (len(n) + 3)))
    return "\n".join(out)


def call(s, name, *args, **kwargs):
    """The visitor's function called on copies of the inputs, which it must leave as they are."""
    f = s.get(name)
    mine = copy.deepcopy(args), copy.deepcopy(kwargs)
    got = f(*mine[0], **mine[1])
    _inputs_kept(name, list(args) + list(kwargs.values()), list(mine[0]) + list(mine[1].values()))
    return got


def same(s, function, *args, names=None, within=1e-6, want=None, **kwargs):
    """Calls the visitor's function and the reference's with the same inputs, and compares what they return."""
    if want is None:
        want = getattr(ref, function)(*copy.deepcopy(args), **copy.deepcopy(kwargs))
    case(shown_call(function, args, kwargs), _names(want, names))
    got = call(s, function, *args, **kwargs)
    returned(got, want, function, names)
    case(got=_names(got, names))
    if isinstance(want, tuple):
        for i, w in enumerate(want):
            equal(got[i], w, names[i] if names else f"value {i + 1}", within)
    else:
        equal(got, want, names[0] if names else function, within)
    return got


def returned(got, want, function, names=None):
    """The number of things returned is right (want: a tuple as an example, or anything else for one thing)."""
    if got is None:
        raise Fail(f"`{function}` returned nothing (None). Does it end with `return`?")
    if isinstance(want, tuple):
        what = f"{len(want)} values" + (f" ({', '.join(names)})" if names else "")
        if not isinstance(got, (tuple, list)):
            raise Fail(f"`{function}` should return {what}. It returned {a_kind(got)}.")
        if len(got) != len(want):
            raise Fail(f"`{function}` should return {what}. It returned {len(got)}.")


def raises(s, function, *args, error=ValueError, why="", **kwargs):
    """The visitor's function must refuse these inputs with this error."""
    case(shown_call(function, args, kwargs), f"raises {error.__name__}")
    try:
        got = s.get(function)(*copy.deepcopy(args), **copy.deepcopy(kwargs))
    except error:
        return
    except Exception as e:
        raise Fail(f"`{function}` should raise {error.__name__}{why}. It raised {type(e).__name__}: {e}")
    case(got=show(got))
    raise Fail(f"`{function}` should raise {error.__name__}{why}. It returned {a_kind(got)} instead.")


class both:
    """The visitor's class and the reference's, made and used the same way; every call is compared."""

    def __init__(self, s, name, *args, **kwargs):
        self._name = name
        self._made = shown_call(name, args, kwargs)
        case(self._made)
        self.mine = s.get(name)(*args, **kwargs)
        self.ref = getattr(ref, name)(*args, **kwargs)

    def fit(self, *args, **kwargs):
        mine = copy.deepcopy(args)
        out = self.mine.fit(*mine, **copy.deepcopy(kwargs))
        _inputs_kept("fit", args, mine)
        if out is not self.mine:
            raise Fail(f"`fit` should end with `return self`. It returned {a_kind(out)}.")
        self.ref.fit(*copy.deepcopy(args), **copy.deepcopy(kwargs))
        call = shown_call("fit", args, kwargs)
        case(f"model = {self._made}\nmodel.{call}" if call else f"model = {self._made}")
        return self

    def attrs(self, *names, tol=1e-6):
        want = {n: getattr(self.ref, n) for n in names}
        case(expected="\n".join(f"model.{n} = {show(v)}" for n, v in want.items()))
        for n in names:
            if not hasattr(self.mine, n):
                raise Fail(f"The model should keep `self.{n}`. There is no such attribute after `fit`.")
        case(got="\n".join(f"model.{n} = {show(getattr(self.mine, n))}" for n in names))
        for n, w in want.items():
            got = getattr(self.mine, n)
            if isinstance(w, np.ndarray) and isinstance(got, list):
                got = np.array(got, dtype=w.dtype)
            equal(got, w, f"model.{n}", tol)
        return self

    def call(self, method, *args, tol=1e-6, **kwargs):
        want = getattr(self.ref, method)(*copy.deepcopy(args), **kwargs)
        mine = copy.deepcopy(args)
        got = getattr(self.mine, method)(*mine, **kwargs)
        _inputs_kept(method, args, mine)
        if got is None:
            raise Fail(f"`{method}` returned nothing (None). Does it end with `return`?")
        equal(got, want, f"{method}(X)", tol)
        return got


class peak_memory:
    """with peak_memory("...", 20e6): fails when what is made inside takes more than that many bytes at once."""

    def __init__(self, what, limit):
        self.what, self.limit = what, limit

    def __enter__(self):
        import tracemalloc
        tracemalloc.start()

    def __exit__(self, kind, *_):
        import tracemalloc
        used = tracemalloc.get_traced_memory()[1]
        tracemalloc.stop()
        if (kind is None or kind is MemoryError) and used > self.limit:
            raise Fail(f"{self.what} It used {used / 1e6:.0f} MB at once here; {self.limit / 1e6:.0f} MB is enough.")


class global_random_kept:
    """The code inside may not touch NumPy's global random numbers."""

    def __enter__(self):
        self.before = np.random.get_state()

    def __exit__(self, kind, *_):
        now = np.random.get_state()
        if kind is None and not (np.array_equal(self.before[1], now[1]) and self.before[2:] == now[2:]):
            raise Fail("This uses NumPy's global random numbers. Make your own generator: `rng = np.random.default_rng(seed)`.")


# ------------------------------------------------------------------------------------------- what may be used
_rules = {"imports": None, "ban": [], "in_class": []}


def rules(imports=None, ban=(), in_class=()):
    """imports: the modules the code may import. ban: names ("dot", "np.linalg"), or "@"; in_class: only inside a class."""
    _rules.update(imports=imports, ban=list(ban), in_class=list(in_class))


def _dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        inner = _dotted(node.value)
        return f"{inner}.{node.attr}" if inner else node.attr
    return ""


def broken_rules(source):
    """[(line, what is wrong)] of the visitor's code."""
    out = []
    tree = ast.parse(source)
    allowed = _rules["imports"]
    real = {}                       # import numpy.linalg as la: la -> numpy.linalg

    for node in ast.walk(tree):
        mods = []
        if isinstance(node, ast.Import):
            mods = [a.name for a in node.names]
            for a in node.names:
                real[a.asname or a.name.split(".")[0]] = a.name if a.asname else a.name.split(".")[0]
        elif isinstance(node, ast.ImportFrom):
            mods = [node.module or ""]
            for a in node.names:
                real[a.asname or a.name] = f"{node.module}.{a.name}"
        for a in node.names if isinstance(node, (ast.Import, ast.ImportFrom)) else ():
            full = (a.name if isinstance(node, ast.Import) else f"{node.module}.{a.name}").replace("numpy.", "np.", 1)
            for b in _rules["ban"]:
                if "." in b and (full == b or full.startswith(b + ".")):
                    out.append((node.lineno, f"`{b}` is not allowed here."))
        if isinstance(node, ast.Call) and _dotted(node.func) in ("__import__", "importlib.import_module", "eval", "exec"):
            out.append((node.lineno, f"`{_dotted(node.func)}` is not allowed here."))
        for m in mods:
            if allowed is not None and m not in allowed and m.split(".")[0] not in [a for a in allowed if "." not in a]:
                out.append((node.lineno, f"`{m}` can't be imported here. Allowed: {', '.join(allowed)}."))

    def look(root, ban):
        for node in ast.walk(root):
            if isinstance(node, (ast.BinOp, ast.AugAssign)) and isinstance(node.op, ast.MatMult) and "@" in ban:
                out.append((node.lineno, "The `@` operator is not allowed here."))
            if not isinstance(node, (ast.Attribute, ast.Name)):
                continue
            name = _dotted(node)
            head, _, rest = name.partition(".")
            full = (real.get(head, head) + ("." + rest if rest else "")).replace("numpy.", "np.", 1)
            for b in ban:
                hit = full == b if "." in b else (isinstance(node, ast.Attribute) and node.attr == b) or full in (f"np.{b}", f"torch.{b}")
                if hit:
                    out.append((node.lineno, f"`{b if '.' in b or full == b else full if full.startswith(('np.', 'torch.')) else '.' + b}` is not allowed here."))

    look(tree, _rules["ban"])
    if _rules["in_class"]:
        for node in tree.body:
            if isinstance(node, ast.ClassDef):
                look(node, _rules["in_class"])
    return sorted(set(out))


# --------------------------------------------------------------------------------------------- the tests
_tests = []


def _add(name, is_sample):
    def keep(f):
        _tests.append({"name": name, "sample": is_sample, "run": f})
        return f
    return keep


def given(text):
    """What the samples start from, when it is too long to be in each call: shown above them."""
    _state["given"] = text


def sample(name):
    return _add(name, True)


def check(name):
    return _add(name, False)


class Names:
    """What the visitor's code defined."""

    def __init__(self, values):
        self.values = values

    def has(self, name):
        return name in self.values

    def get(self, name):
        if name not in self.values:
            raise Fail(f"Your code has no `{name}`. Keep the name from the starter code.")
        if not callable(self.values[name]):
            raise Fail(f"`{name}` should be a function or a class. It is {a_kind(self.values[name])}.")
        return self.values[name]


class _Output(io.TextIOBase):
    def __init__(self):
        self.parts, self.size = [], 0

    def writable(self):
        return True

    def write(self, text):
        if self.size < MAX_OUTPUT:
            self.parts.append(text[:MAX_OUTPUT - self.size])
        elif self.size - len(text) < MAX_OUTPUT <= self.size:
            self.parts.append("\n… (the rest is left out)")
        self.size += len(text)
        return len(text)

    def text(self):
        return "".join(self.parts)


class _capture:
    def __enter__(self):
        self.was = sys.stdout, sys.stderr
        self.out = _Output()
        sys.stdout = sys.stderr = self.out
        return self.out

    def __exit__(self, *_):
        sys.stdout, sys.stderr = self.was


def _error(e):
    """An error in the visitor's code: its text, with only their own lines in the traceback, and the line it is at."""
    line = None
    frames = [f for f in traceback.extract_tb(e.__traceback__) if f.filename == SOLUTION]
    if isinstance(e, SyntaxError) and e.filename == SOLUTION:
        line = e.lineno
        text = f"{type(e).__name__}: {e.msg} (line {e.lineno})"
        if e.text and e.text.strip():
            text += "\n    " + e.text.strip()
    else:
        if frames:
            line = frames[-1].lineno
        rows = []
        for f in frames[-4:]:
            rows.append(f"line {f.lineno}, in {f.name if f.name != '<module>' else 'your code'}")
            if f.line:
                rows.append("    " + f.line)
        message = str(e)
        rows.append(f"{type(e).__name__}: {message}" if message else type(e).__name__)
        text = "\n".join(rows)
    return {"text": text[:4000], "line": line}


_state = {"names": None, "given": ""}


class _Reference:
    """The reference solution: run the first time something of it is asked for."""

    def __init__(self, source):
        self._source, self._names = source, None

    def __getattr__(self, name):
        if self._names is None:
            self._names = {"__name__": "reference", "__file__": "/work/reference.py"}
            exec(compile(self._source, "reference.py", "exec"), self._names)
        try:
            return self._names[name]
        except KeyError:
            raise AttributeError(name) from None


def fresh():
    """An empty /work, for the problem's files: before a problem is loaded, and before every run."""
    os.chdir("/")
    for folder in ("/work", "/tmp/elsewhere"):
        shutil.rmtree(folder, ignore_errors=True)
    os.makedirs("/work")


def _no_input(prompt=""):
    raise RuntimeError("input() can't ask for anything here. Put the values in the code.")


builtins.input = _no_input


def load(checks_source, solution_source):
    """Gets a problem ready: its checks and the reference solution. → {given, tests: [{name, sample}]}"""
    global ref
    _tests.clear()
    _state["given"] = ""
    rules()
    ref = _Reference(solution_source)
    os.makedirs("/work", exist_ok=True)
    os.chdir("/work")
    if "" not in sys.path:
        sys.path.insert(0, "")
    exec(compile(checks_source, "checks.py", "exec"), globals())
    return {"given": _state["given"], "tests": [{"name": t["name"], "sample": t["sample"]} for t in _tests]}


def start(source, main):
    """Runs the visitor's file. → {ok, output, error, warnings}"""
    with open(SOLUTION, "w", encoding="utf-8") as f:
        f.write(source)
    linecache.checkcache(SOLUTION)
    os.chdir("/work")
    names = {"__name__": "__main__" if main else "solution", "__file__": SOLUTION, "__builtins__": __builtins__}
    out = {"ok": True, "output": "", "error": None, "broken": []}
    with _capture() as printed:
        try:
            code = compile(source, SOLUTION, "exec")
            out["broken"] = [{"line": n, "text": t} for n, t in broken_rules(source)]
            exec(code, names)
        except SystemExit:
            pass
        except BaseException as e:
            out["ok"] = False
            out["error"] = _error(e)
    out["output"] = printed.text()
    _state["names"] = Names(names)
    return out


def run_test(i):
    """Runs test i on the code start() ran. → {name, sample, ok, text, line, call, expected, got, output, seconds}"""
    global _case
    t = _tests[i]
    _case = {}
    out = {"name": t["name"], "sample": t["sample"], "ok": True, "text": "", "line": None}
    began = time.perf_counter()
    os.chdir("/work")
    with _capture() as printed:
        try:
            note = t["run"](_state["names"])
            if isinstance(note, str):
                out["text"] = note
        except (Fail, AssertionError) as e:
            out.update(ok=False, text=str(e))
        except BaseException as e:
            err = _error(e)
            if err["line"] is None and not isinstance(e, TypeError):
                # nothing of theirs in the traceback: most often what they returned can't be used as it should be
                err["text"] = f"The test couldn't use what your code returned.\n{type(e).__name__}: {e}"
            out.update(ok=False, text=err["text"], line=err["line"], error=True)
    out["seconds"] = round(time.perf_counter() - began, 2)
    out["output"] = printed.text()[:3000]
    out.update(_case)
    _case = None
    return out


def to_js(value):
    return json.dumps(value)
