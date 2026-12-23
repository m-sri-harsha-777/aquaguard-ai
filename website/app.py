"""AquaGuard AI website and API.

Run:            python app.py
Read messages:  python app.py --messages
"""
import json
import os
import re
import sqlite3
import sys
from pathlib import Path

from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

from database import Database
from parameters import KEYS, PARAMETERS, validate
from predictor import ModelUnavailable, Predictor
from samples import UnseenSamples

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")

# Only algorithms that also have results in metrics.json are shown on the page.
ALGORITHMS = {
    "Random Forest": ("diagram-3", "Combines the votes of 400 decision trees, each trained on a different random sample."),
    "Decision Tree": ("signpost-split", "Asks a series of yes or no questions about the readings to reach an answer."),
    "Logistic Regression": ("graph-up", "Draws one straight boundary between the classes. A simple starting point."),
    "SVM": ("bounding-box", "Support Vector Machine. Finds the widest curved gap between the two classes."),
    "XGBoost": ("rocket-takeoff", "Builds trees one after another, each correcting the errors of the last."),
}


def outcome_counts(info):
    """How the unseen test samples were classified, worked out from the saved results."""
    d, t = info["dataset"], info["test"]["cautious"]
    potable = round(d["test"] * d["safe"] / d["samples"])
    unsafe = d["test"] - potable
    caught, right = round(unsafe * t["recall_unsafe"]), round(potable * t["recall_safe"])
    return {"unsafe": unsafe, "potable": potable, "caught": caught, "missed": unsafe - caught,
            "right": right, "flagged": potable - right}


def create_app(model_dir=None, database_path=None, public=False):
    """public=True is for free hosting, where stored data is wiped: contact messages are switched off."""
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 32 * 1024
    predictor = Predictor(Path(model_dir or os.environ.get("AQUA_MODEL_DIR") or PROJECT / "model"))
    database = Database(Path(database_path or os.environ.get("AQUA_DB") or HERE / "instance" / "aquaguard.db"))
    samples = UnseenSamples(PROJECT / "data" / "water_potability.csv", predictor)

    def fail(message, status, **extra):
        return jsonify(error=message, **extra), status

    def json_body():
        body = request.get_json(silent=True)
        return body if isinstance(body, dict) else None

    @app.get("/")
    def home():
        site = json.loads((HERE / "site_config.json").read_text(encoding="utf-8"))
        info = predictor.info
        algorithms = [(name, *text, info["cross_validation"][name]) for name, text in ALGORITHMS.items()
                      if name in info["cross_validation"]] if info else []
        return render_template("index.html", site=site, parameters=PARAMETERS, info=info,
                               algorithms=algorithms, public=public, counts=outcome_counts(info) if info else None)

    @app.get("/api/health")
    def health():
        return jsonify(status="ok", model_ready=predictor.ready), 200 if predictor.ready else 503

    @app.post("/api/predict")
    def predict():
        body = json_body()
        if body is None:
            return fail("Send the nine readings as JSON.", 400)
        values, errors = validate(body)
        if errors:
            return fail("Check the highlighted fields.", 422, fields=errors)
        result = predictor.predict(values)
        database.add_prediction(values, result["prediction"], result["score"])
        return jsonify(result)

    @app.post("/api/explore")
    def explore():
        """What-if curve for one reading. Nothing is saved."""
        body = json_body()
        if body is None or body.get("factor") not in KEYS:
            return fail("Send the nine readings and the factor to explore as JSON.", 400)
        values, errors = validate(body)
        if errors:
            return fail("Check the highlighted fields.", 422, fields=errors)
        return jsonify(predictor.explore(values, body["factor"]))

    @app.get("/api/stats")
    def stats():
        info = predictor.info
        return jsonify(**database.stats(),
                       accuracy=info["test"]["cautious"]["accuracy"] if info else None,
                       threshold=info["threshold"] if info else None,
                       typical=info["medians"] if info else None)

    @app.get("/api/sample")
    def sample():
        wanted = {"potable": 1, "non-potable": 0}.get(request.args.get("predicted"))
        chosen = samples.pick(wanted)
        if chosen is None:
            return fail("No sample can be loaded. Check that the dataset and the trained model are in place.", 503)
        return jsonify(chosen)

    @app.post("/api/contact")
    def contact():
        if public:
            return fail("Messages are switched off on the public website.", 404)
        body = json_body()
        if body is None:
            return fail("Send your email and message as JSON.", 400)
        email, message = (str(body.get(k) or "").strip() for k in ("email", "message"))
        errors = {}
        if len(email) > 254 or not EMAIL.fullmatch(email):
            errors["email"] = "Enter a valid email address."
        if not 10 <= len(message) <= 2000:
            errors["message"] = "Write a message of 10 to 2,000 characters."
        if errors:
            return fail("Check the highlighted fields.", 422, fields=errors)
        database.add_message(email, message)
        return jsonify(saved=True), 201

    @app.errorhandler(ModelUnavailable)
    def no_model(_):
        return fail("The trained model isn't loaded, so no prediction was made. "
                    "Run train.py, then restart the server.", 503)

    @app.errorhandler(sqlite3.Error)
    def database_error(error):
        app.logger.error("Database error: %s", error)
        return fail("The database couldn't be reached. Try again.", 500)

    @app.errorhandler(HTTPException)
    def http_error(error):
        return fail(error.description, error.code) if request.path.startswith("/api/") else error

    @app.errorhandler(Exception)
    def unexpected(error):
        app.logger.exception(error)
        return fail("Something went wrong on the server. No prediction was made.", 500)

    app.extensions["aqua_database"] = database
    return app


if __name__ == "__main__":
    application = create_app()
    if "--messages" in sys.argv:
        for m in application.extensions["aqua_database"].messages():
            print(f"{m['created_at']}  {m['email']}\n{m['message']}\n")
    else:
        application.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))
