-- Zonen innerhalb einer Entnahmegemeinde (z.B. Prad → Zone Prad, Zone Lichtenberg)
CREATE TABLE zones (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL REFERENCES communities(id) ON DELETE RESTRICT,
  name         TEXT NOT NULL COLLATE NOCASE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (community_id, name)
);
CREATE INDEX idx_zones_community ON zones(community_id);

-- Einstellungen (z.B. Hash des einmaligen Einrichtungs-Codes)
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
