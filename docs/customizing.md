# Customizing the blog

This starter keeps customization in a few well-defined places. You rarely need to touch
component CSS; most changes are data-driven.

## Site configuration (`src/site.config.ts`)

Edit `src/site.config.ts` to change identity and features:

- `name`, `logo`, `description` — site identity. `logo` (a `/public` path or an http(s) URL) and `name` also appear on generated covers (`bun run blog cover`); without a logo the cover draws a monogram mark.
- `nav` — array of `{ label, href }` navigation entries.
- `social` — array of `{ label, href }` social links.
- `defaultAuthor` — `{ name, bio, url?, sameAs }`. `sameAs` is a list of profile URLs used for
  JSON-LD and the author box.
- `features` — toggles:
  - `toc` — table of contents on posts.
  - `readingTime` — estimated reading time.
  - `relatedCount` — number of related posts.
  - `showCover` — cover images on cards and posts.
  - `copyCodeButton` — copy button on code blocks.
- `homeLayout` — `list`, `grid`, or `magazine`.
- `theme` — `editorial`, `minimal`, or `tech`.
- `accentColor` — hex color (or `null` to use the preset default).
- `fonts` — `{ sans, mono }` CSS font stacks.

## Worker `vars` overrides

Without editing code, override a subset via Worker vars (in `wrangler.jsonc` `vars` or the
Cloudflare dashboard): `SITE_NAME`, `ACCENT_COLOR`, `THEME`, `HOME_LAYOUT`. Invalid values fall
back to the config file defaults.

## Themes and design tokens

Theme presets live in `src/styles/themes/` (`editorial.css`, `minimal.css`, `tech.css`) and set
CSS custom properties for color, radius, etc. Design tokens (spacing, type scale, container
widths) live in `src/styles/theme.css`. Components reference tokens only, so changing the accent
color or preset requires no component CSS edits.

## Home layouts

`homeLayout` switches the blog index between `list`, `grid`, and `magazine` presentations.

## Fonts

The default is a system font stack (fast, full Vietnamese support). To use a custom font, self-host
a Vietnamese subset (e.g. `@fontsource/be-vietnam-pro` or a local `.woff2`) with `font-display: swap`.
Never load Google Fonts at runtime.

## Swapping components

Small components are isolated and accept stable props, so you can replace them without touching
pages:

- `src/components/Header.astro`
- `src/components/Footer.astro`
- `src/components/ArticleCard.astro`
- `src/components/ArticleLayout.astro`
- `src/components/Toc.astro`
- `src/components/AuthorBox.astro`
- `src/components/ThemeToggle.astro`

To add a new page, create an `.astro` file under `src/pages/` following the existing routing
conventions (see `src/pages/[locale]/blog/index.astro`).
