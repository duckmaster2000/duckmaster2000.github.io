import numpy as np
import pandas as pd


def explore(charging, stations):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(charging, stations):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    charging = pd.read_csv("charging.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(charging.head())
