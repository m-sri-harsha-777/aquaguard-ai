"""SQLite storage for prediction history and contact messages."""
import sqlite3
from contextlib import closing

from parameters import KEYS

COLUMNS = ", ".join(KEYS)
SCHEMA = f"""
CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    {", ".join(f"{k} REAL NOT NULL" for k in KEYS)},
    prediction INTEGER NOT NULL CHECK (prediction IN (0, 1)),
    score REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    email TEXT NOT NULL,
    message TEXT NOT NULL
);
"""


class Database:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with closing(self._connect()) as db:
            db.executescript(SCHEMA)

    def _connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        return db

    def add_prediction(self, values, prediction, score):
        marks = ", ".join("?" * (len(KEYS) + 2))
        with closing(self._connect()) as db, db:
            db.execute(f"INSERT INTO predictions ({COLUMNS}, prediction, score) VALUES ({marks})",
                       [*(values[k] for k in KEYS), prediction, score])

    def add_message(self, email, message):
        with closing(self._connect()) as db, db:
            db.execute("INSERT INTO messages (email, message) VALUES (?, ?)", (email, message))

    def messages(self):
        with closing(self._connect()) as db:
            return [dict(r) for r in db.execute("SELECT * FROM messages ORDER BY id")]

    def stats(self, history_size=20):
        averages = ", ".join(f"AVG({k}) AS {k}" for k in KEYS)
        with closing(self._connect()) as db:
            total, potable = db.execute(
                "SELECT COUNT(*), COALESCE(SUM(prediction), 0) FROM predictions").fetchone()
            average = dict(db.execute(f"SELECT {averages} FROM predictions").fetchone())
            recent = [dict(r) for r in db.execute(
                "SELECT * FROM predictions ORDER BY id DESC LIMIT ?", (history_size,))]
        return {"total": total, "potable": potable, "non_potable": total - potable,
                "average": average if total else None,
                "latest": {k: recent[0][k] for k in KEYS} if recent else None,
                "history": [{k: r[k] for k in ("id", "created_at", "prediction", "score")}
                            for r in reversed(recent)]}
