-- Articles: one row per (translation_key, locale). Versions of the same article in
-- different locales share a translation_key (used for hreflang).
CREATE TABLE articles (
  id               TEXT PRIMARY KEY,
  translation_key  TEXT NOT NULL,
  locale           TEXT NOT NULL,
  slug             TEXT NOT NULL,
  title            TEXT NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  body_markdown    TEXT NOT NULL,
  cover_media_id   TEXT,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at     TEXT,            -- ISO 8601 UTC; a future value means scheduled
  version          INTEGER NOT NULL DEFAULT 1,
  preview_token    TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT             -- soft delete
);

-- Slugs are unique per locale among non-deleted articles.
CREATE UNIQUE INDEX articles_locale_slug ON articles (locale, slug) WHERE deleted_at IS NULL;
-- One version per locale for a translation group.
CREATE UNIQUE INDEX articles_translation_locale ON articles (translation_key, locale) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX articles_preview_token ON articles (preview_token);
CREATE INDEX articles_list ON articles (locale, status, published_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE article_tags (
  article_id TEXT NOT NULL REFERENCES articles (id) ON DELETE CASCADE,
  tag        TEXT NOT NULL,
  PRIMARY KEY (article_id, tag)
);
CREATE INDEX article_tags_tag ON article_tags (tag);
