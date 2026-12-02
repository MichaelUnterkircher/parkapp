-- Parkapp – Grundschema
-- Gebiet (z.B. Obervinschgau) → Entnahmekreis (z.B. Prad/Glurns/Taufers) → Entnahmegemeinde (z.B. Prad)

CREATE TABLE areas (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE circles (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  area_id    INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  name       TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (area_id, name)
);

CREATE TABLE communities (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  circle_id  INTEGER NOT NULL REFERENCES circles(id) ON DELETE RESTRICT,
  name       TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (circle_id, name)
);

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  role                 TEXT NOT NULL CHECK (role IN ('admin', 'ranger', 'specialist')),
  username             TEXT UNIQUE,              -- Admin & Ranger melden sich mit Benutzername an
  email                TEXT UNIQUE,              -- Entnahmespezialisten melden sich mit E-Mail an
  password_hash        TEXT NOT NULL,
  first_name           TEXT NOT NULL,
  last_name            TEXT NOT NULL,
  phone                TEXT,
  birth_date           TEXT,                     -- YYYY-MM-DD
  community_id         INTEGER REFERENCES communities(id) ON DELETE RESTRICT,
  status               TEXT NOT NULL DEFAULT 'active'
                       CHECK (status IN ('pending', 'active', 'rejected', 'inactive')),
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (role <> 'specialist' OR community_id IS NOT NULL)
);
CREATE INDEX idx_users_role ON users(role, status);
CREATE INDEX idx_users_community ON users(community_id);

-- Zuständigkeitsbereich der Ranger
CREATE TABLE ranger_areas (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, area_id)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
