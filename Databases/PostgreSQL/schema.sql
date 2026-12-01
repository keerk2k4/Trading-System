-- psql -U postgres -f schema.sql

CREATE DATABASE trading_system WITH TEMPLATE = template0 ENCODING = 'UTF8';

\connect trading_system

\restrict k9BPfBD3Zz2EIQuemaKM3jvjiE8gm2MxPHZGrAv0BJ7n0Hz2iggQgSa5V1f8YGh

-- Dumped from database version 18.4
-- Dumped by pg_dump version 18.4

-- Started on 2026-10-13 04:22:14

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- TOC entry 7 (class 2615 OID 46445)
-- Name: auth; Type: SCHEMA; Schema: -; Owner: postgres
--

CREATE SCHEMA auth;


ALTER SCHEMA auth OWNER TO postgres;

--
-- TOC entry 8 (class 2615 OID 46446)
-- Name: trading; Type: SCHEMA; Schema: -; Owner: postgres
--

CREATE SCHEMA trading;


ALTER SCHEMA trading OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- TOC entry 237 (class 1259 OID 46520)
-- Name: kyc; Type: TABLE; Schema: auth; Owner: postgres
--

CREATE TABLE auth.kyc (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    date_of_birth text NOT NULL,
    document_type text NOT NULL,
    document_number text NOT NULL,
    submitted_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reviewed_at timestamp without time zone,
    reviewed_by uuid,
    rejection_reason text,
    document_lookup_hash text,
    CONSTRAINT chk_kyc_rejection_reason CHECK ((((status)::text <> 'REJECTED'::text) OR (rejection_reason IS NOT NULL))),
    CONSTRAINT chk_kyc_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying])::text[])))
);


ALTER TABLE auth.kyc OWNER TO postgres;

--
-- TOC entry 236 (class 1259 OID 46519)
-- Name: kyc_id_seq; Type: SEQUENCE; Schema: auth; Owner: postgres
--

CREATE SEQUENCE auth.kyc_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE auth.kyc_id_seq OWNER TO postgres;

--
-- TOC entry 5361 (class 0 OID 0)
-- Dependencies: 236
-- Name: kyc_id_seq; Type: SEQUENCE OWNED BY; Schema: auth; Owner: postgres
--

ALTER SEQUENCE auth.kyc_id_seq OWNED BY auth.kyc.id;


--
-- TOC entry 233 (class 1259 OID 46395)
-- Name: refresh_tokens; Type: TABLE; Schema: auth; Owner: postgres
--

CREATE TABLE auth.refresh_tokens (
    id bigint NOT NULL,
    user_id uuid NOT NULL,
    token_hash character varying NOT NULL,
    is_revoked boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    lookup_hash character varying(255),
    CONSTRAINT chk_refresh_token_expiry CHECK ((expires_at > created_at))
);


ALTER TABLE auth.refresh_tokens OWNER TO postgres;

--
-- TOC entry 232 (class 1259 OID 46394)
-- Name: refresh_tokens_id_seq; Type: SEQUENCE; Schema: auth; Owner: postgres
--

CREATE SEQUENCE auth.refresh_tokens_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE auth.refresh_tokens_id_seq OWNER TO postgres;

--
-- TOC entry 5362 (class 0 OID 0)
-- Dependencies: 232
-- Name: refresh_tokens_id_seq; Type: SEQUENCE OWNED BY; Schema: auth; Owner: postgres
--

ALTER SEQUENCE auth.refresh_tokens_id_seq OWNED BY auth.refresh_tokens.id;


--
-- TOC entry 238 (class 1259 OID 46553)
-- Name: user_roles; Type: TABLE; Schema: auth; Owner: postgres
--

CREATE TABLE auth.user_roles (
    user_id uuid NOT NULL,
    role character varying(20) NOT NULL,
    assigned_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_user_roles_role CHECK (((role)::text = ANY ((ARRAY['CUSTOMER'::character varying, 'ADMIN'::character varying])::text[])))
);


ALTER TABLE auth.user_roles OWNER TO postgres;

--
-- TOC entry 234 (class 1259 OID 46447)
-- Name: users; Type: TABLE; Schema: auth; Owner: postgres
--

CREATE TABLE auth.users (
    user_id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_name character varying(100),
    password_hash character varying(255),
    email text,
    phone text,
    first_name character varying(100),
    last_name character varying(100),
    status character varying(20),
    phone_lookup_hash text
);


ALTER TABLE auth.users OWNER TO postgres;

--
-- TOC entry 240 (class 1259 OID 46604)
-- Name: account_status_changes; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.account_status_changes (
    change_id bigint NOT NULL,
    trading_account_id bigint NOT NULL,
    from_status character varying(20) NOT NULL,
    to_status character varying(20) NOT NULL,
    reason character varying(500) NOT NULL,
    changed_by character varying(64) NOT NULL,
    changed_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_status_change_from CHECK (((from_status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'SUSPENDED'::character varying, 'BLOCKED'::character varying, 'CLOSED'::character varying])::text[]))),
    CONSTRAINT chk_status_change_moves CHECK (((from_status)::text <> (to_status)::text)),
    CONSTRAINT chk_status_change_reason CHECK ((length(btrim((reason)::text)) > 0)),
    CONSTRAINT chk_status_change_to CHECK (((to_status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'SUSPENDED'::character varying, 'BLOCKED'::character varying, 'CLOSED'::character varying])::text[])))
);


