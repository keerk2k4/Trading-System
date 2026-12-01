package com.tradingsystem.spring_boot_app.service;

import com.tradingsystem.domain.dto.PlaceOrderRequest;
import com.tradingsystem.domain.enums.OrderSide;
import com.tradingsystem.domain.enums.OrderStatus;
import com.tradingsystem.domain.enums.OrderType;
import com.tradingsystem.exception.InsufficientFundsException;
import com.tradingsystem.spring_boot_app.dto.CreateStrategyRequest;
import com.tradingsystem.spring_boot_app.dto.OrderResponse;
import com.tradingsystem.spring_boot_app.dto.StrategyPreferenceResponse;
import com.tradingsystem.spring_boot_app.exception.StrategyNotFoundException;
import com.tradingsystem.spring_boot_app.mapper.StrategyPreferenceMapper;
import com.tradingsystem.spring_boot_app.mapper.StrategyPreferenceMapper.StrategyPreferenceRow;
import com.tradingsystem.spring_boot_app.service.StrategyService.QuoteTriggerPrice;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@DisplayName("StrategyService places a MARKET order once the quote reaches the target")
class StrategyServiceTest {

    private static final LocalDateTime CREATED = LocalDateTime.of(2026, 10, 7, 9, 0);

    @Mock
    private StrategyPreferenceMapper strategies;
    @Mock
    private OrderService orders;

    private StrategyService service;

    @BeforeEach
    void setUp() {
        service = new StrategyService(strategies, orders);
    }

    private static StrategyPreferenceRow active(long id, String side, String target) {
        return new StrategyPreferenceRow(id, 7L, "AAPL", side, new BigDecimal(target), 3, "ACTIVE",
                null, CREATED, CREATED, null);
    }

    private static QuoteTriggerPrice quote(String price, String bid, String ask) {
        return new QuoteTriggerPrice(
                price == null ? null : new BigDecimal(price),
                bid == null ? null : new BigDecimal(bid),
                ask == null ? null : new BigDecimal(ask));
    }

    private static OrderResponse placed(String id) {
        return new OrderResponse(id, OrderStatus.NEW, "Order accepted, pending execution",
                "AAPL", OrderSide.BUY, 3, null, OrderType.MARKET);
    }

    @Test
    @DisplayName("create normalises the symbol, inserts and returns the stored row")
    void createInsertsNormalisedSymbol() {
        when(strategies.nextStrategyId()).thenReturn(11L);
        when(strategies.findByIdAndAccountId(11L, 7L)).thenReturn(Optional.of(active(11L, "SELL", "210.00")));

        StrategyPreferenceResponse response = service.create(7L,
                new CreateStrategyRequest("  aapl ", OrderSide.SELL, new BigDecimal("210.00"), 3));

        verify(strategies).insert(11L, 7L, "AAPL", "SELL", new BigDecimal("210.00"), 3);
        assertEquals(Long.valueOf(11L), response.strategyId());
        assertEquals(OrderSide.SELL, response.side());
        assertEquals("ACTIVE", response.status());
        assertEquals(CREATED.atOffset(ZoneOffset.UTC), response.createdOn());
        assertNull(response.triggeredOn());
    }

    @Test
    @DisplayName("create fails with STR-404 when the inserted row cannot be read back")
    void createRowMissing() {
        when(strategies.nextStrategyId()).thenReturn(11L);
        when(strategies.findByIdAndAccountId(11L, 7L)).thenReturn(Optional.empty());

        assertThrows(StrategyNotFoundException.class, () -> service.create(7L,
                new CreateStrategyRequest("AAPL", OrderSide.BUY, new BigDecimal("1.00"), 1)));
    }

    @Test
    @DisplayName("list maps every row, including triggered ones")
    void listMapsRows() {
        LocalDateTime triggeredAt = CREATED.plusHours(1);
        when(strategies.findByAccountId(7L)).thenReturn(List.of(
                active(1L, "BUY", "100.00"),
                new StrategyPreferenceRow(2L, 7L, "MSFT", "SELL", new BigDecimal("300.00"), 1, "TRIGGERED",
                        "ORD-9", CREATED, triggeredAt, triggeredAt)));

        List<StrategyPreferenceResponse> list = service.list(7L);

        assertEquals(2, list.size());
        assertEquals(OrderSide.BUY, list.get(0).side());
        assertEquals("ORD-9", list.get(1).triggeredOrderId());
        assertEquals(triggeredAt.atOffset(ZoneOffset.UTC), list.get(1).triggeredOn());
    }

    @Test
    @DisplayName("cancel succeeds when a row was updated")
    void cancelOwned() {
        when(strategies.cancel(4L, 7L)).thenReturn(1);

        service.cancel(7L, 4L);

        verify(strategies).cancel(4L, 7L);
    }

