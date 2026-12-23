"""The tests of the pandas problems: explore(rows, lookup) answers questions about a raw export, clean(rows, lookup) makes
a tidy table of it, and analyze(table) answers questions about the tidy table."""

import copy
import io

import numpy as np
import pandas as pd

import grader as g


def read(text_or_path):
    source = io.StringIO(text_or_path) if "\n" in text_or_path else text_or_path
    return pd.read_csv(source, dtype=str, keep_default_na=False)


def shown(table, rows=12):
    if not isinstance(table, pd.DataFrame):
        return g.show(table)
    with pd.option_context("display.width", 1000, "display.max_columns", 40, "display.max_colwidth", 30, "display.float_format", "{:.6g}".format):
        text = table.head(rows).to_string(index=False)
    return text + (f"\n… {len(table)} rows in all" if len(table) > rows else "")


def _quoted(table):
    """A raw table with quotes around its text, so that spaces and blanks can be seen."""
    return shown(table.map(lambda v: f'"{v}"'))


def _answer(v):
    return repr(v) if isinstance(v, str) else g.show(v)


def _same_answers(got, want, questions, function):
    if got is None:
        raise g.Fail(f"`{function}` returned nothing (None). Does it end with `return`?")
    if not isinstance(got, (list, tuple)):
        raise g.Fail(f"`{function}` should return a list of {len(want)} answers. It returned {g.a_kind(got)}.")
    if len(got) != len(want):
        raise g.Fail(f"`{function}` should return a list of {len(want)} answers. It returned {len(got)}.")
    wrong = []
    for i, (a, b, q) in enumerate(zip(got, want, questions)):
        if isinstance(b, str):
            ok = isinstance(a, str) and a == b
        else:
            ok = g._is_number(a) and bool(np.isclose(float(a), b, rtol=1e-6, atol=1e-6))
        if not ok:
            wrong.append(f"Answer {i + 1} ({q}) should be {_answer(b)}. It is {_answer(a)}.")
    if wrong:
        raise g.Fail("\n".join(wrong))


def _raw_row(raw, key, value):
    rows = raw[raw[key].str.strip() == value]
    if not len(rows):
        return ""
    first = ", ".join(f"{k}={v!r}" for k, v in rows.iloc[0].items() if k != key)
    return f"\nIts {'first ' if len(rows) > 1 else ''}row in the file: {first}"


def _table(got, want):
    if got is None:
        raise g.Fail("`clean` returned nothing (None). Does it end with `return`?")
    if not isinstance(got, pd.DataFrame):
        raise g.Fail(f"`clean` should return a DataFrame. It returned {g.a_kind(got)}.")
    mine, right = list(got.columns), list(want.columns)
    if mine != right:
        missing = [c for c in right if c not in mine]
        extra = [c for c in mine if c not in right]
        if missing:
            raise g.Fail(f"The table has no column {', '.join(f'`{c}`' for c in missing)}.")
        if extra:
            raise g.Fail(f"The table should not have the column {', '.join(f'`{c}`' for c in extra)}.")
        i = next(i for i in range(len(right)) if mine[i] != right[i])
        raise g.Fail(f"The columns are in another order. Column {i + 1} should be `{right[i]}`. It is `{mine[i]}`.")


def _rows(got, want, raw, key):
    ids, right = list(got[key]), list(want[key])
    twice = got[key][got[key].duplicated()]
    if len(twice):
        raise g.Fail(f"{key} {twice.iloc[0]!r} is in the table more than once.")
    have, need = set(ids), set(right)
    missing, extra = [v for v in right if v not in have], [v for v in ids if v not in need]
    if extra:
        v = extra[0]
        text = f"{key} {v!r} should not be in the table." + (_raw_row(raw, key, v) if isinstance(v, str) else "")
        raise g.Fail(text + (f"\n{len(extra)} rows should not be there." if len(extra) > 1 else ""))
    if missing:
        raise g.Fail(f"{key} {missing[0]!r} is missing from the table.{_raw_row(raw, key, missing[0])}" + (f"\n{len(missing)} rows are missing." if len(missing) > 1 else ""))


