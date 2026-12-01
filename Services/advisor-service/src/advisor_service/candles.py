"""Daily candles for the advisor.

They are the saved market-data responses the frontend already ships under
Frontend/frontend-app/public/candles/{SYMBOL}.json, read once and cached.
ADVISOR_CANDLES_DIR points elsewhere (e.g. in a container).
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

DEFAULT_CANDLES_DIR = Path(__file__).resolve().parents[4] / "Frontend" / "frontend-app" / "public" / "candles"


def candles_dir() -> Path:
    return Path(os.environ.get("ADVISOR_CANDLES_DIR", DEFAULT_CANDLES_DIR))


@lru_cache(maxsize=1)
def load_all_candles(directory: str | None = None) -> dict[str, list[dict]]:
    """Every saved symbol's daily candles, oldest first."""
    folder = Path(directory) if directory else candles_dir()
    result: dict[str, list[dict]] = {}
    for path in sorted(folder.glob("*.json")):
        with path.open(encoding="utf-8") as f:
            body = json.load(f)
        candles = body["data"]["candles"]
        result[path.stem.upper()] = sorted(candles, key=lambda c: c["date"])
    return result
