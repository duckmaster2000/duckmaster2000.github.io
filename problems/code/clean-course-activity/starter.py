import numpy as np
import pandas as pd


def explore(activity, courses):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(activity, courses):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    activity = pd.read_csv("activity.csv", dtype=str, keep_default_na=False)
    courses = pd.read_csv("courses.csv", dtype=str, keep_default_na=False)
    print(activity.head())
