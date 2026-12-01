package com.tradingsystem.spring_boot_app.advisor.dto;

import java.math.BigDecimal;
import java.util.List;

/** What the advisor script reads on stdin. targetReturn is a fraction (0.05 = 5%). */
public record AdviceRequest(List<AdvisorHolding> holdings, BigDecimal cash, BigDecimal targetReturn) {
}
