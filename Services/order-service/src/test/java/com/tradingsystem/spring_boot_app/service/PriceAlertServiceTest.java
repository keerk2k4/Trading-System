package com.tradingsystem.spring_boot_app.service;

import com.tradingsystem.spring_boot_app.exception.PriceAlertNotFoundException;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper.PriceAlertRow;
import com.tradingsystem.spring_boot_app.notification.NotificationDeliveryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.tradingsystem.spring_boot_app.dto.CreatePriceAlertRequest;
import com.tradingsystem.spring_boot_app.dto.PriceAlertResponse;
import com.tradingsystem.spring_boot_app.mapper.PriceAlertMapper.NewPriceAlert;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("PriceAlertService notifies once when the last price reaches the target")
class PriceAlertServiceTest {

    @Mock
    private PriceAlertMapper alerts;
    @Mock
    private NotificationDeliveryService notifications;

    private PriceAlertService service;

    @BeforeEach
    void setUp() {
        service = new PriceAlertService(alerts, notifications);
    }

    private static PriceAlertRow active(long id, String direction, String target) {
        return new PriceAlertRow(id, 7L, "AAPL", direction, new BigDecimal(target), "ACTIVE",
                null, LocalDateTime.now(), LocalDateTime.now(), null);
    }

    @Test
    @DisplayName("ABOVE alert fires when price rises to the target")
    void aboveAlertFires() {
        when(alerts.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "ABOVE", "200.00")));
        when(alerts.markTriggering(1L)).thenReturn(1);

        service.evaluateAgainstQuote("aapl", new BigDecimal("200.00"));

        verify(notifications).notifyPriceAlert(eq(7L), eq("AAPL"), eq(new BigDecimal("200.00")),
                eq(new BigDecimal("200.00")), eq("rose to or above"));
        verify(alerts).markTriggered(1L, new BigDecimal("200.00"));
    }

    @Test
    @DisplayName("BELOW alert fires when price falls under the target")
    void belowAlertFires() {
        when(alerts.findActiveBySymbol("AAPL")).thenReturn(List.of(active(2L, "BELOW", "150.00")));
        when(alerts.markTriggering(2L)).thenReturn(1);

        service.evaluateAgainstQuote("AAPL", new BigDecimal("149.50"));

        verify(notifications).notifyPriceAlert(eq(7L), eq("AAPL"), eq(new BigDecimal("150.00")),
                eq(new BigDecimal("149.50")), eq("fell to or below"));
        verify(alerts).markTriggered(2L, new BigDecimal("149.50"));
    }

    @Test
    @DisplayName("No notification while the price has not reached the target")
    void noMatchNoNotification() {
        when(alerts.findActiveBySymbol("AAPL")).thenReturn(List.of(
                active(1L, "ABOVE", "200.00"),
                active(2L, "BELOW", "150.00")));

        service.evaluateAgainstQuote("AAPL", new BigDecimal("175.00"));

        verify(alerts, never()).markTriggering(anyLong());
        verify(notifications, never()).notifyPriceAlert(anyLong(), anyString(), any(), any(), anyString());
    }

    @Test
    @DisplayName("An alert already claimed by another quote is not notified twice")
    void alreadyClaimedIsSkipped() {
        when(alerts.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "ABOVE", "200.00")));
        when(alerts.markTriggering(1L)).thenReturn(0);

        service.evaluateAgainstQuote("AAPL", new BigDecimal("210.00"));

        verify(notifications, never()).notifyPriceAlert(anyLong(), anyString(), any(), any(), anyString());
        verify(alerts, never()).markTriggered(anyLong(), any());
    }

    @Test
    @DisplayName("A failed notification puts the alert back to ACTIVE")
    void failedNotificationRearms() {
        when(alerts.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "ABOVE", "200.00")));
        when(alerts.markTriggering(1L)).thenReturn(1);
        doThrow(new RuntimeException("db down")).when(notifications)
                .notifyPriceAlert(anyLong(), anyString(), any(), any(), anyString());

        service.evaluateAgainstQuote("AAPL", new BigDecimal("201.00"));

        verify(alerts).markActive(1L);
        verify(alerts, never()).markTriggered(anyLong(), any());
    }

    @Test
    @DisplayName("Cancelling an alert the customer does not own is ALR-404")
    void cancelMissing() {
        when(alerts.cancel(99L, 7L)).thenReturn(0);

        assertThrows(PriceAlertNotFoundException.class, () -> service.cancel(7L, 99L));
    }

    @Test
    @DisplayName("Cancelling an owned alert succeeds")
    void cancelOwned() {
        when(alerts.cancel(5L, 7L)).thenReturn(1);

        service.cancel(7L, 5L);

        verify(alerts).cancel(5L, 7L);
    }

    @Test
    @DisplayName("create normalises the symbol and returns the stored row")
    void createNormalisesSymbol() {
        doAnswer(invocation -> {
            NewPriceAlert inserted = invocation.getArgument(0);
            inserted.setAlertId(12L);
            return 1;
        }).when(alerts).insert(any(NewPriceAlert.class));
        when(alerts.findByIdAndAccountId(12L, 7L)).thenReturn(Optional.of(active(12L, "ABOVE", "200.00")));

        PriceAlertResponse response = service.create(7L,
                new CreatePriceAlertRequest(" aapl ", "ABOVE", new BigDecimal("200.00")));

        ArgumentCaptor<NewPriceAlert> inserted = ArgumentCaptor.forClass(NewPriceAlert.class);
        verify(alerts).insert(inserted.capture());
        assertEquals("AAPL", inserted.getValue().getSymbol());
        assertEquals("ABOVE", inserted.getValue().getDirection());
        assertEquals(Long.valueOf(7L), inserted.getValue().getAccountId());
        assertEquals(new BigDecimal("200.00"), inserted.getValue().getTargetPrice());
        assertEquals(Long.valueOf(12L), response.alertId());
        assertEquals("ACTIVE", response.status());
        assertNotNull(response.createdOn());
        assertNull(response.triggeredOn());
    }

    @Test
    @DisplayName("create fails with ALR-404 when the inserted row cannot be read back")
    void createRowMissing() {
        when(alerts.findByIdAndAccountId(any(), eq(7L))).thenReturn(Optional.empty());

        assertThrows(PriceAlertNotFoundException.class, () -> service.create(7L,
                new CreatePriceAlertRequest("AAPL", "BELOW", new BigDecimal("1.00"))));
    }

    @Test
    @DisplayName("list maps triggered alerts including the triggered price and time")
    void listMapsRows() {
        LocalDateTime triggeredAt = LocalDateTime.of(2026, 10, 7, 10, 0);
        when(alerts.findByAccountId(7L)).thenReturn(List.of(new PriceAlertRow(3L, 7L, "AAPL", "BELOW",
                new BigDecimal("150.00"), "TRIGGERED", new BigDecimal("149.00"),
                triggeredAt.minusHours(1), triggeredAt, triggeredAt)));

        List<PriceAlertResponse> list = service.list(7L);

        assertEquals(1, list.size());
        assertEquals("TRIGGERED", list.get(0).status());
        assertEquals(new BigDecimal("149.00"), list.get(0).triggeredPrice());
        assertEquals(triggeredAt.atOffset(ZoneOffset.UTC), list.get(0).triggeredOn());
    }

    @Test
    @DisplayName("Quotes with no symbol or no price are ignored without a lookup")
    void incompleteQuotesIgnored() {
        service.evaluateAgainstQuote(null, new BigDecimal("1.00"));
        service.evaluateAgainstQuote("  ", new BigDecimal("1.00"));
        service.evaluateAgainstQuote("AAPL", null);

        verifyNoInteractions(alerts, notifications);
    }
}
