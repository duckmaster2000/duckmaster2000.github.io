import numpy as np
import pandas as pd


def explore(events, stations):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(events, stations):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    events = pd.read_csv("tap_events.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(events.head())
