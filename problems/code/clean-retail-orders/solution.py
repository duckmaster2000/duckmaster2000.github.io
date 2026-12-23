import numpy as np
import pandas as pd

COLUMNS = [
    "line_id", "order_id", "product", "department", "category", "quantity", "unit_price",
    "discount", "discount_imputed", "gross_revenue", "net_revenue",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(lines, products):
    names = lines["product"].str.strip().str.title()
    text = lines["quantity"].str.strip()
    return [
        len(lines),
        names.nunique(),
        int(lines["line_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (lines["unit_price"].str.strip() == "").mean(),
        len(set(names) - set(products["product"])),
    ]


def clean(lines, products):
    t = lines.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["line_id", "order_id", "category"]:
        t[c] = t[c].str.strip()
    t["product"] = t["product"].str.strip().str.title()
    t["category"] = t["category"].str.lower()
    for c in ["quantity", "unit_price", "discount"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("line_id", keep="first")
    good = (t["quantity"] > 0) & (t["quantity"] <= 100) & (t["unit_price"] >= 0)
    good &= t["discount"].isna() | t["discount"].between(0, 1)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["discount"].isna()
    median = t.groupby("category")["discount"].transform("median").fillna(t["discount"].median())
    t["discount_imputed"] = missing.astype(int)
    t["discount"] = t["discount"].fillna(median)

    t = t.merge(products, on="product", how="left")
    t["department"] = t["department"].fillna("Unknown")

    t["gross_revenue"] = t["quantity"] * t["unit_price"]
    t["net_revenue"] = t["gross_revenue"] * (1 - t["discount"])
    return t.sort_values("line_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["discount_imputed"].sum()),
        table["net_revenue"].sum(),
        best(table.groupby("category")["net_revenue"].sum()),
        table.loc[table["category"] == "electronics", "net_revenue"].mean(),
        100 * (table["discount"] > 0.20).mean(),
    ]


if __name__ == "__main__":
    lines = pd.read_csv("order_lines.csv", dtype=str, keep_default_na=False)
    products = pd.read_csv("products.csv", dtype=str, keep_default_na=False)
    print(explore(lines, products))
    table = clean(lines, products)
    print(table.head(8).to_string())
    print(analyze(table))
