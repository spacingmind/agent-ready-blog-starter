import { slugify } from "../slug";
import type { Article } from "./types";
import type { SeoWarning } from "./types";

type Input = Pick<Article, "title" | "slug" | "description" | "bodyMarkdown" | "seoTitle" | "seoDescription" | "focusKeyword" | "coverMediaId">;

export function lintArticleSeo(article: Input, siteUrl?: string): SeoWarning[] {
  const warnings: SeoWarning[] = [];
  const effTitle = article.seoTitle || article.title || "";
  if (effTitle.length < 15) warnings.push({ code: "title_too_short", field: "title", message: "Title is shorter than 15 characters" });
  if (effTitle.length > 60) warnings.push({ code: "title_too_long", field: "title", message: "Title is longer than 60 characters" });

  const effDesc = article.seoDescription || article.description || "";
  if (!effDesc) warnings.push({ code: "description_missing", field: "description", message: "Description is missing" });
  else {
    if (effDesc.length < 120) warnings.push({ code: "description_too_short", field: "description", message: "Description is shorter than 120 characters" });
    if (effDesc.length > 160) warnings.push({ code: "description_too_long", field: "description", message: "Description is longer than 160 characters" });
  }

  const body = article.bodyMarkdown || "";
  const fk = (article.focusKeyword || "").trim();
  if (fk) {
    const lower = fk.toLowerCase();
    if (!effTitle.toLowerCase().includes(lower)) warnings.push({ code: "focus_keyword_missing_title", message: "Focus keyword missing from title" });
    if (!article.slug.includes(slugify(fk))) warnings.push({ code: "focus_keyword_missing_slug", message: "Focus keyword missing from slug" });
    // first non-heading non-empty paragraph
    let firstPara = "";
    let inFence = false;
    let collecting = false;
    for (const line of body.split("\n")) {
      const t = line.trim();
      if (t.startsWith("```")) { inFence = !inFence; continue; }
      if (inFence) continue;
      if (!t) { if (collecting) break; continue; }
      if (t.startsWith("#")) continue;
      if (!collecting) collecting = true;
      firstPara += (firstPara ? " " : "") + t;
    }
    if (!firstPara.toLowerCase().includes(lower)) warnings.push({ code: "focus_keyword_missing_first_paragraph", message: "Focus keyword missing from first paragraph" });
    const hasH2 = body.split("\n").some((l) => l.startsWith("## ") && l.toLowerCase().includes(lower));
    if (!hasH2) warnings.push({ code: "focus_keyword_missing_h2", message: "Focus keyword missing from H2" });
  }

  // internal link
  const linkRe = /(?<!\!)\[[^\]]*\]\(([^)]+)\)/g;
  let hasInternal = false;
  let m;
  while ((m = linkRe.exec(body)) !== null) {
    const url = m[1] ?? "";
    if (url.startsWith("/") || (siteUrl !== undefined && url.startsWith(siteUrl))) { hasInternal = true; break; }
  }
  if (!hasInternal) warnings.push({ code: "no_internal_link", message: "No internal link found" });

  // image missing alt
  const imgRe = /!\[([^\]]*)\]\([^)]+\)/g;
  while ((m = imgRe.exec(body)) !== null) {
    if ((m[1] ?? "").trim() === "") warnings.push({ code: "image_missing_alt", message: "Image with empty alt" });
  }

  // h1 in body outside fenced code
  let inFence = false;
  for (const line of body.split("\n")) {
    if (line.trim().startsWith("```")) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/^# /.test(line)) warnings.push({ code: "h1_in_body", message: "H1 heading in body" });
  }

  // body too short
  const words = body.split(/\s+/).filter(Boolean).length;
  if (words < 100) warnings.push({ code: "body_too_short", message: "Body is shorter than 100 words" });

  if (!article.coverMediaId) {
    warnings.push({ code: "cover_missing", field: "cover_media_id", message: "Article has no cover image (recommended 1200x630 with alt text)" });
  }

  return warnings;
}
