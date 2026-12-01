package com.tradingsystem.spring_boot_app.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

/**
 * Request body for a price alert: notify the signed-in customer the first time
 * the last traded price rises to/above (ABOVE) or falls to/below (BELOW) the target.
 */
public class CreatePriceAlertRequest {

    @NotBlank
    @Size(min = 1, max = 20)
    private final String symbol;

    @NotNull
    @Pattern(regexp = "ABOVE|BELOW")
    private final String direction;

    @NotNull
    @DecimalMin(value = "0.01")
    @Digits(integer = 16, fraction = 2)
    private final BigDecimal targetPrice;

    @JsonCreator
    public CreatePriceAlertRequest(
            @JsonProperty("symbol") String symbol,
            @JsonProperty("direction") String direction,
            @JsonProperty("targetPrice") BigDecimal targetPrice) {
        this.symbol = symbol;
        this.direction = direction;
        this.targetPrice = targetPrice;
    }

    public String getSymbol() {
        return symbol;
    }

    public String getDirection() {
        return direction;
    }

    public BigDecimal getTargetPrice() {
        return targetPrice;
    }
}
