/**
 * GET /api/downloads → { total, updated }
 *
 * Total installer downloads across every GitHub release.
 *
 * The number must never go down, so it lives in one place: a high-water
 * mark in D1 (table `counters`, row `downloads`). At most every
 * REFRESH_S seconds a request re-reads GitHub and raises the mark if
 * GitHub's sum is higher. Every visitor, in every Cloudflare location,
 * reads that same row, so nobody gets an older snapshot than somebody
 * else, and a deleted release asset cannot lower the count.
 *
 * Without the DB binding it falls back to GitHub's live sum.
 */

const REPO = "pranaycv/EyeRhythm";
const REFRESH_S = 300;
const KEY = "downloads";

interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  DB?: { prepare(sql: string): D1Stmt };
  GITHUB_TOKEN?: string;
}
interface Ctx {
  env: Env;
}
interface Row {
  value: number;
  checked_at: number;
}

async function githubTotal(env: Env): Promise<number | null> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "eyesrhythm-website",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  try {
    let total = 0;
    for (let page = 1; page <= 5; page++) {
      const r = await fetch(
        `https://api.github.com/repos/${REPO}/releases?per_page=100&page=${page}`,
        { headers },
      );
      if (!r.ok) return null;
      const releases = (await r.json()) as { assets?: { download_count: number }[] }[];
      for (const rel of releases) {
        for (const a of rel.assets ?? []) total += a.download_count;
      }
      if (releases.length < 100) break;
    }
    return total;
  } catch {
    return null;
  }
}

async function readMark(db: NonNullable<Env["DB"]>): Promise<Row | null> {
  try {
    return await db
      .prepare("SELECT value, checked_at FROM counters WHERE name = ?1")
      .bind(KEY)
      .first<Row>();
  } catch {
    return null; // table not created yet
  }
}

async function raiseMark(db: NonNullable<Env["DB"]>, total: number, now: number) {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL, checked_at INTEGER NOT NULL)",
    )
    .run();
  return db
    .prepare(
      `INSERT INTO counters (name, value, checked_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value), checked_at = excluded.checked_at
       RETURNING value, checked_at`,
    )
    .bind(KEY, total, now)
    .first<Row>();
}

const reply = (total: number, checkedAt: number) =>
  Response.json(
    { total, updated: new Date(checkedAt).toISOString() },
    // Short browser cache: the value only rises, so a cached copy is at
    // worst a minute behind, never ahead of what the page shows later.
    { headers: { "Cache-Control": "public, max-age=60" } },
  );

export const onRequestGet = async ({ env }: Ctx) => {
  const now = Date.now();
  const db = env.DB;

  if (!db) {
    const total = await githubTotal(env);
    return total === null
      ? Response.json({ total: null }, { status: 502, headers: { "Cache-Control": "no-store" } })
      : reply(total, now);
  }

  let mark = await readMark(db);
  if (!mark || now - mark.checked_at > REFRESH_S * 1000) {
    const fresh = await githubTotal(env);
    if (fresh !== null) {
      mark = (await raiseMark(db, fresh, now).catch(() => null)) ?? mark;
    } else if (mark) {
      // GitHub unreachable or rate-limited: keep the mark, retry later.
      await db
        .prepare("UPDATE counters SET checked_at = ?1 WHERE name = ?2")
        .bind(now, KEY)
        .run()
        .catch(() => {});
    }
  }

  if (!mark) {
    return Response.json({ total: null }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
  return reply(mark.value, mark.checked_at);
};
