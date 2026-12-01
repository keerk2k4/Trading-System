package com.tradingsystem.spring_boot_app.service;

import com.tradingsystem.domain.dto.PlaceOrderRequest;
import com.tradingsystem.domain.entities.Account;
import com.tradingsystem.domain.entities.Holding;
import com.tradingsystem.domain.entities.Instrument;
import com.tradingsystem.domain.entities.Order;
import com.tradingsystem.domain.entities.User;
import com.tradingsystem.domain.enums.AssetClass;
import com.tradingsystem.domain.enums.OrderSide;
import com.tradingsystem.domain.enums.OrderStatus;
import com.tradingsystem.domain.enums.OrderType;
import com.tradingsystem.domain.enums.ProductType;
import com.tradingsystem.domain.enums.TradingStatus;
import com.tradingsystem.domain.enums.UserStatus;
import com.tradingsystem.exception.AccountNotFoundException;
import com.tradingsystem.exception.InsufficientFundsException;
import com.tradingsystem.exception.InsufficientHoldingsException;
import com.tradingsystem.exception.InstrumentNotFoundException;
import com.tradingsystem.exception.InvalidOrderArgumentException;
import com.tradingsystem.spring_boot_app.dto.OrderResponse;
import com.tradingsystem.spring_boot_app.exception.OrderNotFoundException;
import com.tradingsystem.spring_boot_app.kafka.KafkaMessageEnvelope;
import com.tradingsystem.spring_boot_app.kafka.OrderPlacedPayload;
import com.tradingsystem.spring_boot_app.kafka.QuotePayload;
import com.tradingsystem.spring_boot_app.kafka.TradeEventPublisher;
import com.tradingsystem.spring_boot_app.mapper.AccountMapper;
import com.tradingsystem.spring_boot_app.mapper.HoldingMapper;
import com.tradingsystem.spring_boot_app.mapper.InstrumentMapper;
import com.tradingsystem.spring_boot_app.mapper.OrderMapper;
import com.tradingsystem.spring_boot_app.mapper.PositionMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("OrderService places, cancels and amends orders")
class OrderServiceTest {

    private static final String KEY = "6f2b1c2a-6a1e-4a4f-9c0d-2f7a1b3c4d5e";

    @Mock
    private AccountMapper accounts;
    @Mock
    private InstrumentMapper instruments;
    @Mock
    private OrderMapper orders;
    @Mock
    private PositionMapper positions;
    @Mock
    private HoldingMapper holdingMapper;
    @Mock
    private KafkaTemplate<String, KafkaMessageEnvelope<OrderPlacedPayload>> kafkaTemplate;
    @Mock
    private TradeEventPublisher tradeEvents;

    private LatestPriceCache priceCache;
    private OrderService service;

    @BeforeEach
    void setUp() {
        TransactionSynchronizationManager.initSynchronization();
        priceCache = new LatestPriceCache();
        service = new OrderService(accounts, instruments, orders, positions, holdingMapper,
                priceCache, kafkaTemplate, tradeEvents);
    }

    @AfterEach
    void tearDown() {
        TransactionSynchronizationManager.clearSynchronization();
    }

    private static Account account(String cash) {
        User user = new User("9", "Test", "User", "test@example.com", "123", "hash", UserStatus.ACTIVE);
        return new Account(1L, "ACC-001", user, new BigDecimal(cash), TradingStatus.ACTIVE, 0L);
    }

    private static Instrument acme() {
        return new Instrument(2L, "ACME", "Acme Corp", AssetClass.EQUITY, "USD");
    }

    private static Order order(long id, Account account, OrderType type, OrderSide side, int qty, String price) {
        return new Order(id, account, acme(), type, side, ProductType.DELIVERY, qty,
                price == null ? null : new BigDecimal(price), null, KEY);
    }

    private static QuotePayload quote(String price, String bid, String ask) {
        return new QuotePayload("ACME",
                price == null ? null : new BigDecimal(price),
                bid == null ? null : new BigDecimal(bid),
                ask == null ? null : new BigDecimal(ask),
                "USD", null, null, null, "open", false, "2026-10-08T09:00:00Z");
    }

    private static void commit() {
        TransactionSynchronizationManager.getSynchronizations().forEach(TransactionSynchronization::afterCommit);
    }

    @Nested
    @DisplayName("placeOrder")
    class PlaceOrder {

