package com.tradingsystem.spring_boot_app.controller;

import com.tradingsystem.spring_boot_app.dto.InstrumentResponse;
import com.tradingsystem.spring_boot_app.exception.UnauthorisedException;
import com.tradingsystem.spring_boot_app.kafka.QuotePayload;
import com.tradingsystem.spring_boot_app.service.AuthService;
import com.tradingsystem.spring_boot_app.service.OrderService;
import com.tradingsystem.spring_boot_app.service.WatchlistService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(InstrumentController.class)
class InstrumentControllerTest {

    private static final String TOKEN = "Bearer test-token";

    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private WatchlistService watchlists;

    @MockitoBean
    private OrderService orders;

    @MockitoBean
    private AuthService authService;

    @BeforeEach
    void mockAuthGuard() {
        doAnswer(invocation -> 6L).when(authService).authenticatedAccountId(any(HttpServletRequest.class));
    }

    @Test
    void searchAnswers200WithMatches() throws Exception {
        when(watchlists.searchInstruments("ac")).thenReturn(List.of(
                new InstrumentResponse("ACME", "Acme Corp", new BigDecimal("25.50"),
                        new BigDecimal("0.50"), new BigDecimal("1.96"))));

        mvc.perform(get("/api/v1/instruments").param("search", "ac").header("Authorization", TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].symbol").value("ACME"))
                .andExpect(jsonPath("$[0].name").value("Acme Corp"));
    }

    @Test
    void searchWithoutQuerySearchesEmptyString() throws Exception {
        when(watchlists.searchInstruments("")).thenReturn(List.of());

        mvc.perform(get("/api/v1/instruments").header("Authorization", TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        verify(watchlists).searchInstruments("");
    }

    @Test
    void quoteAnswers200WithCachedQuoteForNormalisedSymbol() throws Exception {
        when(orders.latestQuote("ACME")).thenReturn(Optional.of(new QuotePayload("ACME",
                new BigDecimal("25.50"), new BigDecimal("25.40"), new BigDecimal("25.60"), "USD",
                new BigDecimal("0.50"), new BigDecimal("1.96"), new BigDecimal("25.00"), "open", false,
                "2026-10-08T09:00:00Z")));

        mvc.perform(get("/api/v1/instruments/{symbol}/quote", " acme ").header("Authorization", TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.symbol").value("ACME"))
                .andExpect(jsonPath("$.bid").value(25.40))
                .andExpect(jsonPath("$.ask").value(25.60))
                .andExpect(jsonPath("$.currency").value("USD"));
    }

    @Test
    void quoteForUncachedSymbolIsIns404Envelope() throws Exception {
        when(orders.latestQuote("NOPE")).thenReturn(Optional.empty());

        mvc.perform(get("/api/v1/instruments/{symbol}/quote", "nope").header("Authorization", TOKEN))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("INS-404"));
    }

    @Test
    void searchWithoutTokenIsAuth401Envelope() throws Exception {
        doAnswer(invocation -> {
            throw new UnauthorisedException();
        }).when(authService).authenticatedAccountId(any(HttpServletRequest.class));

        mvc.perform(get("/api/v1/instruments"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.errorCode").value("AUTH-401"));
        verifyNoInteractions(watchlists, orders);
    }
}
