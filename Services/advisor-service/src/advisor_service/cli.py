"""Command-line front of the advisor, run by the trade API once per request.

    stdin:  {"holdings": [{"symbol", "quantity", "averageCost", "lastPrice"}], "cash", "targetReturn"}
    stdout: the advice JSON (advisor.build_advice)

Exit codes: 0 with the advice on stdout; 2 with {"errorCode": "ADV-400",
"message"} on stdout for invalid input; 1 for anything else, with the
traceback on stderr. The trade API (order-service, advisor package) treats
any non-zero exit as ADV-503.
"""

from __future__ import annotations

import json
import sys

from .advisor import Holding, build_advice
from .candles import load_all_candles

MAX_HOLDINGS = 200


class ValidationError(ValueError):
    pass


def parse_request(body: object) -> tuple[list[Holding], float, float]:
    if not isinstance(body, dict):
        raise ValidationError("Body must be a JSON object.")
    raw_holdings = body.get("holdings")
    if not isinstance(raw_holdings, list) or len(raw_holdings) > MAX_HOLDINGS:
        raise ValidationError(f"holdings must be a list of at most {MAX_HOLDINGS} items.")
    holdings = []
    for item in raw_holdings:
        if not isinstance(item, dict):
            raise ValidationError("Each holding must be an object.")
        symbol = item.get("symbol")
        quantity = item.get("quantity")
        average_cost = item.get("averageCost")
        last_price = item.get("lastPrice")
        if not isinstance(symbol, str) or not symbol.strip() or len(symbol) > 12:
            raise ValidationError("Each holding needs a symbol.")
        if not _number(quantity) or quantity < 0:
            raise ValidationError(f"{symbol}: quantity must be a non-negative number.")
        if not _number(average_cost) or average_cost < 0:
            raise ValidationError(f"{symbol}: averageCost must be a non-negative number.")
        if last_price is not None and (not _number(last_price) or last_price < 0):
            raise ValidationError(f"{symbol}: lastPrice must be a non-negative number or null.")
        holdings.append(Holding(symbol.strip().upper(), float(quantity), float(average_cost), None if last_price is None else float(last_price)))
    cash = body.get("cash", 0)
    if not _number(cash) or cash < 0:
        raise ValidationError("cash must be a non-negative number.")
    target = body.get("targetReturn", 0.05)
    if not _number(target) or not 0.01 <= target <= 0.30:
        raise ValidationError("targetReturn must be between 0.01 and 0.30.")
    return holdings, float(cash), float(target)


def _number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")


def main() -> int:
    try:
        holdings, cash, target = parse_request(json.load(sys.stdin))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return _invalid("Input is not valid JSON.")
    except ValidationError as err:
        return _invalid(str(err))
    json.dump(build_advice(holdings, cash, load_all_candles(), target), sys.stdout)
    return 0


def _invalid(message: str) -> int:
    json.dump({"errorCode": "ADV-400", "message": message}, sys.stdout)
    return 2
