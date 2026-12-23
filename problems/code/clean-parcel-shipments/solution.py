import numpy as np
import pandas as pd

COLUMNS = [
    "shipment_id", "depot", "region", "depot_type", "service", "weight_kg", "promised_days",
    "actual_days", "delay_days", "delay_flag", "shipping_cost", "cost_imputed", "weight_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(shipments, depots):
    names = shipments["depot"].str.strip().str.title()
    text = shipments["actual_days"].str.strip()
    return [
        len(shipments),
        names.nunique(),
        int(shipments["shipment_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (shipments["shipping_cost"].str.strip() == "").mean(),
        len(set(names) - set(depots["depot"])),
    ]


def clean(shipments, depots):
    t = shipments.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["shipment_id"] = t["shipment_id"].str.strip()
    t["depot"] = t["depot"].str.strip().str.title()
    t["service"] = t["service"].str.strip().str.lower()
    for c in ["weight_kg", "promised_days", "actual_days", "shipping_cost"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("shipment_id", keep="first")
    good = (t["weight_kg"] > 0) & (t["promised_days"] > 0) & (t["actual_days"] > 0) & (t["actual_days"] <= 90)
    good &= t["shipping_cost"].isna() | (t["shipping_cost"] >= 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["shipping_cost"].isna()
    median = t.groupby("service")["shipping_cost"].transform("median").fillna(t["shipping_cost"].median())
    t["cost_imputed"] = missing.astype(int)
    t["shipping_cost"] = t["shipping_cost"].fillna(median)

    t = t.merge(depots, on="depot", how="left")
    t = t.fillna({"region": "Unknown", "depot_type": "Unknown"})

    t["delay_days"] = t["actual_days"] - t["promised_days"]
    t["delay_flag"] = (t["delay_days"] > 0).astype(int)
    t["weight_band"] = np.select([t["weight_kg"] <= 2, t["weight_kg"] <= 10], ["Light", "Medium"], "Heavy")
    return t.sort_values("shipment_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["cost_imputed"].sum()),
        table["delay_days"].mean(),
        best(table.groupby("region")["delay_flag"].mean()),
        table.loc[table["service"] == "express", "shipping_cost"].mean(),
        100 * (table["weight_band"] == "Heavy").mean(),
    ]


if __name__ == "__main__":
    shipments = pd.read_csv("shipments.csv", dtype=str, keep_default_na=False)
    depots = pd.read_csv("depots.csv", dtype=str, keep_default_na=False)
    print(explore(shipments, depots))
    table = clean(shipments, depots)
    print(table.head(8).to_string())
    print(analyze(table))
