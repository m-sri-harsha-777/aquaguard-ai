"""Backend tests. Run: python -m unittest -v (uses a temporary database)."""
import json
import tempfile
import unittest
from pathlib import Path

import joblib
import pandas as pd

from app import PROJECT, create_app, outcome_counts
from parameters import KEYS
from predictor import Predictor
from samples import test_split


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.info = json.loads((PROJECT / "model" / "metrics.json").read_text())
        cls.good = cls.info["medians"]

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.client = create_app(database_path=self.folder / "t.db").test_client()

    def test_matches_model_and_is_stored(self):
        rows = pd.read_csv(PROJECT / "data" / "water_potability.csv")[KEYS].dropna().iloc[::80].head(25)
        model = joblib.load(PROJECT / "model" / "model.joblib")
        expected = model.predict_proba(rows)[:, 1]
        got = [self.client.post("/api/predict", json=r).get_json() for r in rows.to_dict("records")]
        for e, g in zip(expected, got):
            self.assertAlmostEqual(e, g["score"], places=9)
            self.assertEqual(g["prediction"], int(e > self.info["threshold"]))
        self.assertEqual({g["prediction"] for g in got}, {0, 1})
        stats = self.client.get("/api/stats").get_json()
        self.assertEqual(stats["total"], 25)
        self.assertEqual(stats["potable"], sum(g["prediction"] for g in got))
        self.assertEqual(stats["accuracy"], self.info["test"]["cautious"]["accuracy"])
        self.assertAlmostEqual(stats["average"]["ph"], rows["ph"].mean())
        self.assertEqual(stats["history"][-1]["score"], got[-1]["score"])

    def test_bad_values_rejected_and_not_stored(self):
        for bad in ("", None, "abc", -1, 15, "nan", "inf", True, [1], 10 ** 400):
            r = self.client.post("/api/predict", json={**self.good, "ph": bad})
            self.assertEqual((r.status_code, list(r.get_json()["fields"])), (422, ["ph"]), bad)
        self.assertEqual(len(self.client.post("/api/predict", json={}).get_json()["fields"]), 9)
        self.assertEqual(self.client.post("/api/predict", data="x").status_code, 400)
        self.assertEqual(self.client.get("/api/stats").get_json()["total"], 0)

    def test_out_of_range_warning(self):
        r = self.client.post("/api/predict", json={**self.good, "Turbidity": 500}).get_json()
        self.assertEqual(r["outside_training_range"], ["Turbidity"])

    def test_missing_model_never_predicts(self):
        client = create_app(self.folder, self.folder / "x.db").test_client()
        r = client.post("/api/predict", json=self.good)
        self.assertEqual(r.status_code, 503)
        self.assertNotIn("prediction", r.get_json())
        self.assertIsNone(client.get("/api/stats").get_json()["accuracy"])
        self.assertEqual(client.get("/").status_code, 200)

    def test_samples_are_the_held_back_test_set(self):
        """If the split differed from train.py, these figures would not match the saved results."""
        rows = test_split(PROJECT / "data" / "water_potability.csv")
        predicted = [int(s > self.info["threshold"]) for s in Predictor(PROJECT / "model").scores(rows[KEYS])]
        pairs = list(zip(rows["Potability"], predicted))
        self.assertAlmostEqual(sum(a == p for a, p in pairs) / len(pairs), self.info["test"]["cautious"]["accuracy"])
        counts = outcome_counts(self.info)
        self.assertEqual([pairs.count(x) for x in ((0, 0), (0, 1), (1, 0), (1, 1))],
                         [counts[k] for k in ("caught", "missed", "flagged", "right")])

    def test_reasons_and_explore_are_real_model_output(self):
        values = self.client.get("/api/sample").get_json()["readings"]
        result = self.client.post("/api/predict", json=values).get_json()
        self.assertEqual({r["key"] for r in result["reasons"]}, set(KEYS))
        top = result["reasons"][0]
        swapped = self.client.post("/api/predict", json={**values, top["key"]: top["typical"]}).get_json()
        self.assertAlmostEqual(result["score"] - swapped["score"], top["effect"])
        before = self.client.get("/api/stats").get_json()["total"]
        curve = self.client.post("/api/explore", json={**values, "factor": top["key"]}).get_json()
        self.assertAlmostEqual(curve["scores"][curve["start"]], result["score"])
        self.assertEqual(self.client.get("/api/stats").get_json()["total"], before)
        self.assertEqual(self.client.post("/api/explore", json={**values, "factor": "x"}).status_code, 400)
        high = self.client.post("/api/predict", json={**values, "ph": 11}).get_json()["reasons"]
        self.assertEqual(next(r for r in high if r["key"] == "ph")["guide_check"], "above")

    def test_contact(self):
        ok = {"email": "visitor@example.com", "message": "Hello, a test message."}
        self.assertEqual(self.client.post("/api/contact", json=ok).status_code, 201)
        r = self.client.post("/api/contact", json={"email": "nope", "message": "hi"})
        self.assertEqual(set(r.get_json()["fields"]), {"email", "message"})

    def test_public_version_takes_no_messages(self):
        app = create_app(database_path=self.folder / "p.db", public=True)
        client = app.test_client()
        self.assertNotIn(b"contactForm", client.get("/").data)
        self.assertEqual(client.post("/api/contact", json={"email": "a@example.com", "message": "Hello, a test message."}).status_code, 404)
        self.assertEqual(app.extensions["aqua_database"].messages(), [])

    def test_page_sample_and_unknown_route(self):
        self.assertEqual(self.client.get("/").status_code, 200)
        for name, expected in (("potable", 1), ("non-potable", 0)):
            sample = self.client.get(f"/api/sample?predicted={name}").get_json()
            self.assertEqual(set(sample["readings"]), set(KEYS))
            self.assertEqual(self.client.post("/api/predict", json=sample["readings"]).get_json()["prediction"], expected)
        self.assertIn("error", self.client.get("/api/nothing").get_json())


if __name__ == "__main__":
    unittest.main()
