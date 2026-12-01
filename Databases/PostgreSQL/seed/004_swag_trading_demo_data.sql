-- seed/004_swag_trading_demo_data.sql
-- A demo customer with a year of trading history, for showing the platform:
-- portfolio, P&L, order history, notifications and charts all have data.
--
-- Twelve months of trading across all eight instruments with saved candles.
-- Every fill is at that day's real closing price from the saved Fauxnance
-- candles (Frontend/frontend-app/public/candles/*.json), so the Portfolio
-- page's value-over-time chart passes through each trade. The trades are demo
-- data; the prices are not. Generated and cross-checked by replaying the plan
-- with the executor's SettlementService rules (weighted average cost rounded
-- to cents; a SELL keeps the average and books realised P&L against it).
--
-- Sign in:  username  swag_trader
--           password  SwagTrading@2026
--           email     keerthanak2k4@gmail.com  (receives OTP / reset / alert emails)
--
--   date        order                  fill      qty after  avg cost after  realised
--   2025-10-10  BUY   25 AAPL  LIMIT     245.27         25          245.27  
--   2025-11-14  BUY   40 NVDA  LIMIT     190.17         40          190.17  
--   2025-11-24  BUY   20 GOOGL LIMIT     318.58         20          318.58  
--   2025-12-15  BUY    8 TSLA  MARKET    475.31          8          475.31  
--   2026-03-20  BUY   20 MSFT  LIMIT     381.87         20          381.87  
--   2026-03-25  BUY   15 AMZN  MARKET    211.71         15          211.71  
--   2026-03-27  BUY   15 META  LIMIT     525.72         15          525.72  
--   2026-03-30  SELL   4 TSLA  MARKET    355.28          4          475.31  -480.12
--   2026-04-15  BUY   15 AAPL  LIMIT     266.43         40          253.21  
--   2026-05-20  SELL  15 GOOGL LIMIT     388.91          5          318.58  +1054.95
--   2026-06-25  BUY  100 NFLX  MARKET     70.90        100           70.90  
--   2026-07-28  BUY   20 NVDA  MARKET    197.01         60          192.45  
--   2026-07-29  BUY   10 TSLA  LIMIT     298.32         14          348.89  
--   2026-08-05  BUY   10 AMZN  LIMIT   cancelled (limit 240.00)
--   2026-08-20  SELL  20 NVDA  LIMIT     216.85         40          192.45  +488.00
--   2026-09-02  SELL  60 NFLX  LIMIT      82.73         40           70.90  +709.80
--   2026-09-03  SELL   8 TSLA  LIMIT     376.36          6          348.89  +219.76
--   2026-09-10  SELL  10 AAPL  LIMIT     326.57         30          253.21  +733.60
--   2026-09-15  BUY    5 META  LIMIT   rejected (limit 600.00)
--   2026-09-24  SELL   5 META  LIMIT     777.59         10          525.72  +1259.35
--   2026-09-28  BUY   10 MSFT  MARKET    509.22         30          424.32
--   2026-09-30  SELL   5 GOOGL LIMIT     344.08          0          318.58  +127.50
--   2026-10-01  SELL  10 META  MARKET    725.93          0          525.72  +2002.10
--
--   GOOGL and META are fully sold, so (as SettlementService does) they have no
--   position or holding rows; six instruments are held.
--
--   Cash: 100000.00 deposited - 65713.53 bought + 35699.80 sold = 69986.27
--   Realised P&L: 6114.94
--   At the last saved closes (2026-10-06): market value 44333.53, cost 36128.89,
--   unrealised 8204.64, total value 114319.80
--
-- Like 001 and 003, the user is written by SQL rather than by auth-service, so
-- email, phone and KYC fields are plaintext (FieldEncryptionService reads
-- plaintext unchanged) and the lookup hashes are NULL. The password hash is a
-- real bcrypt (cost 12) hash of the password above.
--
-- Ids use the 7xx range and account 7, clear of 002 (small ids) and 003 (6xx).

BEGIN;

-- ============================================================
-- USER, ROLE AND KYC (auth)
-- ============================================================

INSERT INTO trading.users (user_id, user_name, password_hash, email, phone, first_name, last_name, status)
VALUES (
    '550e8400-e29b-41d4-a716-446655440007'::uuid,
    'swag_trader',
    '$2a$12$iqJlaTJkQMTiWJ1O3tx.5OzcR2rPr2tcNEn4UjSMdIWlvxfUpDu..',
    'keerthanak2k4@gmail.com',
    '+919800000007',
    'Swag',
    'Trader',
    'ACTIVE'
);

INSERT INTO auth.users (user_id, user_name, password_hash, email, phone, first_name, last_name, status)
SELECT user_id, user_name, password_hash, email, phone, first_name, last_name, status
FROM trading.users
WHERE user_id = '550e8400-e29b-41d4-a716-446655440007'::uuid;

INSERT INTO auth.user_roles (user_id, role)
VALUES ('550e8400-e29b-41d4-a716-446655440007'::uuid, 'CUSTOMER');

-- KYC already approved, so the customer screens open straight away.
INSERT INTO auth.kyc (user_id, status, date_of_birth, document_type, document_number, submitted_at, reviewed_at)
VALUES (
    '550e8400-e29b-41d4-a716-446655440007'::uuid,
    'APPROVED',
    '1995-06-18',
    'PASSPORT',
    'P7007007',
    '2025-10-07 09:00:00',
    '2025-10-08 10:00:00'
);

-- ============================================================
-- ACCOUNT
-- ============================================================

INSERT INTO trading.trading_accounts (
    trading_account_id,
    account_number,
    user_id,
    available_balance,
    account_status,
    version,
    created_at
) VALUES (
    7,
    'ACC-100007',
    '550e8400-e29b-41d4-a716-446655440007',
    69986.27,
    'ACTIVE',
    0,
    '2025-10-08 09:00:00'
);

-- ============================================================
-- ORDERS (instrument ids: 1 AAPL, 2 MSFT, 3 GOOGL, 4 AMZN, 5 TSLA, 6 NVDA, 7 META, 8 NFLX)
-- ============================================================
-- Filled at the day's close, at 19:55 UTC just before the US close, so each
-- fill lies on its candle's date. MARKET orders carry no limit price.

INSERT INTO trading.orders (
    order_id,
    idempotency_key,
    trading_account_id,
    instrument_id,
    side,
    order_type,
    status,
    limit_price,
    quantity,
    created_at,
    updated_at,
    filled_price,
    filled_at,
    realized_avg_cost,
    realized_pnl
) VALUES
(701, 'IDEMP-SWAG-000701', 7, 1, 'BUY', 'LIMIT', 'FILLED', 245.2700, 25.0000,
    '2025-10-10 19:54:00', '2025-10-10 19:55:00', 245.2700, '2025-10-10 19:55:00', NULL, NULL),
(702, 'IDEMP-SWAG-000702', 7, 6, 'BUY', 'LIMIT', 'FILLED', 190.1700, 40.0000,
    '2025-11-14 19:54:00', '2025-11-14 19:55:00', 190.1700, '2025-11-14 19:55:00', NULL, NULL),
(703, 'IDEMP-SWAG-000703', 7, 3, 'BUY', 'LIMIT', 'FILLED', 318.5800, 20.0000,
    '2025-11-24 19:54:00', '2025-11-24 19:55:00', 318.5800, '2025-11-24 19:55:00', NULL, NULL),
(704, 'IDEMP-SWAG-000704', 7, 5, 'BUY', 'MARKET', 'FILLED', NULL, 8.0000,
    '2025-12-15 19:54:00', '2025-12-15 19:55:00', 475.3100, '2025-12-15 19:55:00', NULL, NULL),
(705, 'IDEMP-SWAG-000705', 7, 2, 'BUY', 'LIMIT', 'FILLED', 381.8700, 20.0000,
    '2026-03-20 19:54:00', '2026-03-20 19:55:00', 381.8700, '2026-03-20 19:55:00', NULL, NULL),
(706, 'IDEMP-SWAG-000706', 7, 4, 'BUY', 'MARKET', 'FILLED', NULL, 15.0000,
    '2026-03-25 19:54:00', '2026-03-25 19:55:00', 211.7100, '2026-03-25 19:55:00', NULL, NULL),
(707, 'IDEMP-SWAG-000707', 7, 7, 'BUY', 'LIMIT', 'FILLED', 525.7200, 15.0000,
    '2026-03-27 19:54:00', '2026-03-27 19:55:00', 525.7200, '2026-03-27 19:55:00', NULL, NULL),
(708, 'IDEMP-SWAG-000708', 7, 5, 'SELL', 'MARKET', 'FILLED', NULL, 4.0000,
    '2026-03-30 19:54:00', '2026-03-30 19:55:00', 355.2800, '2026-03-30 19:55:00', 475.3100, -480.1200),
(709, 'IDEMP-SWAG-000709', 7, 1, 'BUY', 'LIMIT', 'FILLED', 266.4300, 15.0000,
    '2026-04-15 19:54:00', '2026-04-15 19:55:00', 266.4300, '2026-04-15 19:55:00', NULL, NULL),
(710, 'IDEMP-SWAG-000710', 7, 3, 'SELL', 'LIMIT', 'FILLED', 388.9100, 15.0000,
    '2026-05-20 19:54:00', '2026-05-20 19:55:00', 388.9100, '2026-05-20 19:55:00', 318.5800, 1054.9500),
(711, 'IDEMP-SWAG-000711', 7, 8, 'BUY', 'MARKET', 'FILLED', NULL, 100.0000,
    '2026-06-25 19:54:00', '2026-06-25 19:55:00', 70.9000, '2026-06-25 19:55:00', NULL, NULL),
(712, 'IDEMP-SWAG-000712', 7, 6, 'BUY', 'MARKET', 'FILLED', NULL, 20.0000,
    '2026-07-28 19:54:00', '2026-07-28 19:55:00', 197.0100, '2026-07-28 19:55:00', NULL, NULL),
(713, 'IDEMP-SWAG-000713', 7, 5, 'BUY', 'LIMIT', 'FILLED', 298.3200, 10.0000,
    '2026-07-29 19:54:00', '2026-07-29 19:55:00', 298.3200, '2026-07-29 19:55:00', NULL, NULL),
(714, 'IDEMP-SWAG-000714', 7, 4, 'BUY', 'LIMIT', 'CANCELLED', 240.0000, 10.0000,
    '2026-08-05 19:54:00', '2026-08-05 20:10:00', NULL, NULL, NULL, NULL),
(715, 'IDEMP-SWAG-000715', 7, 6, 'SELL', 'LIMIT', 'FILLED', 216.8500, 20.0000,
    '2026-08-20 19:54:00', '2026-08-20 19:55:00', 216.8500, '2026-08-20 19:55:00', 192.4500, 488.0000),
(716, 'IDEMP-SWAG-000716', 7, 8, 'SELL', 'LIMIT', 'FILLED', 82.7300, 60.0000,
    '2026-09-02 19:54:00', '2026-09-02 19:55:00', 82.7300, '2026-09-02 19:55:00', 70.9000, 709.8000),
(717, 'IDEMP-SWAG-000717', 7, 5, 'SELL', 'LIMIT', 'FILLED', 376.3600, 8.0000,
    '2026-09-03 19:54:00', '2026-09-03 19:55:00', 376.3600, '2026-09-03 19:55:00', 348.8900, 219.7600),
(718, 'IDEMP-SWAG-000718', 7, 1, 'SELL', 'LIMIT', 'FILLED', 326.5700, 10.0000,
    '2026-09-10 19:54:00', '2026-09-10 19:55:00', 326.5700, '2026-09-10 19:55:00', 253.2100, 733.6000),
(719, 'IDEMP-SWAG-000719', 7, 7, 'BUY', 'LIMIT', 'REJECTED', 600.0000, 5.0000,
    '2026-09-15 19:54:00', '2026-09-15 20:10:00', NULL, NULL, NULL, NULL),
(720, 'IDEMP-SWAG-000720', 7, 7, 'SELL', 'LIMIT', 'FILLED', 777.5900, 5.0000,
    '2026-09-24 19:54:00', '2026-09-24 19:55:00', 777.5900, '2026-09-24 19:55:00', 525.7200, 1259.3500),
(721, 'IDEMP-SWAG-000721', 7, 2, 'BUY', 'MARKET', 'FILLED', NULL, 10.0000,
    '2026-09-28 19:54:00', '2026-09-28 19:55:00', 509.2200, '2026-09-28 19:55:00', NULL, NULL),
(722, 'IDEMP-SWAG-000722', 7, 3, 'SELL', 'LIMIT', 'FILLED', 344.0800, 5.0000,
    '2026-09-30 19:54:00', '2026-09-30 19:55:00', 344.0800, '2026-09-30 19:55:00', 318.5800, 127.5000),
(723, 'IDEMP-SWAG-000723', 7, 7, 'SELL', 'MARKET', 'FILLED', NULL, 10.0000,
    '2026-10-01 19:54:00', '2026-10-01 19:55:00', 725.9300, '2026-10-01 19:55:00', 525.7200, 2002.1000);

INSERT INTO trading.order_history (order_id, status, timestamp) VALUES
(701, 'NEW', '2025-10-10 19:54:00'),
(701, 'FILLED', '2025-10-10 19:55:00'),
(702, 'NEW', '2025-11-14 19:54:00'),
(702, 'FILLED', '2025-11-14 19:55:00'),
(703, 'NEW', '2025-11-24 19:54:00'),
(703, 'FILLED', '2025-11-24 19:55:00'),
(704, 'NEW', '2025-12-15 19:54:00'),
(704, 'FILLED', '2025-12-15 19:55:00'),
(705, 'NEW', '2026-03-20 19:54:00'),
(705, 'FILLED', '2026-03-20 19:55:00'),
(706, 'NEW', '2026-03-25 19:54:00'),
(706, 'FILLED', '2026-03-25 19:55:00'),
(707, 'NEW', '2026-03-27 19:54:00'),
(707, 'FILLED', '2026-03-27 19:55:00'),
(708, 'NEW', '2026-03-30 19:54:00'),
(708, 'FILLED', '2026-03-30 19:55:00'),
(709, 'NEW', '2026-04-15 19:54:00'),
(709, 'FILLED', '2026-04-15 19:55:00'),
(710, 'NEW', '2026-05-20 19:54:00'),
(710, 'FILLED', '2026-05-20 19:55:00'),
(711, 'NEW', '2026-06-25 19:54:00'),
(711, 'FILLED', '2026-06-25 19:55:00'),
(712, 'NEW', '2026-07-28 19:54:00'),
(712, 'FILLED', '2026-07-28 19:55:00'),
(713, 'NEW', '2026-07-29 19:54:00'),
(713, 'FILLED', '2026-07-29 19:55:00'),
(714, 'NEW', '2026-08-05 19:54:00'),
(714, 'CANCELLED', '2026-08-05 20:10:00'),
(715, 'NEW', '2026-08-20 19:54:00'),
(715, 'FILLED', '2026-08-20 19:55:00'),
(716, 'NEW', '2026-09-02 19:54:00'),
(716, 'FILLED', '2026-09-02 19:55:00'),
(717, 'NEW', '2026-09-03 19:54:00'),
(717, 'FILLED', '2026-09-03 19:55:00'),
(718, 'NEW', '2026-09-10 19:54:00'),
(718, 'FILLED', '2026-09-10 19:55:00'),
(719, 'NEW', '2026-09-15 19:54:00'),
(719, 'REJECTED', '2026-09-15 20:10:00'),
(720, 'NEW', '2026-09-24 19:54:00'),
(720, 'FILLED', '2026-09-24 19:55:00'),
(721, 'NEW', '2026-09-28 19:54:00'),
(721, 'FILLED', '2026-09-28 19:55:00'),
(722, 'NEW', '2026-09-30 19:54:00'),
(722, 'FILLED', '2026-09-30 19:55:00'),
(723, 'NEW', '2026-10-01 19:54:00'),
(723, 'FILLED', '2026-10-01 19:55:00');

-- ============================================================
-- POSITIONS AND HOLDINGS (the result of replaying the orders)
-- ============================================================

INSERT INTO trading.positions (
    position_id,
    trading_account_id,
    instrument_id,
    position_status,
    quantity,
    as_of_date,
    average_price,
    trade_type,
    realized_pnl,
    opened_at
) VALUES
(701, 7, 1, 'OPEN', 30.0000, '2026-09-10', 253.2100, 'LONG', 733.60, '2025-10-10 19:55:00'),
(702, 7, 2, 'OPEN', 30.0000, '2026-09-28', 424.3200, 'LONG', 0.00, '2026-03-20 19:55:00'),
(704, 7, 4, 'OPEN', 15.0000, '2026-03-25', 211.7100, 'LONG', 0.00, '2026-03-25 19:55:00'),
(705, 7, 5, 'OPEN', 6.0000, '2026-09-03', 348.8900, 'LONG', -260.36, '2025-12-15 19:55:00'),
(706, 7, 6, 'OPEN', 40.0000, '2026-08-20', 192.4500, 'LONG', 488.00, '2025-11-14 19:55:00'),
(708, 7, 8, 'OPEN', 40.0000, '2026-09-02', 70.9000, 'LONG', 709.80, '2026-06-25 19:55:00');

INSERT INTO trading.holdings (
    holding_id,
    demat_account_id,
    instrument_id,
    quantity,
    created_at_date,
    average_price
) VALUES
(701, 7, 1, 30.0000, '2025-10-10', 253.2100),
(702, 7, 2, 30.0000, '2026-03-20', 424.3200),
(704, 7, 4, 15.0000, '2026-03-25', 211.7100),
(705, 7, 5, 6.0000, '2025-12-15', 348.8900),
(706, 7, 6, 40.0000, '2025-11-14', 192.4500),
(708, 7, 8, 40.0000, '2026-06-25', 70.9000);

-- ============================================================
-- NOTIFICATIONS (inbox history, worded as NotificationService does)
-- ============================================================
-- In-app channel (PUSH, the default), delivered. event_id is unique per event.

INSERT INTO trading.notifications (event_id, trading_account_id, type, title, message, channel, status, created_at, sent_at)
VALUES
('seed-swag-701-filled', 7, 'ORDER_FILLED', 'Order filled: AAPL',
    'Your order for 25 AAPL (BUY) has been filled at 245.27.', 'PUSH', 'SENT', '2025-10-10 19:55:05', '2025-10-10 19:55:05'),
('seed-swag-702-filled', 7, 'ORDER_FILLED', 'Order filled: NVDA',
    'Your order for 40 NVDA (BUY) has been filled at 190.17.', 'PUSH', 'SENT', '2025-11-14 19:55:05', '2025-11-14 19:55:05'),
('seed-swag-703-filled', 7, 'ORDER_FILLED', 'Order filled: GOOGL',
    'Your order for 20 GOOGL (BUY) has been filled at 318.58.', 'PUSH', 'SENT', '2025-11-24 19:55:05', '2025-11-24 19:55:05'),
('seed-swag-704-filled', 7, 'ORDER_FILLED', 'Order filled: TSLA',
    'Your order for 8 TSLA (BUY) has been filled at 475.31.', 'PUSH', 'SENT', '2025-12-15 19:55:05', '2025-12-15 19:55:05'),
('seed-swag-705-filled', 7, 'ORDER_FILLED', 'Order filled: MSFT',
    'Your order for 20 MSFT (BUY) has been filled at 381.87.', 'PUSH', 'SENT', '2026-03-20 19:55:05', '2026-03-20 19:55:05'),
('seed-swag-706-filled', 7, 'ORDER_FILLED', 'Order filled: AMZN',
    'Your order for 15 AMZN (BUY) has been filled at 211.71.', 'PUSH', 'SENT', '2026-03-25 19:55:05', '2026-03-25 19:55:05'),
('seed-swag-707-filled', 7, 'ORDER_FILLED', 'Order filled: META',
    'Your order for 15 META (BUY) has been filled at 525.72.', 'PUSH', 'SENT', '2026-03-27 19:55:05', '2026-03-27 19:55:05'),
('seed-swag-708-filled', 7, 'ORDER_FILLED', 'Order filled: TSLA',
    'Your order for 4 TSLA (SELL) has been filled at 355.28.', 'PUSH', 'SENT', '2026-03-30 19:55:05', '2026-03-30 19:55:05'),
('seed-swag-709-filled', 7, 'ORDER_FILLED', 'Order filled: AAPL',
    'Your order for 15 AAPL (BUY) has been filled at 266.43.', 'PUSH', 'SENT', '2026-04-15 19:55:05', '2026-04-15 19:55:05'),
('seed-swag-710-filled', 7, 'ORDER_FILLED', 'Order filled: GOOGL',
    'Your order for 15 GOOGL (SELL) has been filled at 388.91.', 'PUSH', 'SENT', '2026-05-20 19:55:05', '2026-05-20 19:55:05'),
('seed-swag-711-filled', 7, 'ORDER_FILLED', 'Order filled: NFLX',
    'Your order for 100 NFLX (BUY) has been filled at 70.90.', 'PUSH', 'SENT', '2026-06-25 19:55:05', '2026-06-25 19:55:05'),
('seed-swag-712-filled', 7, 'ORDER_FILLED', 'Order filled: NVDA',
    'Your order for 20 NVDA (BUY) has been filled at 197.01.', 'PUSH', 'SENT', '2026-07-28 19:55:05', '2026-07-28 19:55:05'),
('seed-swag-713-filled', 7, 'ORDER_FILLED', 'Order filled: TSLA',
    'Your order for 10 TSLA (BUY) has been filled at 298.32.', 'PUSH', 'SENT', '2026-07-29 19:55:05', '2026-07-29 19:55:05'),
('seed-swag-714-cancelled', 7, 'ORDER_CANCELLED', 'Order cancelled: AMZN',
    'Your order for 10 AMZN (BUY) was cancelled.', 'PUSH', 'SENT', '2026-08-05 20:10:05', '2026-08-05 20:10:05'),
('seed-swag-715-filled', 7, 'ORDER_FILLED', 'Order filled: NVDA',
    'Your order for 20 NVDA (SELL) has been filled at 216.85.', 'PUSH', 'SENT', '2026-08-20 19:55:05', '2026-08-20 19:55:05'),
('seed-swag-716-filled', 7, 'ORDER_FILLED', 'Order filled: NFLX',
    'Your order for 60 NFLX (SELL) has been filled at 82.73.', 'PUSH', 'SENT', '2026-09-02 19:55:05', '2026-09-02 19:55:05'),
('seed-swag-717-filled', 7, 'ORDER_FILLED', 'Order filled: TSLA',
    'Your order for 8 TSLA (SELL) has been filled at 376.36.', 'PUSH', 'SENT', '2026-09-03 19:55:05', '2026-09-03 19:55:05'),
('seed-swag-718-filled', 7, 'ORDER_FILLED', 'Order filled: AAPL',
    'Your order for 10 AAPL (SELL) has been filled at 326.57.', 'PUSH', 'SENT', '2026-09-10 19:55:05', '2026-09-10 19:55:05'),
('seed-swag-719-rejected', 7, 'ORDER_REJECTED', 'Order rejected: META',
    'Your order for 5 META (BUY) was rejected: buy order limit price 600.00 is below ask 670.24.', 'PUSH', 'SENT', '2026-09-15 20:10:05', '2026-09-15 20:10:05'),
('seed-swag-720-filled', 7, 'ORDER_FILLED', 'Order filled: META',
    'Your order for 5 META (SELL) has been filled at 777.59.', 'PUSH', 'SENT', '2026-09-24 19:55:05', '2026-09-24 19:55:05'),
('seed-swag-721-filled', 7, 'ORDER_FILLED', 'Order filled: MSFT',
    'Your order for 10 MSFT (BUY) has been filled at 509.22.', 'PUSH', 'SENT', '2026-09-28 19:55:05', '2026-09-28 19:55:05'),
('seed-swag-722-filled', 7, 'ORDER_FILLED', 'Order filled: GOOGL',
    'Your order for 5 GOOGL (SELL) has been filled at 344.08.', 'PUSH', 'SENT', '2026-09-30 19:55:05', '2026-09-30 19:55:05'),
('seed-swag-723-filled', 7, 'ORDER_FILLED', 'Order filled: META',
    'Your order for 10 META (SELL) has been filled at 725.93.', 'PUSH', 'SENT', '2026-10-01 19:55:05', '2026-10-01 19:55:05');

-- ============================================================
-- WATCHLIST
-- ============================================================

INSERT INTO trading.watchlist (watchlist_id, user_id, watchlist_name, description, created_ts, updated_ts, is_default)
VALUES (701, '550e8400-e29b-41d4-a716-446655440007'::uuid, 'My Watchlist', 'Default watchlist',
        '2025-10-08 09:00:00', '2025-10-08 09:00:00', TRUE);

INSERT INTO trading.watchlist_inst (wlist_id, inst_id) VALUES (701, 1), (701, 2), (701, 3), (701, 4), (701, 5), (701, 6), (701, 7), (701, 8);

SELECT setval(
    'trading.trading_accounts_id_seq',
    COALESCE((SELECT MAX(trading_account_id) FROM trading.trading_accounts), 0) + 1,
    false
);

COMMIT;
