-- Regel für den Zonenwechsel pro Entnahmekreis:
--   day     = Zone kann nicht gewechselt werden (eine Zone pro Tag)
--   halfday = Wechsel zu Mittag (Vormittag und Nachmittag je eine Zone)
--   free    = beliebig wechseln
ALTER TABLE circles ADD COLUMN zone_rule TEXT NOT NULL DEFAULT 'free' CHECK (zone_rule IN ('day', 'halfday', 'free'));
