-- 2026-12-20: the world globe, and the demo tree goes. Run once on a database created before this date.
ALTER TABLE trees ADD COLUMN lat REAL;
ALTER TABLE trees ADD COLUMN lon REAL;
ALTER TABLE trees ADD COLUMN place TEXT NOT NULL DEFAULT '';
ALTER TABLE trees ADD COLUMN on_globe INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS trees_globe ON trees(on_globe);
DELETE FROM gifts WHERE tree_id IN (SELECT id FROM trees WHERE is_demo = 1);
DELETE FROM wishes WHERE tree_id IN (SELECT id FROM trees WHERE is_demo = 1);
DELETE FROM links WHERE tree_id IN (SELECT id FROM trees WHERE is_demo = 1);
DELETE FROM trees WHERE is_demo = 1;
