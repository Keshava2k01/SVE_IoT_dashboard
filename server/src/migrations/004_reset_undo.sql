-- Admins can roll back a count reset (e.g. a supervisor reset by mistake).
-- Undo deletes the reset's compensating rows; the log entry stays, marked as undone.
ALTER TABLE count_resets ADD COLUMN undone_at timestamptz, ADD COLUMN undone_by text;