ALTER TABLE trading.account_status_changes OWNER TO postgres;

--
-- TOC entry 239 (class 1259 OID 46603)
-- Name: account_status_changes_change_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

CREATE SEQUENCE trading.account_status_changes_change_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE trading.account_status_changes_change_id_seq OWNER TO postgres;

--
-- TOC entry 5363 (class 0 OID 0)
-- Dependencies: 239
-- Name: account_status_changes_change_id_seq; Type: SEQUENCE OWNED BY; Schema: trading; Owner: postgres
--

ALTER SEQUENCE trading.account_status_changes_change_id_seq OWNED BY trading.account_status_changes.change_id;


--
-- TOC entry 243 (class 1259 OID 46674)
-- Name: customer_preferences; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.customer_preferences (
    trading_account_id bigint NOT NULL,
    default_account_id bigint,
    alert_channel character varying(10) DEFAULT 'PUSH'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT customer_preferences_alert_channel_check CHECK (((alert_channel)::text = ANY ((ARRAY['EMAIL'::character varying, 'SMS'::character varying, 'PUSH'::character varying])::text[])))
);


ALTER TABLE trading.customer_preferences OWNER TO postgres;

--
-- TOC entry 229 (class 1259 OID 46289)
-- Name: holdings; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.holdings (
    holding_id bigint NOT NULL,
    demat_account_id bigint CONSTRAINT holdings_account_id_not_null NOT NULL,
    instrument_id bigint NOT NULL,
    quantity numeric(18,4) CONSTRAINT holdings_total_quantity_not_null NOT NULL,
    created_at_date date CONSTRAINT holdings_as_of_date_not_null NOT NULL,
    average_price numeric(18,4) NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_holding_average_price CHECK ((average_price >= (0)::numeric)),
    CONSTRAINT chk_holding_quantity CHECK ((quantity >= (0)::numeric))
);


ALTER TABLE trading.holdings OWNER TO postgres;

--
-- TOC entry 224 (class 1259 OID 46191)
-- Name: instruments; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.instruments (
    instrument_id bigint NOT NULL,
    symbol character varying(20) CONSTRAINT instruments_ticker_symbol_not_null NOT NULL,
    display_name character varying(150) CONSTRAINT instruments_name_not_null NOT NULL,
    description text,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    availability boolean DEFAULT true NOT NULL,
    price numeric(18,4) NOT NULL,
    asset_class character varying(20) DEFAULT 'EQUITY'::character varying NOT NULL,
    quotation_currency character varying(3) DEFAULT 'USD'::character varying NOT NULL,
    CONSTRAINT chk_instrument_asset_class CHECK (((asset_class)::text = ANY ((ARRAY['EQUITY'::character varying, 'ETF'::character varying, 'BOND'::character varying])::text[]))),
    CONSTRAINT chk_instrument_price CHECK ((price >= (0)::numeric)),
    CONSTRAINT chk_instrument_status CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'HALTED'::character varying, 'DELISTED'::character varying])::text[])))
);


ALTER TABLE trading.instruments OWNER TO postgres;

--
-- TOC entry 245 (class 1259 OID 46699)
-- Name: notifications; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.notifications (
    notification_id bigint NOT NULL,
    event_id character varying(100) NOT NULL,
    trading_account_id bigint NOT NULL,
    type character varying(20) NOT NULL,
    title character varying(150) NOT NULL,
    message character varying(500) NOT NULL,
    channel character varying(10) NOT NULL,
    status character varying(10) DEFAULT 'QUEUED'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    sent_at timestamp without time zone,
    failed_at timestamp without time zone,
    CONSTRAINT notifications_channel_check CHECK (((channel)::text = ANY ((ARRAY['EMAIL'::character varying, 'SMS'::character varying, 'PUSH'::character varying])::text[]))),
    CONSTRAINT notifications_status_check CHECK (((status)::text = ANY ((ARRAY['QUEUED'::character varying, 'SENT'::character varying, 'FAILED'::character varying])::text[]))),
    CONSTRAINT notifications_type_check CHECK (((type)::text = ANY ((ARRAY['ORDER_FILLED'::character varying, 'ORDER_REJECTED'::character varying, 'ORDER_CANCELLED'::character varying, 'PRICE_ALERT'::character varying])::text[])))
);


ALTER TABLE trading.notifications OWNER TO postgres;

--
-- TOC entry 244 (class 1259 OID 46698)
-- Name: notifications_notification_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

