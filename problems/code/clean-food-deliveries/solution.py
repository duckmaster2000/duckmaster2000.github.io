import numpy as np
import pandas as pd

COLUMNS = [
    "delivery_id", "restaurant", "cuisine", "service_zone", "customer_type", "distance_km",
    "duration_min", "delivery_fee", "fee_imputed", "tip", "speed_kmh", "total_paid",
    "duration_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(orders, restaurants):
    names = orders["restaurant"].str.strip().str.title()
    text = orders["duration_min"].str.strip()
    return [
        len(orders),
        names.nunique(),
        int(orders["delivery_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (orders["delivery_fee"].str.strip() == "").mean(),
        len(set(names) - set(restaurants["restaurant"])),
    ]


def clean(orders, restaurants):
    t = orders.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["delivery_id"] = t["delivery_id"].str.strip()
    t["restaurant"] = t["restaurant"].str.strip().str.title()
    t["customer_type"] = t["customer_type"].str.strip().str.lower()
    for c in ["distance_km", "duration_min", "delivery_fee", "tip"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("delivery_id", keep="first")
    good = (t["distance_km"] > 0) & (t["duration_min"] > 0) & (t["duration_min"] <= 240)
    good &= t["delivery_fee"].isna() | (t["delivery_fee"] >= 0)
    good &= t["tip"].isna() | (t["tip"] >= 0)
    t = t[good].copy()
    t["tip"] = t["tip"].fillna(0.0)

    # Every median is taken before anything is filled in.
    missing = t["delivery_fee"].isna()
    median = t.groupby("customer_type")["delivery_fee"].transform("median").fillna(t["delivery_fee"].median())
    t["fee_imputed"] = missing.astype(int)
    t["delivery_fee"] = t["delivery_fee"].fillna(median)

    t = t.merge(restaurants, on="restaurant", how="left")
    t = t.fillna({"cuisine": "Unmapped", "service_zone": "Unmapped"})

    t["speed_kmh"] = 60 * t["distance_km"] / t["duration_min"]
    t["total_paid"] = t["delivery_fee"] + t["tip"]
    t["duration_band"] = np.select([t["duration_min"] <= 20, t["duration_min"] <= 45], ["Fast", "Standard"], "Slow")
    return t.sort_values("delivery_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["fee_imputed"].sum()),
        table["total_paid"].sum(),
        best(table.groupby("cuisine")["duration_min"].mean()),
        table.loc[table["customer_type"] == "member", "speed_kmh"].mean(),
        100 * (table["duration_band"] == "Slow").mean(),
    ]


if __name__ == "__main__":
    orders = pd.read_csv("deliveries.csv", dtype=str, keep_default_na=False)
    restaurants = pd.read_csv("restaurants.csv", dtype=str, keep_default_na=False)
    print(explore(orders, restaurants))
    table = clean(orders, restaurants)
    print(table.head(8).to_string())
    print(analyze(table))
