import numpy as np
import pandas as pd


def explore(meter, buildings):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(meter, buildings):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    meter = pd.read_csv("meter_readings.csv", dtype=str, keep_default_na=False)
    buildings = pd.read_csv("buildings.csv", dtype=str, keep_default_na=False)
    print(meter.head())
