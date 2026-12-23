import numpy as np
import pandas as pd

COLUMNS = [
    "interval_id", "building", "building_type", "campus", "timestamp", "kwh", "occupancy",
    "occupancy_imputed", "kwh_per_person", "usage_band", "meter_status",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(meter, buildings):
    names = meter["building"].str.strip().str.title()
    text = meter["kwh"].str.strip()
    return [
        len(meter),
        names.nunique(),
        int(meter["interval_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (meter["occupancy"].str.strip() == "").mean(),
        len(set(names) - set(buildings["building"])),
    ]


def clean(meter, buildings):
    t = meter.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["interval_id"] = t["interval_id"].str.strip()
    t["timestamp"] = t["timestamp"].str.strip()
    t["building"] = t["building"].str.strip().str.title()
    t["meter_status"] = t["meter_status"].str.strip().str.lower()
    for c in ["kwh", "occupancy"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("interval_id", keep="first")
    good = (t["timestamp"] != "") & t["kwh"].between(0, 500)
    good &= t["occupancy"].isna() | t["occupancy"].between(0, 5000)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["occupancy"].isna()
    median = t.groupby("building")["occupancy"].transform("median").fillna(t["occupancy"].median())
    t["occupancy_imputed"] = missing.astype(int)
    t["occupancy"] = t["occupancy"].fillna(median)

    t = t.merge(buildings, on="building", how="left")
    t = t.fillna({"building_type": "Unknown", "campus": "Unknown"})

    t["kwh_per_person"] = t["kwh"] / t["occupancy"].where(t["occupancy"] > 0)      # NaN when nobody is there
    t["usage_band"] = np.select([t["kwh"] < 10, t["kwh"] < 50], ["Low", "Medium"], "High")
    return t.sort_values(["timestamp", "interval_id"])[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["occupancy_imputed"].sum()),
        table["kwh"].sum(),
        best(table.groupby("building_type")["kwh"].mean()),
        best(table.groupby("campus")["kwh"].sum()),
        100 * (table["usage_band"] == "High").mean(),
    ]


if __name__ == "__main__":
    meter = pd.read_csv("meter_readings.csv", dtype=str, keep_default_na=False)
    buildings = pd.read_csv("buildings.csv", dtype=str, keep_default_na=False)
    print(explore(meter, buildings))
    table = clean(meter, buildings)
    print(table.head(8).to_string())
    print(analyze(table))
