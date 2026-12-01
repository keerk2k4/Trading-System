import json
import math
import os
import subprocess
import sys
from datetime import date, timedelta
from pathlib import Path

import pytest

from advisor_service import advisor
from advisor_service.advisor import MAX_WEIGHT, Holding, build_advice, chance
from advisor_service.fundamentals import analyse_fundamentals, cost_of_equity, dcf_multiple
from advisor_service.cli import ValidationError, parse_request


def series(start, daily_drift, wiggle, phase, days=260):
    """Synthetic daily candles: a drift plus a deterministic wiggle, so every
    symbol has volatility and the symbols are not perfectly correlated."""
    out = []
    close = start
    for i in range(days):
        close *= 1 + daily_drift + wiggle * math.sin(i * 0.9 + phase)
        day = (date(2025, 10, 7) + timedelta(days=i)).isoformat()
        out.append({"date": day, "open": close, "high": close * 1.01, "low": close * 0.99, "close": close, "volume": 1_000_000})
    return out


CANDLES = {
    "NVDA": series(100, 0.003, 0.02, 0),
    "GOOGL": series(150, 0.0015, 0.012, 1),
    "MSFT": series(400, 0.0005, 0.01, 2),
    "TSLA": series(400, -0.002, 0.03, 3),
    "AAPL": series(200, 0.001, 0.012, 4),
}
YEARS = advisor.HORIZON_DAYS / 252


def last(symbol):
    return CANDLES[symbol][-1]["close"]


def analysis(symbol, quote=None):
    symbols = sorted(CANDLES)
    _, returns = advisor._align_returns(symbols, CANDLES)
    market = [sum(returns[s][d] for s in symbols) / len(symbols) for d in range(len(returns[symbols[0]]))]
    return advisor._analyse_stock(symbol, CANDLES[symbol], returns[symbol], market, quote)


class TestFundamentals:
    def test_dcf_reduces_to_gordon_growth(self):
        assert dcf_multiple(0.03, 0.1, 0.03) == pytest.approx(1.03 / 0.07)

    def test_capm_rate_is_bounded(self):
        assert cost_of_equity(1) == pytest.approx(0.0925)
        assert cost_of_equity(-1) == 0.07
        assert cost_of_equity(5) == 0.14

    def test_growth_company_scores_above_a_rich_slow_one(self):
        nvda = analyse_fundamentals("NVDA", 100, 1.2)
        tsla = analyse_fundamentals("TSLA", 100, 1.8)
        assert nvda.score > tsla.score
        assert nvda.peg == pytest.approx(50 / 40)
        assert analyse_fundamentals("XYZ", 100, 1) is None

    def test_independent_of_price_level_so_a_split_changes_nothing(self):
        assert analyse_fundamentals("MSFT", 50, 1).margin_of_safety == pytest.approx(analyse_fundamentals("MSFT", 500, 1).margin_of_safety)


class TestHoldingAdvice:
    def test_prefers_the_live_quote_to_the_last_close(self):
        assert analysis("MSFT", 500).price == 500
        assert analysis("MSFT").price == pytest.approx(last("MSFT"))

    def test_break_even_for_a_holding_at_a_loss(self):
        price = last("TSLA")
        a = analysis("TSLA")
        advice = advisor._advise_holding(Holding("TSLA", 10, price * 2, None), a, 10 * price, 5000, 0.05, YEARS, None)
        assert "rise 100.0%" in advice.reasons[0]  # down 50% needs +100%
        assert advice.goal_probability < 0.05

    def test_exits_a_weak_loser(self):
        price = last("TSLA")
        a = analysis("TSLA")
        advice = advisor._advise_holding(Holding("TSLA", 10, price * 1.5, None), a, 10 * price, 0, 0.05, YEARS, "NVDA")
        if a.composite_score < 40:
            assert advice.action == "EXIT"
            assert advice.quantity_change == -10
            assert any("NVDA" in r for r in advice.reasons)
        else:
            assert advice.action in ("HOLD", "AVERAGE_DOWN")

    def test_trims_over_the_cap_with_a_stop_that_locks_in_the_minimum_profit(self):
        price = last("NVDA")
        a = analysis("NVDA")
        invested = 100 * price + last("MSFT")
        advice = advisor._advise_holding(Holding("NVDA", 100, price / 2, None), a, invested, 0, 0.05, YEARS, None)
        assert advice.weight > MAX_WEIGHT
        assert advice.action in ("TRIM", "TAKE_PROFIT")
        assert advice.quantity_change < 0
        assert price / 2 * 1.05 - 0.01 <= advice.stop_loss < price


