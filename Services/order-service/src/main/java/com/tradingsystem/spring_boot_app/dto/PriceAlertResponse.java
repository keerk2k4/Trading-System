package com.tradingsystem.spring_boot_app.dto;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * One price alert owned by the signed-in customer.
 */
public record PriceAlertResponse(
        Long alertId,
        String symbol,
        String direction,
        BigDecimal targetPrice,
        String status,
        BigDecimal triggeredPrice,
        OffsetDateTime createdOn,
        OffsetDateTime triggeredOn
) {
}
