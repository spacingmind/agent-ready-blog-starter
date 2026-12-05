// Blog cover frame: an exact HTML/CSS overlay (eyebrow, title, logo or mark) over an optional abstract background.
// Rendered locally to a 1200×630 PNG with headless Chrome (see render-frame.ts). Self-contained: every asset is
// inlined as a data URI, so the frame makes no network requests.

export const COVER_FRAME_WIDTH = 1200;
export const COVER_FRAME_HEIGHT = 630;

export type CoverTheme = "editorial" | "minimal" | "tech";

/**
 * Light-mode design tokens of the theme presets (src/styles/themes/*.css).
 * test/cover-frame.test.ts fails when these drift from the CSS files.
 */
export const COVER_THEME_TOKENS: Record<CoverTheme, { bg: string; bgSub: string; text: string; muted: string; accent: string }> = {
  editorial: { bg: "#faf9f7", bgSub: "#f1eee8", text: "#1a1917", muted: "#57534d", accent: "#0f5c52" },
  minimal: { bg: "#ffffff", bgSub: "#f5f5f5", text: "#111111", muted: "#555555", accent: "#111111" },
  tech: { bg: "#f8fafc", bgSub: "#f1f5f9", text: "#0f172a", muted: "#475569", accent: "#4f46e5" },
};