class TestBuildAdvice:
    def test_analyses_holdings_with_candles_and_names_the_rest(self):
        result = build_advice([Holding("NVDA", 10, 100, None), Holding("ZZZZ", 1, 5, 6)], 1000, CANDLES, 0.05)
        assert [h["symbol"] for h in result["holdings"]] == ["NVDA"]
        assert "ZZZZ" in result["summary"][-1]

    def test_returns_only_what_the_screen_shows(self):
        result = build_advice([Holding("NVDA", 50, 100, None), Holding("MSFT", 5, 300, None)], 2000, CANDLES, 0.05)
        assert set(result) == {"targetReturn", "horizonDays", "status", "summary", "holdings"}
        for h in result["holdings"]:
            assert set(h) == {"symbol", "action", "actionLabel", "instruction", "reasons"}
            assert h["reasons"]
            assert (h["instruction"] is None) == (h["action"] == "HOLD")
        json.dumps(result)  # serialisable

    def test_summary_at_a_loss_talks_about_getting_back_to_cost(self):
        result = build_advice([Holding("TSLA", 10, last("TSLA") * 2, None)], 5000, CANDLES, 0.05)
        assert result["status"] == "loss"
        assert "get back to what you paid" in result["summary"][0]

    def test_is_deterministic(self):
        args = ([Holding("GOOGL", 3, 120, None)], 100, CANDLES, 0.08)
        assert build_advice(*args) == build_advice(*args)

    def test_suggests_ideas_when_nothing_is_held(self):
        result = build_advice([], 10000, CANDLES, 0.05)
        assert result["status"] == "empty"
        assert result["holdings"] == []
        assert "no holdings" in result["summary"][0]


def test_chance_never_shows_false_certainty():
    assert chance(0) == "under 1%"
    assert chance(1) == "over 99%"
    assert chance(0.444) == "44%"


class TestCli:
    def test_parses_a_valid_request(self):
        holdings, cash, target = parse_request(
            {"holdings": [{"symbol": "aapl", "quantity": 2, "averageCost": 100, "lastPrice": None}], "cash": 50, "targetReturn": 0.1}
        )
        assert holdings == [Holding("AAPL", 2, 100, None)]
        assert (cash, target) == (50, 0.1)

    @pytest.mark.parametrize("body", [
        [],
        {"holdings": "x"},
        {"holdings": [{"symbol": "", "quantity": 1, "averageCost": 1}]},
        {"holdings": [{"symbol": "A", "quantity": -1, "averageCost": 1}]},
        {"holdings": [{"symbol": "A", "quantity": True, "averageCost": 1}]},
        {"holdings": [], "targetReturn": 0.9},
        {"holdings": [], "cash": -1},
    ])
    def test_rejects_invalid_requests(self, body):
        with pytest.raises(ValidationError):
            parse_request(body)

    @staticmethod
    def run_cli(stdin, tmp_path):
        """Runs `python -m advisor_service` as the trade API does, on synthetic candles."""
        for symbol, candles in CANDLES.items():
            (tmp_path / f"{symbol}.json").write_text(json.dumps({"data": {"symbol": symbol, "candles": candles}}))
        src = Path(__file__).resolve().parents[1] / "src"
        env = {**os.environ, "PYTHONPATH": str(src), "ADVISOR_CANDLES_DIR": str(tmp_path)}
        return subprocess.run([sys.executable, "-m", "advisor_service"], input=stdin, capture_output=True, text=True, env=env, timeout=60)

    def test_prints_the_advice(self, tmp_path):
        body = {"holdings": [{"symbol": "NVDA", "quantity": 10, "averageCost": 100, "lastPrice": None}], "cash": 0, "targetReturn": 0.05}
        result = self.run_cli(json.dumps(body), tmp_path)
        assert result.returncode == 0, result.stderr
        assert json.loads(result.stdout)["holdings"][0]["symbol"] == "NVDA"

    def test_reports_invalid_input_with_exit_code_2(self, tmp_path):
        result = self.run_cli("{not json", tmp_path)
        assert result.returncode == 2
        assert json.loads(result.stdout)["errorCode"] == "ADV-400"
