import { articlePath, blogPath } from "../http";
import type { SiteConfig } from "../i18n";
import { purgePublicUrls } from "./cache";
import { pingIndexNow } from "./indexnow";

export async function onArticleMutated(
  env: { INDEXNOW_KEY?: string },
  site: SiteConfig,
  info: { locale: string; slug: string; oldSlug?: string; pingSearchEngines?: boolean },
): Promise<void> {
  const paths = new Set<string>([
    blogPath(info.locale),
    `${blogPath(info.locale)}.md`,
    articlePath(info.locale, info.slug),
    `${articlePath(info.locale, info.slug)}.md`,
    "/sitemap.xml",
    "/llms.txt",
    "/llms-full.txt",
    `/${info.locale}/rss.xml`,
    `/${info.locale}/atom.xml`,
  ]);
  if (info.oldSlug && info.oldSlug !== info.slug) {
    paths.add(articlePath(info.locale, info.oldSlug));
    paths.add(`${articlePath(info.locale, info.oldSlug)}.md`);
  }

  await purgePublicUrls(site.url, [...paths]);

  if (info.pingSearchEngines && env.INDEXNOW_KEY) {
    const urls = [new URL(articlePath(info.locale, info.slug), site.url).href];
    if (info.oldSlug && info.oldSlug !== info.slug) {
      urls.push(new URL(articlePath(info.locale, info.oldSlug), site.url).href);
    }
    await pingIndexNow({
      key: env.INDEXNOW_KEY,
      siteUrl: site.url,
      urls,
    });
  }
}
