import numpy as np
import pandas as pd


def explore(sales, areas):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(sales, areas):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    sales = pd.read_csv("sales.csv", dtype=str, keep_default_na=False)
    areas = pd.read_csv("neighborhoods.csv", dtype=str, keep_default_na=False)
    print(sales.head())