ALTER TABLE trading.notifications ALTER COLUMN notification_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME trading.notifications_notification_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 227 (class 1259 OID 46245)
-- Name: order_history; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.order_history (
    order_history_id bigint NOT NULL,
    order_id bigint NOT NULL,
    status character varying(20) NOT NULL,
    "timestamp" timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_order_history_status CHECK (((status)::text = ANY ((ARRAY['NEW'::character varying, 'FILLED'::character varying, 'CANCELLED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying])::text[])))
);


ALTER TABLE trading.order_history OWNER TO postgres;

--
-- TOC entry 226 (class 1259 OID 46244)
-- Name: order_history_order_history_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

ALTER TABLE trading.order_history ALTER COLUMN order_history_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME trading.order_history_order_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 225 (class 1259 OID 46210)
-- Name: orders; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.orders (
    order_id bigint NOT NULL,
    idempotency_key character varying(100) NOT NULL,
    trading_account_id bigint CONSTRAINT orders_account_id_not_null NOT NULL,
    instrument_id bigint NOT NULL,
    side character varying(10) CONSTRAINT orders_action_not_null NOT NULL,
    order_type character varying(20) CONSTRAINT orders_type_not_null NOT NULL,
    status character varying(20) DEFAULT 'NEW'::character varying NOT NULL,
    limit_price numeric(18,4),
    quantity numeric(18,4) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    product_type character varying(20) DEFAULT 'DELIVERY'::character varying CONSTRAINT orders_trade_type_not_null NOT NULL,
    stop_price numeric(18,4),
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    filled_price numeric(18,4),
    filled_at timestamp without time zone,
    executor_version bigint DEFAULT 0 NOT NULL,
    realized_avg_cost numeric(18,4),
    realized_pnl numeric(18,4),
    CONSTRAINT chk_order_action CHECK (((side)::text = ANY ((ARRAY['BUY'::character varying, 'SELL'::character varying])::text[]))),
    CONSTRAINT chk_order_price CHECK (((limit_price IS NULL) OR (limit_price > (0)::numeric))),
    CONSTRAINT chk_order_quantity CHECK ((quantity > (0)::numeric)),
    CONSTRAINT chk_order_status CHECK (((status)::text = ANY ((ARRAY['NEW'::character varying, 'FILLED'::character varying, 'CANCELLED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying])::text[]))),
    CONSTRAINT chk_order_trade_type CHECK (((product_type)::text = ANY ((ARRAY['INTRADAY'::character varying, 'DELIVERY'::character varying])::text[]))),
    CONSTRAINT chk_order_type CHECK (((order_type)::text = ANY ((ARRAY['MARKET'::character varying, 'LIMIT'::character varying, 'STOP'::character varying, 'STOP_LOSS'::character varying, 'STOP_LIMIT'::character varying])::text[]))),
    CONSTRAINT chk_order_type_limit_price CHECK (((((order_type)::text = 'MARKET'::text) AND (limit_price IS NULL)) OR (((order_type)::text = 'LIMIT'::text) AND (limit_price IS NOT NULL)) OR ((order_type)::text = ANY ((ARRAY['STOP'::character varying, 'STOP_LOSS'::character varying, 'STOP_LIMIT'::character varying])::text[]))))
);


ALTER TABLE trading.orders OWNER TO postgres;

--
-- TOC entry 228 (class 1259 OID 46261)
-- Name: positions; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.positions (
    position_id bigint NOT NULL,
    trading_account_id bigint CONSTRAINT positions_account_id_not_null NOT NULL,
    instrument_id bigint NOT NULL,
    position_status character varying(20) DEFAULT 'OPEN'::character varying CONSTRAINT positions_status_not_null NOT NULL,
    quantity numeric(18,4) CONSTRAINT positions_total_quantity_not_null NOT NULL,
    as_of_date date NOT NULL,
    average_price numeric(18,4) NOT NULL,
    trade_type character varying(20) NOT NULL,
    realized_pnl numeric(18,2) DEFAULT 0 NOT NULL,
    opened_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    closed_at timestamp without time zone,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    product_type character varying(20) DEFAULT 'DELIVERY'::character varying NOT NULL,
    executor_version bigint DEFAULT 0 NOT NULL,
    CONSTRAINT chk_position_average_price CHECK ((average_price >= (0)::numeric)),
    CONSTRAINT chk_position_quantity CHECK ((quantity >= (0)::numeric)),
    CONSTRAINT chk_position_trade_type CHECK (((trade_type)::text = ANY ((ARRAY['LONG'::character varying, 'SHORT'::character varying])::text[]))),
    CONSTRAINT chk_positions_product_type CHECK (((product_type)::text = ANY ((ARRAY['INTRADAY'::character varying, 'DELIVERY'::character varying])::text[])))
);


ALTER TABLE trading.positions OWNER TO postgres;

--
-- TOC entry 248 (class 1259 OID 46758)
-- Name: price_alerts; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.price_alerts (
    alert_id bigint NOT NULL,
    trading_account_id bigint NOT NULL,
    symbol character varying(20) NOT NULL,
    direction character varying(10) NOT NULL,
    target_price numeric(18,2) NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    triggered_price numeric(18,2),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    triggered_at timestamp without time zone,
    CONSTRAINT price_alerts_direction_check CHECK (((direction)::text = ANY ((ARRAY['ABOVE'::character varying, 'BELOW'::character varying])::text[]))),
    CONSTRAINT price_alerts_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'TRIGGERING'::character varying, 'TRIGGERED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT price_alerts_target_price_check CHECK ((target_price > (0)::numeric))
);


ALTER TABLE trading.price_alerts OWNER TO postgres;

--
-- TOC entry 247 (class 1259 OID 46757)
-- Name: price_alerts_alert_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

ALTER TABLE trading.price_alerts ALTER COLUMN alert_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME trading.price_alerts_alert_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 242 (class 1259 OID 46634)
-- Name: settlement_jobs; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.settlement_jobs (
    settlement_job_id bigint NOT NULL,
    order_id bigint NOT NULL,
    trading_account_id bigint NOT NULL,
    instrument_id bigint NOT NULL,
    quantity integer NOT NULL,
    side character varying(10) NOT NULL,
    status character varying(20) DEFAULT 'PENDING'::character varying NOT NULL,
    due_at timestamp without time zone DEFAULT (CURRENT_TIMESTAMP + '00:00:15'::interval) NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    completed_at timestamp without time zone,
    CONSTRAINT settlement_jobs_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT settlement_jobs_side_check CHECK (((side)::text = ANY ((ARRAY['BUY'::character varying, 'SELL'::character varying])::text[]))),
    CONSTRAINT settlement_jobs_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'COMPLETE'::character varying, 'FAILED'::character varying])::text[])))
);


ALTER TABLE trading.settlement_jobs OWNER TO postgres;

--
-- TOC entry 241 (class 1259 OID 46633)
-- Name: settlement_jobs_settlement_job_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

ALTER TABLE trading.settlement_jobs ALTER COLUMN settlement_job_id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME trading.settlement_jobs_settlement_job_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- TOC entry 246 (class 1259 OID 46728)
-- Name: strategy_preferences; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.strategy_preferences (
    strategy_id bigint NOT NULL,
    trading_account_id bigint NOT NULL,
    symbol character varying(20) NOT NULL,
    side character varying(10) NOT NULL,
    target_price numeric(18,2) NOT NULL,
    quantity integer NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    triggered_order_id character varying(64),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    triggered_at timestamp without time zone,
    CONSTRAINT strategy_preferences_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT strategy_preferences_side_check CHECK (((side)::text = ANY ((ARRAY['BUY'::character varying, 'SELL'::character varying])::text[]))),
    CONSTRAINT strategy_preferences_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'TRIGGERING'::character varying, 'TRIGGERED'::character varying, 'CANCELLED'::character varying])::text[]))),
    CONSTRAINT strategy_preferences_target_price_check CHECK ((target_price > (0)::numeric))
);


