import numpy as np
import pandas as pd


def explore(appointments, clinics):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(appointments, clinics):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    appointments = pd.read_csv("appointments.csv", dtype=str, keep_default_na=False)
    clinics = pd.read_csv("clinics.csv", dtype=str, keep_default_na=False)
    print(appointments.head())
