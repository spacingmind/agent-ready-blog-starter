export type ThemePreset = "editorial" | "minimal" | "tech";
export type HomeLayout = "list" | "grid" | "magazine";

export interface SiteNavItem {
  label: string;
  href: string;
}

export interface SiteSocialLink {
  label: string;
  href: string;
}

export interface AuthorProfile {
  name: string;
  bio: string;
  url?: string;
  sameAs: string[];
}

export interface SiteFeatures {
  toc: boolean;
  readingTime: boolean;
  relatedCount: number;
  showCover: boolean;
  copyCodeButton: boolean;
}

export interface SiteFonts {
  sans: string;
  mono: string;
}

export interface SiteUserConfig {
  name: string;
  logo: string | null;
  description: string;
  nav: SiteNavItem[];
  social: SiteSocialLink[];
  defaultAuthor: AuthorProfile;
  features: SiteFeatures;
  homeLayout: HomeLayout;
  theme: ThemePreset;
  accentColor: string | null;
  fonts: SiteFonts;
}

export const THEME_PRESETS = ["editorial", "minimal", "tech"] as const;
export const HOME_LAYOUTS = ["list", "grid", "magazine"] as const;

export const siteConfig: SiteUserConfig = {
  name: "My Agent-Ready Blog",
  logo: null,
  description: "An agent-ready blog built with Astro on Cloudflare Workers.",
  nav: [],
  social: [],
  defaultAuthor: { name: "The Editors", bio: "Writing for humans, search engines, and AI agents.", sameAs: [] },
  features: { toc: true, readingTime: true, relatedCount: 3, showCover: true, copyCodeButton: true },
  homeLayout: "list",
  theme: "editorial",
  accentColor: null,
  fonts: {
    sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
};

export function isSafeHexColor(value: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

export function resolveSiteConfig(env?: {
  SITE_NAME?: string;
  ACCENT_COLOR?: string;
  THEME?: string;
  HOME_LAYOUT?: string;
}): SiteUserConfig {
  const base: SiteUserConfig = {
    ...siteConfig,
    nav: [...siteConfig.nav],
    social: [...siteConfig.social],
    defaultAuthor: { ...siteConfig.defaultAuthor, sameAs: [...siteConfig.defaultAuthor.sameAs] },
    features: { ...siteConfig.features },
    fonts: { ...siteConfig.fonts },
  };

  const result: SiteUserConfig = base;

  const siteName = env?.SITE_NAME?.trim();
  if (siteName) {
    result.name = siteName;
  }

  const theme = env?.THEME?.trim().toLowerCase();
  if (theme && (THEME_PRESETS as readonly string[]).includes(theme)) {
    result.theme = theme as ThemePreset;
  } else {
    result.theme = siteConfig.theme;
  }

  const homeLayout = env?.HOME_LAYOUT?.trim().toLowerCase();
  if (homeLayout && (HOME_LAYOUTS as readonly string[]).includes(homeLayout)) {
    result.homeLayout = homeLayout as HomeLayout;
  } else {
    result.homeLayout = siteConfig.homeLayout;
  }

  const accent = env?.ACCENT_COLOR?.trim();
  if (accent && isSafeHexColor(accent)) {
    result.accentColor = accent;
  } else {
    result.accentColor = siteConfig.accentColor;
  }

  return result;
}