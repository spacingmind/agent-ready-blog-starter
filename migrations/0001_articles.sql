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
  author           TEXT,            -- byline; falls back to the AUTHOR_NAME / SITE_NAME var
  seo_title        TEXT,            -- falls back to title; rendered <title> <= 60 chars
  seo_description  TEXT,            -- falls back to the excerpt; 120-160 chars
  focus_keyword    TEXT,
  og_image_media_id TEXT,           -- falls back to the cover, then a generated OG image
  noindex          INTEGER NOT NULL DEFAULT 0 CHECK (noindex IN (0, 1)),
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

-- Former slugs. A request for an old slug answers 301 to the article's current slug.
-- When an article is hard-deleted, article_id becomes NULL (ON DELETE SET NULL) and the
-- row turns into a tombstone: the old URL answers 410 Gone. The content service must
-- insert a row for the article's current slug before a hard delete (see service.ts).
CREATE TABLE slug_history (
  locale     TEXT NOT NULL,
  slug       TEXT NOT NULL,
  article_id TEXT REFERENCES articles (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (locale, slug)
);
CREATE INDEX slug_history_article ON slug_history (article_id);
