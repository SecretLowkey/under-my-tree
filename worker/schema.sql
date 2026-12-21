-- Under My Tree on Cloudflare D1.  Apply:  npx wrangler d1 execute under-my-tree --remote --file=worker/schema.sql
CREATE TABLE IF NOT EXISTS trees (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  slug             TEXT NOT NULL UNIQUE,
  display_name     TEXT NOT NULL,
  theme            TEXT NOT NULL,
  owner_token_hash TEXT NOT NULL,
  recovery_code    TEXT NOT NULL UNIQUE,  -- sha256 of the code, never in clear
  peeks_used       INTEGER NOT NULL DEFAULT 0,
  unlock_at        INTEGER NOT NULL,      -- ms epoch: Dec 25 2026 00:00 in the owner's timezone
  is_demo          INTEGER NOT NULL DEFAULT 0,
  created_at       INTEGER NOT NULL,
  lat              REAL,                  -- city-level, rounded, only when the owner puts the tree on the globe
  lon              REAL,
  place            TEXT NOT NULL DEFAULT '',
  on_globe         INTEGER NOT NULL DEFAULT 0,
  net_hash         TEXT,                  -- sha-256 of the planting network, to cap trees per network
  user_id          INTEGER                -- the account that planted it
);
CREATE TABLE IF NOT EXISTS gifts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  tree_id        INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  style          INTEGER NOT NULL,
  placement_type TEXT NOT NULL CHECK (placement_type IN ('ornament','box')),
  slot_index     INTEGER NOT NULL,
  message        TEXT NOT NULL,
  hint           TEXT NOT NULL DEFAULT '',
  is_peeked      INTEGER NOT NULL DEFAULT 0,
  is_hidden      INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  real_label     TEXT NOT NULL DEFAULT '',  -- a real gift riding along with the note: what it is
  real_url       TEXT NOT NULL DEFAULT '',  -- https link (e-gift card, order, ticket, product)
  real_code      TEXT NOT NULL DEFAULT '',  -- redemption / claim code; sealed exactly like the message
  giver_tree_id  INTEGER,                   -- the giver's own tree, if they have one. never returned by the API
  UNIQUE (tree_id, placement_type, slot_index)
);
CREATE INDEX IF NOT EXISTS gifts_tree ON gifts(tree_id);
-- the owner's wishlist: real things friends can go and buy. Claims are hidden from the owner.
CREATE TABLE IF NOT EXISTS wishes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  tree_id    INTEGER NOT NULL REFERENCES trees(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  url        TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wishes_tree ON wishes(tree_id);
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
-- fixed-window rate limits, shared by every Worker isolate
CREATE TABLE IF NOT EXISTS hits (
  key   TEXT PRIMARY KEY,
  n     INTEGER NOT NULL,
  reset INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,       -- lowercase, 3-20 of a-z 0-9 _ .
  pass_hash     TEXT,                       -- pbkdf2; null for Google / X only accounts
  provider      TEXT,                       -- 'google' | 'x' | null
  provider_id   TEXT,
  display_name  TEXT NOT NULL DEFAULT '',
  avatar        TEXT,                       -- small square picture, as a data url (≤ 80 KB)
  avatar_v      INTEGER,                    -- when it changed, for cache busting
  created_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_provider ON users (provider, provider_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
