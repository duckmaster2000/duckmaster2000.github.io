import numpy as np
import pandas as pd


def explore(lines, products):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(lines, products):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    lines = pd.read_csv("order_lines.csv", dtype=str, keep_default_na=False)
    products = pd.read_csv("products.csv", dtype=str, keep_default_na=False)
    print(lines.head())
