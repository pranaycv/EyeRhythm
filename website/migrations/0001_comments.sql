-- Visitor comments. Everything lands as 'pending' and only shows on the
-- site after it is approved on /admin/comments.
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  body       TEXT    NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ip_hash    TEXT
);

CREATE INDEX IF NOT EXISTS comments_status_created ON comments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS comments_ip_created ON comments (ip_hash, created_at);