    @Test
    @DisplayName("cancelling a strategy the customer does not own is STR-404")
    void cancelMissing() {
        when(strategies.cancel(4L, 7L)).thenReturn(0);

        assertThrows(StrategyNotFoundException.class, () -> service.cancel(7L, 4L));
    }

    @Test
    @DisplayName("null or blank symbols are ignored without a lookup")
    void blankSymbolIgnored() {
        service.evaluateAgainstQuote(null, quote("1.00", null, null));
        service.evaluateAgainstQuote("   ", quote("1.00", null, null));

        verifyNoInteractions(strategies, orders);
    }

    @Test
    @DisplayName("BUY triggers at or below target using the ask and records the order id")
    void buyTriggersOnAsk() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "BUY", "150.00")));
        when(strategies.markTriggering(1L)).thenReturn(1);
        when(orders.placeOrder(any())).thenReturn(placed("ORD-42"));

        service.evaluateAgainstQuote(" aapl ", quote("160.00", "149.00", "150.00"));

        ArgumentCaptor<PlaceOrderRequest> request = ArgumentCaptor.forClass(PlaceOrderRequest.class);
        verify(orders).placeOrder(request.capture());
        assertEquals(OrderType.MARKET, request.getValue().getOrderType());
        assertEquals(OrderSide.BUY, request.getValue().getSide());
        assertEquals(Long.valueOf(7L), request.getValue().getAccountId());
        assertEquals(Integer.valueOf(3), request.getValue().getQuantity());
        assertNull(request.getValue().getPrice());
        assertTrue(request.getValue().getIdempotencyKey().startsWith("STRAT-1-"));
        verify(strategies).markTriggered(1L, "ORD-42");
    }

    @Test
    @DisplayName("BUY falls back to last price when no ask is quoted")
    void buyFallsBackToPrice() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "BUY", "150.00")));
        when(strategies.markTriggering(1L)).thenReturn(1);
        when(orders.placeOrder(any())).thenReturn(placed("ORD-43"));

        service.evaluateAgainstQuote("AAPL", quote("149.99", null, null));

        verify(strategies).markTriggered(1L, "ORD-43");
    }

    @Test
    @DisplayName("BUY does not trigger while the ask is above target")
    void buyAboveTargetIgnored() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "BUY", "150.00")));

        service.evaluateAgainstQuote("AAPL", quote("140.00", "140.00", "150.01"));

        verify(strategies, never()).markTriggering(anyLong());
        verifyNoInteractions(orders);
    }

    @Test
    @DisplayName("SELL triggers at or above target using the bid")
    void sellTriggersOnBid() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(2L, "SELL", "200.00")));
        when(strategies.markTriggering(2L)).thenReturn(1);
        when(orders.placeOrder(any())).thenReturn(placed("ORD-44"));

        service.evaluateAgainstQuote("AAPL", quote("190.00", "200.00", "201.00"));

        verify(strategies).markTriggered(2L, "ORD-44");
    }

    @Test
    @DisplayName("SELL falls back to last price and ignores a price below target")
    void sellBelowTargetIgnored() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(2L, "SELL", "200.00")));

        service.evaluateAgainstQuote("AAPL", quote("199.99", null, "205.00"));

        verify(strategies, never()).markTriggering(anyLong());
    }

    @Test
    @DisplayName("a quote with no usable price for the side is ignored")
    void noExecutablePrice() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(
                active(1L, "BUY", "150.00"), active(2L, "SELL", "200.00")));

        service.evaluateAgainstQuote("AAPL", quote(null, null, null));

        verify(strategies, never()).markTriggering(anyLong());
        verifyNoInteractions(orders);
    }

    @Test
    @DisplayName("a strategy already claimed by another quote does not place a second order")
    void alreadyClaimed() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "BUY", "150.00")));
        when(strategies.markTriggering(1L)).thenReturn(0);

        service.evaluateAgainstQuote("AAPL", quote("140.00", null, "140.00"));

        verifyNoInteractions(orders);
        verify(strategies, never()).markTriggered(anyLong(), anyString());
    }

    @Test
    @DisplayName("a failed order placement re-arms the strategy as ACTIVE")
    void failedPlacementRearms() {
        when(strategies.findActiveBySymbol("AAPL")).thenReturn(List.of(active(1L, "BUY", "150.00")));
        when(strategies.markTriggering(1L)).thenReturn(1);
        when(orders.placeOrder(any())).thenThrow(new InsufficientFundsException(BigDecimal.TEN, BigDecimal.ONE));

        service.evaluateAgainstQuote("AAPL", quote("140.00", null, "140.00"));

        verify(strategies).markActive(1L);
        verify(strategies, never()).markTriggered(anyLong(), anyString());
    }
}
