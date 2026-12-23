import numpy as np
import pandas as pd


def explore(sessions, pages):
    """Part A: a list of the six answers about the raw data."""
    # Your code


def clean(sessions, pages):
    """Part B: the clean table."""
    # Your code


def analyze(table):
    """Part C: a list of the six answers about the clean table."""
    # Your code


if __name__ == "__main__":
    sessions = pd.read_csv("sessions.csv", dtype=str, keep_default_na=False)
    pages = pd.read_csv("pages.csv", dtype=str, keep_default_na=False)
    print(sessions.head())
