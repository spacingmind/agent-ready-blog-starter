export const MAX_SLUG_LENGTH = 60;

/**
 * Lowercase ASCII kebab-case slug from free text. Vietnamese diacritics are stripped
 * (đ -> d, "Tiếng Việt" -> "tieng-viet"). Truncated to 60 chars on a word boundary where
 * possible. Returns "" when nothing usable is left (callers must handle that).
 */
export function slugify(input: string): string {
  const ascii = input
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const kebab = ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (kebab.length <= MAX_SLUG_LENGTH) return kebab;
  const cut = kebab.slice(0, MAX_SLUG_LENGTH);
  const lastDash = cut.lastIndexOf("-");
  return (lastDash > 20 ? cut.slice(0, lastDash) : cut).replace(/-+$/, "");
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const RESERVED_SLUGS: ReadonlySet<string> = new Set(["page", "tag"]);

export function isValidSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(slug) && !RESERVED_SLUGS.has(slug);
}
