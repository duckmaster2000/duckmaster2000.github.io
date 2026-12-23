import numpy as np
import pandas as pd

COLUMNS = [
    "sale_id", "neighborhood", "planning_zone", "borough", "property_type", "sale_price",
    "bedrooms", "floor_area_sqft", "lot_area_sqft", "lot_area_imputed", "sale_year",
    "price_per_sqft", "price_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(sales, areas):
    names = sales["neighborhood"].str.strip().str.title()
    text = sales["sale_price"].str.strip()
    return [
        len(sales),
        names.nunique(),
        int(sales["sale_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (sales["lot_area_sqft"].str.strip() == "").mean(),
        len(set(names) - set(areas["neighborhood"])),
    ]


def clean(sales, areas):
    t = sales.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["sale_id"] = t["sale_id"].str.strip()
    for c in ["neighborhood", "property_type"]:
        t[c] = t[c].str.strip().str.title()
    for c in ["sale_price", "bedrooms", "floor_area_sqft", "lot_area_sqft", "sale_year"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("sale_id", keep="first")
    good = (t["sale_price"] > 0) & (t["floor_area_sqft"] > 0) & t["sale_year"].between(1900, 2100)
    good &= t["bedrooms"].isna() | t["bedrooms"].between(0, 20)
    good &= t["lot_area_sqft"].isna() | (t["lot_area_sqft"] > 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["lot_area_sqft"].isna()
    median = t.groupby("property_type")["lot_area_sqft"].transform("median").fillna(t["lot_area_sqft"].median())
    t["lot_area_imputed"] = missing.astype(int)
    t["lot_area_sqft"] = t["lot_area_sqft"].fillna(median)

    t = t.merge(areas, on="neighborhood", how="left")
    t = t.fillna({"planning_zone": "Unknown", "borough": "Unknown"})

    t["price_per_sqft"] = t["sale_price"] / t["floor_area_sqft"]
    t["price_band"] = np.select([t["sale_price"] < 300000, t["sale_price"] < 700000], ["Entry", "Mid"], "Premium")
    return t.sort_values("sale_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["lot_area_imputed"].sum()),
        table["sale_price"].median(),
        best(table.groupby("property_type")["price_per_sqft"].mean()),
        best(table.groupby("planning_zone")["sale_price"].sum()),
        100 * (table["price_band"] == "Premium").mean(),
    ]


if __name__ == "__main__":
    sales = pd.read_csv("sales.csv", dtype=str, keep_default_na=False)
    areas = pd.read_csv("neighborhoods.csv", dtype=str, keep_default_na=False)
    print(explore(sales, areas))
    table = clean(sales, areas)
    print(table.head(8).to_string())
    print(analyze(table))
