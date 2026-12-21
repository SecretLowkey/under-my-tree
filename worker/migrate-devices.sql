-- 2026-12-20: one tree per device, a cap per network, and givers counted (privately).
ALTER TABLE trees ADD COLUMN net_hash TEXT;
ALTER TABLE gifts ADD COLUMN giver_tree_id INTEGER;
CREATE INDEX IF NOT EXISTS trees_net ON trees(net_hash, created_at);
CREATE INDEX IF NOT EXISTS gifts_giver ON gifts(giver_tree_id);
