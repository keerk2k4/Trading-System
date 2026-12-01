package com.tradingsystem.spring_boot_app.advisor.dto;

import java.math.BigDecimal;

/** One open holding, as sent to the advisor script. lastPrice is null when it has no quote. */
public record AdvisorHolding(String symbol, int quantity, BigDecimal averageCost, BigDecimal lastPrice) {
}