ALTER TABLE trading.strategy_preferences OWNER TO postgres;

--
-- TOC entry 223 (class 1259 OID 46164)
-- Name: trading_accounts; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.trading_accounts (
    trading_account_id bigint CONSTRAINT accounts_account_id_not_null NOT NULL,
    account_number character varying(50) CONSTRAINT accounts_account_num_not_null NOT NULL,
    user_id character varying(36) CONSTRAINT accounts_user_id_not_null NOT NULL,
    available_balance numeric(18,2) DEFAULT 0 CONSTRAINT accounts_balance_not_null NOT NULL,
    account_status character varying(20) DEFAULT 'PENDING'::character varying CONSTRAINT accounts_status_not_null NOT NULL,
    version bigint DEFAULT 0 CONSTRAINT accounts_version_not_null NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP CONSTRAINT accounts_created_at_not_null NOT NULL,
    blocked_balance numeric(18,2) DEFAULT 0 NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_account_balance CHECK ((available_balance >= (0)::numeric)),
    CONSTRAINT chk_account_version CHECK ((version >= 0)),
    CONSTRAINT chk_trading_account_blocked_balance CHECK ((blocked_balance >= (0)::numeric)),
    CONSTRAINT chk_trading_account_status CHECK (((account_status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'SUSPENDED'::character varying, 'BLOCKED'::character varying, 'CLOSED'::character varying])::text[])))
);


ALTER TABLE trading.trading_accounts OWNER TO postgres;

--
-- TOC entry 235 (class 1259 OID 46512)
-- Name: trading_accounts_id_seq; Type: SEQUENCE; Schema: trading; Owner: postgres
--

CREATE SEQUENCE trading.trading_accounts_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE trading.trading_accounts_id_seq OWNER TO postgres;

--
-- TOC entry 5364 (class 0 OID 0)
-- Dependencies: 235
-- Name: trading_accounts_id_seq; Type: SEQUENCE OWNED BY; Schema: trading; Owner: postgres
--

ALTER SEQUENCE trading.trading_accounts_id_seq OWNED BY trading.trading_accounts.trading_account_id;


--
-- TOC entry 222 (class 1259 OID 46149)
-- Name: users; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.users (
    user_id uuid NOT NULL,
    user_name character varying(100) NOT NULL,
    password_hash character varying(255) CONSTRAINT users_password_not_null NOT NULL,
    email text NOT NULL,
    phone character varying(30),
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    status character varying(20) DEFAULT 'ACTIVE'::character varying NOT NULL,
    CONSTRAINT chk_user_status CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ACTIVE'::character varying, 'BLOCKED'::character varying, 'DEACTIVATED'::character varying])::text[])))
);


