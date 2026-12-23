import numpy as np
import pandas as pd

COLUMNS = [
    "activity_id", "learner_id", "course", "subject_area", "difficulty", "activity_type",
    "watch_minutes", "completion_pct", "completion_imputed", "completed_flag", "device",
    "watch_band",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(activity, courses):
    names = activity["course"].str.strip().str.title()
    text = activity["watch_minutes"].str.strip()
    return [
        len(activity),
        names.nunique(),
        int(activity["activity_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (activity["device"].str.strip() == "").mean(),
        len(set(names) - set(courses["course"])),
    ]


def clean(activity, courses):
    t = activity.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["activity_id", "learner_id"]:
        t[c] = t[c].str.strip()
    t["course"] = t["course"].str.strip().str.title()
    t["activity_type"] = t["activity_type"].str.strip().str.lower()
    t["device"] = t["device"].str.strip().str.lower().replace("", "unknown")
    for c in ["watch_minutes", "completion_pct"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("activity_id", keep="first")
    good = (t["learner_id"] != "") & (t["watch_minutes"] > 0) & (t["watch_minutes"] <= 1000)
    good &= t["completion_pct"].isna() | t["completion_pct"].between(0, 100)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["completion_pct"].isna()
    median = t.groupby("activity_type")["completion_pct"].transform("median").fillna(t["completion_pct"].median())
    t["completion_imputed"] = missing.astype(int)
    t["completion_pct"] = t["completion_pct"].fillna(median)

    t = t.merge(courses, on="course", how="left")
    t = t.fillna({"subject_area": "Unknown", "difficulty": "Unknown"})

    t["watch_band"] = np.select([t["watch_minutes"] < 10, t["watch_minutes"] < 45], ["Brief", "Regular"], "Extended")
    t["completed_flag"] = (t["completion_pct"] >= 90).astype(int)
    return t.sort_values("activity_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["completion_imputed"].sum()),
        table["learner_id"].nunique(),
        best(table.groupby("subject_area")["completion_pct"].mean()),
        table.loc[table["completed_flag"] == 1, "watch_minutes"].mean(),
        100 * (table["watch_band"] == "Extended").mean(),
    ]


if __name__ == "__main__":
    activity = pd.read_csv("activity.csv", dtype=str, keep_default_na=False)
    courses = pd.read_csv("courses.csv", dtype=str, keep_default_na=False)
    print(explore(activity, courses))
    table = clean(activity, courses)
    print(table.head(8).to_string())
    print(analyze(table))
