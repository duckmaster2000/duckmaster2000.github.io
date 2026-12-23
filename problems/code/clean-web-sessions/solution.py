import numpy as np
import pandas as pd

COLUMNS = [
    "session_id", "visitor_id", "landing_page", "page_group", "device", "duration_sec",
    "pages_viewed", "converted", "revenue", "revenue_imputed", "pages_per_minute", "session_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(sessions, pages):
    names = sessions["landing_page"].str.strip().str.title()
    text = sessions["duration_sec"].str.strip()
    return [
        len(sessions),
        names.nunique(),
        int(sessions["session_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (sessions["device"].str.strip() == "").mean(),
        len(set(names) - set(pages["landing_page"])),
    ]


def clean(sessions, pages):
    t = sessions.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["session_id", "visitor_id"]:
        t[c] = t[c].str.strip()
    t["landing_page"] = t["landing_page"].str.strip().str.title()
    t["device"] = t["device"].str.strip().str.lower().replace("", "unknown")
    for c in ["duration_sec", "pages_viewed", "converted", "revenue"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("session_id", keep="first")
    good = (t["visitor_id"] != "") & (t["duration_sec"] > 0) & (t["pages_viewed"] >= 1) & t["converted"].isin([0, 1])
    good &= t["revenue"].isna() | (t["revenue"] >= 0)
    t = t[good].copy()
    t["converted"] = t["converted"].astype(int)

    # Every median is taken before anything is filled in.
    missing = t["revenue"].isna()
    median = t.groupby(["device", "converted"])["revenue"].transform("median").fillna(t["revenue"].median())
    t["revenue_imputed"] = missing.astype(int)
    t["revenue"] = t["revenue"].fillna(median)

    t = t.merge(pages, on="landing_page", how="left")
    t["page_group"] = t["page_group"].fillna("Other")

    t["pages_per_minute"] = 60 * t["pages_viewed"] / t["duration_sec"]
    t["session_band"] = np.select([t["duration_sec"] < 60, t["duration_sec"] < 300], ["Short", "Medium"], "Long")
    return t.sort_values("session_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["revenue_imputed"].sum()),
        100 * table["converted"].mean(),
        best(table.groupby("device")["converted"].mean()),
        table.loc[table["converted"] == 1, "revenue"].mean(),
        100 * (table["session_band"] == "Long").mean(),
    ]


if __name__ == "__main__":
    sessions = pd.read_csv("sessions.csv", dtype=str, keep_default_na=False)
    pages = pd.read_csv("pages.csv", dtype=str, keep_default_na=False)
    print(explore(sessions, pages))
    table = clean(sessions, pages)
    print(table.head(8).to_string())
    print(analyze(table))