ALTER TABLE trading.users OWNER TO postgres;

--
-- TOC entry 230 (class 1259 OID 46314)
-- Name: watchlist; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.watchlist (
    watchlist_id bigint NOT NULL,
    user_id uuid NOT NULL,
    watchlist_name character varying(100) NOT NULL,
    description text,
    created_ts timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_ts timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_default boolean DEFAULT false NOT NULL
);


ALTER TABLE trading.watchlist OWNER TO postgres;

--
-- TOC entry 231 (class 1259 OID 46333)
-- Name: watchlist_inst; Type: TABLE; Schema: trading; Owner: postgres
--

CREATE TABLE trading.watchlist_inst (
    wlist_id bigint NOT NULL,
    inst_id bigint NOT NULL
);


ALTER TABLE trading.watchlist_inst OWNER TO postgres;

--
-- TOC entry 5007 (class 2604 OID 46523)
-- Name: kyc id; Type: DEFAULT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.kyc ALTER COLUMN id SET DEFAULT nextval('auth.kyc_id_seq'::regclass);


--
-- TOC entry 5003 (class 2604 OID 46398)
-- Name: refresh_tokens id; Type: DEFAULT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.refresh_tokens ALTER COLUMN id SET DEFAULT nextval('auth.refresh_tokens_id_seq'::regclass);


--
-- TOC entry 5011 (class 2604 OID 46607)
-- Name: account_status_changes change_id; Type: DEFAULT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.account_status_changes ALTER COLUMN change_id SET DEFAULT nextval('trading.account_status_changes_change_id_seq'::regclass);


--
-- TOC entry 4976 (class 2604 OID 46513)
-- Name: trading_accounts trading_account_id; Type: DEFAULT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.trading_accounts ALTER COLUMN trading_account_id SET DEFAULT nextval('trading.trading_accounts_id_seq'::regclass);


--
-- TOC entry 5124 (class 2606 OID 46511)
-- Name: users auth_users_pkey; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.users
    ADD CONSTRAINT auth_users_pkey PRIMARY KEY (user_id);


--
-- TOC entry 5129 (class 2606 OID 46538)
-- Name: kyc kyc_pkey; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.kyc
    ADD CONSTRAINT kyc_pkey PRIMARY KEY (id);


--
-- TOC entry 5131 (class 2606 OID 46540)
-- Name: kyc kyc_user_id_key; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.kyc
    ADD CONSTRAINT kyc_user_id_key UNIQUE (user_id);


--
-- TOC entry 5135 (class 2606 OID 46562)
-- Name: user_roles pk_user_roles; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.user_roles
    ADD CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role);


--
-- TOC entry 5118 (class 2606 OID 46572)
-- Name: refresh_tokens refresh_tokens_lookup_hash_key; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.refresh_tokens
    ADD CONSTRAINT refresh_tokens_lookup_hash_key UNIQUE (lookup_hash);


--
-- TOC entry 5120 (class 2606 OID 46411)
-- Name: refresh_tokens refresh_tokens_pkey; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.refresh_tokens
    ADD CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id);


--
-- TOC entry 5122 (class 2606 OID 46413)
-- Name: refresh_tokens refresh_tokens_token_hash_key; Type: CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.refresh_tokens
    ADD CONSTRAINT refresh_tokens_token_hash_key UNIQUE (token_hash);


--
-- TOC entry 5137 (class 2606 OID 46623)
-- Name: account_status_changes account_status_changes_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.account_status_changes
    ADD CONSTRAINT account_status_changes_pkey PRIMARY KEY (change_id);


--
-- TOC entry 5078 (class 2606 OID 46183)
-- Name: trading_accounts accounts_account_num_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.trading_accounts
    ADD CONSTRAINT accounts_account_num_key UNIQUE (account_number);


--
-- TOC entry 5080 (class 2606 OID 46181)
-- Name: trading_accounts accounts_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.trading_accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (trading_account_id);


--
-- TOC entry 5082 (class 2606 OID 46430)
-- Name: trading_accounts accounts_user_id_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.trading_accounts
    ADD CONSTRAINT accounts_user_id_key UNIQUE (user_id);


--
-- TOC entry 5145 (class 2606 OID 46686)
-- Name: customer_preferences customer_preferences_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.customer_preferences
    ADD CONSTRAINT customer_preferences_pkey PRIMARY KEY (trading_account_id);


--
-- TOC entry 5101 (class 2606 OID 46303)
-- Name: holdings holdings_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.holdings
    ADD CONSTRAINT holdings_pkey PRIMARY KEY (holding_id);


--
-- TOC entry 5084 (class 2606 OID 46207)
-- Name: instruments instruments_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.instruments
    ADD CONSTRAINT instruments_pkey PRIMARY KEY (instrument_id);


--
-- TOC entry 5086 (class 2606 OID 46209)
-- Name: instruments instruments_ticker_symbol_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.instruments
    ADD CONSTRAINT instruments_ticker_symbol_key UNIQUE (symbol);


