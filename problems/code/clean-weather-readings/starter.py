import numpy as np
import pandas as pd


def explore(readings, stations):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(readings, stations):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    readings = pd.read_csv("readings.csv", dtype=str, keep_default_na=False)
    stations = pd.read_csv("stations.csv", dtype=str, keep_default_na=False)
    print(readings.head())
