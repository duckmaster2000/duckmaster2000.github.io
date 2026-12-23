import numpy as np
import pandas as pd

COLUMNS = [
    "appointment_id", "clinic", "region", "clinic_type", "patient_group", "visit_type",
    "wait_minutes", "appointment_status", "charge", "charge_imputed", "wait_band",
    "charge_per_wait_min",
]


def best(values):
    """The name with the greatest value; the alphabetically first one when several are as great."""
    return values.sort_index().idxmax()


def explore(appointments, clinics):
    names = appointments["clinic"].str.strip().str.title()
    text = appointments["wait_minutes"].str.strip()
    return [
        len(appointments),
        names.nunique(),
        int(appointments["appointment_id"].str.strip().duplicated().sum()),
        int(((text != "") & pd.to_numeric(text, errors="coerce").isna()).sum()),
        100 * (appointments["appointment_status"].str.strip() == "").mean(),
        len(set(names) - set(clinics["clinic"])),
    ]


def clean(appointments, clinics):
    t = appointments.copy()

    # Text. Whatever isn't a number becomes NaN.
    t["appointment_id"] = t["appointment_id"].str.strip()
    t["clinic"] = t["clinic"].str.strip().str.title()
    for c in ["patient_group", "visit_type", "appointment_status"]:
        t[c] = t[c].str.strip().str.lower()
    for c in ["wait_minutes", "charge"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")

    # The first copy counts, even when it turns out to be no good.
    t = t.drop_duplicates("appointment_id", keep="first")
    good = (t["patient_group"] != "") & t["wait_minutes"].between(0, 600)
    good &= t["charge"].isna() | (t["charge"] >= 0)
    t = t[good].copy()
    t["appointment_status"] = t["appointment_status"].replace("", "unknown")

    # Every median is taken before anything is filled in.
    missing = t["charge"].isna()
    median = t.groupby("visit_type")["charge"].transform("median").fillna(t["charge"].median())
    t["charge_imputed"] = missing.astype(int)
    t["charge"] = t["charge"].fillna(median)

    t = t.merge(clinics, on="clinic", how="left")
    t = t.fillna({"region": "Unmapped", "clinic_type": "Unmapped"})

    t["wait_band"] = np.select([t["wait_minutes"] < 15, t["wait_minutes"] < 45], ["Low", "Moderate"], "High")
    t["charge_per_wait_min"] = t["charge"] / t["wait_minutes"].where(t["wait_minutes"] > 0)      # NaN with no wait
    return t.sort_values("appointment_id")[COLUMNS].reset_index(drop=True)


def analyze(table):
    return [
        len(table),
        int(table["charge_imputed"].sum()),
        table["wait_minutes"].mean(),
        best(table.groupby("region")["wait_minutes"].mean()),
        table.loc[table["visit_type"] == "consultation", "charge"].mean(),
        100 * (table["appointment_status"] == "cancelled").mean(),
    ]


if __name__ == "__main__":
    appointments = pd.read_csv("appointments.csv", dtype=str, keep_default_na=False)
    clinics = pd.read_csv("clinics.csv", dtype=str, keep_default_na=False)
    print(explore(appointments, clinics))
    table = clean(appointments, clinics)
    print(table.head(8).to_string())
    print(analyze(table))
