-- Verknüpfung Abschuss ↔ Schussmeldung
ALTER TABLE kills ADD COLUMN shot_report_id INTEGER REFERENCES shot_reports(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX idx_kills_shot_report ON kills(shot_report_id) WHERE shot_report_id IS NOT NULL;
