package com.tradingsystem.spring_boot_app.kafka;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tradingsystem.spring_boot_app.mapper.NotificationMapper;
import com.tradingsystem.spring_boot_app.mapper.OrderMapper;
import com.tradingsystem.spring_boot_app.notification.NotificationStatus;
import com.tradingsystem.spring_boot_app.notification.NotificationType;
import com.tradingsystem.spring_boot_app.preferences.AlertChannel;
import com.tradingsystem.spring_boot_app.service.NotificationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.kafka.support.Acknowledgment;

import java.time.LocalDateTime;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("TradeEventConsumer records, acks, then delivers")
class TradeEventConsumerTest {

    @Mock
    private OrderMapper orders;
    @Mock
    private NotificationService notifications;
    @Mock
    private Acknowledgment ack;

    private TradeEventConsumer consumer;

    @BeforeEach
    void setUp() {
        consumer = new TradeEventConsumer(new ObjectMapper(), orders, notifications);
    }

    private static String envelope(String eventId, String eventType, String payload) {
        return "{\"eventId\":\"" + eventId + "\",\"eventType\":\"" + eventType
                + "\",\"eventTime\":\"2026-10-07T09:00:00Z\",\"source\":\"trade-executor\","
                + "\"schemaVersion\":1,\"payload\":" + payload + "}";
    }

    private NotificationMapper.NotificationRow stored(String eventId) {
        return new NotificationMapper.NotificationRow(1L, eventId, 6L,
                NotificationType.ORDER_FILLED, "t", "m",
                AlertChannel.EMAIL, NotificationStatus.QUEUED,
                LocalDateTime.of(2026, 10, 7, 9, 0), null);
    }

    @Test
    @DisplayName("Thin executor event is enriched, recorded, acked, then delivered")
    void thinEventRecordAckDeliver() {
        String message = envelope("evt-1", "ORDER_FILLED",
                "{\"orderId\":\"11\",\"accountId\":6,\"status\":\"FILLED\","
                        + "\"executionPrice\":25.50,\"reason\":null}");
        when(orders.findOrderById(11L)).thenReturn(Optional.empty());
        when(notifications.recordFromEvent(eq("evt-1"), eq(NotificationType.ORDER_FILLED), eq(6L),
                anyString(), anyString())).thenReturn(Optional.of(stored("evt-1")));

        consumer.consumeTradeEvent(message, ack);

        verify(notifications).recordFromEvent(eq("evt-1"), eq(NotificationType.ORDER_FILLED), eq(6L),
                anyString(), anyString());
        verify(ack).acknowledge();
        verify(notifications).deliver(any(NotificationMapper.NotificationRow.class));
    }

    @Test
    @DisplayName("Duplicate event is still acked but never delivered twice")
    void duplicateIsAckedNotDelivered() {
        String message = envelope("evt-1", "ORDER_REJECTED",
                "{\"orderId\":\"12\",\"accountId\":6,\"status\":\"REJECTED\","
                        + "\"executionPrice\":null,\"reason\":\"INSUFFICIENT_FUNDS\"}");
        when(orders.findOrderById(12L)).thenReturn(Optional.empty());
        when(notifications.recordFromEvent(eq("evt-1"), eq(NotificationType.ORDER_REJECTED), eq(6L),
                anyString(), anyString())).thenReturn(Optional.empty());

        consumer.consumeTradeEvent(message, ack);

        verify(ack).acknowledge();
        verify(notifications, never()).deliver(any());
    }

    @Test
    @DisplayName("Poison message is logged, acked, and never blocks the partition")
    void poisonIsSkipped() {
        consumer.consumeTradeEvent("{not json", ack);

        verify(ack).acknowledge();
        verify(notifications, never()).recordFromEvent(anyString(), any(), anyLong(),
                anyString(), anyString());
    }

    @Test
    @DisplayName("Unknown event types are ignored but acked")
    void unknownTypeIgnored() {
        String message = envelope("evt-9", "QUOTE",
                "{\"symbol\":\"AAPL\",\"accountId\":6}");

        consumer.consumeTradeEvent(message, ack);

        verify(ack).acknowledge();
        verify(notifications, never()).recordFromEvent(anyString(), any(), anyLong(),
                anyString(), anyString());
    }

    private void assertRecorded(String eventId, NotificationType type, String title, String message) {
        verify(notifications).recordFromEvent(eventId, type, 6L, title, message);
        verify(ack).acknowledge();
    }

    @Test
    @DisplayName("Rich FILLED payload produces a title and message with quantity, side and price")
    void richFilledMessage() {
        consumer.consumeTradeEvent(envelope("evt-2", "ORDER_FILLED",
                "{\"orderId\":\"11\",\"accountId\":6,\"symbol\":\"AAPL\",\"side\":\"BUY\","
                        + "\"quantity\":10,\"executedPrice\":\"25.50\"}"), ack);

        assertRecorded("evt-2", NotificationType.ORDER_FILLED, "Order filled: AAPL",
                "Your order for 10 AAPL (BUY) has been filled at 25.50.");
        verify(orders, never()).findOrderById(anyLong());
    }

