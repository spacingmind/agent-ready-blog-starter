---
name: make-illustration
description: Build a blog illustration as a self-contained HTML/CSS frame and render it to a PNG with `bun run blog render`. Use for diagrams, flows, comparisons, architecture schematics, and covers that need exact text. For a standard article cover, `bun run blog cover <id>` already composes one (AI background + title frame).
---

# Make an illustration (HTML frame)

Use this skill when an article needs a diagram, flow, comparison, architecture schematic, or a cover that must contain exact text. The illustration is a single self-contained HTML/CSS "frame" (like one storyboard frame of HeyGen HyperFrames) rendered locally to a PNG with headless Chrome/Chromium.

## When to use an HTML frame vs. the standard cover

- **HTML frame** (`make-illustration` + `bun run blog render`): diagrams, flows, step lists, comparisons, architecture schematics, and covers that need exact text. You control layout and wording precisely.
- **Standard cover** (`bun run blog cover <id>`): composes a 1200×630 cover from an abstract, text-free Workers AI background and a built-in HTML frame (exact title, first tag, site logo or monogram mark, theme colors). Use `--template your-frame.html` with `{{title}}`, `{{eyebrow}}`, `{{site}}`, `{{locale}}`, `{{logo}}`, `{{background}}` placeholders to reuse this skill's frames for covers (`{{logo}}` and `{{background}}` are data URIs; the others are HTML-escaped). Never ask the AI model for text or logos: it paints garbled glyphs.

If the image must communicate structure or specific words, use an HTML frame. For a normal article cover, use `bun run blog cover <id>`.

## Standard sizes

- **`1200×630`** — covers and Open Graph images. Use `--size 1200x630` (this is the default when `--cover` is passed).
- **`1600×900`** — in-article 16:9 illustrations. Use `--size 1600x900` (this is the default when `--cover` is not passed).

Pick one size and design to its exact dimensions (no responsive reflow).

## Design tokens

Match the blog's visual system. Read `src/styles/theme.css` for the canonical tokens. Core values:

- Background: `--bg` `#faf9f7`, subtle surface `--bg-sub` `#f1eee8`
- Text: `--text` `#1a1917`, secondary `--muted` `#57534d`
- Border: `--border` `#e2ddd5`
- Accent: `--accent` `#0f5c52`, accent surface `--accent-bg` `#e3f0ee`
- Fonts: `--font-sans` (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`), `--font-mono` (`ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`)

Use these values directly in the frame (the frame is standalone and does not import the site CSS).

## Starter template

Save as a self-contained HTML file (for example `cover.html`). Adjust the `width`/`height`, copy, and layout.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=1200, height=630" />
  <style>
    :root {
      --bg: #faf9f7;
      --bg-sub: #f1eee8;
      --text: #1a1917;
      --muted: #57534d;
      --border: #e2ddd5;
      --accent: #0f5c52;
      --accent-bg: #e3f0ee;
      --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    * { box-sizing: border-box; margin: 0; }
    html, body { width: 1200px; height: 630px; overflow: hidden; }
    body {
      font-family: var(--font-sans);
      color: var(--text);
      background: var(--bg);
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 72px;
      gap: 28px;
    }
    .eyebrow {
      font-family: var(--font-mono);
      font-size: 22px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--accent);
    }
    h1 {
      font-size: 64px;
      line-height: 1.1;
      font-weight: 700;
      max-width: 920px;
    }
    .sub {
      font-size: 28px;
      line-height: 1.4;
      color: var(--muted);
      max-width: 820px;
    }
    .pill {
      display: inline-block;
      font-family: var(--font-mono);
      font-size: 20px;
      color: var(--accent);
      background: var(--accent-bg);
      border: 1px solid #b9d9d4;
      padding: 10px 18px;
      border-radius: 6px;
      width: fit-content;
    }
  </style>
</head>
<body>
  <div class="eyebrow">Agent-ready blog</div>
  <h1>Diagram title that reads at a glance</h1>
  <p class="sub">One short sentence that explains what the reader is looking at.</p>
  <div class="pill">Exact label · no guesswork</div>
</body>
</html>
```

For a `1600×900` in-article illustration, set `html, body { width: 1600px; height: 900px; }` and `<meta name="viewport" content="width=1600, height=900" />`.

## Rules

- **Self-contained HTML only.** Zero external network requests: no CDN stylesheets, no web fonts, no remote images, no external scripts. Inline CSS/SVG and system/local fonts only.
- **Readable at small sizes.** Use generous font sizes, high contrast, concise labels, and plenty of whitespace. If a label is hard to read at 50% zoom, it is too small.
- **Descriptive alt text always required.** When you upload or attach the rendered image, write alt text that describes what the illustration contributes (not "cover image").
- **No third-party logos without permission.** Do not include brand marks or logos you do not have rights to use.

## Render and attach

Render to a local PNG (prints JSON with `out`, `width`, `height`):

```sh
bun run blog render ./cover.html --size 1200x630 --out cover.png
```

Render and upload to the blog's media store (requires `--alt`; prints JSON with `media` including `media.url`):

```sh
bun run blog --url "$SITE_URL" --key "$BLOG_API_KEY" render ./cover.html --size 1200x630 --upload --alt "Diagram showing the draft-to-publish flow"
```

Render, upload, and attach as an article cover (also patches `og_image_media_id` when it is empty or equal to the current cover; requires `--alt`):

```sh
bun run blog --url "$SITE_URL" --key "$BLOG_API_KEY" render ./cover.html --cover <article-id> --alt "Diagram showing the draft-to-publish flow"
```

Notes:
- `--size` defaults to `1200x630` when `--cover` is passed, otherwise `1600x900`.
- `--out` defaults to `<frame-stem>.png` (e.g. `cover.html` → `cover.png`).
- `--if-match <version>` can be passed with `--cover` for optimistic concurrency. If omitted, the CLI sends the fetched article `version` as `If-Match`, so a concurrent edit returns 409. An explicit `--if-match` wins.
- Rendering uses a locally installed Chrome/Chromium in headless mode with an isolated temporary `--user-data-dir`. Set `CHROME_PATH` or pass `--chrome <path>` if auto-detection fails. No extra npm browser dependency; server-side rendering is out of scope.

## Optional design tool

[HeyGen HyperFrames](https://github.com/heygen-com/hyperframes) (`npx skills add heygen-com/hyperframes`) is an optional tool for designing frames. It is optional and **not a dependency of this repo**. Frames you produce must still follow the rules above (self-contained, no external requests, readable text, descriptive alt).