--
-- TOC entry 5149 (class 2606 OID 46721)
-- Name: notifications notifications_event_id_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.notifications
    ADD CONSTRAINT notifications_event_id_key UNIQUE (event_id);


--
-- TOC entry 5151 (class 2606 OID 46719)
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (notification_id);


--
-- TOC entry 5096 (class 2606 OID 46255)
-- Name: order_history order_history_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.order_history
    ADD CONSTRAINT order_history_pkey PRIMARY KEY (order_history_id);


--
-- TOC entry 5092 (class 2606 OID 46233)
-- Name: orders orders_idempotency_key_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.orders
    ADD CONSTRAINT orders_idempotency_key_key UNIQUE (idempotency_key);


--
-- TOC entry 5094 (class 2606 OID 46231)
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (order_id);


--
-- TOC entry 5099 (class 2606 OID 46278)
-- Name: positions positions_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.positions
    ADD CONSTRAINT positions_pkey PRIMARY KEY (position_id);


--
-- TOC entry 5159 (class 2606 OID 46776)
-- Name: price_alerts price_alerts_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.price_alerts
    ADD CONSTRAINT price_alerts_pkey PRIMARY KEY (alert_id);


--
-- TOC entry 5141 (class 2606 OID 46655)
-- Name: settlement_jobs settlement_jobs_order_id_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.settlement_jobs
    ADD CONSTRAINT settlement_jobs_order_id_key UNIQUE (order_id);


--
-- TOC entry 5143 (class 2606 OID 46653)
-- Name: settlement_jobs settlement_jobs_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.settlement_jobs
    ADD CONSTRAINT settlement_jobs_pkey PRIMARY KEY (settlement_job_id);


--
-- TOC entry 5155 (class 2606 OID 46748)
-- Name: strategy_preferences strategy_preferences_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.strategy_preferences
    ADD CONSTRAINT strategy_preferences_pkey PRIMARY KEY (strategy_id);


--
-- TOC entry 5074 (class 2606 OID 46163)
-- Name: users users_phonenumber_key; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.users
    ADD CONSTRAINT users_phonenumber_key UNIQUE (phone);


--
-- TOC entry 5076 (class 2606 OID 46426)
-- Name: users users_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- TOC entry 5111 (class 2606 OID 46339)
-- Name: watchlist_inst watchlist_inst_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.watchlist_inst
    ADD CONSTRAINT watchlist_inst_pkey PRIMARY KEY (wlist_id, inst_id);


--
-- TOC entry 5108 (class 2606 OID 46327)
-- Name: watchlist watchlist_pkey; Type: CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.watchlist
    ADD CONSTRAINT watchlist_pkey PRIMARY KEY (watchlist_id);


--
-- TOC entry 5126 (class 1259 OID 46551)
-- Name: idx_kyc_status; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_kyc_status ON auth.kyc USING btree (status);


--
-- TOC entry 5127 (class 1259 OID 46552)
-- Name: idx_kyc_submitted_at; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_kyc_submitted_at ON auth.kyc USING btree (submitted_at);


--
-- TOC entry 5112 (class 1259 OID 46416)
-- Name: idx_refresh_tokens_expires_at; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_refresh_tokens_expires_at ON auth.refresh_tokens USING btree (expires_at);


--
-- TOC entry 5113 (class 1259 OID 46573)
-- Name: idx_refresh_tokens_lookup_hash; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_refresh_tokens_lookup_hash ON auth.refresh_tokens USING btree (lookup_hash);


--
-- TOC entry 5114 (class 1259 OID 46415)
-- Name: idx_refresh_tokens_token_hash; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_refresh_tokens_token_hash ON auth.refresh_tokens USING btree (token_hash);


--
-- TOC entry 5115 (class 1259 OID 46574)
-- Name: idx_refresh_tokens_user_active; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_refresh_tokens_user_active ON auth.refresh_tokens USING btree (user_id, is_revoked, expires_at DESC);


--
-- TOC entry 5116 (class 1259 OID 46414)
-- Name: idx_refresh_tokens_user_id; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_refresh_tokens_user_id ON auth.refresh_tokens USING btree (user_id);


--
-- TOC entry 5133 (class 1259 OID 46568)
-- Name: idx_user_roles_role; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE INDEX idx_user_roles_role ON auth.user_roles USING btree (role);


--
-- TOC entry 5132 (class 1259 OID 46599)
-- Name: uq_auth_kyc_document_lookup_hash; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE UNIQUE INDEX uq_auth_kyc_document_lookup_hash ON auth.kyc USING btree (document_lookup_hash) WHERE (document_lookup_hash IS NOT NULL);


--
-- TOC entry 5125 (class 1259 OID 46597)
-- Name: uq_auth_users_phone_lookup_hash; Type: INDEX; Schema: auth; Owner: postgres
--

CREATE UNIQUE INDEX uq_auth_users_phone_lookup_hash ON auth.users USING btree (phone_lookup_hash) WHERE (phone_lookup_hash IS NOT NULL);


--
-- TOC entry 5138 (class 1259 OID 46629)
-- Name: idx_account_status_changes_account; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_account_status_changes_account ON trading.account_status_changes USING btree (trading_account_id, changed_at DESC);


