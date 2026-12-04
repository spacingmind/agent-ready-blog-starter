import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

export const DEFAULT_ILLUSTRATION_SIZE = "1600x900";
export const DEFAULT_COVER_SIZE = "1200x630";

export function parseFrameSize(raw: string): { width: number; height: number } {
  const trimmed = String(raw ?? "").trim();
  const m = trimmed.match(/^(\d+)[xX](\d+)$/);
  if (!m) {
    throw new Error(`Invalid --size "${raw}": expected <width>x<height> with dimensions between 200 and 4000`);
  }
  const width = Number(m[1]);
  const height = Number(m[2]);
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 200 ||
    width > 4000 ||
    height < 200 ||
    height > 4000
  ) {
    throw new Error(`Invalid --size "${raw}": expected <width>x<height> with dimensions between 200 and 4000`);
  }
  return { width, height };
}

export function findChromeBinary(opts?: {
  chromePath?: string;
  env?: Record<string, string | undefined>;
  exists?: (p: string) => boolean;
  which?: (bin: string) => string | null;
}): string | null {
  const exists = opts?.exists ?? existsSync;
  const env = opts?.env;
  const explicit = opts?.chromePath ?? env?.CHROME_PATH;

  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== "") {
    const p = String(explicit).trim();
    if (exists(p)) return p;
    throw new Error(`Chrome binary not found at "${p}". Set CHROME_PATH or pass --chrome <path>.`);
  }

  const macCandidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ];
  for (const c of macCandidates) {
    if (exists(c)) return c;
  }

  const bins = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "brave-browser", "microsoft-edge"];
  const which = opts?.which;
  const pathDirs = (opts?.env?.PATH ?? process.env.PATH ?? "").split(":").filter(Boolean);
  for (const bin of bins) {
    if (which) {
      const resolved = which(bin);
      if (resolved) return resolved;
    } else {
      const candidates = [`/usr/bin/${bin}`, ...pathDirs.map((d) => `${d}/${bin}`)];
      for (const candidate of candidates) {
        if (exists(candidate)) return candidate;
      }
    }
  }
  return null;
}

export function defaultOutPath(framePath: string): string {
  if (/\.(html|htm)$/i.test(framePath)) {
    return framePath.replace(/\.(html|htm)$/i, ".png");
  }
  return framePath + ".png";
}

export function renderHtmlFrame(opts: {
  framePath: string;
  outPath: string;
  width: number;
  height: number;
  chromePath?: string;
  env?: Record<string, string | undefined>;
  exists?: (p: string) => boolean;
  which?: (bin: string) => string | null;
  runProcess?: (bin: string, args: string[]) => { status: number | null; stderr?: string };
}): { outPath: string; width: number; height: number; browser: string } {
  const exists = opts.exists ?? existsSync;
  if (!exists(opts.framePath)) {
    throw new Error(`Frame file not found: ${opts.framePath}`);
  }
  const browser = findChromeBinary({
    ...(opts.chromePath ? { chromePath: opts.chromePath } : {}),
    ...(opts.env ? { env: opts.env } : {}),
    ...(opts.exists ? { exists: opts.exists } : {}),
    ...(opts.which ? { which: opts.which } : {}),
  });
  if (!browser) {
    throw new Error("Chrome/Chromium binary not found. Install Google Chrome or Chromium, or set CHROME_PATH / pass --chrome <path>.");
  }
  const fileUrl = pathToFileURL(resolve(opts.framePath)).href;
  const outAbs = resolve(opts.outPath);
  // A leftover PNG must not survive a failed render and look like a new image.
  rmSync(outAbs, { force: true });
  const runProcess =
    opts.runProcess ??
    ((bin: string, args: string[]) => {
      const r = spawnSync(bin, args, { timeout: 30000 });
      return { status: r.status, stderr: r.stderr ? r.stderr.toString() : "" };
    });

  const userDataDir = mkdtempSync(join(tmpdir(), "blog-render-"));
  let result: { status: number | null; stderr?: string };
  try {
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      `--user-data-dir=${userDataDir}`,
      "--force-device-scale-factor=1",
      `--window-size=${opts.width},${opts.height}`,
      `--screenshot=${outAbs}`,
      fileUrl,
    ];
    result = runProcess(browser, args);
  } finally {
    rmSync(userDataDir, { recursive: true, force: true });
  }

  if (result!.status !== 0 || !exists(outAbs)) {
    const snippet = (result!.stderr ?? "").slice(0, 500);
    throw new Error(`Chrome render failed (exit ${result!.status}): ${snippet}`);
  }
  return { outPath: outAbs, width: opts.width, height: opts.height, browser };
}