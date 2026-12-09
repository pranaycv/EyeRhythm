-- Highest download total seen so far. /api/downloads only ever raises it,
-- so the number on the site never goes down. The function also creates
-- this table on first use, so applying this file is optional.
CREATE TABLE IF NOT EXISTS counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL,
  checked_at INTEGER NOT NULL
);