--
-- TOC entry 5146 (class 1259 OID 46697)
-- Name: idx_customer_preferences_default_account; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_customer_preferences_default_account ON trading.customer_preferences USING btree (default_account_id);


--
-- TOC entry 5102 (class 1259 OID 46352)
-- Name: idx_holdings_account_id; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_holdings_account_id ON trading.holdings USING btree (demat_account_id);


--
-- TOC entry 5103 (class 1259 OID 46672)
-- Name: idx_holdings_account_instrument; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_holdings_account_instrument ON trading.holdings USING btree (demat_account_id, instrument_id);


--
-- TOC entry 5147 (class 1259 OID 46727)
-- Name: idx_notifications_account_created; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_notifications_account_created ON trading.notifications USING btree (trading_account_id, created_at DESC);


--
-- TOC entry 5087 (class 1259 OID 46350)
-- Name: idx_orders_account_id; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_orders_account_id ON trading.orders USING btree (trading_account_id);


--
-- TOC entry 5088 (class 1259 OID 46632)
-- Name: idx_orders_account_status; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_orders_account_status ON trading.orders USING btree (trading_account_id, status);


--
-- TOC entry 5089 (class 1259 OID 46351)
-- Name: idx_orders_instrument_id; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_orders_instrument_id ON trading.orders USING btree (instrument_id);


--
-- TOC entry 5090 (class 1259 OID 46631)
-- Name: idx_orders_status_created; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_orders_status_created ON trading.orders USING btree (status, created_at);


--
-- TOC entry 5097 (class 1259 OID 46673)
-- Name: idx_positions_account_instrument; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_positions_account_instrument ON trading.positions USING btree (trading_account_id, instrument_id);


--
-- TOC entry 5156 (class 1259 OID 46783)
-- Name: idx_price_alerts_account_status; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_price_alerts_account_status ON trading.price_alerts USING btree (trading_account_id, status);


--
-- TOC entry 5157 (class 1259 OID 46782)
-- Name: idx_price_alerts_symbol_status; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_price_alerts_symbol_status ON trading.price_alerts USING btree (symbol, status);


--
-- TOC entry 5139 (class 1259 OID 46671)
-- Name: idx_settlement_jobs_due; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_settlement_jobs_due ON trading.settlement_jobs USING btree (status, due_at);


--
-- TOC entry 5152 (class 1259 OID 46755)
-- Name: idx_strategy_preferences_account_status; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_strategy_preferences_account_status ON trading.strategy_preferences USING btree (trading_account_id, status);


--
-- TOC entry 5153 (class 1259 OID 46754)
-- Name: idx_strategy_preferences_symbol_status; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_strategy_preferences_symbol_status ON trading.strategy_preferences USING btree (symbol, status);


--
-- TOC entry 5071 (class 1259 OID 46516)
-- Name: idx_users_email; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_users_email ON trading.users USING btree (email);


--
-- TOC entry 5072 (class 1259 OID 46428)
-- Name: idx_users_phone; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_users_phone ON trading.users USING btree (phone) WHERE (phone IS NOT NULL);


--
-- TOC entry 5109 (class 1259 OID 46579)
-- Name: idx_watchlist_inst_inst_id; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_watchlist_inst_inst_id ON trading.watchlist_inst USING btree (inst_id);


--
-- TOC entry 5104 (class 1259 OID 46459)
-- Name: idx_watchlist_user_id; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE INDEX idx_watchlist_user_id ON trading.watchlist USING btree (user_id);


--
-- TOC entry 5105 (class 1259 OID 46577)
-- Name: uq_watchlist_user_default; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE UNIQUE INDEX uq_watchlist_user_default ON trading.watchlist USING btree (user_id) WHERE (is_default = true);


--
-- TOC entry 5106 (class 1259 OID 46578)
-- Name: uq_watchlist_user_name_lower; Type: INDEX; Schema: trading; Owner: postgres
--

CREATE UNIQUE INDEX uq_watchlist_user_name_lower ON trading.watchlist USING btree (user_id, lower((watchlist_name)::text));


--
-- TOC entry 5170 (class 2606 OID 46546)
-- Name: kyc fk_kyc_reviewed_by; Type: FK CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.kyc
    ADD CONSTRAINT fk_kyc_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES auth.users(user_id) ON DELETE SET NULL;


--
-- TOC entry 5171 (class 2606 OID 46541)
-- Name: kyc fk_kyc_user; Type: FK CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.kyc
    ADD CONSTRAINT fk_kyc_user FOREIGN KEY (user_id) REFERENCES auth.users(user_id) ON DELETE CASCADE;


--
-- TOC entry 5172 (class 2606 OID 46563)
-- Name: user_roles fk_user_roles_user; Type: FK CONSTRAINT; Schema: auth; Owner: postgres
--

ALTER TABLE ONLY auth.user_roles
    ADD CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES auth.users(user_id) ON DELETE CASCADE;


--
-- TOC entry 5173 (class 2606 OID 46624)
-- Name: account_status_changes account_status_changes_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.account_status_changes
    ADD CONSTRAINT account_status_changes_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id);


