import math

import pytest

from advisor_service import advisor_math as m


def candle(close, high=None, low=None, volume=1000):
    return {"date": "2026-01-01", "open": close, "high": high if high is not None else close,
            "low": low if low is not None else close, "close": close, "volume": volume}


class TestStatistics:
    def test_sample_standard_deviation(self):
        assert m.stdev([2, 4, 4, 4, 5, 5, 7, 9]) == pytest.approx(2.138, abs=1e-3)

    def test_percentile_interpolates(self):
        assert m.percentile([1, 2, 3, 4, 5], 0.5) == 3
        assert m.percentile([1, 2, 3, 4, 5], 0.25) == 2
        assert m.percentile([0, 10], 0.05) == pytest.approx(0.5)

    def test_correlation_of_perfectly_related_series(self):
        assert m.correlation([1, 2, 3, 4], [2, 4, 6, 8]) == pytest.approx(1)
        assert m.correlation([1, 2, 3, 4], [8, 6, 4, 2]) == pytest.approx(-1)

    def test_normal_cdf_matches_the_table(self):
        assert m.normal_cdf(0) == pytest.approx(0.5)
        assert m.normal_cdf(1.96) == pytest.approx(0.975, abs=1e-3)
        assert m.normal_cdf(-1) == pytest.approx(0.1587, abs=1e-4)


class TestTechnicalIndicators:
    rising = [100 + i for i in range(60)]

    def test_sma(self):
        assert m.sma([1, 2, 3, 4, 5], 2) == 4.5
        assert m.sma([1, 2], 3) is None

    def test_ema_is_seeded_with_an_sma(self):
        ema = m.ema_series([1, 2, 3, 4], 3)
        assert math.isnan(ema[1])
        assert ema[2] == 2
        assert ema[3] == 3  # 4 x 0.5 + 2 x 0.5

    def test_rsi_extremes(self):
        assert m.rsi(self.rising) == 100
        assert m.rsi(list(reversed(self.rising))) < 1
        assert m.rsi([1, 2, 3]) is None

    def test_rsi_near_50_when_gains_equal_losses(self):
        zigzag = [100 if i % 2 == 0 else 101 for i in range(40)]
        assert 45 < m.rsi(zigzag) < 55

    def test_macd_positive_in_an_uptrend(self):
        accelerating = [100 + i * i * 0.05 for i in range(60)]
        value = m.macd(accelerating)
        assert value.macd > 0
        assert value.histogram > 0

    def test_bollinger_places_the_last_close_mid_band(self):
        flat = [99 if i % 2 else 101 for i in range(19)] + [100]
        bands = m.bollinger(flat)
        assert bands.middle == pytest.approx(100, abs=0.1)
        assert bands.upper > bands.middle
        assert bands.percent_b == pytest.approx(0.5, abs=0.05)

    def test_atr_of_a_constant_range(self):
        bars = [candle(100, 101, 99) for _ in range(20)]
        assert m.atr(bars, 14) == pytest.approx(2)

    def test_support_and_resistance(self):
        bars = [candle(10, 12, 8), candle(11, 15, 9), candle(10, 11, 7)]
        assert m.support_resistance(bars) == (7, 15)

    def test_obv_rises_when_volume_comes_in_on_up_days(self):
        bars = [candle(100 + i) for i in range(30)]
        assert m.obv_slope(bars) > 0
        assert m.obv_slope([candle(100, volume=None)] * 30) is None


class TestRisk:
    def test_max_drawdown(self):
        assert m.max_drawdown([100, 120, 90, 110, 60, 130]) == pytest.approx(0.5)
        assert m.max_drawdown([1, 2, 3]) == 0

    def test_beta_of_a_doubled_market(self):
        market = [0.01, -0.02, 0.015, 0.005, -0.01]
        assert m.beta([2 * r for r in market], market) == pytest.approx(2)

    def test_value_at_risk_reads_the_left_tail(self):
        returns = [(i - 50) / 1000 for i in range(100)]  # -5% to +4.9%
        assert m.historical_var(returns, 0.95) == pytest.approx(0.04505, abs=1e-4)

    def test_steady_gain_has_a_higher_sharpe(self):
        steady = [0.002 if i % 2 else 0.001 for i in range(100)]
        volatile = [0.03 if i % 2 else -0.027 for i in range(100)]
        assert m.sharpe_ratio(steady, 0.04) > m.sharpe_ratio(volatile, 0.04)

    def test_herfindahl(self):
        assert m.herfindahl([1, 1, 1, 1]) == pytest.approx(0.25)
        assert m.herfindahl([1, 0, 0]) == 1

    def test_gain_to_recover(self):
        assert m.required_gain_to_recover(0.2) == pytest.approx(0.25)
        assert m.required_gain_to_recover(0.5) == pytest.approx(1)
        assert m.required_gain_to_recover(-0.1) == 0


class TestPriceModelAndSimulation:
    def test_half_chance_of_beating_the_median(self):
        median = m.median_price(100, 0.1, 0.3, 0.25)
        assert m.probability_above(100, median, 0.1, 0.3, 0.25) == pytest.approx(0.5)

    def test_higher_target_is_less_likely(self):
        assert m.probability_above(100, 120, 0.1, 0.3, 0.25) < m.probability_above(100, 105, 0.1, 0.3, 0.25)

    def test_cholesky_reproduces_the_matrix(self):
        lower = m.cholesky([[1, 0.5], [0.5, 1]])
        assert lower[0][0] ** 2 == pytest.approx(1)
        assert lower[1][0] * lower[0][0] == pytest.approx(0.5)
        assert lower[1][0] ** 2 + lower[1][1] ** 2 == pytest.approx(1)

    def test_one_asset_simulation_matches_the_closed_form(self):
        result = m.simulate_portfolio([1], [0.1], [0.3], [[1]], 0.25, 20000, 1, [0.05])
        assert result.expected == pytest.approx(math.exp(0.1 * 0.25) - 1, abs=0.01)
        assert result.probabilities[0] == pytest.approx(m.probability_above(100, 105, 0.1, 0.3, 0.25), abs=0.02)
        assert result.p5 < 0
        assert result.value_at_risk_95 == pytest.approx(-result.p5)
        assert result.expected_shortfall_95 > result.value_at_risk_95

    def test_simulation_is_deterministic_for_a_seed(self):
        run = lambda: m.simulate_portfolio([0.5, 0.5], [0.1, 0.05], [0.3, 0.2], [[1, 0.3], [0.3, 1]], 0.25, 500, 7, [0.05])
        assert run() == run()


class TestOptimisation:
    def test_cap_weights_redistributes_the_excess(self):
        capped = m.cap_weights([0.7, 0.2, 0.1], 0.4)
        assert capped[0] == pytest.approx(0.4)
        assert sum(capped) == pytest.approx(1)
        assert max(capped) <= 0.4 + 1e-9

    def test_prefers_the_better_return_for_its_risk(self):
        result = m.max_sharpe_portfolio([0.15, 0.05], [[0.04, 0], [0, 0.04]], 0.04, 1, 2000, 3)
        assert result.weights[0] > result.weights[1]
        assert sum(result.weights) == pytest.approx(1)
