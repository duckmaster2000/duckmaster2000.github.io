import numpy as np
import pandas as pd

COLUMNS = [
    "session_id", "station", "city", "network_area", "connector_type", "vehicle_group",
    "energy_kwh", "duration_min", "session_cost", "cost_imputed", "kw_average", "energy_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(charging, stations):
    names = charging["station"].str.strip().str.title()
    text = charging["energy_kwh"].str.strip()
    return [
        len(charging),
        names.nunique(),
        int(charging["session_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (charging["session_cost"].str.strip() == "").mean(),
        len(set(names) - set(stations["station"])),
    ]


def clean(charging, stations):
    t = charging.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["session_id"] = t["session_id"].str.strip()
    t["station"] = t["station"].str.strip().str.title()
    for c in ["connector_type", "vehicle_group"]:
        t[c] = t[c].str.strip().str.lower()
    for c in ["energy_kwh", "duration_min", "session_cost"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("session_id", keep="first")
    good = (t["energy_kwh"] > 0) & (t["duration_min"] > 0) & (t["duration_min"] <= 1440)
    good &= t["session_cost"].isna() | (t["session_cost"] >= 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["session_cost"].isna()
    median = t.groupby("connector_type")["session_cost"].transform("median").fillna(t["session_cost"].median())
    t["cost_imputed"] = missing.astype(int)
    t["session_cost"] = t["session_cost"].fillna(median)

    t = t.merge(stations, on="station", how="left")
    t = t.fillna({"city": "Unknown", "network_area": "Unknown"})

    t["kw_average"] = 60 * t["energy_kwh"] / t["duration_min"]
    t["energy_band"] = np.select([t["energy_kwh"] < 10, t["energy_kwh"] < 30], ["Low", "Medium"], "High")
    return t.sort_values("session_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["cost_imputed"].sum()),
        table["energy_kwh"].sum(),
        best(table.groupby("network_area")["energy_kwh"].mean()),
        table.loc[table["connector_type"] == "fast", "kw_average"].mean(),
        100 * (table["energy_band"] == "High").mean(),
    ]


if __name__ == "__main__":
    charging = pd.read_csv("charging.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(explore(charging, stations))
    table = clean(charging, stations)
    print(table.head(8).to_string())
    print(analyze(table))