def _values(got, want, raw, key):
    a, b = got.set_index(key).loc[list(want[key])], want.set_index(key)
    for c in b.columns:
        x, y = a[c], b[c]
        flag = c.endswith(("_imputed", "_flag"))
        if y.dtype.kind in "iuf":
            if x.dtype.kind not in "iuf" or (flag and x.dtype.kind == "f"):
                raise g.Fail(f"The column `{c}` should hold {'whole numbers, 0 or 1' if flag else 'numbers'}. Its dtype is {x.dtype}.")
            bad = ~np.isclose(x.to_numpy(float), y.to_numpy(float), rtol=1e-6, atol=1e-6, equal_nan=True)
        else:
            bad = np.array([not (isinstance(p, str) and p == q) for p, q in zip(x, y)], dtype=bool)
        if bad.any():
            i = int(np.flatnonzero(bad)[0])
            many = f" ({int(bad.sum())} rows have a wrong `{c}`.)" if bad.sum() > 1 else ""
            raise g.Fail(f"In the row of {key} {b.index[i]!r}, `{c}` should be {_answer(y.iloc[i])}. It is {_answer(x.iloc[i])}.{many}{_raw_row(raw, key, b.index[i])}")


def _order(got, want, key, by):
    ids, right = list(got[key]), list(want[key])
    if ids != right:
        i = next(i for i in range(len(right)) if ids[i] != right[i])
        raise g.Fail(f"The rows are in another order. Sort by {by}. Row {i + 1} should be {key} {right[i]!r}. It is {ids[i]!r}.")


def cleaning(main, lookup, key, example, example_lookup, part_a, part_c, by=None):
    """main, lookup: (the argument's name, the file).  key: the column that names a row.  example: small tables as text.
    part_a, part_c: the questions, in a few words each.  by: how the table is sorted, for the message."""
    (rows_name, rows_file), (look_name, look_file) = main, lookup
    by = by or f"`{key}` as text"
    ref = g.ref
    small = read(example), read(example_lookup)
    where = {"given": (rows_file, look_file), "hidden": (f"hidden/{rows_file}", f"hidden/{look_file}")}

    def data(which):
        return small if which == "small" else tuple(read(p) for p in where[which])

    def on(s, function, *args):
        mine = copy.deepcopy(args)
        got = s.get(function)(*mine)
        for name, before, after in zip([rows_name, look_name] if len(args) == 2 else ["table"], args, mine):
            if not before.equals(after):
                raise g.Fail(f"`{function}` changed `{name}`. Work on a copy: `{name} = {name}.copy()`.")
        return got

    def explore(s, which):
        raw = data(which)
        want = ref.explore(*raw)
        if which == "small":
            g.case(f"explore({rows_name}, {look_name})", g.show(want))
        got = on(s, "explore", *raw)
        g.case(got=g.show(got) if which == "small" else None)
        _same_answers(got, want, part_a, "explore")

    def clean(s, which, *looks):
        raw = data(which)
        want = ref.clean(*copy.deepcopy(raw))
        if which == "small":
            g.case(f"clean({rows_name}, {look_name})", shown(want))
        got = on(s, "clean", *raw)
        if which == "small":
            g.case(got=shown(got))
        _table(got, want)
        for look in looks:
            look(got, want, raw[0])

    def rows(got, want, raw):
        _rows(got, want, raw, key)

    def values(got, want, raw):
        _rows(got, want, raw, key)
        _values(got, want, raw, key)

    def order(got, want, raw):
        _rows(got, want, raw, key)
        _order(got, want, key, by)

    def analyze(s, which):
        table = ref.clean(*data(which))
        want = ref.analyze(table.copy())
        if which == "small":
            g.case("analyze(table)        # the right table of Part B", g.show(want))
        got = on(s, "analyze", table)
        g.case(got=g.show(got) if which == "small" else None)
        _same_answers(got, want, part_c, "analyze")

    @g.sample("Part A, a small export")
    def _(s):
        explore(s, "small")
        return None

    @g.sample("Part B, the same small export")
    def _(s):
        clean(s, "small", values, order)

    @g.sample("Part C, the small table of Part B")
    def _(s):
        analyze(s, "small")

    g.given(f"{rows_name}\n{_quoted(small[0])}\n\n{look_name}\n{_quoted(small[1])}")

    for which, what in (("given", "the data files"), ("hidden", "another export, with values at every limit")):
        g.check(f"Part A, {what}")(lambda s, w=which: explore(s, w))
        g.check(f"Part B, {what}: the right rows are kept")(lambda s, w=which: clean(s, w, rows))
        g.check(f"Part B, {what}: the right values")(lambda s, w=which: clean(s, w, values))
        g.check(f"Part B, {what}: sorted")(lambda s, w=which: clean(s, w, order))
        g.check(f"Part C, {what}")(lambda s, w=which: analyze(s, w))
