-- Push-Abos (Ranger/Admin, je Gerät eines)
CREATE TABLE push_subscriptions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_push_user ON push_subscriptions(user_id);

-- Schussmeldungen der Entnahmespezialisten
CREATE TABLE shot_reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  outing_id  INTEGER REFERENCES outings(id) ON DELETE SET NULL,
  zone_id    INTEGER REFERENCES zones(id) ON DELETE SET NULL,
  lat        REAL,
  lng        REAL,
  accuracy   REAL,
  notified   INTEGER NOT NULL DEFAULT 0,   -- Anzahl erfolgreich zugestellter Push-Nachrichten
  created_at TEXT NOT NULL
);
CREATE INDEX idx_shots_created ON shot_reports(created_at);
