import numpy as np
import pandas as pd


def explore(matches, teams):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(matches, teams):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    matches = pd.read_csv("matches.csv", dtype=str, keep_default_na=False)
    teams = pd.read_csv("teams.csv", dtype=str, keep_default_na=False)
    print(matches.head())
