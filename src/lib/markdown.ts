import { Marked, type Tokens } from "marked";
import xss from "xss";
import { slugify } from "./slug";
import { highlightCode } from "./highlight";

// xss is CommonJS; read the named exports off the default export for workerd/vitest interop.
const { FilterXSS, escapeAttrValue } = xss as unknown as typeof import("xss");

const REL_HINTS = new Set(["nofollow", "sponsored", "ugc"]);

function isExternal(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export type TocHeading = { id: string; text: string; depth: 2 | 3 };

function headingPlainText(raw: string): string {
  let t = raw.trim();
  t = t.replace(/\s+#+\s*$/, "");
  t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
  t = t.replace(/`([^`]*)`/g, "$1");
  t = t.replace(/\*\*([^*]*)\*\*/g, "$1");
  t = t.replace(/\*([^*]*)\*/g, "$1");
  t = t.replace(/__([^_]*)__/g, "$1");
  t = t.replace(/_([^_]*)_?/g, "$1");
  return t.trim();
}

function uniqueSlug(plain: string, counter: Map<string, number>): string {
  const base = slugify(plain) || "section";
  const count = counter.get(base) ?? 0;
  counter.set(base, count + 1);
  if (count === 0) return base;
  return `${base}-${count + 1}`;
}

function makeMarked(counter: Map<string, number>, opts?: { copyCodeButton?: boolean; copyLabel?: string }) {
  return new Marked({
    gfm: true,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag) {
        return escapeHtml(text);
      },
      heading({ tokens, depth, text }: Tokens.Heading) {
        const level = Math.min(Math.max(depth, 2), 6);
        const inline = this.parser.parseInline(tokens);
        if (depth === 2 || depth === 3) {
          const id = uniqueSlug(headingPlainText(text ?? ""), counter);
          return `<h${level} id="${id}">${inline}</h${level}>\n`;
        }
        return `<h${level}>${inline}</h${level}>\n`;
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
      code({ text, lang }: Tokens.Code) {
        const language = (lang ?? "").trim();
        const highlighted = highlightCode(text, language || undefined);
        const codeTag = language
          ? `<code class="language-${escapeHtml(language)}">${highlighted}</code>`
          : `<code>${highlighted}</code>`;
        const pre = `<pre>${codeTag}</pre>`;
        if (opts?.copyCodeButton !== false) {
          const label = opts?.copyLabel ?? "Copy";
          return `<div class="code-block"><button type="button" class="copy-code-btn" data-copy-code aria-label="${escapeHtml(label)}">${escapeHtml(label)}</button>${pre}</div>`;
        }
        return pre;
      },
    },
  });
}

const filter = new FilterXSS({
  whiteList: {
    h2: ["id"], h3: ["id"], h4: [], h5: [], h6: [], p: [], br: [], hr: [], blockquote: [], pre: [], em: [], strong: [], del: [],
    ul: [], ol: ["start"], li: [], thead: [], tbody: [], tr: [],
    a: ["href", "rel", "target", "title"],
    img: ["src", "alt", "title", "width", "height", "loading", "decoding"],
    code: ["class"],
    span: ["class"],
    div: ["class"],
    button: ["type", "class", "data-copy-code", "aria-label"],
    table: [], th: ["align"], td: ["align"],
    input: ["type", "checked", "disabled"],
  },
  stripIgnoreTag: false,
  stripIgnoreTagBody: ["script", "style"],
  allowCommentTag: false,
  safeAttrValue(tag: string, name: string, value: string) {
    if (name === "href" || name === "src") {
      const v = value.trim();
      const ok =
        tag === "img"
          ? /^(https?:\/\/|\/(?![/\\])|\.{1,2}\/|#)/i
          : /^(https?:\/\/|mailto:|\/(?![/\\])|\.{1,2}\/|#)/i;
      return ok.test(v) ? escapeAttrValue(v) : "";
    }
    if (name === "target") return value === "_blank" ? "_blank" : "";
    if (name === "type") {
      if (tag === "button") return value === "button" ? value : "";
      return value === "checkbox" ? value : "";
    }
    if (name === "class") {
      if (value === "code-block") return value;
      if (value === "copy-code-btn") return value;
      if (/^tok-[a-z]+$/.test(value)) return value;
      if (/^language-[\w-]+$/.test(value)) return value;
      return "";
    }
    if (name === "id") {
      return /^[a-z0-9-]+$/.test(value) ? value : "";
    }
    if (name === "data-copy-code") {
      return "";
    }
    return escapeAttrValue(value);
  },
});

function sanitize(html: string): string {
  return filter.process(html);
}

export function renderMarkdown(markdown: string, opts?: { copyCodeButton?: boolean; copyLabel?: string }): string {
  const counter = new Map<string, number>();
  const marked = makeMarked(counter, opts);
  const html = marked.parse(markdown, { async: false });
  return sanitize(html);
}

export function extractToc(markdown: string): TocHeading[] {
  const lines = markdown.split(/\r?\n/);
  const result: TocHeading[] = [];
  const counter = new Map<string, number>();
  let inFence = false;
  let fenceMarker: string | null = null;
  for (const line of lines) {
    const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})/);
    if (fenceMatch) {
      const markerChar = (fenceMatch[2] ?? "")[0];
      if (!markerChar) continue;
      if (!inFence) {
        inFence = true;
        fenceMarker = markerChar;
      } else if (fenceMarker === markerChar) {
        inFence = false;
        fenceMarker = null;
      }
      continue;
    }
    if (inFence) continue;
    const h2 = line.match(/^##\s+(.+?)\s*#*\s*$/);
    const h3 = line.match(/^###\s+(.+?)\s*#*\s*$/);
    if (h2 && h2[1]) {
      const text = headingPlainText(h2[1]);
      const id = uniqueSlug(text, counter);
      result.push({ id, text, depth: 2 });
    } else if (h3 && h3[1]) {
      const text = headingPlainText(h3[1]);
      const id = uniqueSlug(text, counter);
      result.push({ id, text, depth: 3 });
    }
  }
  return result;
}

export function estimateReadingTime(markdown: string): number {
  // strip code fences
  let text = markdown.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ");
  // strip markdown syntax-ish
  text = text.replace(/[#>*_`~\[\]()!]/g, " ");
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

/** Plain-text excerpt: the first paragraph (markdown stripped), at most `max` chars. */
export function excerptFromMarkdown(markdown: string, max = 160): string {
  const counter = new Map<string, number>();
  const marked = makeMarked(counter);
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
