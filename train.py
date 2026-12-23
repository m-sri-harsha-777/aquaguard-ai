"""Train and compare water potability models. Run: python train.py"""
import json
import os
from pathlib import Path

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (ConfusionMatrixDisplay, accuracy_score, confusion_matrix,
                             f1_score, precision_score, recall_score, roc_auc_score)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from xgboost import XGBClassifier

ROOT = Path(__file__).parent
OUT = ROOT / "model"
SEED = 42
JOBS = max(1, (os.cpu_count() or 2) // 2)  # leave half the CPU free
UNSAFE_RECALL_TARGET = 0.90  # the app should catch about 90% of unsafe water


def build_models():
    """Median filling and scaling sit inside each pipeline, so test data never leaks in."""
    def pipe(model):
        return make_pipeline(SimpleImputer(strategy="median"), StandardScaler(), model)
    return {
        "Baseline (always unsafe)": pipe(DummyClassifier(strategy="most_frequent")),
        "Logistic Regression": pipe(LogisticRegression(max_iter=1000)),
        "Decision Tree": pipe(DecisionTreeClassifier(
            max_depth=6, min_samples_leaf=10, random_state=SEED)),
        "SVM": pipe(SVC(C=1.0)),
        "Random Forest": pipe(RandomForestClassifier(
            n_estimators=400, min_samples_leaf=2, n_jobs=JOBS, random_state=SEED)),
        "XGBoost": pipe(XGBClassifier(
            n_estimators=250, max_depth=5, learning_rate=0.05, subsample=0.8,
            colsample_bytree=0.8, n_jobs=JOBS, random_state=SEED)),
    }


def scores_for(y, pred, rank_score):
    return {
        "accuracy": accuracy_score(y, pred),
        "f1_safe": f1_score(y, pred, zero_division=0),
        "precision_safe": precision_score(y, pred, zero_division=0),
        "recall_safe": recall_score(y, pred, zero_division=0),
        "recall_unsafe": recall_score(y, pred, pos_label=0),
        "roc_auc": roc_auc_score(y, rank_score),
    }


def main():
    OUT.mkdir(exist_ok=True)
    df = pd.read_csv(ROOT / "data" / "water_potability.csv")
    X, y = df.drop(columns="Potability"), df["Potability"]
    print(f"{len(df)} samples, {y.mean():.0%} safe, {df.duplicated().sum()} duplicates")
    print("Missing values:", X.isna().sum()[lambda s: s > 0].to_dict())

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, stratify=y, random_state=SEED)
    cv = StratifiedKFold(5, shuffle=True, random_state=SEED)

    # Compare models by 5-fold cross-validation on the training data only.
    models, comparison = build_models(), {}
    for name, model in models.items():
        method = "decision_function" if name == "SVM" else "predict_proba"
        s = cross_val_predict(model, X_train, y_train, cv=cv, method=method)
        s, cut = (s, 0) if name == "SVM" else (s[:, 1], 0.5)
        comparison[name] = scores_for(y_train, (s > cut).astype(int), s)
    table = pd.DataFrame(comparison).T
    print("\nCross-validation on training data\n", table.round(3).to_string())

    # The app shows a probability, so choose among models that provide one.
    best = table.drop(index=["SVM", "Baseline (always unsafe)"])["roc_auc"].idxmax()
    model = models[best]
    print("\nChosen for the app:", best)

    # Choose the cut-off from training data only, then use the test set once.
    oof = cross_val_predict(model, X_train, y_train, cv=cv, method="predict_proba")[:, 1]
    threshold = float(np.quantile(oof[y_train == 0], UNSAFE_RECALL_TARGET))
    model.fit(X_train, y_train)
    proba = model.predict_proba(X_test)[:, 1]
    default_pred = (proba > 0.5).astype(int)
    safe_pred = (proba > threshold).astype(int)
    test = {"default_0.5": scores_for(y_test, default_pred, proba),
            "cautious": scores_for(y_test, safe_pred, proba)}
    print(f"\nTest results (cautious cut-off = {threshold:.3f})\n",
          pd.DataFrame(test).T.round(3).to_string())
    print("Confusion matrix, cautious [rows actual, cols predicted; unsafe, safe]\n",
          confusion_matrix(y_test, safe_pred))

    imp = permutation_importance(model, X_test, y_test, scoring="roc_auc",
                                 n_repeats=10, random_state=SEED)
    importance = pd.Series(imp.importances_mean, X.columns).sort_values()
    print("\nImportance (drop in ROC-AUC)\n", importance[::-1].round(3).to_string())

    fig, ax = plt.subplots(figsize=(5, 4))
    ConfusionMatrixDisplay.from_predictions(
        y_test, safe_pred, display_labels=["Unsafe", "Safe"], cmap="Blues", ax=ax, colorbar=False)
    ax.set_title(f"{best} on unseen test data")
    fig.tight_layout(); fig.savefig(OUT / "confusion_matrix.png", dpi=160)

    fig, ax = plt.subplots(figsize=(6, 4))
    ax.barh(importance.index, importance.values, color="#2a78d6")
    ax.set_xlabel("Drop in ROC-AUC when the factor is shuffled")
    ax.set_title("Which factors matter most")
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout(); fig.savefig(OUT / "feature_importance.png", dpi=160)

    joblib.dump(model, OUT / "model.joblib")
    (OUT / "metrics.json").write_text(json.dumps({
        "best_model": best, "threshold": threshold, "cross_validation": comparison,
        "test": test,
        "dataset": {"samples": len(df), "safe": int(y.sum()), "unsafe": int((y == 0).sum()),
                    "train": len(X_train), "test": len(X_test),
                    "missing": {k: int(v) for k, v in X.isna().sum().items() if v}},
        "medians": X_train.median().to_dict(),
        "min": X_train.min().to_dict(), "max": X_train.max().to_dict(),
    }, indent=2))


if __name__ == "__main__":
    main()
