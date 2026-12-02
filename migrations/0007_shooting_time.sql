-- Schusszeit: Korrektur der Sonnenzeiten gegenüber Bozen je Gebiet (Minuten, z.B. Schlanders +2)
ALTER TABLE areas ADD COLUMN sun_offset INTEGER NOT NULL DEFAULT 0;
-- Kennzeichen, dass eine Entnahme am Ende der Schusszeit automatisch beendet wurde
ALTER TABLE outings ADD COLUMN auto_ended INTEGER NOT NULL DEFAULT 0;
