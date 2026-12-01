package com.tradingsystem.spring_boot_app.exception;

public class PriceAlertNotFoundException extends RuntimeException {
    public PriceAlertNotFoundException(Long alertId) {
        super("Price alert not found: " + alertId);
    }
}