    @Test
    @DisplayName("REJECTED reason is humanised into the message")
    void rejectedReasonHumanised() {
        consumer.consumeTradeEvent(envelope("evt-3", "ORDER_REJECTED",
                "{\"orderId\":\"12\",\"accountId\":\"6\",\"symbol\":\"MSFT\",\"side\":\"SELL\","
                        + "\"quantity\":2,\"reason\":\"INSUFFICIENT_HOLDINGS\"}"), ack);

        assertRecorded("evt-3", NotificationType.ORDER_REJECTED, "Order rejected: MSFT",
                "Your order for 2 MSFT (SELL) was rejected: insufficient holdings.");
    }

    @Test
    @DisplayName("REJECTED without a reason ends the sentence plainly")
    void rejectedWithoutReason() {
        consumer.consumeTradeEvent(envelope("evt-4", "ORDER_REJECTED",
                "{\"accountId\":6,\"symbol\":\"MSFT\",\"side\":\"SELL\",\"quantity\":2}"), ack);

        assertRecorded("evt-4", NotificationType.ORDER_REJECTED, "Order rejected: MSFT",
                "Your order for 2 MSFT (SELL) was rejected.");
    }

    @Test
    @DisplayName("American spelling ORDER_CANCELED maps to ORDER_CANCELLED")
    void americanCancelSpelling() {
        consumer.consumeTradeEvent(envelope("evt-5", "ORDER_CANCELED",
                "{\"accountId\":6,\"symbol\":\"TSLA\",\"side\":\"BUY\",\"quantity\":1}"), ack);

        assertRecorded("evt-5", NotificationType.ORDER_CANCELLED, "Order cancelled: TSLA",
                "Your order for 1 TSLA (BUY) was cancelled.");
    }

    @Test
    @DisplayName("Missing order facts are enriched from the orders table")
    void enrichedFromOrderRow() {
        com.tradingsystem.domain.entities.User user = new com.tradingsystem.domain.entities.User(
                "9", "Test", "User", "t@example.com", "123", "hash",
                com.tradingsystem.domain.enums.UserStatus.ACTIVE);
        com.tradingsystem.domain.entities.Account account = new com.tradingsystem.domain.entities.Account(
                6L, "ACC-6", user, java.math.BigDecimal.TEN,
                com.tradingsystem.domain.enums.TradingStatus.ACTIVE, 0L);
        com.tradingsystem.domain.entities.Instrument nvda = new com.tradingsystem.domain.entities.Instrument(
                3L, "NVDA", "Nvidia", com.tradingsystem.domain.enums.AssetClass.EQUITY, "USD");
        when(orders.findOrderById(13L)).thenReturn(Optional.of(new com.tradingsystem.domain.entities.Order(
                13L, account, nvda, com.tradingsystem.domain.enums.OrderType.LIMIT,
                com.tradingsystem.domain.enums.OrderSide.SELL, com.tradingsystem.domain.enums.ProductType.DELIVERY,
                4, new java.math.BigDecimal("100.00"), null, "idem-key-13")));

        consumer.consumeTradeEvent(envelope("evt-6", "ORDER_FILLED",
                "{\"orderId\":\"13\",\"accountId\":6,\"executedPrice\":\"101.25\"}"), ack);

        assertRecorded("evt-6", NotificationType.ORDER_FILLED, "Order filled: NVDA",
                "Your order for 4 NVDA (SELL) has been filled at 101.25.");
    }

    @Test
    @DisplayName("Non-numeric order ids and unparseable prices fall back to a generic message")
    void genericMessageWithoutOrderFacts() {
        consumer.consumeTradeEvent(envelope("evt-7", "ORDER_FILLED",
                "{\"orderId\":\"ORD-abc\",\"accountId\":6,\"executedPrice\":\"n/a\"}"), ack);

        assertRecorded("evt-7", NotificationType.ORDER_FILLED, "Order filled: order",
                "Your order for order has been filled.");
        verify(orders, never()).findOrderById(anyLong());
    }

    @Test
    @DisplayName("A bare payload without envelope has no eventId and is ignored")
    void bareMessageIgnored() {
        consumer.consumeTradeEvent("{\"eventType\":\"ORDER_FILLED\",\"accountId\":6}", ack);

        verify(ack).acknowledge();
        verify(notifications, never()).recordFromEvent(anyString(), any(), anyLong(), anyString(), anyString());
    }

    @Test
    @DisplayName("Messages without a usable accountId are ignored but acked")
    void missingOrInvalidAccountIgnored() {
        consumer.consumeTradeEvent(envelope("evt-8", "ORDER_FILLED", "{\"orderId\":\"1\"}"), ack);
        consumer.consumeTradeEvent(envelope("evt-9", "ORDER_FILLED", "{\"accountId\":\"six\"}"), ack);

        verify(ack, org.mockito.Mockito.times(2)).acknowledge();
        verify(notifications, never()).recordFromEvent(anyString(), any(), anyLong(), anyString(), anyString());
    }

    @Test
    @DisplayName("A null Acknowledgment is tolerated")
    void nullAckTolerated() {
        consumer.consumeTradeEvent("{not json", null);
        consumer.consumeTradeEvent(envelope("evt-10", "QUOTE", "{}"), null);

        verify(notifications, never()).recordFromEvent(anyString(), any(), anyLong(), anyString(), anyString());
    }
}
