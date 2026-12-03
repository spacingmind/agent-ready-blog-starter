-- Scoped API keys (stored hashed with SHA-256; raw key is shown once on creation).
CREATE TABLE api_keys (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  key_prefix   TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  scopes       TEXT NOT NULL, -- JSON array of scopes: read_drafts, write, publish, delete, admin
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);
CREATE INDEX api_keys_active ON api_keys (key_hash) WHERE revoked_at IS NULL;

-- Media assets stored in R2 under media/<sha256>.<ext>, deduplicated by sha256.
CREATE TABLE media (
  id                 TEXT PRIMARY KEY,
  sha256             TEXT NOT NULL UNIQUE,
  r2_key             TEXT NOT NULL,
  mime               TEXT NOT NULL,
  size_bytes         INTEGER NOT NULL,
  width              INTEGER,
  height             INTEGER,
  alt                TEXT NOT NULL,
  source_url         TEXT,
  created_at         TEXT NOT NULL,
  unreferenced_since TEXT
);
CREATE INDEX media_unreferenced ON media (unreferenced_since) WHERE unreferenced_since IS NOT NULL;

-- Tracks which media assets are referenced by which non-deleted articles (cover, og_image, or body).
CREATE TABLE article_media (
  article_id TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE,
  media_id   TEXT NOT NULL REFERENCES media (id) ON DELETE RESTRICT,
  PRIMARY KEY (article_id, media_id)
);
CREATE INDEX article_media_media ON article_media (media_id);
