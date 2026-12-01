package com.tradingsystem.spring_boot_app.controller;

import com.tradingsystem.domain.enums.OrderSide;
import com.tradingsystem.spring_boot_app.dto.CreateStrategyRequest;
import com.tradingsystem.spring_boot_app.dto.StrategyPreferenceResponse;
import com.tradingsystem.spring_boot_app.exception.StrategyNotFoundException;
import com.tradingsystem.spring_boot_app.exception.UnauthorisedException;
import com.tradingsystem.spring_boot_app.service.AuthService;
import com.tradingsystem.spring_boot_app.service.StrategyService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(StrategyController.class)
class StrategyControllerTest {

    private static final String TOKEN = "Bearer test-token";

    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private StrategyService strategies;

    @MockitoBean
    private AuthService authService;

    @BeforeEach
    void mockAuthGuard() {
        doAnswer(invocation -> 6L).when(authService).authenticatedAccountId(any(HttpServletRequest.class));
    }

    private static StrategyPreferenceResponse strategy() {
        return new StrategyPreferenceResponse(3L, "AAPL", OrderSide.BUY, new BigDecimal("150.00"), 2,
                "ACTIVE", null, OffsetDateTime.of(2026, 10, 7, 9, 0, 0, 0, ZoneOffset.UTC), null);
    }

    @Test
    void createAnswers200WithStoredStrategy() throws Exception {
        when(strategies.create(eq(6L), any())).thenReturn(strategy());

        mvc.perform(post("/api/v1/strategies")
                        .header("Authorization", TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"AAPL","side":"BUY","targetPrice":150.00,"quantity":2}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.strategyId").value(3))
                .andExpect(jsonPath("$.symbol").value("AAPL"))
                .andExpect(jsonPath("$.side").value("BUY"))
                .andExpect(jsonPath("$.status").value("ACTIVE"));

        ArgumentCaptor<CreateStrategyRequest> body = ArgumentCaptor.forClass(CreateStrategyRequest.class);
        verify(strategies).create(eq(6L), body.capture());
        assertEquals(Integer.valueOf(2), body.getValue().getQuantity());
    }

    @Test
    void createWithoutTargetPriceIsVal422Envelope() throws Exception {
        mvc.perform(post("/api/v1/strategies")
                        .header("Authorization", TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"AAPL","side":"BUY"}"""))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode").value("VAL-422"));
        verifyNoInteractions(strategies);
    }

    @Test
    void listAnswers200WithMyStrategies() throws Exception {
        when(strategies.list(6L)).thenReturn(List.of(strategy()));

        mvc.perform(get("/api/v1/strategies").header("Authorization", TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].strategyId").value(3))
                .andExpect(jsonPath("$[0].targetPrice").value(150.00));
    }

    @Test
    void cancelAnswers204() throws Exception {
        mvc.perform(delete("/api/v1/strategies/{id}", 3).header("Authorization", TOKEN))
                .andExpect(status().isNoContent());
        verify(strategies).cancel(6L, 3L);
    }

    @Test
    void cancelUnknownStrategyIsStr404Envelope() throws Exception {
        doThrow(new StrategyNotFoundException(9L)).when(strategies).cancel(6L, 9L);

        mvc.perform(delete("/api/v1/strategies/{id}", 9).header("Authorization", TOKEN))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("STR-404"));
    }

    @Test
    void listWithoutTokenIsAuth401Envelope() throws Exception {
        doAnswer(invocation -> {
            throw new UnauthorisedException();
        }).when(authService).authenticatedAccountId(any(HttpServletRequest.class));

        mvc.perform(get("/api/v1/strategies"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.errorCode").value("AUTH-401"));
        verifyNoInteractions(strategies);
    }
}
