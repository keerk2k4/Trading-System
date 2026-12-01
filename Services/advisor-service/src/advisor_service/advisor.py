"""The portfolio advisor: analyses each holding three ways and recommends what
to do with it over the next three months.

 1. Technical: trend (SMA 50/200), momentum (RSI, MACD, 3-month change),
    volatility (Bollinger %B, ATR), volume (OBV) and support/resistance.
 2. Fundamental: PEG, a two-stage DCF with a CAPM discount rate, ROE,
    leverage, Piotroski and Altman scores (fundamentals.py).
 3. Strategic: volatility, Sharpe, beta, drawdown, correlation, concentration
    (HHI), a correlated Monte Carlo of the next three months, and a long-only
    maximum-Sharpe rebalance.

All of the numbers stay here. build_advice returns only what the customer
reads: a short summary and, per holding, the action and the reasons for it in
plain language. ADVISOR_MATH.md explains every formula and threshold.

Nothing here can promise a profit. Every figure is a model estimate from a
year of prices and a static fundamentals snapshot; the screen says so.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Sequence

from . import advisor_math as m
from .fundamentals import EQUITY_RISK_PREMIUM, RISK_FREE_RATE, FundamentalAnalysis, analyse_fundamentals

HORIZON_DAYS = 63  # three months of trading days
MAX_WEIGHT = 0.35
IDEA_SCORE = 55
SIMULATION_PATHS = 4000
OPTIMISER_CANDIDATES = 6000
SEED = 20261007

ACTION_LABELS = {
    "BUY_MORE": "Buy more",
    "AVERAGE_DOWN": "Average down",
    "HOLD": "Hold",
    "TRIM": "Trim",
    "TAKE_PROFIT": "Take profit",
    "EXIT": "Exit",
}


@dataclass(frozen=True)
class Holding:
    symbol: str
    quantity: float
    average_cost: float
    # The latest quote; None falls back to the last saved close.
    last_price: float | None


@dataclass
class Technicals:
    sma50: float | None
    sma200: float | None
    rsi14: float | None
    macd: m.Macd | None
    bollinger: m.Bollinger | None
    atr14: float | None
    support: float | None
    resistance: float | None
    obv_slope: float | None
    momentum3m: float | None
    trend: str  # up | down | sideways
    score: int


@dataclass
class Risk:
    volatility: float
    beta: float
    sharpe: float
    max_drawdown: float
    score: int


@dataclass
class StockAnalysis:
    symbol: str
    price: float
    technical: Technicals
    fundamental: FundamentalAnalysis | None
    risk: Risk
    composite_score: int
    expected_return: float  # annual, used by every forecast


@dataclass
class HoldingAdvice:
    symbol: str
    action: str
    quantity_change: int
    market_value: float
    weight: float
    stop_loss: float
    # Chance of being at the goal price (cost when at a loss, cost + target otherwise) in three months.
    goal_probability: float
    reasons: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------


def build_advice(holdings: Sequence[Holding], cash: float, candles_by_symbol: dict[str, list[dict]], target_return: float) -> dict:
    """The advice for a portfolio, as the JSON the screen renders."""
    years = HORIZON_DAYS / m.TRADING_DAYS
    symbols = sorted(s for s, c in candles_by_symbol.items() if len(c) > 30)
    dates, returns = _align_returns(symbols, candles_by_symbol)
    market = [m.mean([returns[s][d] for s in symbols]) for d in range(len(dates))]

    quotes = {h.symbol.upper(): h.last_price for h in holdings}
    analyses = {
        s: _analyse_stock(s, candles_by_symbol[s], returns[s], market, quotes.get(s))
        for s in symbols
    }

    held = [Holding(h.symbol.upper(), h.quantity, h.average_cost, h.last_price) for h in holdings if h.quantity > 0]
    analysable = [h for h in held if h.symbol in analyses]
    unanalysed = [h.symbol for h in held if h.symbol not in analyses]

    invested = sum(h.quantity * analyses[h.symbol].price for h in analysable)
    cost_basis = sum(h.quantity * h.average_cost for h in analysable)
    unrealised_pct = 0.0 if cost_basis == 0 else (invested - cost_basis) / cost_basis
    status = "empty" if not analysable else _status(unrealised_pct)
    goal_return = m.required_gain_to_recover(-unrealised_pct) if status == "loss" else target_return

    held_symbols = {h.symbol for h in analysable}
    ideas = sorted(
        (a for a in analyses.values() if a.symbol not in held_symbols and a.composite_score >= IDEA_SCORE),
        key=lambda a: -a.composite_score,
    )
    switch_to = ideas[0].symbol if ideas else None

    advice = sorted(
        (_advise_holding(h, analyses[h.symbol], invested, cash, target_return, years, switch_to) for h in analysable),
        key=lambda a: -a.market_value,
    )

    current = optimised = None
    effective_holdings = None
    new_buys: list[str] = []
    if advice:
        held_list = [a.symbol for a in advice]
        weights = [a.weight for a in advice]
        effective_holdings = 1 / m.herfindahl(weights)
        current = _simulate(held_list, weights, analyses, returns, years, [goal_return, target_return])

        # Optimise over every analysable instrument except those the advice says to sell outright.
        exits = {a.symbol for a in advice if a.action in ("EXIT", "TAKE_PROFIT")}
        universe = [s for s in symbols if s not in exits and (s in held_symbols or analyses[s].composite_score >= IDEA_SCORE)]
        if universe:
            optimum = m.max_sharpe_portfolio(
                [analyses[s].expected_return for s in universe],
                [[m.covariance(returns[a], returns[b]) * m.TRADING_DAYS for b in universe] for a in universe],
                RISK_FREE_RATE,
                MAX_WEIGHT,
                OPTIMISER_CANDIDATES,
                SEED,
            )
            # Half-way from today's weights to the optimum; exits go to zero.
            current_weight = dict(zip(held_list, weights))
            optimal = dict(zip(universe, optimum.weights))
            names = sorted(set(universe) | set(held_list))
            raw = {s: 0.0 if s in exits else 0.5 * current_weight.get(s, 0.0) + 0.5 * optimal.get(s, 0.0) for s in names}
            total = sum(raw.values()) or 1.0
            target_weights = {s: w / total for s, w in raw.items() if w > 0.001}
            optimised = _simulate(list(target_weights), list(target_weights.values()), analyses, returns, years, [goal_return, target_return])
            # New positions worth at least 1% of the portfolio and one share.
            new_buys = [
                s for s, w in target_weights.items()
                if s not in held_symbols and w * invested >= max(0.01 * invested, analyses[s].price)
            ]

    summary = _summarise(status, unrealised_pct, goal_return, target_return, current, optimised, advice,
                         effective_holdings, new_buys, ideas, unanalysed)
    return {
        "targetReturn": target_return,
        "horizonDays": HORIZON_DAYS,
        "status": status,
        "summary": summary,
        "holdings": [
            {
                "symbol": a.symbol,
                "action": a.action,
                "actionLabel": ACTION_LABELS[a.action],
                "instruction": _instruction(a.quantity_change),
                "reasons": a.reasons,
            }
            for a in advice
        ],
    }


# ---------------------------------------------------------------------------
# Per instrument
# ---------------------------------------------------------------------------


def _analyse_stock(symbol: str, candles: list[dict], aligned_returns: list[float], market: list[float], quote: float | None) -> StockAnalysis:
    closes = [c["close"] for c in candles]
    price = quote if quote is not None and quote > 0 else closes[-1]
    technical = analyse_technicals(candles, price)
    own_returns = m.simple_returns(closes)
    stock_beta = m.beta(aligned_returns, market)
    risk = _analyse_risk(own_returns, closes, stock_beta)
    fundamental = analyse_fundamentals(symbol, price, stock_beta)

    # Without fundamentals the composite re-weights the other two.
    if fundamental is not None:
        composite = 0.40 * fundamental.score + 0.35 * technical.score + 0.25 * risk.score
    else:
        composite = (0.35 * technical.score + 0.25 * risk.score) / 0.6
    composite_score = _round(composite)

    # Blend history with CAPM so one good year is not projected forward unchanged.
    historical = m.mean(own_returns) * m.TRADING_DAYS
    capm = RISK_FREE_RATE + stock_beta * EQUITY_RISK_PREMIUM
    tilt = (composite_score - 50) / 50 * 0.04
    expected_return = m.clamp(0.5 * historical + 0.5 * capm + tilt, -0.30, 0.40)

    return StockAnalysis(symbol, price, technical, fundamental, risk, composite_score, expected_return)


def analyse_technicals(candles: list[dict], price: float) -> Technicals:
    closes = [c["close"] for c in candles]
    sma50 = m.sma(closes, 50)
    sma200 = m.sma(closes, 200)
    rsi14 = m.rsi(closes, 14)
    macd = m.macd(closes)
    bands = m.bollinger(closes)
    levels = m.support_resistance(candles, 60)
    obv = m.obv_slope(candles, 20)
    momentum3m = m.momentum(closes, HORIZON_DAYS)

    # Points per signal, out of 90, scaled to 0-100 (ADVISOR_MATH.md, section 2).
    points = 0
    if sma50 is not None and price > sma50:
        points += 15
    if sma50 is not None and sma200 is not None and sma50 > sma200:
        points += 15
    if macd is not None and macd.histogram > 0:
        points += 15
    if rsi14 is not None:
        points += 3 if rsi14 >= 70 else 15 if rsi14 >= 60 else 10 if rsi14 >= 40 else 7 if rsi14 >= 30 else 10
    if bands is not None:
        b = bands.percent_b
        points += 3 if b > 1 else 7 if b < 0 else 6 if b > 0.8 else 10
    if obv is not None and obv > 0:
        points += 10
    if momentum3m is not None and momentum3m > 0:
        points += 10

    if sma50 is None or sma200 is None:
        trend = "sideways"
    elif price > sma50 > sma200:
        trend = "up"
    elif price < sma50 < sma200:
        trend = "down"
    else:
        trend = "sideways"

    return Technicals(
        sma50, sma200, rsi14, macd, bands, m.atr(candles, 14),
        levels[0] if levels else None, levels[1] if levels else None,
        obv, momentum3m, trend, _round(points / 90 * 100),
    )


def _analyse_risk(returns: list[float], closes: list[float], stock_beta: float) -> Risk:
    volatility = m.annualised_volatility(returns)
    sharpe = m.sharpe_ratio(returns, RISK_FREE_RATE)
    drawdown = m.max_drawdown(closes)
    vol_score = m.clamp((0.6 - volatility) / 0.4 * 100, 0, 100)  # 20% -> 100, 60% -> 0
    dd_score = m.clamp((0.5 - drawdown) / 0.4 * 100, 0, 100)  # 10% -> 100, 50% -> 0
    sharpe_score = m.clamp((sharpe + 0.5) / 2 * 100, 0, 100)  # -0.5 -> 0, 1.5 -> 100
    return Risk(volatility, stock_beta, sharpe, drawdown, _round((vol_score + dd_score + sharpe_score) / 3))


def _advise_holding(
    holding: Holding,
    analysis: StockAnalysis,
    invested: float,
    cash: float,
    target_return: float,
    years: float,
    switch_to: str | None,
) -> HoldingAdvice:
    price = analysis.price
    t = analysis.technical
    score = analysis.composite_score
    market_value = holding.quantity * price
    cost_basis = holding.quantity * holding.average_cost
    unrealised_pct = 0.0 if cost_basis == 0 else (market_value - cost_basis) / cost_basis
    weight = 0.0 if invested == 0 else market_value / invested
    status = _status(unrealised_pct)
    atr14 = t.atr14 if t.atr14 is not None else price * 0.03
    rsi14 = t.rsi14 if t.rsi14 is not None else 50.0
    percent_b = t.bollinger.percent_b if t.bollinger is not None else 0.5
    near_support = t.support is not None and price <= t.support * 1.05
    overbought = rsi14 >= 70 or percent_b > 1
    target = _pct(target_return, 0)

    # Shares that can be added without breaching the weight cap, using more than half the cash, or more than doubling.
    max_add = max(0, math.floor(min(
        (MAX_WEIGHT * invested - market_value) / ((1 - MAX_WEIGHT) * price),
        0.5 * cash / price,
        holding.quantity,
    )))

    action = "HOLD"
    quantity_change = 0
    stop_loss = price - 2 * atr14
    reasons: list[str] = []

    if status == "loss":
        break_even_gain = m.required_gain_to_recover(-unrealised_pct)
        reasons.append(
            f"You are down {_pct(-unrealised_pct)} on this stock; it needs to rise {_pct(break_even_gain)} "
            f"to get back to what you paid ({_money(holding.average_cost)} a share)."
        )
        if score < 40:
            action = "EXIT"
            quantity_change = -int(holding.quantity)
            reasons.append(_quality(score))
            reasons.append("Sell it: your money is more likely to recover in another stock than in this one.")
            if switch_to:
                reasons.append(f"Consider moving the money to {switch_to}, the strongest stock you do not own.")
        elif score >= 60 and (rsi14 < 40 or percent_b < 0.2 or near_support) and max_add >= 1:
            action = "AVERAGE_DOWN"
            quantity_change = max_add
            new_average = (cost_basis + max_add * price) / (holding.quantity + max_add)
            reasons.append(_quality(score))
            reasons.append(
                f"The price looks temporarily weak. Buying {_shares(max_add)} more lowers your average cost to "
                f"{_money(new_average)}, so it only needs to rise {_pct(new_average / price - 1)} to break even."
            )
            reasons.append("Only do this with money you can leave invested for a while.")
        else:
            reasons.append(_quality(score))
            reasons.append(
                "Hold, but wait for the price to settle before buying more."
                if score >= 60
                else "Hold for now, and review the position if the stop-loss is reached."
            )
        reasons.append(f"Set a stop-loss at {_money(stop_loss)} to limit the damage if the price keeps falling.")
        goal = holding.average_cost
        probability = m.probability_above(price, goal, analysis.expected_return, analysis.risk.volatility, years)
        reasons.append(f"Chance it is back to your cost within three months: {chance(probability)}.")
    else:
        min_profit_price = holding.average_cost * (1 + target_return)
        # Trailing stop: lock in the minimum profit when the price allows, otherwise protect break-even.
        floor = min_profit_price if price > min_profit_price else holding.average_cost
        if status == "profit" and floor < price:
            stop_loss = max(stop_loss, floor)
        if status == "profit":
            reasons.append(f"You are up {_pct(unrealised_pct)} on this stock.")
        reasons.append(_quality(score))

        if score < 40:
            action = "TAKE_PROFIT"
            quantity_change = -int(holding.quantity)
            reasons.append("Sell it and keep the gain rather than risk giving it back.")
        elif weight > MAX_WEIGHT or (status == "profit" and overbought):
            action = "TRIM"
            overweight = math.ceil((weight - MAX_WEIGHT) * invested / price) if weight > MAX_WEIGHT else 0
            sell = max(1, min(int(holding.quantity), max(overweight, math.floor(holding.quantity / 3))))
            quantity_change = -sell
            if weight > MAX_WEIGHT:
                reasons.append(
                    f"It makes up {_pct(weight, 0)} of your holdings, more than the {_pct(MAX_WEIGHT, 0)} "
                    "we suggest for any one stock, so too much rides on it."
                )
            if overbought:
                reasons.append("The price has risen quickly and may pull back: sell part and keep the rest.")
            if sell * (price - holding.average_cost) > 0:
                reasons.append(f"Selling {_shares(sell)} locks in about {_money(sell * (price - holding.average_cost))} of profit.")
        elif score >= 70 and t.trend == "up" and rsi14 < 65 and weight < 0.2 and max_add >= 1:
            action = "BUY_MORE"
            quantity_change = max_add
            reasons.append(
                f"It is rising steadily without looking overheated, and buying {_shares(max_add)} more "
                "keeps it within a sensible share of your portfolio."
            )
        else:
            reasons.append("No change needed: keep holding.")

        if status == "profit" and stop_loss >= min_profit_price:
            reasons.append(f"Set a stop-loss at {_money(stop_loss)}: if the price falls to it, you still keep at least {target} profit.")
        else:
            reasons.append(f"Set a stop-loss at {_money(stop_loss)} to protect the position if the price turns.")
        probability = m.probability_above(price, min_profit_price, analysis.expected_return, analysis.risk.volatility, years)
        reasons.append(f"Chance it is at least {target} above your cost in three months: {chance(probability)}.")

    return HoldingAdvice(holding.symbol, action, quantity_change, market_value, weight, max(stop_loss, 0.0), probability, reasons)


# ---------------------------------------------------------------------------
# Portfolio summary
# ---------------------------------------------------------------------------


def _summarise(
    status: str,
    unrealised_pct: float,
    goal_return: float,
    target_return: float,
    current: m.SimulationResult | None,
    optimised: m.SimulationResult | None,
    advice: list[HoldingAdvice],
    effective_holdings: float | None,
    new_buys: list[str],
    ideas: list[StockAnalysis],
    unanalysed: list[str],
) -> list[str]:
    lines: list[str] = []
    target = _pct(target_return, 0)
    if status == "empty" or current is None:
        lines.append("You have no holdings the advisor can analyse yet.")
        if ideas:
            lines.append(f"The strongest stocks to consider: {_join([a.symbol for a in ideas[:3]])}.")
    else:
        if status == "loss":
            lines.append(
                f"Your holdings are down {_pct(-unrealised_pct)} and need to rise {_pct(goal_return)} to get back to what you paid. "
                f"The chance of that within three months is {chance(current.probabilities[0])}"
                + (": a full recovery will most likely take longer, so aim to recover steadily." if current.probabilities[0] < 0.2 else ".")
            )
        else:
            lines.append(f"Your holdings are up {_pct(unrealised_pct)}." if status == "profit" else "Your holdings are about even.")
        lines.append(
            f"Chance of making at least {target} more over the next three months: {chance(current.probabilities[1])}"
            + (f", or {chance(optimised.probabilities[1])} if you follow the suggestions below." if optimised else ".")
        )
        lines.append(
            f"In a bad three months (about 1 in 20), your holdings could lose around {_pct(current.expected_shortfall_95, 0)} of their value."
        )
        actions = [a for a in advice if a.action != "HOLD"]
        if actions:
            lines.append(
                "What to do: "
                + _join([f"{ACTION_LABELS[a.action].lower()} {a.symbol} ({_instruction(a.quantity_change).lower()})" for a in actions])
                + "."
            )
        else:
            lines.append("What to do: nothing right now. Keep holding, with the stop-losses below in place.")
        if effective_holdings is not None and effective_holdings < 3:
            lines.append("Most of your money sits in very few stocks. Spreading it out would lower your risk more than your return.")
        if new_buys:
            lines.append(f"To spread it out, consider adding {_join(new_buys)}.")
    if unanalysed:
        lines.append(f"No price history for {_join(unanalysed)}, so the advisor could not analyse {'it' if len(unanalysed) == 1 else 'them'}.")
    return lines


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _align_returns(symbols: list[str], candles_by_symbol: dict[str, list[dict]]) -> tuple[list[str], dict[str, list[float]]]:
    """Daily returns of each symbol on the dates every symbol traded, so they can be compared."""
    close_maps = [{c["date"]: c["close"] for c in candles_by_symbol[s]} for s in symbols]
    dates = sorted(d for d in (close_maps[0] if close_maps else {}) if all(d in cm for cm in close_maps))
    returns = {s: m.simple_returns([close_maps[i][d] for d in dates]) for i, s in enumerate(symbols)}
    return dates[1:], returns


def _simulate(symbols: list[str], weights: list[float], analyses: dict[str, StockAnalysis],
              returns: dict[str, list[float]], years: float, targets: list[float]) -> m.SimulationResult:
    return m.simulate_portfolio(
        weights=weights,
        mu=[analyses[s].expected_return for s in symbols],
        sigma=[analyses[s].risk.volatility for s in symbols],
        correlation_matrix=[[1.0 if a == b else m.correlation(returns[a], returns[b]) for b in symbols] for a in symbols],
        years=years,
        paths=SIMULATION_PATHS,
        seed=SEED,
        targets=targets,
    )


def _status(unrealised_pct: float) -> str:
    return "loss" if unrealised_pct < -0.005 else "profit" if unrealised_pct > 0.005 else "flat"


def _quality(score: int) -> str:
    if score >= 70:
        return "The company, its price trend and its risk all look strong."
    if score >= 55:
        return "The company, its price trend and its risk look solid overall."
    if score >= 40:
        return "The signals on the company, its price trend and its risk are mixed."
    return "The company, its price trend or its risk now look weak."


def chance(probability: float) -> str:
    """A probability for people: "under 1%" and "over 99%" rather than a falsely certain 0% or 100%."""
    if probability < 0.01:
        return "under 1%"
    if probability > 0.99:
        return "over 99%"
    return f"{_round(probability * 100)}%"


def _instruction(quantity_change: int) -> str | None:
    if quantity_change == 0:
        return None
    return f"{'Buy' if quantity_change > 0 else 'Sell'} {_shares(abs(quantity_change))}"


def _shares(n: int) -> str:
    return f"{n} share" if n == 1 else f"{n} shares"


def _pct(fraction: float, digits: int = 1) -> str:
    return f"{fraction * 100:.{digits}f}%"


def _money(value: float) -> str:
    return f"${value:,.2f}"


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _round(value: float) -> int:
    """Half-up rounding (Python's round() rounds half to even)."""
    return math.floor(value + 0.5)
