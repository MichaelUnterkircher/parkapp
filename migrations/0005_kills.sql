-- Abschüsse (Rotwild), eingetragen von Ranger oder Admin
CREATE TABLE kills (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  animal_class TEXT NOT NULL CHECK (animal_class IN ('t_hirsch', 'tier', 'schmaltier', 'j_hirsch', 'kalb_m', 'kalb_w')),
  shot_at      TEXT NOT NULL,                       -- ISO-Zeitpunkt (UTC)
  zone_id      INTEGER NOT NULL REFERENCES zones(id) ON DELETE RESTRICT,
  shooter_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  in_outing    INTEGER NOT NULL DEFAULT 0,          -- 1 = Schütze war laut Entnahme-Protokoll in der Zone
  location     TEXT NOT NULL,
  lat          REAL,
  lng          REAL,
  shots        INTEGER NOT NULL DEFAULT 1,
  distance_m   INTEGER,
  companions   TEXT NOT NULL DEFAULT '{}',          -- JSON: Begleitung je Klasse
  biometrics   TEXT NOT NULL DEFAULT '{}',          -- JSON: Körpermaße je nach Stück
  recorded_by  INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_kills_shot_at ON kills(shot_at);
CREATE INDEX idx_kills_shooter ON kills(shooter_id);
CREATE INDEX idx_kills_zone ON kills(zone_id);
