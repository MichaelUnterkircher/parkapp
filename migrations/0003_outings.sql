-- Entnahmen: wer ist wann in welcher Zone unterwegs
CREATE TABLE outings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  zone_id    INTEGER NOT NULL REFERENCES zones(id) ON DELETE RESTRICT,
  started_at TEXT NOT NULL,   -- ISO-Zeitpunkt (UTC)
  ended_at   TEXT             -- NULL = noch unterwegs
);
CREATE UNIQUE INDEX idx_outings_one_active ON outings(user_id) WHERE ended_at IS NULL;
CREATE INDEX idx_outings_started ON outings(started_at);
CREATE INDEX idx_outings_zone ON outings(zone_id);
