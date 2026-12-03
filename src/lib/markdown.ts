import { Marked, type Tokens } from "marked";
import xss from "xss";

// xss is CommonJS; read the named exports off the default export for workerd/vitest interop.
const { FilterXSS, escapeAttrValue } = xss as unknown as typeof import("xss");

/**
 * Markdown -> sanitized HTML.
 *
 * Raw HTML in markdown is not supported: it is escaped by the renderer, and the output
 * additionally passes through a strict sanitize-html allowlist (defense in depth).
 * Authors can set link rel hints with the title syntax: [text](url "nofollow"),
 * "sponsored" or "ugc" (space-separated, e.g. "nofollow sponsored"). Internal links never
 * get nofollow; external links always get noopener.
 */

const REL_HINTS = new Set(["nofollow", "sponsored", "ugc"]);

function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

const marked = new Marked({
  gfm: true,
  renderer: {
    // Escape raw HTML instead of passing it through.
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(text);
    },
    heading({ tokens, depth }: Tokens.Heading) {
      // The page title is the only H1: body H1s are demoted to H2.
      const level = Math.min(Math.max(depth, 2), 6);
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
    link({ href: rawHref, title, tokens }: Tokens.Link) {
      const href = rawHref.trim();
      const text = this.parser.parseInline(tokens);
      const hints = (title ?? "")
        .split(/\s+/)
        .map((h) => h.toLowerCase())
        .filter((h) => REL_HINTS.has(h));
      const external = isExternal(href);
      const rel = external ? ["noopener", ...hints] : [];
      const attrs = [`href="${escapeHtml(href)}"`];
      if (rel.length) attrs.push(`rel="${rel.join(" ")}"`);
      if (external) attrs.push('target="_blank"');
      return `<a ${attrs.join(" ")}>${text}</a>`;
    },
    image({ href, text, title }: Tokens.Image) {
      const t = title ? ` title="${escapeHtml(title)}"` : "";
      return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}"${t} loading="lazy" decoding="async">`;
    },
  },
});

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const filter = new FilterXSS({
  whiteList: {
    h2: [], h3: [], h4: [], h5: [], h6: [], p: [], br: [], hr: [], blockquote: [], pre: [], em: [], strong: [], del: [],
    ul: [], ol: ["start"], li: [], thead: [], tbody: [], tr: [],
    a: ["href", "rel", "target", "title"],
    img: ["src", "alt", "title", "width", "height", "loading", "decoding"],
    code: ["class"],
    table: [], th: ["align"], td: ["align"],
    input: ["type", "checked", "disabled"],
  },
  stripIgnoreTag: false, // escape (not drop) tags outside the allowlist
  stripIgnoreTagBody: ["script", "style"],
  allowCommentTag: false,
  safeAttrValue(tag: string, name: string, value: string) {
    if (name === "href" || name === "src") {
      const v = value.trim();
      // Allowed: absolute http(s), mailto (links only), root-relative (but not protocol-relative
      // "//host" or "/\host", which browsers treat as another origin), ./ ../ and #fragment.
      const ok =
        tag === "img"
          ? /^(https?:\/\/|\/(?![/\\])|\.{1,2}\/|#)/i
          : /^(https?:\/\/|mailto:|\/(?![/\\])|\.{1,2}\/|#)/i;
      return ok.test(v) ? escapeAttrValue(v) : "";
    }
    if (name === "target") return value === "_blank" ? "_blank" : "";
    if (name === "class") return /^language-[\w-]+$/.test(value) ? value : "";
    if (name === "type") return value === "checkbox" ? value : "";
    return escapeAttrValue(value);
  },
});

function sanitize(html: string): string {
  return filter.process(html);
}

export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { async: false });
  return sanitize(html);
}

/** Plain-text excerpt: the first paragraph (markdown stripped), at most `max` chars. */
export function excerptFromMarkdown(markdown: string, max = 160): string {
  const html = marked.parse(markdown, { async: false });
  const firstParagraph = /<p>([\s\S]*?)<\/p>/.exec(html)?.[1];
  const text = decodeEntities(stripTags(firstParagraph ?? html))
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function stripTags(html: string): string {
  return html.replace(/<\/(p|h[1-6]|li|blockquote|pre|tr)>/g, " ").replace(/<[^>]*>/g, "");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}
