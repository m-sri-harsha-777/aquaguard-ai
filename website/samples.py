"""Real samples the model never saw in training, so visitors can check its answers."""
import random

import pandas as pd
from sklearn.model_selection import train_test_split

from parameters import KEYS

SEED = 42  # must match train.py, so this is the same held-back test set


def test_split(csv_path):
    data = pd.read_csv(csv_path)
    _, test = train_test_split(data, test_size=0.2, stratify=data["Potability"], random_state=SEED)
    return test


class UnseenSamples:
    def __init__(self, csv_path, predictor):
        self.groups = {0: [], 1: []}  # grouped by what the model predicts
        if not csv_path.exists() or not predictor.ready:
            return
        rows = test_split(csv_path).dropna().round(2)
        scores = predictor.scores(rows[KEYS])
        for (_, row), score in zip(rows.iterrows(), scores):
            self.groups[int(score > predictor.info["threshold"])].append(
                {"readings": {k: float(row[k]) for k in KEYS}, "actual": int(row["Potability"])})

    def pick(self, prediction=None):
        pool = self.groups.get(prediction) if prediction is not None else self.groups[0] + self.groups[1]
        return random.choice(pool) if pool else None
