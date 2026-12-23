import numpy as np
import pandas as pd

COLUMNS = [
    "reading_id", "station_id", "station_name", "zone", "timestamp", "temperature_c",
    "temperature_f", "humidity_pct", "humidity_imputed", "wind_kmh", "wind_imputed",
    "wind_category",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(readings, stations):
    names = readings["station_id"].str.strip()
    text = readings["temperature_c"].str.strip()
    return [
        len(readings),
        names.nunique(),
        int(readings["reading_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (readings["humidity_pct"].str.strip() == "").mean(),
        int((~names.isin(stations["station_id"])).sum()),
    ]


def clean(readings, stations):
    t = readings.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["reading_id", "station_id", "timestamp"]:
        t[c] = t[c].str.strip()
    for c in ["temperature_c", "humidity_pct", "wind_kmh"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("reading_id", keep="first")
    good = (t["timestamp"] != "") & t["temperature_c"].between(-60, 60)
    good &= t["humidity_pct"].isna() | t["humidity_pct"].between(0, 100)
    good &= t["wind_kmh"].isna() | (t["wind_kmh"] >= 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["humidity_pct"].isna()
    median = t.groupby("station_id")["humidity_pct"].transform("median").fillna(t["humidity_pct"].median())
    t["humidity_imputed"] = missing.astype(int)
    t["humidity_pct"] = t["humidity_pct"].fillna(median)
    missing = t["wind_kmh"].isna()
    median = t.groupby("station_id")["wind_kmh"].transform("median").fillna(t["wind_kmh"].median())
    t["wind_imputed"] = missing.astype(int)
    t["wind_kmh"] = t["wind_kmh"].fillna(median)

    t = t.merge(stations, on="station_id", how="left")
    t = t.fillna({"station_name": "Unknown", "zone": "Unknown"})

    t["temperature_f"] = t["temperature_c"] * 9 / 5 + 32
    t["wind_category"] = np.select([t["wind_kmh"] < 5, t["wind_kmh"] < 20], ["Calm", "Breezy"], "Windy")
    return t.sort_values(["timestamp", "reading_id"])[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(((table["humidity_imputed"] == 1) | (table["wind_imputed"] == 1)).sum()),
        table["temperature_c"].mean(),
        best(table.groupby("zone")["wind_kmh"].mean()),
        best(-table.groupby("station_id")["humidity_pct"].mean()),
        100 * (table["wind_category"] == "Windy").mean(),
    ]


if __name__ == "__main__":
    readings = pd.read_csv("readings.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(explore(readings, stations))
    table = clean(readings, stations)
    print(table.head(8).to_string())
    print(analyze(table))
