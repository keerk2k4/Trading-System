package com.tradingsystem.spring_boot_app.mapper;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Mapper
public interface PriceAlertMapper {

    record PriceAlertRow(
            Long alertId,
            Long accountId,
            String symbol,
            String direction,
            BigDecimal targetPrice,
            String status,
            BigDecimal triggeredPrice,
            LocalDateTime createdAt,
            LocalDateTime updatedAt,
            LocalDateTime triggeredAt
    ) {
    }

    /** Insert parameter; MyBatis writes the generated alert_id back into it. */
    final class NewPriceAlert {
        private Long alertId;
        private final Long accountId;
        private final String symbol;
        private final String direction;
        private final BigDecimal targetPrice;

        public NewPriceAlert(Long accountId, String symbol, String direction, BigDecimal targetPrice) {
            this.accountId = accountId;
            this.symbol = symbol;
            this.direction = direction;
            this.targetPrice = targetPrice;
        }

        public Long getAlertId() {
            return alertId;
        }

        public void setAlertId(Long alertId) {
            this.alertId = alertId;
        }

        public Long getAccountId() {
            return accountId;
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

    @Insert("""
        INSERT INTO trading.price_alerts (
            trading_account_id, symbol, direction, target_price, status, created_at, updated_at
        )
        VALUES (
            #{accountId}, #{symbol}, #{direction}, #{targetPrice}, 'ACTIVE',
            CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        """)
    @Options(useGeneratedKeys = true, keyProperty = "alertId", keyColumn = "alert_id")
    int insert(NewPriceAlert alert);

    @Select("""
        SELECT alert_id, trading_account_id, symbol, direction,
               CAST(target_price AS numeric(18,2)) AS target_price,
               status,
               CAST(triggered_price AS numeric(18,2)) AS triggered_price,
               created_at, updated_at, triggered_at
        FROM trading.price_alerts
        WHERE trading_account_id = #{accountId}
        ORDER BY alert_id DESC
        """)
    List<PriceAlertRow> findByAccountId(@Param("accountId") Long accountId);

    @Select("""
        SELECT alert_id, trading_account_id, symbol, direction,
               CAST(target_price AS numeric(18,2)) AS target_price,
               status,
               CAST(triggered_price AS numeric(18,2)) AS triggered_price,
               created_at, updated_at, triggered_at
        FROM trading.price_alerts
        WHERE alert_id = #{alertId} AND trading_account_id = #{accountId}
        """)
    Optional<PriceAlertRow> findByIdAndAccountId(@Param("alertId") Long alertId,
                                                 @Param("accountId") Long accountId);

    @Update("""
        UPDATE trading.price_alerts
        SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
        WHERE alert_id = #{alertId}
          AND trading_account_id = #{accountId}
          AND status IN ('ACTIVE', 'TRIGGERING')
        """)
    int cancel(@Param("alertId") Long alertId, @Param("accountId") Long accountId);

    @Select("""
        SELECT alert_id, trading_account_id, symbol, direction,
               CAST(target_price AS numeric(18,2)) AS target_price,
               status,
               CAST(triggered_price AS numeric(18,2)) AS triggered_price,
               created_at, updated_at, triggered_at
        FROM trading.price_alerts
        WHERE symbol = #{symbol}
          AND status = 'ACTIVE'
        """)
    List<PriceAlertRow> findActiveBySymbol(@Param("symbol") String symbol);

    @Update("""
        UPDATE trading.price_alerts
        SET status = 'TRIGGERING', updated_at = CURRENT_TIMESTAMP
        WHERE alert_id = #{alertId}
          AND status = 'ACTIVE'
        """)
    int markTriggering(@Param("alertId") Long alertId);

    @Update("""
        UPDATE trading.price_alerts
        SET status = 'TRIGGERED',
            triggered_price = #{triggeredPrice},
            triggered_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE alert_id = #{alertId}
          AND status = 'TRIGGERING'
        """)
    int markTriggered(@Param("alertId") Long alertId,
                      @Param("triggeredPrice") BigDecimal triggeredPrice);

    @Update("""
        UPDATE trading.price_alerts
        SET status = 'ACTIVE', updated_at = CURRENT_TIMESTAMP
        WHERE alert_id = #{alertId}
          AND status = 'TRIGGERING'
        """)
    int markActive(@Param("alertId") Long alertId);
}
