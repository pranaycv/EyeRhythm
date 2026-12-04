/**
 * Build-time download total, so the number is in the HTML even without
 * JavaScript. The page script refreshes it from /api/downloads.
 * Returns null if GitHub is unreachable; the build never fails on it.
 */
const REPO = "pranaycv/EyeRhythm";

let cached: Promise<number | null> | undefined;

export function downloadTotal(): Promise<number | null> {
  cached ??= (async () => {
    try {
      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": "eyesrhythm-website",
      };
      const token = process.env.GITHUB_TOKEN;
      if (token) headers.Authorization = `Bearer ${token}`;
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, {
        headers,
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) return null;
      const releases = (await r.json()) as { assets?: { download_count: number }[] }[];
      return releases.reduce(
        (sum, rel) => sum + (rel.assets ?? []).reduce((s, a) => s + a.download_count, 0),
        0,
      );
    } catch {
      return null;
    }
  })();
  return cached;
}

export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}
