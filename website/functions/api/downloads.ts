/**
 * GET /api/downloads → { total, updated }
 *
 * Sums the installer download counts across every GitHub release. The
 * answer is cached at the edge for an hour, so visitors never hit the
 * GitHub API rate limit and the page stays first-party (CSP connect-src 'self').
 */

const REPO = "pranaycv/EyeRhythm";
const TTL = 3600;

interface Ctx {
  request: Request;
  waitUntil(p: Promise<unknown>): void;
  env: { GITHUB_TOKEN?: string };
}

export const onRequestGet = async ({ request, waitUntil, env }: Ctx) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL("/api/downloads", request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "eyesrhythm-website",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;

  let total = 0;
  try {
    for (let page = 1; page <= 5; page++) {
      const r = await fetch(
        `https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`,
        { headers },
      );
      if (!r.ok) throw new Error(`GitHub ${r.status}`);
      const releases = (await r.json()) as { assets?: { download_count: number }[] }[];
      for (const rel of releases) {
        for (const a of rel.assets ?? []) total += a.download_count;
      }
      if (releases.length < 100) break;
    }
  } catch {
    return Response.json({ total: null }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const res = Response.json(
    { total, updated: new Date().toISOString() },
    { headers: { "Cache-Control": `public, max-age=${TTL}` } },
  );
  waitUntil(cache.put(key, res.clone()));
  return res;
};
