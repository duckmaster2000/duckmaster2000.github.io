import numpy as np
import pandas as pd


def explore(shipments, depots):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(shipments, depots):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    shipments = pd.read_csv("shipments.csv", dtype=str, keep_default_na=False)
    depots = pd.read_csv("depots.csv", dtype=str, keep_default_na=False)
    print(shipments.head())