--
-- TOC entry 5177 (class 2606 OID 46692)
-- Name: customer_preferences customer_preferences_default_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.customer_preferences
    ADD CONSTRAINT customer_preferences_default_account_id_fkey FOREIGN KEY (default_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE SET NULL;


--
-- TOC entry 5178 (class 2606 OID 46687)
-- Name: customer_preferences customer_preferences_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.customer_preferences
    ADD CONSTRAINT customer_preferences_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE CASCADE;


--
-- TOC entry 5165 (class 2606 OID 46304)
-- Name: holdings fk_holdings_account; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.holdings
    ADD CONSTRAINT fk_holdings_account FOREIGN KEY (demat_account_id) REFERENCES trading.trading_accounts(trading_account_id);


--
-- TOC entry 5166 (class 2606 OID 46309)
-- Name: holdings fk_holdings_instrument; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.holdings
    ADD CONSTRAINT fk_holdings_instrument FOREIGN KEY (instrument_id) REFERENCES trading.instruments(instrument_id);


--
-- TOC entry 5162 (class 2606 OID 46256)
-- Name: order_history fk_order_history_order; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.order_history
    ADD CONSTRAINT fk_order_history_order FOREIGN KEY (order_id) REFERENCES trading.orders(order_id);


--
-- TOC entry 5160 (class 2606 OID 46460)
-- Name: orders fk_orders_account; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.orders
    ADD CONSTRAINT fk_orders_account FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id);


--
-- TOC entry 5161 (class 2606 OID 46465)
-- Name: orders fk_orders_instrument; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.orders
    ADD CONSTRAINT fk_orders_instrument FOREIGN KEY (instrument_id) REFERENCES trading.instruments(instrument_id);


--
-- TOC entry 5163 (class 2606 OID 46279)
-- Name: positions fk_positions_account; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.positions
    ADD CONSTRAINT fk_positions_account FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id);


--
-- TOC entry 5164 (class 2606 OID 46284)
-- Name: positions fk_positions_instrument; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.positions
    ADD CONSTRAINT fk_positions_instrument FOREIGN KEY (instrument_id) REFERENCES trading.instruments(instrument_id);


--
-- TOC entry 5168 (class 2606 OID 46345)
-- Name: watchlist_inst fk_watchlist_inst_instrument; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.watchlist_inst
    ADD CONSTRAINT fk_watchlist_inst_instrument FOREIGN KEY (inst_id) REFERENCES trading.instruments(instrument_id);


--
-- TOC entry 5169 (class 2606 OID 46340)
-- Name: watchlist_inst fk_watchlist_inst_watchlist; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.watchlist_inst
    ADD CONSTRAINT fk_watchlist_inst_watchlist FOREIGN KEY (wlist_id) REFERENCES trading.watchlist(watchlist_id);


--
-- TOC entry 5167 (class 2606 OID 46580)
-- Name: watchlist fk_watchlist_user; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.watchlist
    ADD CONSTRAINT fk_watchlist_user FOREIGN KEY (user_id) REFERENCES auth.users(user_id) ON DELETE CASCADE;


--
-- TOC entry 5179 (class 2606 OID 46722)
-- Name: notifications notifications_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.notifications
    ADD CONSTRAINT notifications_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE CASCADE;


--
-- TOC entry 5181 (class 2606 OID 46777)
-- Name: price_alerts price_alerts_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.price_alerts
    ADD CONSTRAINT price_alerts_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE CASCADE;


--
-- TOC entry 5174 (class 2606 OID 46666)
-- Name: settlement_jobs settlement_jobs_instrument_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.settlement_jobs
    ADD CONSTRAINT settlement_jobs_instrument_id_fkey FOREIGN KEY (instrument_id) REFERENCES trading.instruments(instrument_id) ON DELETE RESTRICT;


--
-- TOC entry 5175 (class 2606 OID 46656)
-- Name: settlement_jobs settlement_jobs_order_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.settlement_jobs
    ADD CONSTRAINT settlement_jobs_order_id_fkey FOREIGN KEY (order_id) REFERENCES trading.orders(order_id) ON DELETE CASCADE;


--
-- TOC entry 5176 (class 2606 OID 46661)
-- Name: settlement_jobs settlement_jobs_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.settlement_jobs
    ADD CONSTRAINT settlement_jobs_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE CASCADE;


--
-- TOC entry 5180 (class 2606 OID 46749)
-- Name: strategy_preferences strategy_preferences_trading_account_id_fkey; Type: FK CONSTRAINT; Schema: trading; Owner: postgres
--

ALTER TABLE ONLY trading.strategy_preferences
    ADD CONSTRAINT strategy_preferences_trading_account_id_fkey FOREIGN KEY (trading_account_id) REFERENCES trading.trading_accounts(trading_account_id) ON DELETE CASCADE;


-- Completed on 2026-10-13 04:22:14

--
-- PostgreSQL database dump complete
--

\unrestrict k9BPfBD3Zz2EIQuemaKM3jvjiE8gm2MxPHZGrAv0BJ7n0Hz2iggQgSa5V1f8YGh