const DEFAULT_FONT_STACK = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export interface CoverFrameInput {
  title: string;
  eyebrow?: string | null;
  /** Site name, shown next to the logo or mark. Defaults to an empty brand. */
  siteName?: string | null;
  /** Shown bottom left, e.g. "example.com/blog". */
  siteLabel: string;
  /** BCP 47 language tag of the title, e.g. "en" or "vi". */
  locale: string;
  /** Site logo as a data URI. Without it the frame draws a monogram mark from the site name. */
  logoDataUri?: string | null;
  /** Abstract AI background. Without it, the frame uses a CSS gradient fallback. */
  backgroundDataUri?: string | null;
  /** Theme preset from site.config.ts. Defaults to "editorial". */
  theme?: CoverTheme | null;
  /** Optional #rgb/#rrggbb accent override (site.config.ts accentColor). */
  accentColor?: string | null;
  /** CSS font-family stack (site.config.ts fonts.sans). Defaults to the system stack. */
  fontFamily?: string | null;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Font size that keeps long titles within four lines of the 720px text column. */
export function titleFontSize(title: string): number {
  const length = [...title.trim()].length;
  if (length <= 32) return 68;
  if (length <= 56) return 60;
  if (length <= 84) return 52;
  if (length <= 120) return 44;
  return 38;
}

export function dataUri(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Sniffs PNG/JPEG/WebP/SVG so data URIs carry the right type. */
export function imageMime(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp";
  const head = new TextDecoder().decode(bytes.subarray(0, 256)).replace(/^﻿/, "").trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return "application/octet-stream";
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const SAFE_HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** The font stack comes from the repo's own config, but it still must not be able to break out of the style block. */
function safeFontFamily(value: string | null | undefined): string {
  const cleaned = (value ?? "").replace(/[<>{};\\]/g, "").trim();
  return cleaned || DEFAULT_FONT_STACK;
}

function resolveTokens(input: CoverFrameInput) {
  const base = COVER_THEME_TOKENS[input.theme ?? "editorial"] ?? COVER_THEME_TOKENS.editorial;
  const accent = input.accentColor && SAFE_HEX.test(input.accentColor) ? input.accentColor : base.accent;
  return { ...base, accent };
}

/** First letter of the site name for the monogram mark. */
export function siteMonogram(name: string | null | undefined): string {
  const first = [...(name ?? "").trim()][0];
  return first ? first.toUpperCase() : "";
}

export function buildCoverFrameHtml(input: CoverFrameInput): string {
  const tokens = resolveTokens(input);
  const title = escapeHtml(input.title.trim());
  const eyebrow = input.eyebrow?.trim() ? escapeHtml(input.eyebrow.trim()) : "";
  const siteName = input.siteName?.trim() ? escapeHtml(input.siteName.trim()) : "";
  const site = escapeHtml(input.siteLabel);
  const lang = escapeHtml(input.locale);
  const background = input.backgroundDataUri
    ? `<img class="bg" src="${input.backgroundDataUri}" alt="">`
    : `<div class="bg bg-fallback"></div>`;
  const monogram = siteMonogram(input.siteName);
  const mark = input.logoDataUri
    ? `<img class="logo" src="${input.logoDataUri}" alt="" width="52" height="52">`
    : monogram
      ? `<span class="mark">${escapeHtml(monogram)}</span>`
      : "";

  const fallbackBackground = [
    `radial-gradient(ellipse 60% 80% at 88% 18%, ${rgba(tokens.accent, 0.3)}, transparent 70%)`,
    `radial-gradient(ellipse 50% 70% at 70% 100%, ${rgba(tokens.accent, 0.22)}, transparent 70%)`,
    `radial-gradient(ellipse 40% 50% at 100% 70%, ${rgba(tokens.accent, 0.16)}, transparent 70%)`,
    `linear-gradient(135deg, ${tokens.bg} 0%, ${tokens.bgSub} 100%)`,
  ].join(", ");

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${COVER_FRAME_WIDTH}, height=${COVER_FRAME_HEIGHT}">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${COVER_FRAME_WIDTH}px; height: ${COVER_FRAME_HEIGHT}px; overflow: hidden; background: ${tokens.bg}; }
  body {
    position: relative;
    font-family: ${safeFontFamily(input.fontFamily)};
    color: ${tokens.text};
    -webkit-font-smoothing: antialiased;
  }
  .bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .bg-fallback { background: ${fallbackBackground}; }
  .grid {
    position: absolute; inset: 0;
    background-image:
      linear-gradient(${rgba(tokens.text, 0.045)} 1px, transparent 1px),
      linear-gradient(90deg, ${rgba(tokens.text, 0.045)} 1px, transparent 1px);
    background-size: 48px 48px;
  }
  .scrim {
    position: absolute; inset: 0;
    background: linear-gradient(90deg, ${rgba(tokens.bg, 0.97)} 0%, ${rgba(tokens.bg, 0.93)} 46%, ${rgba(tokens.bg, 0.55)} 70%, ${rgba(tokens.bg, 0.1)} 100%);
  }
  .content {
    position: absolute; inset: 0; padding: 64px 72px;
    display: flex; flex-direction: column;
  }
  .brand { display: flex; align-items: center; gap: 14px; min-height: 52px; }
  .logo { width: 52px; height: 52px; object-fit: contain; }
  .mark {
    display: inline-flex; align-items: center; justify-content: center;
    width: 52px; height: 52px; border-radius: 12px;
    background: ${tokens.accent}; color: ${tokens.bg};
    font-size: 30px; font-weight: 700; line-height: 1;
  }
  .brand-name { font-size: 28px; font-weight: 650; letter-spacing: -0.02em; max-width: 560px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .main { margin-top: auto; margin-bottom: auto; max-width: 720px; }
  .eyebrow {
    display: inline-block; margin-bottom: 22px;
    font-size: 20px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase;
    color: ${tokens.accent};
  }
  .title {
    font-size: ${titleFontSize(input.title)}px; line-height: 1.12; font-weight: 700; letter-spacing: -0.03em;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden;
    text-wrap: balance;
  }
  .footer { display: flex; align-items: center; gap: 16px; font-size: 22px; color: ${tokens.muted}; }
  .bar { width: 56px; height: 6px; border-radius: 3px; background: ${tokens.accent}; }
</style>
</head>
<body>
  ${background}
  <div class="grid"></div>
  <div class="scrim"></div>
  <div class="content">
    <div class="brand">${mark}${siteName ? `<span class="brand-name">${siteName}</span>` : ""}</div>
    <div class="main">
      ${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}
      <h1 class="title">${title}</h1>
    </div>
    <div class="footer"><span class="bar"></span><span>${site}</span></div>
  </div>
</body>
</html>
`;
}

/** Fills a custom template: {{title}}, {{eyebrow}}, {{site}}, {{locale}} (escaped), {{logo}}, {{background}} (data URIs). */
export function fillCoverTemplate(template: string, input: CoverFrameInput): string {
  const values: Record<string, string> = {
    title: escapeHtml(input.title.trim()),
    eyebrow: escapeHtml(input.eyebrow?.trim() ?? ""),
    site: escapeHtml(input.siteLabel),
    locale: escapeHtml(input.locale),
    logo: input.logoDataUri ?? "",
    background: input.backgroundDataUri ?? "",
  };
  return template.replace(/\{\{\s*(title|eyebrow|site|locale|logo|background)\s*\}\}/g, (_, name: string) => values[name] ?? "");
}
