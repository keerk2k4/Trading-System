-- migrations/025_create_price_alerts.sql
-- Price alerts: customer-defined price targets that send a PRICE_ALERT
-- notification (on the channel from trading.customer_preferences) the first
-- time a live quote's last price reaches the target. Fire once: a triggered
-- alert is terminal, so a quote burst never floods the customer.

BEGIN;

CREATE TABLE IF NOT EXISTS trading.price_alerts (
    alert_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    trading_account_id BIGINT NOT NULL
        REFERENCES trading.trading_accounts (trading_account_id) ON DELETE CASCADE,
    symbol VARCHAR(20) NOT NULL,
    direction VARCHAR(10) NOT NULL CHECK (direction IN ('ABOVE', 'BELOW')),
    target_price NUMERIC(18,2) NOT NULL CHECK (target_price > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'TRIGGERING', 'TRIGGERED', 'CANCELLED')),
    triggered_price NUMERIC(18,2) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    triggered_at TIMESTAMP NULL
);

CREATE INDEX IF NOT EXISTS idx_price_alerts_symbol_status
    ON trading.price_alerts (symbol, status);

CREATE INDEX IF NOT EXISTS idx_price_alerts_account_status
    ON trading.price_alerts (trading_account_id, status);

COMMIT;
