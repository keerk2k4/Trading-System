package com.tradingsystem.spring_boot_app.advisor;

import com.tradingsystem.domain.entities.Account;
import com.tradingsystem.domain.entities.Holding;
import com.tradingsystem.domain.entities.Instrument;
import com.tradingsystem.domain.enums.AssetClass;
import com.tradingsystem.exception.AccountNotFoundException;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceRequest;
import com.tradingsystem.spring_boot_app.advisor.dto.AdviceResponse;
import com.tradingsystem.spring_boot_app.advisor.dto.AdvisorHolding;
import com.tradingsystem.spring_boot_app.dto.BalanceResponse;
import com.tradingsystem.spring_boot_app.kafka.QuotePayload;
import com.tradingsystem.spring_boot_app.mapper.HoldingMapper;
import com.tradingsystem.spring_boot_app.service.AccountService;
import com.tradingsystem.spring_boot_app.service.LatestPriceCache;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AdvisorServiceTest {

    private HoldingMapper holdings;
    private AccountService accounts;
    private LatestPriceCache prices;
    private AdvisorRunner runner;
    private AdvisorService service;

    @BeforeEach
    void setUp() {
        holdings = mock(HoldingMapper.class);
        accounts = mock(AccountService.class);
        prices = new LatestPriceCache();
        runner = mock(AdvisorRunner.class);
        service = new AdvisorService(holdings, accounts, prices, runner);
    }

    private static Holding holding(long id, String symbol, int quantity, String averagePrice) {
        return new Holding(id, mock(Account.class), new Instrument(id, symbol, symbol, AssetClass.EQUITY, "USD"),
                quantity, new BigDecimal(averagePrice));
    }

    @Test
    void sendsSettledHoldingsPricedAndUnpricedWithTheCashAndTarget() {
        when(accounts.getBalance(6L)).thenReturn(new BalanceResponse(6L, new BigDecimal("5000.00"), "USD", null));
        when(holdings.findHoldingsByAccountId(6L)).thenReturn(List.of(
                holding(1L, "AAPL", 10, "277.55"),
                holding(2L, "MSFT", 3, "407.77"),
                holding(3L, "NVDA", 0, "120.00")));
        prices.update(new QuotePayload("AAPL", new BigDecimal("329.14"), new BigDecimal("329.14"),
                new BigDecimal("329.14"), "USD", BigDecimal.ZERO, BigDecimal.ZERO,
                null, "open", false, "2026-10-07T09:14:58Z"));
        AdviceResponse advice = new AdviceResponse(new BigDecimal("0.08"), 63, "profit", List.of(), List.of());
        ArgumentCaptor<AdviceRequest> request = ArgumentCaptor.forClass(AdviceRequest.class);
        when(runner.run(request.capture())).thenReturn(advice);

        assertThat(service.advice(6L, new BigDecimal("0.08"))).isSameAs(advice);
        // The sold-out NVDA row (quantity 0) is left out; MSFT has no quote yet.
        assertThat(request.getValue()).isEqualTo(new AdviceRequest(List.of(
                new AdvisorHolding("AAPL", 10, new BigDecimal("277.55"), new BigDecimal("329.14")),
                new AdvisorHolding("MSFT", 3, new BigDecimal("407.77"), null)),
                new BigDecimal("5000.00"), new BigDecimal("0.08")));
    }

    @Test
    void unknownAccountNeverRunsTheScript() {
        when(accounts.getBalance(9L)).thenThrow(new AccountNotFoundException(9L));

        assertThatThrownBy(() -> service.advice(9L, new BigDecimal("0.05"))).isInstanceOf(AccountNotFoundException.class);
        verifyNoInteractions(runner, holdings);
        verify(accounts).getBalance(9L);
    }
}
