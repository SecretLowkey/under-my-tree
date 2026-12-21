-- 2026-12-20: send-me-something links. Run once on a database created before this date.
-- where the owner can be sent something: payment apps, crypto wallets, socials (public to anyone with the tree link)
CREATE TABLE IF NOT EXISTS links (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tree_id    INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  value      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (tree_id, kind, value)
);
CREATE INDEX IF NOT EXISTS links_tree ON links(tree_id);
