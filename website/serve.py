"""Public server. Run: python website/serve.py (set PORT to choose the port)."""
import os

from waitress import serve

from app import create_app

if __name__ == "__main__":
    serve(create_app(public=True), host=os.environ.get("HOST", "0.0.0.0"), port=int(os.environ.get("PORT", 8000)), threads=4)
