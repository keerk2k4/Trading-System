package com.tradingsystem.spring_boot_app.advisor.dto;

import java.util.List;

/**
 * The advice for one holding, written for the customer. action is one of
 * BUY_MORE, AVERAGE_DOWN, HOLD, TRIM, TAKE_PROFIT, EXIT; instruction ("Sell 5
 * shares") is null when the advice is to hold.
 */
public record HoldingAdvice(String symbol, String action, String actionLabel, String instruction,
                            List<String> reasons) {
}
