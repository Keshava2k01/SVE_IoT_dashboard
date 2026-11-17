CREATE EXTENSION IF NOT EXISTS timescaledb;
--;;
CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin', 'supervisor', 'viewer')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE presses (
  id            serial PRIMARY KEY,
  name          text UNIQUE NOT NULL,
  line          text,
  tonnage       integer,
  sort_order    integer NOT NULL DEFAULT 0,
  active_run_id integer,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id               serial PRIMARY KEY,
  part_no          text UNIQUE NOT NULL,
  name             text NOT NULL,
  customer         text,
  parts_per_stroke integer NOT NULL DEFAULT 1 CHECK (parts_per_stroke > 0),
  target_per_hour  integer NOT NULL DEFAULT 0 CHECK (target_per_hour >= 0),
  active           boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- One row per period a press runs one product. A changeover closes the run and opens a new one.
CREATE TABLE production_runs (
  id         serial PRIMARY KEY,
  press_id   integer NOT NULL REFERENCES presses(id) ON DELETE CASCADE,
  product_id integer NOT NULL REFERENCES products(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz,
  started_by text
);
CREATE INDEX production_runs_press_idx ON production_runs (press_id, started_at DESC);

ALTER TABLE presses ADD CONSTRAINT presses_active_run_fk
  FOREIGN KEY (active_run_id) REFERENCES production_runs(id) ON DELETE SET NULL;

-- One ESP32 per press (press_id is unique). Unknown devices register themselves with press_id NULL.
CREATE TABLE devices (
  id         text PRIMARY KEY,
  name       text,
  press_id   integer UNIQUE REFERENCES presses(id) ON DELETE SET NULL,
  fw         text,
  ip         text,
  rssi       integer,
  uptime_s   bigint,
  online     boolean NOT NULL DEFAULT false,
  last_seen  timestamptz,
  last_cum   bigint,
  first_seen timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shifts (
  id         serial PRIMARY KEY,
  name       text UNIQUE NOT NULL,
  start_time time NOT NULL,
  end_time   time NOT NULL,
  sort_order integer NOT NULL DEFAULT 0
);
INSERT INTO shifts (name, start_time, end_time, sort_order) VALUES
  ('A', '06:00', '14:00', 1),
  ('B', '14:00', '22:00', 2),
  ('C', '22:00', '06:00', 3);

-- Stroke deltas as received. parts is frozen at insert time so editing a product later never rewrites history.
CREATE TABLE stroke_counts (
  ts         timestamptz NOT NULL,
  device_id  text NOT NULL,
  press_id   integer,
  run_id     integer,
  product_id integer,
  strokes    integer NOT NULL,
  parts      integer NOT NULL
);
--;;
SELECT create_hypertable('stroke_counts', by_range('ts', INTERVAL '1 day'));
--;;
CREATE INDEX stroke_counts_press_ts_idx ON stroke_counts (press_id, ts DESC);
--;;
CREATE INDEX stroke_counts_run_idx ON stroke_counts (run_id, ts DESC);
--;;
CREATE MATERIALIZED VIEW stroke_counts_1m
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT time_bucket(INTERVAL '1 minute', ts) AS bucket,
       press_id,
       product_id,
       sum(strokes)::bigint AS strokes,
       sum(parts)::bigint   AS parts
FROM stroke_counts
GROUP BY bucket, press_id, product_id
WITH NO DATA;
--;;
SELECT add_continuous_aggregate_policy('stroke_counts_1m',
  start_offset => INTERVAL '3 hours',
  end_offset => INTERVAL '1 minute',
  schedule_interval => INTERVAL '1 minute');
--;;
-- Compress raw rows older than 7 days; the 1-minute aggregate keeps serving charts and reports.
ALTER TABLE stroke_counts SET (timescaledb.compress, timescaledb.compress_segmentby = 'press_id');
--;;
SELECT add_compression_policy('stroke_counts', INTERVAL '7 days');
