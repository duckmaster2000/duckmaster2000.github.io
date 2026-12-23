import numpy as np
import pandas as pd

COLUMNS = [
    "event_id", "station", "district", "station_type", "route_code", "rider_category",
    "event_time", "passengers", "fare", "fare_imputed", "fare_per_passenger", "passenger_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(events, stations):
    names = events["station"].str.strip().str.title()
    text = events["passengers"].str.strip()
    return [
        len(events),
        names.nunique(),
        int(events["event_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (events["fare"].str.strip() == "").mean(),
        len(set(names) - set(stations["station"])),
    ]


def clean(events, stations):
    t = events.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["event_id", "route_code", "event_time"]:
        t[c] = t[c].str.strip()
    t["station"] = t["station"].str.strip().str.title()
    t["rider_category"] = t["rider_category"].str.strip().str.lower().replace("", "unknown")
    for c in ["passengers", "fare"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("event_id", keep="first")
    good = (t["event_time"] != "") & (t["passengers"] > 0) & (t["passengers"] <= 500)
    good &= t["fare"].isna() | (t["fare"] >= 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["fare"].isna()
    median = t.groupby("rider_category")["fare"].transform("median").fillna(t["fare"].median())
    t["fare_imputed"] = missing.astype(int)
    t["fare"] = t["fare"].fillna(median)

    t = t.merge(stations, on="station", how="left")
    t = t.fillna({"district": "Unmapped", "station_type": "Unmapped"})

    t["fare_per_passenger"] = t["fare"] / t["passengers"]
    t["passenger_band"] = np.select([t["passengers"] == 1, t["passengers"] <= 4], ["Single", "SmallGroup"], "LargeGroup")
    return t.sort_values(["event_time", "event_id"])[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["fare_imputed"].sum()),
        int(table["passengers"].sum()),
        best(table.groupby("district")["passengers"].sum()),
        table.loc[table["rider_category"] == "member", "fare_per_passenger"].mean(),
        100 * (table["passenger_band"] == "LargeGroup").mean(),
    ]


if __name__ == "__main__":
    events = pd.read_csv("tap_events.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(explore(events, stations))
    table = clean(events, stations)
    print(table.head(8).to_string())
    print(analyze(table))
