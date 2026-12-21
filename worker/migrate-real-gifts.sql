-- 2026-12-20: real gifts. Run once on a database created before this date.
ALTER TABLE gifts ADD COLUMN real_label TEXT NOT NULL DEFAULT '';
ALTER TABLE gifts ADD COLUMN real_url TEXT NOT NULL DEFAULT '';
ALTER TABLE gifts ADD COLUMN real_code TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS wishes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tree_id    INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  url        TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wishes_tree ON wishes(tree_id);
