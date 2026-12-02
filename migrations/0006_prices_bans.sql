-- Sperre für Entnahmespezialisten
ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0;   -- 1 = gesperrt ohne Ablaufdatum
ALTER TABLE users ADD COLUMN banned_until TEXT;                  -- ISO-Zeitpunkt, bis zu dem gesperrt ist

-- Fehlabschuss und Preis (Momentaufnahme beim Speichern)
ALTER TABLE kills ADD COLUMN wrong_kill INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kills ADD COLUMN price_per_kg REAL;
ALTER TABLE kills ADD COLUMN vat_percent REAL;
ALTER TABLE kills ADD COLUMN price_net REAL;
ALTER TABLE kills ADD COLUMN price_gross REAL;
