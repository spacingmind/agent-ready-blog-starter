export interface SiteConfig {
  name: string;
  url: string;
  locales: string[];
  defaultLocale: string;
}

interface SiteEnv {
  SITE_NAME: string;
  SITE_URL?: string;
  LOCALES: string;
  DEFAULT_LOCALE: string;
}

/** Reads the site config from Worker vars. Trailing slashes are stripped from the URL. */
export function getSiteConfig(env: SiteEnv, requestOrigin?: string): SiteConfig {
  const locales = env.LOCALES.split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  const defaultLocale = locales.includes(env.DEFAULT_LOCALE) ? env.DEFAULT_LOCALE : (locales[0] ?? "en");

  const raw = env.SITE_URL?.trim();
  const normalized = raw ? raw.replace(/\/+$/, "") : "";
  const lower = normalized.toLowerCase();
  const isPlaceholder =
    normalized === "" || lower === "https://example.com" || lower === "http://example.com";

  let url = "https://example.com";
  if (!isPlaceholder && raw) {
    url = normalized;
  } else if (requestOrigin) {
    try {
      const u = new URL(requestOrigin);
      if (u.protocol === "http:" || u.protocol === "https:") {
        url = requestOrigin.trim().replace(/\/+$/, "");
      }
    } catch {
      // keep fallback
    }
  }
  if (!url) url = "https://example.com";

  return { name: env.SITE_NAME, url, locales, defaultLocale };
}

export function isLocale(site: SiteConfig, value: string | undefined): value is string {
  return value !== undefined && site.locales.includes(value);
}

/** Human-readable language names for the switcher; falls back to the code. */
export function localeLabel(locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(locale);
    return name ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : locale;
  } catch {
    return locale;
  }
}

/**
 * Picks the best locale from an Accept-Language header (q-values respected, primary
 * subtag matched), or the default locale.
 */
export function negotiateLocale(site: SiteConfig, acceptLanguage: string | null): string {
  if (!acceptLanguage) return site.defaultLocale;
  const ranked = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => /^q=/i.test(p));
      const weight = q ? Number.parseFloat(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), q: Number.isNaN(weight) ? 0 : weight };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { tag } of ranked) {
    const exact = site.locales.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    const primary = tag.split("-")[0];
    const match = site.locales.find((l) => l.toLowerCase() === primary);
    if (match) return match;
  }
  return site.defaultLocale;
}

/** UI strings per locale. Add a locale by adding a block here (documented in docs/i18n.md). */
export const UI: Record<string, Record<string, string>> = {
  en: {
    blog: "Blog",
    readMore: "Read more",
    publishedOn: "Published",
    tags: "Tags",
    noPosts: "No posts yet.",
    language: "Language",
    notFound: "Page not found",
    backToBlog: "Back to the blog",
    skipToContent: "Skip to content",
    latestPosts: "Latest articles from",
    postsTagged: "Articles tagged",
    gone: "This post has been removed",
    breadcrumbs: "Breadcrumbs",
    updated: "Updated",
    previousPost: "Previous post",
    nextPost: "Next post",
    postNavigation: "Post navigation",
    relatedPosts: "Related posts",
    pagination: "Pagination",
    previousPage: "Previous page",
    nextPage: "Next page",
    toc: "On this page",
    minRead: "min read",
    copyCode: "Copy",
    toggleTheme: "Toggle dark mode",
    aboutAuthor: "About the author",
  },
  vi: {
    blog: "Blog",
    readMore: "Đọc tiếp",
    publishedOn: "Đăng ngày",
    tags: "Thẻ",
    noPosts: "Chưa có bài viết.",
    language: "Ngôn ngữ",
    notFound: "Không tìm thấy trang",
    backToBlog: "Quay lại blog",
    skipToContent: "Bỏ qua và đến nội dung",
    latestPosts: "Bài viết mới nhất từ",
    postsTagged: "Bài viết được gắn thẻ",
    gone: "Bài viết này đã bị gỡ bỏ",
    breadcrumbs: "Đường dẫn điều hướng",
    updated: "Cập nhật",
    previousPost: "Bài trước",
    nextPost: "Bài sau",
    postNavigation: "Điều hướng bài viết",
    relatedPosts: "Bài viết liên quan",
    pagination: "Phân trang",
    previousPage: "Trang trước",
    nextPage: "Trang sau",
    toc: "Mục lục",
    minRead: "phút đọc",
    copyCode: "Sao chép",
    toggleTheme: "Chuyển chế độ sáng/tối",
    aboutAuthor: "Về tác giả",
  },
};

export function t(locale: string, key: string): string {
  return UI[locale]?.[key] ?? UI["en"]?.[key] ?? key;
}