        private void stubAccountAndInstrument(String cash) {
            when(accounts.findAccountById(1L)).thenReturn(Optional.of(account(cash)));
            when(instruments.findInstrumentBySymbol("ACME")).thenReturn(Optional.of(acme()));
            when(orders.nextOrderId()).thenReturn(7L);
        }

        @Test
        @DisplayName("unknown account throws AccountNotFoundException before touching instruments")
        void unknownAccount() {
            when(accounts.findAccountById(1L)).thenReturn(Optional.empty());

            assertThrows(AccountNotFoundException.class, () -> service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.LIMIT, "ACME", OrderSide.BUY, 1, new BigDecimal("1.00"), KEY)));
            verifyNoInteractions(instruments);
        }

        @Test
        @DisplayName("unknown symbol throws InstrumentNotFoundException and inserts nothing")
        void unknownSymbol() {
            when(accounts.findAccountById(1L)).thenReturn(Optional.of(account("100.00")));
            when(instruments.findInstrumentBySymbol("NOPE")).thenReturn(Optional.empty());

            assertThrows(InstrumentNotFoundException.class, () -> service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.LIMIT, "NOPE", OrderSide.BUY, 1, new BigDecimal("1.00"), KEY)));
            verify(orders, never()).insertOrder(any());
        }

        @Test
        @DisplayName("ORDER_PLACED is published to the orders topic only after commit")
        void publishesOrderPlacedAfterCommit() {
            stubAccountAndInstrument("1000.00");

            service.placeOrder(new PlaceOrderRequest(1L, OrderType.LIMIT, "ACME", OrderSide.BUY, 4,
                    new BigDecimal("10.00"), KEY));

            verifyNoInteractions(kafkaTemplate);
            commit();

            @SuppressWarnings("unchecked")
            ArgumentCaptor<KafkaMessageEnvelope<OrderPlacedPayload>> event = ArgumentCaptor.forClass(KafkaMessageEnvelope.class);
            verify(kafkaTemplate).send(eq("orders"), eq("1"), event.capture());
            assertEquals("ORDER_PLACED", event.getValue().eventType());
            assertEquals("trade-api", event.getValue().source());
            OrderPlacedPayload payload = event.getValue().payload();
            assertEquals("7", payload.orderId());
            assertEquals("ACME", payload.symbol());
            assertEquals("LIMIT", payload.orderType());
            assertEquals("BUY", payload.side());
            assertEquals(Integer.valueOf(4), payload.quantity());
            assertEquals(KEY, payload.idempotencyKey());
        }

        @Test
        @DisplayName("MARKET BUY is validated against the cached ask")
        void marketBuyUsesAsk() {
            stubAccountAndInstrument("100.00");
            priceCache.update(quote("9.00", "8.00", "11.00"));

            // 10 x ask 11.00 = 110.00 > 100.00 cash, although price 9.00 would be affordable.
            assertThrows(InsufficientFundsException.class, () -> service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.BUY, 10, null, KEY)));
        }

        @Test
        @DisplayName("MARKET BUY within the ask is accepted as NEW with MARKET type")
        void marketBuyAccepted() {
            stubAccountAndInstrument("1000.00");
            priceCache.update(quote("9.00", "8.00", "11.00"));

            OrderResponse response = service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.BUY, 10, null, KEY));

            assertEquals("ORD-7", response.orderId());
            assertEquals(OrderStatus.NEW, response.status());
            assertEquals(OrderType.MARKET, response.orderType());
            verify(orders).insertOrder(any(Order.class));
        }

        @Test
        @DisplayName("MARKET BUY falls back to last price when the quote has no ask")
        void marketBuyFallsBackToPrice() {
            stubAccountAndInstrument("50.00");
            priceCache.update(quote("6.00", "5.00", null));

            assertThrows(InsufficientFundsException.class, () -> service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.BUY, 10, null, KEY)));
        }

        @Test
        @DisplayName("MARKET BUY without any live quote is rejected as invalid input")
        void marketBuyWithoutQuote() {
            stubAccountAndInstrument("1000.00");

            assertThrows(InvalidOrderArgumentException.class,
                    () -> service.placeOrder(
                            new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.BUY, 1, null, KEY)));
            verify(orders, never()).insertOrder(any());
        }

        @Test
        @DisplayName("MARKET BUY whose quote has neither ask nor price is rejected")
        void marketBuyWithoutExecutablePrice() {
            stubAccountAndInstrument("1000.00");
            priceCache.update(quote(null, "5.00", null));

            assertThrows(InvalidOrderArgumentException.class,
                    () -> service.placeOrder(
                            new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.BUY, 1, null, KEY)));
        }

        @Test
        @DisplayName("MARKET order whose request symbol differs in case from the instrument skips the quote lookup")
        void marketSymbolCaseMismatchSkipsQuote() {
            when(accounts.findAccountById(1L)).thenReturn(Optional.of(account("0.00")));
            when(instruments.findInstrumentBySymbol("acme")).thenReturn(Optional.of(acme()));
            when(orders.nextOrderId()).thenReturn(9L);

            OrderResponse response = service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.MARKET, "acme", OrderSide.BUY, 1, null, KEY));

            assertEquals("ORD-9", response.orderId());
            assertEquals("ACME", response.symbol());
        }

        @Test
        @DisplayName("MARKET SELL with enough holdings is accepted")
        void marketSellAccepted() {
            Account account = account("0.00");
            when(accounts.findAccountById(1L)).thenReturn(Optional.of(account));
            when(instruments.findInstrumentBySymbol("ACME")).thenReturn(Optional.of(acme()));
            when(orders.nextOrderId()).thenReturn(8L);
            when(holdingMapper.findHoldingByAccountAndInstrument(1L, 2L)).thenReturn(Optional.of(
                    new Holding(3L, account, acme(), 20, new BigDecimal("5.00"))));

            OrderResponse response = service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.MARKET, "ACME", OrderSide.SELL, 5, null, KEY));

            assertEquals("ORD-8", response.orderId());
            assertEquals(OrderSide.SELL, response.side());
        }

        @Test
        @DisplayName("SELL without holdings is rejected with InsufficientHoldingsException")
        void sellWithoutHoldings() {
            stubAccountAndInstrument("0.00");
            when(holdingMapper.findHoldingByAccountAndInstrument(1L, 2L)).thenReturn(Optional.empty());

            assertThrows(InsufficientHoldingsException.class, () -> service.placeOrder(
                    new PlaceOrderRequest(1L, OrderType.LIMIT, "ACME", OrderSide.SELL, 5, new BigDecimal("10.00"), KEY)));
            verify(orders, never()).insertOrder(any());
        }
    }

    @Nested
    @DisplayName("cancelOrder")
    class CancelOrder {

        @Test
        @DisplayName("non-numeric id is reported as order not found")
        void nonNumericId() {
            assertThrows(OrderNotFoundException.class, () -> service.cancelOrder("abc"));
            verifyNoInteractions(orders);
        }

        @Test
        @DisplayName("unknown id is reported as order not found")
        void unknownId() {
            when(orders.findOrderById(5L)).thenReturn(Optional.empty());

            assertThrows(OrderNotFoundException.class, () -> service.cancelOrder("5"));
            verify(orders, never()).updateOrderStatusIfCurrent(anyLong(), any(), any());
        }

        @Test
        @DisplayName("an order that already left NEW is not cancellable")
        void alreadyTerminal() {
            when(orders.findOrderById(5L)).thenReturn(Optional.of(
                    order(5L, account("10.00"), OrderType.LIMIT, OrderSide.BUY, 1, "1.00")));
            when(orders.updateOrderStatusIfCurrent(5L, OrderStatus.NEW, OrderStatus.CANCELLED)).thenReturn(0);

            assertThrows(IllegalStateException.class, () -> service.cancelOrder("5"));
            assertTrue(TransactionSynchronizationManager.getSynchronizations().isEmpty());
        }

        @Test
        @DisplayName("a NEW order is cancelled and ORDER_CANCELLED is published after commit")
        void cancelsAndPublishesAfterCommit() {
            Order working = order(5L, account("10.00"), OrderType.LIMIT, OrderSide.BUY, 3, "2.50");
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working));
            when(orders.updateOrderStatusIfCurrent(5L, OrderStatus.NEW, OrderStatus.CANCELLED)).thenReturn(1);

            OrderResponse response = service.cancelOrder("5");

            assertEquals("ORD-5", response.orderId());
            assertEquals(OrderStatus.CANCELLED, response.status());
            assertEquals("Order cancelled", response.message());
            assertEquals("ACME", response.symbol());
            assertEquals(3, response.quantity());
            verifyNoInteractions(tradeEvents);

            commit();
            verify(tradeEvents).publishOrderCancelled(working);
        }
    }

    @Nested
    @DisplayName("updateOrder")
    class UpdateOrder {

        private Order stubWorking(OrderType type, OrderSide side, int qty, String price, String cash) {
            Order working = order(5L, account(cash), type, side, qty, price);
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working));
            return working;
        }

        @Test
        @DisplayName("non-numeric id is reported as order not found")
        void nonNumericId() {
            assertThrows(OrderNotFoundException.class, () -> service.updateOrder("x1", 1, null));
        }

        @Test
        @DisplayName("unknown id is reported as order not found")
        void unknownId() {
            when(orders.findOrderById(5L)).thenReturn(Optional.empty());

            assertThrows(OrderNotFoundException.class, () -> service.updateOrder("5", 1, null));
        }

        @Test
        @DisplayName("an order that is no longer NEW cannot be amended")
        void notNew() {
            Order filled = stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");
            filled.transitionTo(OrderStatus.FILLED);

            assertThrows(IllegalStateException.class, () -> service.updateOrder("5", 2, null));
            verify(orders, never()).updateWorkingOrder(anyLong(), any(), any());
        }

        @Test
        @DisplayName("an empty amendment is invalid")
        void emptyAmendment() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");

            assertThrows(InvalidOrderArgumentException.class, () -> service.updateOrder("5", null, null));
        }

        @Test
        @DisplayName("a MARKET order's price cannot be amended")
        void marketPriceAmendment() {
            stubWorking(OrderType.MARKET, OrderSide.BUY, 1, null, "10.00");

            assertThrows(InvalidOrderArgumentException.class,
                    () -> service.updateOrder("5", null, new BigDecimal("1.00")));
        }

        @Test
        @DisplayName("quantity below one is invalid")
        void quantityBelowOne() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");

            assertThrows(InvalidOrderArgumentException.class, () -> service.updateOrder("5", 0, null));
        }

        @Test
        @DisplayName("LIMIT price below one cent is invalid")
        void limitPriceTooSmall() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");

            assertThrows(InvalidOrderArgumentException.class,
                    () -> service.updateOrder("5", null, new BigDecimal("0.001")));
        }

        @Test
        @DisplayName("LIMIT price with more than two decimals is invalid")
        void limitPriceTooPrecise() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");

            assertThrows(InvalidOrderArgumentException.class,
                    () -> service.updateOrder("5", null, new BigDecimal("1.234")));
        }

        @Test
        @DisplayName("BUY amendment the account cannot afford is rejected")
        void buyUnaffordable() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "10.00");

            assertThrows(InsufficientFundsException.class, () -> service.updateOrder("5", 11, null));
            verify(orders, never()).updateWorkingOrder(anyLong(), any(), any());
        }

        @Test
        @DisplayName("affordable LIMIT BUY amendment is written and re-read")
        void buyAmended() {
            Account account = account("100.00");
            Order working = order(5L, account, OrderType.LIMIT, OrderSide.BUY, 1, "1.00");
            Order amended = order(5L, account, OrderType.LIMIT, OrderSide.BUY, 4, "2.00");
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working), Optional.of(amended));
            when(orders.updateWorkingOrder(5L, 4, new BigDecimal("2.00"))).thenReturn(1);

            OrderResponse response = service.updateOrder("5", 4, new BigDecimal("2.00"));

            assertEquals("ORD-5", response.orderId());
            assertEquals(OrderStatus.NEW, response.status());
            assertEquals("Order updated", response.message());
            assertEquals(4, response.quantity());
            assertEquals(0, new BigDecimal("2.00").compareTo(response.price()));
            assertEquals(OrderType.LIMIT, response.orderType());
        }

        @Test
        @DisplayName("MARKET BUY quantity amendment is checked against the live ask")
        void marketBuyCheckedAgainstAsk() {
            stubWorking(OrderType.MARKET, OrderSide.BUY, 1, null, "100.00");
            priceCache.update(quote("9.00", "8.00", "11.00"));

            assertThrows(InsufficientFundsException.class, () -> service.updateOrder("5", 10, null));
        }

        @Test
        @DisplayName("MARKET BUY quantity amendment within funds is accepted")
        void marketBuyAmended() {
            Account account = account("100.00");
            Order working = order(5L, account, OrderType.MARKET, OrderSide.BUY, 1, null);
            Order amended = order(5L, account, OrderType.MARKET, OrderSide.BUY, 5, null);
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working), Optional.of(amended));
            when(orders.updateWorkingOrder(5L, 5, null)).thenReturn(1);
            priceCache.update(quote("9.00", "8.00", "11.00"));

            OrderResponse response = service.updateOrder("5", 5, null);

            assertEquals(5, response.quantity());
            assertEquals(OrderType.MARKET, response.orderType());
        }

        @Test
        @DisplayName("SELL amendment above held quantity is rejected")
        void sellAboveHoldings() {
            Order working = stubWorking(OrderType.LIMIT, OrderSide.SELL, 1, "1.00", "0.00");
            when(holdingMapper.findHoldingByAccountAndInstrument(1L, 2L)).thenReturn(Optional.of(
                    new Holding(3L, working.getAccount(), acme(), 3, new BigDecimal("1.00"))));

            assertThrows(InsufficientHoldingsException.class, () -> service.updateOrder("5", 4, null));
        }

        @Test
        @DisplayName("SELL amendment with no holding row counts as zero held")
        void sellWithoutHoldingRow() {
            stubWorking(OrderType.LIMIT, OrderSide.SELL, 1, "1.00", "0.00");
            when(holdingMapper.findHoldingByAccountAndInstrument(1L, 2L)).thenReturn(Optional.empty());

            assertThrows(InsufficientHoldingsException.class, () -> service.updateOrder("5", 1, null));
        }

        @Test
        @DisplayName("SELL amendment within holdings is accepted")
        void sellAmended() {
            Account account = account("0.00");
            Order working = order(5L, account, OrderType.LIMIT, OrderSide.SELL, 1, "1.00");
            Order amended = order(5L, account, OrderType.LIMIT, OrderSide.SELL, 3, "1.00");
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working), Optional.of(amended));
            when(holdingMapper.findHoldingByAccountAndInstrument(1L, 2L)).thenReturn(Optional.of(
                    new Holding(3L, account, acme(), 3, new BigDecimal("1.00"))));
            when(orders.updateWorkingOrder(5L, 3, null)).thenReturn(1);

            OrderResponse response = service.updateOrder("5", 3, null);

            assertEquals(OrderSide.SELL, response.side());
            assertEquals(3, response.quantity());
        }

        @Test
        @DisplayName("a concurrent fill between read and write surfaces as not amendable")
        void lostRaceWithExecutor() {
            stubWorking(OrderType.LIMIT, OrderSide.BUY, 1, "1.00", "100.00");
            when(orders.updateWorkingOrder(5L, 2, null)).thenReturn(0);

            assertThrows(IllegalStateException.class, () -> service.updateOrder("5", 2, null));
        }

        @Test
        @DisplayName("order vanishing after the write is reported as not found")
        void vanishedAfterWrite() {
            Order working = order(5L, account("100.00"), OrderType.LIMIT, OrderSide.BUY, 1, "1.00");
            when(orders.findOrderById(5L)).thenReturn(Optional.of(working), Optional.empty());
            when(orders.updateWorkingOrder(5L, 2, null)).thenReturn(1);

            assertThrows(OrderNotFoundException.class, () -> service.updateOrder("5", 2, null));
        }
    }

    @Nested
    @DisplayName("latestQuote")
    class LatestQuote {

        @Test
        @DisplayName("null symbol yields empty")
        void nullSymbol() {
            assertTrue(service.latestQuote(null).isEmpty());
        }

        @Test
        @DisplayName("cached symbol is returned case-insensitively")
        void cachedSymbol() {
            priceCache.update(quote("9.00", "8.00", "11.00"));

            assertEquals("ACME", service.latestQuote("acme").orElseThrow().symbol());
            assertTrue(service.latestQuote("OTHER").isEmpty());
        }
    }

    @Test
    @DisplayName("duplicate idempotency key never reaches the insert")
    void duplicateKey() {
        when(accounts.findAccountById(1L)).thenReturn(Optional.of(account("1000.00")));
        when(instruments.findInstrumentBySymbol("ACME")).thenReturn(Optional.of(acme()));
        when(orders.nextOrderId()).thenReturn(7L);
        when(orders.existsByIdempotencyKey(anyString())).thenReturn(true);

        assertThrows(com.tradingsystem.exception.DuplicateOrderException.class, () -> service.placeOrder(
                new PlaceOrderRequest(1L, OrderType.LIMIT, "ACME", OrderSide.BUY, 1, new BigDecimal("1.00"), KEY)));
        verify(orders, never()).insertOrder(any());
    }
}
