"""Loads the model saved by train.py once, then serves predictions from it."""
import json
from pathlib import Path

import joblib
import pandas as pd

from parameters import KEYS, PARAMETERS


class ModelUnavailable(Exception):
    pass


class Predictor:
    def __init__(self, model_dir: Path):
        self.model = self.info = None
        try:
            self.info = json.loads((model_dir / "metrics.json").read_text())
            self.model = joblib.load(model_dir / "model.joblib")
        except Exception as error:  # a missing or incompatible file must not stop the website
            self.model = None
            print(f"WARNING: trained model could not be loaded: {error}")
            return
        final_step = self.model.steps[-1][1]
        if hasattr(final_step, "n_jobs"):
            final_step.n_jobs = 1  # faster than threads for one sample

    @property
    def ready(self):
        return self.model is not None

    def scores(self, rows):
        """Potable score for each row of readings."""
        if not self.ready:
            raise ModelUnavailable
        return [float(s) for s in self.model.predict_proba(pd.DataFrame(rows)[KEYS])[:, 1]]

    def predict(self, values):
        if not self.ready:
            raise ModelUnavailable
        # Row 0 is the sample. Each other row swaps one reading for its typical (median) value:
        # the change in score shows how much that reading pushed this result.
        typical = self.info["medians"]
        score, *swapped = self.scores([values] + [{**values, k: typical[k]} for k in KEYS])
        reasons = [{"key": p.key, "label": p.label, "unit": p.unit, "value": values[p.key],
                    "typical": typical[p.key], "effect": score - other,
                    "guide": p.guide_text, "guide_check": p.guide_check(values[p.key])}
                   for p, other in zip(PARAMETERS, swapped)]
        outside = [p.label for p in PARAMETERS
                   if not self.info["min"][p.key] <= values[p.key] <= self.info["max"][p.key]]
        return {"prediction": int(score > self.info["threshold"]), "score": score,
                "threshold": self.info["threshold"], "outside_training_range": outside,
                "reasons": sorted(reasons, key=lambda r: -abs(r["effect"]))}

    def explore(self, values, key, steps=41):
        """Real model scores as one reading moves across its training range and the rest stay fixed."""
        if not self.ready:
            raise ModelUnavailable
        low, high = self.info["min"][key], self.info["max"][key]
        points = sorted({low + (high - low) * i / (steps - 1) for i in range(steps)} | {values[key]})
        return {"values": points, "scores": self.scores([{**values, key: x} for x in points]),
                "start": points.index(values[key]), "threshold": self.info["threshold"]}
