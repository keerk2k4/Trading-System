package com.tradingsystem.spring_boot_app.controller;

import com.tradingsystem.spring_boot_app.dto.CreatePriceAlertRequest;
import com.tradingsystem.spring_boot_app.dto.PriceAlertResponse;
import com.tradingsystem.spring_boot_app.service.AuthService;
import com.tradingsystem.spring_boot_app.service.PriceAlertService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@Tag(name = "Price alerts", description = "Quote-triggered price notifications for the signed-in customer")
@RequestMapping("/api/v1/price-alerts")
@Validated
public class PriceAlertController {

    private final PriceAlertService alerts;
    private final AuthService authService;

    public PriceAlertController(PriceAlertService alerts, AuthService authService) {
        this.alerts = alerts;
        this.authService = authService;
    }

    @Operation(summary = "Create a price alert that notifies when the last price reaches the target")
    @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<PriceAlertResponse> create(
            @Valid @RequestBody CreatePriceAlertRequest body,
            HttpServletRequest request) {
        long accountId = authService.authenticatedAccountId(request);
        return ResponseEntity.ok(alerts.create(accountId, body));
    }

    @Operation(summary = "List my price alerts")
    @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<List<PriceAlertResponse>> list(HttpServletRequest request) {
        long accountId = authService.authenticatedAccountId(request);
        return ResponseEntity.ok(alerts.list(accountId));
    }

    @Operation(summary = "Cancel a price alert")
    @DeleteMapping("/{alertId}")
    public ResponseEntity<Void> cancel(
            @PathVariable("alertId") @Min(1) long alertId,
            HttpServletRequest request) {
        long accountId = authService.authenticatedAccountId(request);
        alerts.cancel(accountId, alertId);
        return ResponseEntity.noContent().build();
    }
}
