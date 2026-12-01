package com.tradingsystem.spring_boot_app.kafka;

import com.tradingsystem.domain.entities.Account;
import com.tradingsystem.domain.entities.Instrument;
import com.tradingsystem.domain.entities.Order;
import com.tradingsystem.domain.entities.User;
import com.tradingsystem.domain.enums.AssetClass;
import com.tradingsystem.domain.enums.OrderSide;
import com.tradingsystem.domain.enums.OrderType;
import com.tradingsystem.domain.enums.ProductType;
import com.tradingsystem.domain.enums.TradingStatus;
import com.tradingsystem.domain.enums.UserStatus;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.kafka.core.KafkaTemplate;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("TradeEventPublisher publishes ORDER_CANCELLED to trade-events")
class TradeEventPublisherTest {

    @Mock
    private KafkaTemplate<String, KafkaMessageEnvelope<TradeEventPayload>> kafkaTemplate;

    private TradeEventPublisher publisher;

    @BeforeEach
    void setUp() {
        publisher = new TradeEventPublisher(kafkaTemplate);
    }

    private static Order order(OrderType type, String limitPrice) {
        User user = new User("9", "Test", "User", "test@example.com", "123", "hash", UserStatus.ACTIVE);
        Account account = new Account(3L, "ACC-003", user, new BigDecimal("100.00"), TradingStatus.ACTIVE, 0L);
        Instrument instrument = new Instrument(2L, "ACME", "Acme Corp", AssetClass.EQUITY, "USD");
        return new Order(15L, account, instrument, type, OrderSide.SELL, ProductType.DELIVERY, 4,
                limitPrice == null ? null : new BigDecimal(limitPrice), null, "idem-key-0001");
    }

    @SuppressWarnings("unchecked")
    private KafkaMessageEnvelope<TradeEventPayload> captureSent() {
        ArgumentCaptor<KafkaMessageEnvelope<TradeEventPayload>> event = ArgumentCaptor.forClass(KafkaMessageEnvelope.class);
        verify(kafkaTemplate).send(eq("trade-events"), eq("3"), event.capture());
        return event.getValue();
    }

    @Test
    @DisplayName("LIMIT cancellation carries the limit price and customer reason, keyed by account")
    void limitCancellation() {
        publisher.publishOrderCancelled(order(OrderType.LIMIT, "12.34"));

        KafkaMessageEnvelope<TradeEventPayload> event = captureSent();
        assertEquals("ORDER_CANCELLED", event.eventType());
        assertEquals("trade-api", event.source());
        assertEquals(Integer.valueOf(1), event.schemaVersion());
        assertNotNull(event.eventId());
        assertNotNull(event.eventTime());

        TradeEventPayload payload = event.payload();
        assertEquals("15", payload.orderId());
        assertEquals(Long.valueOf(3L), payload.accountId());
        assertEquals("ACME", payload.symbol());
        assertEquals("SELL", payload.side());
        assertEquals(Integer.valueOf(4), payload.quantity());
        assertEquals(new BigDecimal("12.34"), payload.price());
        assertEquals("CANCELLED", payload.status());
        assertEquals("CANCELLED_BY_CUSTOMER", payload.reason());
        assertEquals(BigDecimal.ZERO, payload.cashDelta());
        assertEquals(Integer.valueOf(0), payload.positionQuantityAfter());
    }

    @Test
    @DisplayName("MARKET cancellation without a limit price reports price zero")
    void marketCancellationHasZeroPrice() {
        publisher.publishOrderCancelled(order(OrderType.MARKET, null));

        TradeEventPayload payload = captureSent().payload();
        assertEquals(BigDecimal.ZERO, payload.price());
        assertNull(payload.executedPrice());
    }

    @Test
    @DisplayName("a broker failure is logged and swallowed, never propagated to the caller")
    void sendFailureSwallowed() {
        when(kafkaTemplate.send(anyString(), anyString(), any())).thenThrow(new RuntimeException("broker down"));

        assertDoesNotThrow(() -> publisher.publishOrderCancelled(order(OrderType.LIMIT, "1.00")));
    }
}
