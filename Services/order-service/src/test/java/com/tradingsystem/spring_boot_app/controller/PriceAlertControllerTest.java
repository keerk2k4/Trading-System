package com.tradingsystem.spring_boot_app.controller;

import com.tradingsystem.spring_boot_app.dto.PriceAlertResponse;
import com.tradingsystem.spring_boot_app.exception.PriceAlertNotFoundException;
import com.tradingsystem.spring_boot_app.exception.UnauthorisedException;
import com.tradingsystem.spring_boot_app.service.AuthService;
import com.tradingsystem.spring_boot_app.service.PriceAlertService;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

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

@WebMvcTest(PriceAlertController.class)
class PriceAlertControllerTest {

    private static final String TOKEN = "Bearer test-token";

    @Autowired
    private MockMvc mvc;

    @MockitoBean
    private PriceAlertService alerts;

    @MockitoBean
    private AuthService authService;

    @BeforeEach
    void mockAuthGuard() {
        doAnswer(invocation -> 6L).when(authService).authenticatedAccountId(any(HttpServletRequest.class));
    }

    private static PriceAlertResponse alert() {
        return new PriceAlertResponse(4L, "AAPL", "ABOVE", new BigDecimal("200.00"), "ACTIVE", null,
                OffsetDateTime.of(2026, 10, 7, 9, 0, 0, 0, ZoneOffset.UTC), null);
    }

    @Test
    void createAnswers200WithStoredAlert() throws Exception {
        when(alerts.create(eq(6L), any())).thenReturn(alert());

        mvc.perform(post("/api/v1/price-alerts")
                        .header("Authorization", TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"AAPL","direction":"ABOVE","targetPrice":200.00}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.alertId").value(4))
                .andExpect(jsonPath("$.direction").value("ABOVE"))
                .andExpect(jsonPath("$.status").value("ACTIVE"));
    }

    @Test
    void createWithUnknownDirectionIsVal422Envelope() throws Exception {
        mvc.perform(post("/api/v1/price-alerts")
                        .header("Authorization", TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"AAPL","direction":"SIDEWAYS","targetPrice":200.00}"""))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errorCode").value("VAL-422"));
        verifyNoInteractions(alerts);
    }

    @Test
    void listAnswers200WithMyAlerts() throws Exception {
        when(alerts.list(6L)).thenReturn(List.of(alert()));

        mvc.perform(get("/api/v1/price-alerts").header("Authorization", TOKEN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].symbol").value("AAPL"))
                .andExpect(jsonPath("$[0].targetPrice").value(200.00));
    }

    @Test
    void cancelAnswers204() throws Exception {
        mvc.perform(delete("/api/v1/price-alerts/{id}", 4).header("Authorization", TOKEN))
                .andExpect(status().isNoContent());
        verify(alerts).cancel(6L, 4L);
    }

    @Test
    void cancelUnknownAlertIsAlr404Envelope() throws Exception {
        doThrow(new PriceAlertNotFoundException(9L)).when(alerts).cancel(6L, 9L);

        mvc.perform(delete("/api/v1/price-alerts/{id}", 9).header("Authorization", TOKEN))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.errorCode").value("ALR-404"));
    }

    @Test
    void createWithoutTokenIsAuth401Envelope() throws Exception {
        doAnswer(invocation -> {
            throw new UnauthorisedException();
        }).when(authService).authenticatedAccountId(any(HttpServletRequest.class));

        mvc.perform(post("/api/v1/price-alerts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"symbol":"AAPL","direction":"BELOW","targetPrice":1.00}"""))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.errorCode").value("AUTH-401"));
        verifyNoInteractions(alerts);
    }
}
