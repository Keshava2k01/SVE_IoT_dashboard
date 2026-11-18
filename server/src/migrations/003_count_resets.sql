-- Count resets: setup/trial strokes at the start of a shift or after a changeover
-- are cancelled by a supervisor/admin. Nothing is deleted: the reset inserts
-- compensating (negative) stroke rows tagged with reset_id, so totals, charts and
-- the 1-minute aggregate net out, and the original strokes stay traceable.
CREATE TABLE count_resets (
  id         serial PRIMARY KEY,
  press_id   integer NOT NULL REFERENCES presses(id) ON DELETE CASCADE,
  run_id     integer REFERENCES production_runs(id) ON DELETE SET NULL,
  from_ts    timestamptz NOT NULL,   -- start of the counting period that was reset
  to_ts      timestamptz NOT NULL,   -- moment of the reset
  strokes    integer NOT NULL,       -- strokes removed
  parts      integer NOT NULL,       -- parts removed
  reset_by   text NOT NULL,
  role       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX count_resets_press_idx ON count_resets (press_id, created_at DESC);
--;;
ALTER TABLE stroke_counts ADD COLUMN reset_id integer;
