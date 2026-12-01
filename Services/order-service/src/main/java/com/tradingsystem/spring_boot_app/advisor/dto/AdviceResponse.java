package com.tradingsystem.spring_boot_app.advisor.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * GET /api/v1/portfolio/{accountId}/advice, exactly as the advisor script
 * prints it. Every figure is already written into the text; status is one of
 * profit, loss, flat, empty.
 */
public record AdviceResponse(BigDecimal targetReturn, int horizonDays, String status, List<String> summary,
                             List<HoldingAdvice> holdings) {
}
