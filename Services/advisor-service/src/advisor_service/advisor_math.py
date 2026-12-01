"""The mathematics behind the portfolio advisor.

Technical indicators, risk and return statistics, a lognormal price model,
Monte Carlo simulation and a long-only mean-variance search. Every function is
pure and deterministic (the simulations take a seed), so the advice for the
same inputs is the same on every request and in every test.

Conventions: series are oldest first; returns are simple daily returns unless
named log; "annualised" assumes 252 trading days. ADVISOR_MATH.md explains
each formula.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import Sequence

TRADING_DAYS = 252


# ---------------------------------------------------------------------------
# Basic statistics
# ---------------------------------------------------------------------------


def clamp(value: float, low: float, high: float) -> float:
    return min(high, max(low, value))


def mean(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def stdev(values: Sequence[float]) -> float:
    """Sample standard deviation (n - 1)."""
    if len(values) < 2:
        return 0.0
    m = mean(values)
    return math.sqrt(sum((v - m) ** 2 for v in values) / (len(values) - 1))


def covariance(a: Sequence[float], b: Sequence[float]) -> float:
    n = min(len(a), len(b))
    if n < 2:
        return 0.0
    ma = mean(a[:n])
    mb = mean(b[:n])
    return sum((a[i] - ma) * (b[i] - mb) for i in range(n)) / (n - 1)


def correlation(a: Sequence[float], b: Sequence[float]) -> float:
    """Pearson correlation, in [-1, 1]; 0 when either series is flat."""
    sa = stdev(a)
    sb = stdev(b)
    if sa == 0 or sb == 0:
        return 0.0
    return clamp(covariance(a, b) / (sa * sb), -1.0, 1.0)


def percentile(values: Sequence[float], p: float) -> float:
    """Linear-interpolated percentile, p in [0, 1]."""
    if not values:
        return 0.0
    ordered = sorted(values)
    index = clamp(p, 0.0, 1.0) * (len(ordered) - 1)
    lower = math.floor(index)
    upper = math.ceil(index)
    return ordered[lower] + (ordered[upper] - ordered[lower]) * (index - lower)


def normal_cdf(x: float) -> float:
    """Standard normal cumulative distribution, N(x) = (1 + erf(x / sqrt 2)) / 2."""
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


# ---------------------------------------------------------------------------
# Technical indicators
# ---------------------------------------------------------------------------


def sma(values: Sequence[float], period: int) -> float | None:
    """Simple moving average of the last `period` values; None when there are too few."""
    if period <= 0 or len(values) < period:
        return None
    return mean(values[-period:])


def ema_series(values: Sequence[float], period: int) -> list[float]:
    """Exponential moving average series, k = 2 / (period + 1), seeded with the
    SMA of the first `period` values. Entries before the seed are NaN."""
    out = [math.nan] * len(values)
    if period <= 0 or len(values) < period:
        return out
    k = 2 / (period + 1)
    ema = mean(values[:period])
    out[period - 1] = ema
    for i in range(period, len(values)):
        ema = values[i] * k + ema * (1 - k)
        out[i] = ema
    return out


def rsi(closes: Sequence[float], period: int = 14) -> float | None:
    """Relative Strength Index with Wilder's smoothing:
    RS = average gain / average loss, RSI = 100 - 100 / (1 + RS)."""
    if len(closes) <= period:
        return None
    gain = 0.0
    loss = 0.0
    for i in range(1, period + 1):
        change = closes[i] - closes[i - 1]
        gain += max(change, 0.0)
        loss += max(-change, 0.0)
    gain /= period
    loss /= period
    for i in range(period + 1, len(closes)):
        change = closes[i] - closes[i - 1]
        gain = (gain * (period - 1) + max(change, 0.0)) / period
        loss = (loss * (period - 1) + max(-change, 0.0)) / period
    if loss == 0:
        return 50.0 if gain == 0 else 100.0
    return 100 - 100 / (1 + gain / loss)


@dataclass(frozen=True)
class Macd:
    macd: float
    signal: float
    histogram: float


def macd(closes: Sequence[float], fast: int = 12, slow: int = 26, signal_period: int = 9) -> Macd | None:
    """MACD = EMA(fast) - EMA(slow); signal = EMA(signal_period) of MACD; histogram = MACD - signal."""
    if len(closes) < slow + signal_period:
        return None
    fast_ema = ema_series(closes, fast)
    slow_ema = ema_series(closes, slow)
    line = [fast_ema[i] - slow_ema[i] for i in range(len(closes))][slow - 1:]
    signal = ema_series(line, signal_period)
    return Macd(line[-1], signal[-1], line[-1] - signal[-1])


@dataclass(frozen=True)
class Bollinger:
    middle: float
    upper: float
    lower: float
    # Where the last close sits in the band: 0 at the lower band, 1 at the upper.
    percent_b: float


def bollinger(closes: Sequence[float], period: int = 20, k: float = 2) -> Bollinger | None:
    """Bollinger Bands: SMA(period) +/- k population standard deviations."""
    if len(closes) < period:
        return None
    window = closes[-period:]
    middle = mean(window)
    sd = math.sqrt(sum((v - middle) ** 2 for v in window) / period)
    upper = middle + k * sd
    lower = middle - k * sd
    percent_b = 0.5 if upper == lower else (closes[-1] - lower) / (upper - lower)
    return Bollinger(middle, upper, lower, percent_b)


def atr(candles: Sequence[dict], period: int = 14) -> float | None:
    """Average True Range with Wilder's smoothing;
    TR = max(high - low, |high - prevClose|, |low - prevClose|)."""
    if len(candles) <= period:
        return None
    tr = []
    for i in range(1, len(candles)):
        high = candles[i]["high"]
        low = candles[i]["low"]
        prev_close = candles[i - 1]["close"]
        tr.append(max(high - low, abs(high - prev_close), abs(low - prev_close)))
    value = mean(tr[:period])
    for i in range(period, len(tr)):
        value = (value * (period - 1) + tr[i]) / period
    return value


def support_resistance(candles: Sequence[dict], lookback: int = 60) -> tuple[float, float] | None:
    """Support and resistance as the lowest low and highest high of the last `lookback` bars."""
    if not candles:
        return None
    window = candles[-lookback:]
    return min(c["low"] for c in window), max(c["high"] for c in window)


def linear_slope(values: Sequence[float]) -> float:
    """Least-squares slope of y against x = 0, 1, 2, ..."""
    n = len(values)
    if n < 2:
        return 0.0
    mx = (n - 1) / 2
    my = mean(values)
    num = sum((i - mx) * (values[i] - my) for i in range(n))
    den = sum((i - mx) ** 2 for i in range(n))
    return num / den


def obv_slope(candles: Sequence[dict], lookback: int = 20) -> float | None:
    """On-Balance Volume trend: the least-squares slope of OBV over the last
    `lookback` bars, scaled by average volume. Positive means volume is flowing
    in on up days. None when volume is missing."""
    if len(candles) < lookback + 1 or any(c.get("volume") is None for c in candles):
        return None
    obv = [0.0]
    for i in range(1, len(candles)):
        change = candles[i]["close"] - candles[i - 1]["close"]
        direction = (change > 0) - (change < 0)
        obv.append(obv[-1] + direction * candles[i]["volume"])
    avg_volume = mean([c["volume"] for c in candles[-lookback:]])
    return 0.0 if avg_volume == 0 else linear_slope(obv[-lookback:]) / avg_volume


def momentum(closes: Sequence[float], days: int) -> float | None:
    """Fractional change over the last `days` bars."""
    if len(closes) <= days:
        return None
    start = closes[-1 - days]
    return None if start == 0 else closes[-1] / start - 1


# ---------------------------------------------------------------------------
# Returns and risk
# ---------------------------------------------------------------------------


def simple_returns(closes: Sequence[float]) -> list[float]:
    return [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]


def annualised_volatility(daily_returns: Sequence[float]) -> float:
    """Daily standard deviation x sqrt(252)."""
    return stdev(daily_returns) * math.sqrt(TRADING_DAYS)


def sharpe_ratio(daily_returns: Sequence[float], risk_free: float) -> float:
    """(annualised return - risk-free) / annualised volatility."""
    vol = annualised_volatility(daily_returns)
    return 0.0 if vol == 0 else (mean(daily_returns) * TRADING_DAYS - risk_free) / vol


def sortino_ratio(daily_returns: Sequence[float], risk_free: float) -> float:
    """Like Sharpe, but divides by the downside deviation only."""
    daily_rf = risk_free / TRADING_DAYS
    downside = [min(r - daily_rf, 0.0) for r in daily_returns]
    dd = math.sqrt(mean([d * d for d in downside])) * math.sqrt(TRADING_DAYS)
    return 0.0 if dd == 0 else (mean(daily_returns) * TRADING_DAYS - risk_free) / dd


def max_drawdown(closes: Sequence[float]) -> float:
    """Largest peak-to-trough fall, as a positive fraction (0.25 = a 25% drawdown)."""
    peak = -math.inf
    worst = 0.0
    for close in closes:
        peak = max(peak, close)
        worst = max(worst, 1 - close / peak if peak > 0 else 0.0)
    return worst


def beta(asset_returns: Sequence[float], market_returns: Sequence[float]) -> float:
    """Beta = Cov(asset, market) / Var(market)."""
    variance = covariance(market_returns, market_returns)
    return 1.0 if variance == 0 else covariance(asset_returns, market_returns) / variance


def historical_var(returns: Sequence[float], confidence: float = 0.95) -> float:
    """Historical Value at Risk: the loss not exceeded with the given confidence, as a positive fraction."""
    return max(0.0, -percentile(returns, 1 - confidence))


def herfindahl(weights: Sequence[float]) -> float:
    """Herfindahl-Hirschman index: sum of w^2. 1 / HHI is the effective number of holdings."""
    total = sum(weights)
    return 0.0 if total == 0 else sum((w / total) ** 2 for w in weights)


def required_gain_to_recover(loss_fraction: float) -> float:
    """Gain needed to recover a loss: L / (1 - L). A 20% loss needs a 25% gain."""
    if loss_fraction <= 0:
        return 0.0
    return math.inf if loss_fraction >= 1 else loss_fraction / (1 - loss_fraction)


# ---------------------------------------------------------------------------
# Price model: geometric Brownian motion
# ---------------------------------------------------------------------------


def probability_above(spot: float, level: float, mu: float, sigma: float, years: float) -> float:
    """Under GBM, ln(S_T / S_0) ~ N((mu - sigma^2 / 2) T, sigma^2 T), so
    P(S_T >= K) = N(d2), d2 = (ln(S_0 / K) + (mu - sigma^2 / 2) T) / (sigma sqrt T)."""
    if level <= 0:
        return 1.0
    if sigma <= 0 or years <= 0:
        return 1.0 if spot * math.exp(mu * years) >= level else 0.0
    d2 = (math.log(spot / level) + (mu - sigma * sigma / 2) * years) / (sigma * math.sqrt(years))
    return normal_cdf(d2)


def median_price(spot: float, mu: float, sigma: float, years: float) -> float:
    """Median GBM price at T: S_0 exp((mu - sigma^2 / 2) T)."""
    return spot * math.exp((mu - sigma * sigma / 2) * years)


# ---------------------------------------------------------------------------
# Simulation
# ---------------------------------------------------------------------------


def cholesky(matrix: Sequence[Sequence[float]]) -> list[list[float]]:
    """Cholesky factor L of a symmetric positive semi-definite matrix (A = L L^T).
    A tiny ridge keeps near-singular correlation matrices factorable."""
    n = len(matrix)
    lower = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i + 1):
            total = matrix[i][j] - sum(lower[i][k] * lower[j][k] for k in range(j))
            if i == j:
                lower[i][j] = math.sqrt(max(total, 1e-10))
            else:
                lower[i][j] = total / lower[j][j]
    return lower


@dataclass(frozen=True)
class SimulationResult:
    expected: float
    median: float
    p5: float
    p95: float
    # Probability of a return at or above each of the input targets, in order.
    probabilities: list[float]
    probability_of_loss: float
    # 95% Value at Risk over the horizon, as a positive fraction.
    value_at_risk_95: float
    # Mean loss in the worst 5% of paths (expected shortfall / CVaR).
    expected_shortfall_95: float


def simulate_portfolio(
    weights: Sequence[float],
    mu: Sequence[float],
    sigma: Sequence[float],
    correlation_matrix: Sequence[Sequence[float]],
    years: float,
    paths: int,
    seed: int,
    targets: Sequence[float],
) -> SimulationResult:
    """Monte Carlo of a buy-and-hold portfolio over the horizon. Each asset ends
    at exp((mu - sigma^2 / 2) T + sigma sqrt(T) Z) of its start, with the Z
    correlated through the Cholesky factor of the correlation matrix; the
    portfolio return is the weighted sum of asset returns."""
    n = len(weights)
    total = sum(weights) or 1.0
    w = [x / total for x in weights]
    lower = cholesky(correlation_matrix)
    rng = random.Random(seed)
    sqrt_t = math.sqrt(years)
    drift = [(mu[i] - sigma[i] ** 2 / 2) * years for i in range(n)]
    outcomes = []
    for _ in range(paths):
        z = [rng.gauss(0.0, 1.0) for _ in range(n)]
        portfolio_return = 0.0
        for i in range(n):
            correlated = sum(lower[i][k] * z[k] for k in range(i + 1))
            growth = math.exp(drift[i] + sigma[i] * sqrt_t * correlated)
            portfolio_return += w[i] * (growth - 1)
        outcomes.append(portfolio_return)

    p5 = percentile(outcomes, 0.05)
    tail = [r for r in outcomes if r <= p5]
    count = len(outcomes)
    return SimulationResult(
        expected=mean(outcomes),
        median=percentile(outcomes, 0.5),
        p5=p5,
        p95=percentile(outcomes, 0.95),
        probabilities=[sum(1 for r in outcomes if r >= t) / count for t in targets],
        probability_of_loss=sum(1 for r in outcomes if r < 0) / count,
        value_at_risk_95=max(0.0, -p5),
        expected_shortfall_95=max(0.0, -mean(tail)),
    )


# ---------------------------------------------------------------------------
# Mean-variance optimisation (Markowitz)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OptimisationResult:
    weights: list[float]
    expected_return: float
    volatility: float
    sharpe: float


def portfolio_stats(weights: Sequence[float], expected_returns: Sequence[float], cov: Sequence[Sequence[float]]) -> tuple[float, float]:
    """E[R_p] = w . mu and sigma_p = sqrt(w^T Sigma w)."""
    n = len(weights)
    expected = sum(weights[i] * expected_returns[i] for i in range(n))
    variance = sum(weights[i] * weights[j] * cov[i][j] for i in range(n) for j in range(n))
    return expected, math.sqrt(max(variance, 0.0))


def cap_weights(weights: Sequence[float], cap: float) -> list[float]:
    """Cap each weight and spread the excess over the uncapped ones, repeating until none exceeds the cap."""
    out = list(weights)
    for _ in range(len(out)):
        excess = sum(max(x - cap, 0.0) for x in out)
        if excess <= 1e-12:
            break
        free = [x < cap for x in out]
        free_total = sum(x for x, f in zip(out, free) if f)
        free_count = sum(free)
        for i in range(len(out)):
            if not free[i]:
                out[i] = cap
            elif free_total == 0:
                out[i] += excess / free_count
            else:
                out[i] += excess * out[i] / free_total
    return out


def max_sharpe_portfolio(
    expected_returns: Sequence[float],
    cov: Sequence[Sequence[float]],
    risk_free: float,
    max_weight: float,
    candidates: int,
    seed: int,
) -> OptimisationResult:
    """Long-only maximum-Sharpe portfolio found by sampling the simplex: random
    weight vectors from a flat Dirichlet (normalised exponentials), capped at
    max_weight, keeping the one with the highest (E[R] - rf) / sigma."""
    n = len(expected_returns)
    rng = random.Random(seed)

    def evaluate(weights: list[float]) -> OptimisationResult:
        expected, volatility = portfolio_stats(weights, expected_returns, cov)
        sharpe = 0.0 if volatility == 0 else (expected - risk_free) / volatility
        return OptimisationResult(weights, expected, volatility, sharpe)

    cap = max(max_weight, 1 / n)
    best = evaluate([1 / n] * n)
    for _ in range(candidates):
        draws = [rng.expovariate(1.0) for _ in range(n)]
        total = sum(draws)
        candidate = evaluate(cap_weights([d / total for d in draws], cap))
        if candidate.sharpe > best.sharpe:
            best = candidate
    return best

