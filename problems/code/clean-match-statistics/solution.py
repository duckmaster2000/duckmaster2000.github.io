import numpy as np
import pandas as pd

COLUMNS = [
    "match_id", "match_date", "competition", "home_team", "home_city", "home_conference",
    "away_team", "away_city", "away_conference", "home_score", "away_score", "score_difference",
    "total_score", "result", "attendance", "attendance_imputed",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(matches, teams):
    names = matches["home_team"].str.strip().str.title()
    text = matches["home_score"].str.strip()
    return [
        len(matches),
        names.nunique(),
        int(matches["match_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (matches["attendance"].str.strip() == "").mean(),
        len(set(names) - set(teams["team"])),
    ]


def clean(matches, teams):
    t = matches.copy()

    # Text. Whatever isn't a number becomes NaN.
    for c in ["match_id", "match_date"]:
        t[c] = t[c].str.strip()
    for c in ["home_team", "away_team"]:
        t[c] = t[c].str.strip().str.title()
    t["competition"] = t["competition"].str.strip().str.lower()
    for c in ["home_score", "away_score", "attendance"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("match_id", keep="first")
    good = (t["home_score"] >= 0) & (t["away_score"] >= 0) & (t["match_date"] != "")
    good &= t["attendance"].isna() | (t["attendance"] >= 0)
    t = t[good].copy()

    # Every median is taken before anything is filled in.
    missing = t["attendance"].isna()
    median = t.groupby("competition")["attendance"].transform("median").fillna(t["attendance"].median())
    t["attendance_imputed"] = missing.astype(int)
    t["attendance"] = t["attendance"].fillna(median)

    for side in ["home", "away"]:
        names = {"team": f"{side}_team", "city": f"{side}_city", "conference": f"{side}_conference"}
        t = t.merge(teams.rename(columns=names), on=f"{side}_team", how="left")
        t = t.fillna({f"{side}_city": "Unknown", f"{side}_conference": "Unknown"})

    t["score_difference"] = t["home_score"] - t["away_score"]
    t["total_score"] = t["home_score"] + t["away_score"]
    t["result"] = np.select([t["score_difference"] > 0, t["score_difference"] < 0], ["HomeWin", "AwayWin"], "Draw")
    return t.sort_values(["match_date", "match_id"])[COLUMNS].reset_index(drop=True)


def analyze(table):
    home_wins = (table["result"] == "HomeWin").groupby(table["home_conference"]).sum()
    return [
        len(table),
        int(table["attendance_imputed"].sum()),
        table["total_score"].mean(),
        best(home_wins),
        best(table.groupby("competition")["attendance"].mean()),
        100 * (table["result"] == "Draw").mean(),
    ]


if __name__ == "__main__":
    matches = pd.read_csv("matches.csv", dtype=str, keep_default_na=False)
    teams = pd.read_csv("teams.csv", dtype=str, keep_default_na=False)
    print(explore(matches, teams))
    table = clean(matches, teams)
    print(table.head(8).to_string())
    print(analyze(table))
