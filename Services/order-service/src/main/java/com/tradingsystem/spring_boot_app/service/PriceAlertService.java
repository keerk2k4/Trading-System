package com.tradingsystem.spring_boot_app.service;

import com.tradingsystem.spring_boot_app.dto.CreatePriceAlertRequest;
import com.tradingsystem.spring_boot_app.dto.PriceAlertResponse;
import com.tradingsystem.spring_boot_app.exception.PriceAlertNotFoundException;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper.NewPriceAlert;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper.PriceAlertRow;
import com.tradingsystem.spring_boot_app.notification.NotificationDeliveryService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

/**
 * Owns customer price alerts. On every quote, ACTIVE alerts for the symbol are
 * compared with the last traded price. A match is claimed first
 * (ACTIVE to TRIGGERING) so rapid quotes cannot notify twice, then handed to
 * {@link NotificationDeliveryService}, which records a PRICE_ALERT row and
 * delivers it on the customer's preferred channel (EMAIL goes through
 * auth-service). Alerts fire once.
 */
@Service
public class PriceAlertService {

    private static final Logger LOGGER = LoggerFactory.getLogger(PriceAlertService.class);

    private final PriceAlertMapper alerts;
    private final NotificationDeliveryService notifications;

    public PriceAlertService(PriceAlertMapper alerts, NotificationDeliveryService notifications) {
        this.alerts = alerts;
        this.notifications = notifications;
    }

    public PriceAlertResponse create(long accountId, CreatePriceAlertRequest request) {
        NewPriceAlert alert = new NewPriceAlert(
                accountId,
                request.getSymbol().trim().toUpperCase(),
                request.getDirection(),
                request.getTargetPrice());
        alerts.insert(alert);
        PriceAlertRow row = alerts.findByIdAndAccountId(alert.getAlertId(), accountId)
                .orElseThrow(() -> new PriceAlertNotFoundException(alert.getAlertId()));
        return toResponse(row);
    }

    public List<PriceAlertResponse> list(long accountId) {
        return alerts.findByAccountId(accountId).stream().map(this::toResponse).toList();
    }

    public void cancel(long accountId, long alertId) {
        if (alerts.cancel(alertId, accountId) == 0) {
            throw new PriceAlertNotFoundException(alertId);
        }
    }

    /**
     * Called on every market-data quote update with the last traded price.
     */
    public void evaluateAgainstQuote(String symbol, BigDecimal price) {
        String key = symbol == null ? "" : symbol.trim().toUpperCase();
        if (key.isBlank() || price == null) {
            return;
        }
        for (PriceAlertRow row : alerts.findActiveBySymbol(key)) {
            tryTrigger(row, price);
        }
    }

    private void tryTrigger(PriceAlertRow row, BigDecimal price) {
        if (!isMatch(row.direction(), price, row.targetPrice())) {
            return;
        }

        // Claim first to prevent duplicate notifications on rapid quote bursts.
        if (alerts.markTriggering(row.alertId()) == 0) {
            return;
        }

        try {
            notifications.notifyPriceAlert(
                    row.accountId(),
                    row.symbol(),
                    row.targetPrice(),
                    price,
                    "ABOVE".equals(row.direction()) ? "rose to or above" : "fell to or below");
            alerts.markTriggered(row.alertId(), price);
            LOGGER.info("Triggered price alert {} for {} at {}", row.alertId(), row.symbol(), price);
        } catch (RuntimeException ex) {
            alerts.markActive(row.alertId());
            LOGGER.warn("Price alert {} matched but notification failed; keeping ACTIVE", row.alertId(), ex);
        }
    }

    private static boolean isMatch(String direction, BigDecimal price, BigDecimal target) {
        if ("ABOVE".equals(direction)) {
            return price.compareTo(target) >= 0;
        }
        return price.compareTo(target) <= 0;
    }

    private PriceAlertResponse toResponse(PriceAlertRow row) {
        return new PriceAlertResponse(
                row.alertId(),
                row.symbol(),
                row.direction(),
                row.targetPrice(),
                row.status(),
                row.triggeredPrice(),
                toOffset(row.createdAt()),
                toOffset(row.triggeredAt()));
    }

    private static OffsetDateTime toOffset(LocalDateTime value) {
        return value == null ? null : value.atOffset(ZoneOffset.UTC);
    }
}
