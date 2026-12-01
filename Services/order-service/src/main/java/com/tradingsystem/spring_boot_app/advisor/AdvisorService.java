package com.tradingsystem.spring_boot_app.advisor;

import com.tradingsystem.spring_boot_app.advisor.dto.AdviceRequest;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceResponse;
import com.tradingsystem.spring_boot_app.advisor.dto.AdvisorHolding;
import com.tradingsystem.spring_boot_app.kafka.QuotePayload;
import com.tradingsystem.spring_boot_app.mapper.HoldingMapper;
import com.tradingsystem.spring_boot_app.service.AccountService;
import com.tradingsystem.spring_boot_app.service.LatestPriceCache;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.List;

/**
 * The portfolio advisor (docs/sprint/portfolio-advisor.md): gathers what the
 * account holds and its cash, and has the Python advisor turn that into
 * advice. Read-only, like the rest of the portfolio module.
 *
 * <p>Holdings come from trading.holdings (the settled demat shares) only, not
 * from positions: a DELIVERY sell debits holdings at once, so the advice
 * changes as soon as a sell fills. A fresh buy shows up once it settles into
 * holdings (app.settlement.holdings-delay-ms, 15s by default).
 *
 * <p>Holdings without a quote are still sent, with a null price: the script
 * then uses the last saved close, so the advice works even when every quote
 * is missing (where the portfolio routes answer MKT-503).
 */
@Service
public class AdvisorService {

    private static final Logger LOGGER = LoggerFactory.getLogger(AdvisorService.class);

    private final HoldingMapper holdings;
    private final AccountService accounts;
    private final LatestPriceCache prices;
    private final AdvisorRunner runner;

    public AdvisorService(HoldingMapper holdings, AccountService accounts, LatestPriceCache prices,
                          AdvisorRunner runner) {
        this.holdings = holdings;
        this.accounts = accounts;
        this.prices = prices;
        this.runner = runner;
    }

    public AdviceResponse advice(long accountId, BigDecimal targetReturn) {
        BigDecimal cash = accounts.getBalance(accountId).cashBalance();
        List<AdvisorHolding> held = holdings.findHoldingsByAccountId(accountId).stream()
                .filter(h -> h.getQuantity() > 0)
                .map(h -> {
                    String symbol = h.getInstrument().getSymbol();
                    BigDecimal lastPrice = prices.get(symbol).map(QuotePayload::price).orElse(null);
                    return new AdvisorHolding(symbol, h.getQuantity(), h.getAveragePrice(), lastPrice);
                })
                .toList();
        LOGGER.info("Running advisor for account {} at target {} on holdings: {}", accountId, targetReturn,
                held.stream().map(h -> h.symbol() + " x" + h.quantity()).toList());
        return runner.run(new AdviceRequest(held, cash == null ? BigDecimal.ZERO : cash, targetReturn));
    }
}
