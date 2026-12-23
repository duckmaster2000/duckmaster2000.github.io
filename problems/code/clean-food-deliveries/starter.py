import numpy as np
import pandas as pd


def explore(orders, restaurants):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(orders, restaurants):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    orders = pd.read_csv("deliveries.csv", dtype=str, keep_default_na=False)
    restaurants = pd.read_csv("restaurants.csv", dtype=str, keep_default_na=False)
    print(orders.head())
