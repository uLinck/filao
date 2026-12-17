CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL
);
CREATE INDEX rooms_expiry ON rooms (expires_at);
