"""Fundamental data and fundamental analysis for the advisor.

The platform has no fundamentals feed: Fauxnance serves quotes and candles
only. FUNDAMENTALS is therefore a static, approximate snapshot for the eight
instruments with saved candles. It is for demonstration, not investment
research; replace it with a provider (and an ETL job) before relying on it.

Per-share figures would break on a stock split, so cash flow is held as a
yield (free cash flow / market capitalisation) and the DCF is computed per
unit of today's price. That keeps the snapshot valid at any price level.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .advisor_math import clamp


@dataclass(frozen=True)
class Fundamentals:
    symbol: str
    name: str
    sector: str
    pe: float  # trailing price / earnings
    pb: float  # price / book value
    eps_growth_pct: float  # expected annual EPS growth, per cent
    roe_pct: float  # return on equity, per cent
    debt_to_equity: float
    fcf_yield_pct: float  # free cash flow / market capitalisation, per cent
    fcf_growth_pct: float  # expected FCF growth for the next five years, per cent
    dividend_yield_pct: float
    piotroski: int  # 0 to 9
    altman_z: float  # > 3 safe, 1.8 to 3 grey, < 1.8 distress


FUNDAMENTALS: dict[str, Fundamentals] = {
    f.symbol: f
    for f in [
        Fundamentals("AAPL", "Apple", "Technology hardware", 34, 50, 10, 150, 1.5, 2.8, 6, 0.4, 7, 8.5),
        Fundamentals("AMZN", "Amazon", "Consumer / cloud", 33, 7, 22, 24, 0.4, 1.0, 20, 0, 6, 6),
        Fundamentals("GOOGL", "Alphabet", "Communication services", 25, 8, 18, 33, 0.1, 2.6, 10, 0.3, 8, 12),
        Fundamentals("META", "Meta Platforms", "Communication services", 27, 9, 15, 35, 0.25, 2.8, 8, 0.3, 7, 10),
        Fundamentals("MSFT", "Microsoft", "Software", 36, 11, 14, 33, 0.2, 2.0, 11, 0.7, 7, 9),
        Fundamentals("NFLX", "Netflix", "Communication services", 45, 18, 25, 40, 0.6, 2.0, 15, 0, 7, 7),
        Fundamentals("NVDA", "NVIDIA", "Semiconductors", 50, 45, 40, 100, 0.1, 1.7, 25, 0.02, 8, 40),
        Fundamentals("TSLA", "Tesla", "Automobiles", 180, 15, 10, 8, 0.15, 0.5, 10, 0, 4, 15),
    ]
}

# Assumptions of the discount rate and the DCF.
RISK_FREE_RATE = 0.0425
EQUITY_RISK_PREMIUM = 0.05
TERMINAL_GROWTH = 0.03


def cost_of_equity(stock_beta: float) -> float:
    """CAPM cost of equity, r = rf + beta x ERP, held within 7% to 14%."""
    return clamp(RISK_FREE_RATE + stock_beta * EQUITY_RISK_PREMIUM, 0.07, 0.14)


def dcf_multiple(growth: float, discount_rate: float, terminal_growth: float = TERMINAL_GROWTH) -> float:
    """Two-stage discounted cash flow, per unit of today's free cash flow:
    years 1-5 grow at g1, years 6-10 fade linearly to the terminal rate gT, and
    the terminal value is FCF_10 (1 + gT) / (r - gT) (Gordon growth).

        V / FCF_0 = sum_{t=1..10} FCF_t / (1 + r)^t + TV / (1 + r)^10
    """
    r = max(discount_rate, terminal_growth + 0.01)
    fcf = 1.0
    value = 0.0
    for t in range(1, 11):
        g = growth if t <= 5 else growth + (terminal_growth - growth) * (t - 5) / 5
        fcf *= 1 + g
        value += fcf / (1 + r) ** t
    terminal = fcf * (1 + terminal_growth) / (r - terminal_growth)
    return value + terminal / (1 + r) ** 10


@dataclass(frozen=True)
class FundamentalAnalysis:
    fundamentals: Fundamentals
    peg: float | None  # P/E divided by EPS growth; None when growth is not positive
    discount_rate: float
    intrinsic_value: float  # DCF value per share at today's price
    margin_of_safety: float  # (intrinsic - price) / intrinsic
    altman_zone: str  # safe | grey | distress
    score: int  # 0 to 100, higher is healthier and cheaper


def analyse_fundamentals(symbol: str, price: float, stock_beta: float) -> FundamentalAnalysis | None:
    f = FUNDAMENTALS.get(symbol.upper())
    if f is None or price <= 0:
        return None
    peg = f.pe / f.eps_growth_pct if f.eps_growth_pct > 0 else None
    discount_rate = cost_of_equity(stock_beta)
    growth = clamp(f.fcf_growth_pct / 100, -0.05, 0.25)
    intrinsic_value = price * (f.fcf_yield_pct / 100) * dcf_multiple(growth, discount_rate)
    margin_of_safety = (intrinsic_value - price) / intrinsic_value if intrinsic_value > 0 else -1.0
    altman_zone = "safe" if f.altman_z > 3 else "grey" if f.altman_z >= 1.8 else "distress"

    # Each part scored 0-100, then weighted.
    if peg is None:
        peg_score = 0.0
    elif peg <= 1:
        peg_score = 100.0
    elif peg >= 3:
        peg_score = 0.0
    else:
        peg_score = 100 * (1 - (peg - 1) / 2)
    mos_score = clamp((margin_of_safety + 0.5) / 0.7 * 100, 0, 100)  # -50% -> 0, +20% -> 100
    roe_score = clamp(f.roe_pct / 25 * 100, 0, 100)
    if f.debt_to_equity <= 0.5:
        leverage_score = 100.0
    elif f.debt_to_equity >= 2:
        leverage_score = 0.0
    else:
        leverage_score = 100 * (1 - (f.debt_to_equity - 0.5) / 1.5)
    piotroski_score = f.piotroski / 9 * 100
    altman_score = {"safe": 100.0, "grey": 50.0, "distress": 0.0}[altman_zone]
    score = (
        0.25 * peg_score
        + 0.20 * mos_score
        + 0.15 * roe_score
        + 0.10 * leverage_score
        + 0.20 * piotroski_score
        + 0.10 * altman_score
    )
    return FundamentalAnalysis(f, peg, discount_rate, intrinsic_value, margin_of_safety, altman_zone, math.floor(score + 0.5))
