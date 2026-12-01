package com.tradingsystem.spring_boot_app.dto;

import com.tradingsystem.domain.enums.OrderSide;
import com.tradingsystem.domain.enums.OrderType;
import com.tradingsystem.exception.InvalidOrderArgumentException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.math.BigDecimal;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

@DisplayName("Order request bodies enforce the order contract")
class OrderRequestValidationTest {

    private static final String KEY = "6f2b1c2a-6a1e-4a4f-9c0d-2f7a1b3c4d5e";

    @Nested
    @DisplayName("UpdateOrderRequest.validateForUpdate")
    class UpdateOrder {

        @Test
        @DisplayName("setters and getters round-trip")
        void beanAccessors() {
            UpdateOrderRequest request = new UpdateOrderRequest();
            assertNull(request.getQuantity());
            assertNull(request.getPrice());

            request.setQuantity(5);
            request.setPrice(new BigDecimal("9.99"));

            assertEquals(Integer.valueOf(5), request.getQuantity());
            assertEquals(new BigDecimal("9.99"), request.getPrice());
        }

        @Test
        @DisplayName("an empty body is rejected")
        void emptyRejected() {
            assertThrows(InvalidOrderArgumentException.class,
                    () -> new UpdateOrderRequest(null, null).validateForUpdate(OrderType.LIMIT));
        }

        @Test
        @DisplayName("quantity below one is rejected")
        void quantityBelowOne() {
            assertThrows(InvalidOrderArgumentException.class,
                    () -> new UpdateOrderRequest(0, null).validateForUpdate(OrderType.LIMIT));
        }

        @Test
        @DisplayName("quantity-only amendments are valid for any order type")
        void quantityOnly() {
            assertDoesNotThrow(() -> new UpdateOrderRequest(3, null).validateForUpdate(OrderType.MARKET));
            assertDoesNotThrow(() -> new UpdateOrderRequest(3, null).validateForUpdate(OrderType.LIMIT));
        }

        @Test
        @DisplayName("price amendments are rejected for MARKET orders")
        void priceOnMarket() {
            assertThrows(InvalidOrderArgumentException.class,
                    () -> new UpdateOrderRequest(null, new BigDecimal("1.00")).validateForUpdate(OrderType.MARKET));
        }

        @Test
        @DisplayName("a well-formed price is valid when the order type is unknown or LIMIT")
        void validPrice() {
            assertDoesNotThrow(() -> new UpdateOrderRequest(null, new BigDecimal("0.01")).validateForUpdate(null));
            assertDoesNotThrow(() -> new UpdateOrderRequest(2, new BigDecimal("123.45")).validateForUpdate(OrderType.LIMIT));
        }

        @ParameterizedTest(name = "price {0} is rejected")
        @ValueSource(strings = {"0.00", "0.009", "-1.00", "1.234", "123456789012345678.00"})
        void invalidPrices(String price) {
            assertThrows(InvalidOrderArgumentException.class,
                    () -> new UpdateOrderRequest(null, new BigDecimal(price)).validateForUpdate(OrderType.LIMIT));
        }
    }

    @Nested
    @DisplayName("CreateOrderRequest.validateForCreate")
    class CreateOrder {

        private CreateOrderRequest request(OrderType type, String price) {
            return new CreateOrderRequest(type, "ACME", OrderSide.BUY, 1,
                    price == null ? null : new BigDecimal(price), KEY);
        }

        @Test
        @DisplayName("a missing order type defaults to LIMIT")
        void defaultsToLimit() {
            CreateOrderRequest request = request(null, "1.00");

            assertEquals(OrderType.LIMIT, request.getOrderType());
            assertEquals("ACME", request.getSymbol());
            assertEquals(OrderSide.BUY, request.getSide());
            assertEquals(Integer.valueOf(1), request.getQuantity());
            assertEquals(KEY, request.getIdempotencyKey());
        }

        @Test
        @DisplayName("MARKET without a price is valid")
        void marketWithoutPrice() {
            assertDoesNotThrow(() -> request(OrderType.MARKET, null).validateForCreate());
        }

        @Test
        @DisplayName("MARKET with a price is rejected")
        void marketWithPrice() {
            assertThrows(InvalidOrderArgumentException.class, () -> request(OrderType.MARKET, "1.00").validateForCreate());
        }

        @Test
        @DisplayName("LIMIT with a well-formed price is valid")
        void limitWithPrice() {
            assertDoesNotThrow(() -> request(OrderType.LIMIT, "25.50").validateForCreate());
        }

        @ParameterizedTest(name = "LIMIT price {0} is rejected")
        @ValueSource(strings = {"0.00", "0.001", "1.999", "123456789012345678.00"})
        void invalidLimitPrices(String price) {
            assertThrows(InvalidOrderArgumentException.class, () -> request(OrderType.LIMIT, price).validateForCreate());
        }

        @Test
        @DisplayName("LIMIT without a price is rejected")
        void limitWithoutPrice() {
            assertThrows(InvalidOrderArgumentException.class, () -> request(OrderType.LIMIT, null).validateForCreate());
        }
    }

    @Nested
    @DisplayName("CreateStrategyRequest defaults")
    class CreateStrategy {

        @Test
        @DisplayName("side defaults to BUY and quantity to one")
        void defaults() {
            CreateStrategyRequest request = new CreateStrategyRequest("AAPL", null, new BigDecimal("100.00"), null);

            assertEquals(OrderSide.BUY, request.getSide());
            assertEquals(Integer.valueOf(1), request.getQuantity());
            assertEquals("AAPL", request.getSymbol());
            assertEquals(new BigDecimal("100.00"), request.getTargetPrice());
        }

        @Test
        @DisplayName("explicit side and quantity are kept")
        void explicitValues() {
            CreateStrategyRequest request = new CreateStrategyRequest("AAPL", OrderSide.SELL, new BigDecimal("1.00"), 7);

            assertEquals(OrderSide.SELL, request.getSide());
            assertEquals(Integer.valueOf(7), request.getQuantity());
        }
    }
}
