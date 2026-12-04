/**
 * GET  /api/comments → approved comments, newest first
 * POST /api/comments → { name, email?, body, website (honeypot) } stored as pending
 *
 * The email is optional and private: the public GET never returns it.
 *
 * Nothing a visitor posts is shown until it is approved on /admin/comments.
 * The DB binding is optional: without it the section says comments are closed.
 */

interface D1Result<T> {
  results: T[];
}
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  all<T>(): Promise<D1Result<T>>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  DB?: { prepare(sql: string): D1Stmt };
  /** Service binding to the eyesrhythm-notify Worker (email alerts). */
  NOTIFY?: { fetch(input: string, init?: RequestInit): Promise<Response> };
}
interface Ctx {
  request: Request;
  env: Env;
  waitUntil(p: Promise<unknown>): void;
}

const NAME_MAX = 60;
const BODY_MAX = 1000;
const EMAIL_MAX = 254;
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/;
const PER_IP_10MIN = 3;
const PENDING_CAP = 300;

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export const onRequestGet = async ({ env }: Ctx) => {
  if (!env.DB) return json({ open: false, comments: [] });
  const { results } = await env.DB.prepare(
    "SELECT id, name, body, created_at FROM comments WHERE status = 'approved' ORDER BY created_at DESC LIMIT 100",
  ).all();
  return json({ open: true, comments: results });
};

async function hashIp(ip: string): Promise<string> {
  // Salted with the day, so the stored hash cannot be linked across days.
  const day = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${day}`));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "";

export const onRequestPost = async ({ request, env, waitUntil }: Ctx) => {
  if (!env.DB) return json({ error: "Comments are not open yet." }, 503);

  let data: Record<string, unknown>;
  try {
    data = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "Bad request." }, 400);
  }

  // Bots fill every field; people never see this one. Pretend it worked.
  if (typeof data.website === "string" && data.website.trim()) return json({ ok: true });

  const name = clean(data.name, NAME_MAX);
  const body = clean(data.body, BODY_MAX);
  if (!name) return json({ error: "Please add your name." }, 400);
  if (body.length < 2) return json({ error: "Please write a comment." }, 400);
  const email = clean(data.email, EMAIL_MAX + 1).toLowerCase();
  if (email && (email.length > EMAIL_MAX || !EMAIL_RE.test(email))) {
    return json({ error: "That email address doesn't look right. You can also leave it empty." }, 400);
  }

  const ipHash = await hashIp(request.headers.get("CF-Connecting-IP") ?? "unknown");
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM comments WHERE ip_hash = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-10 minutes')",
  )
    .bind(ipHash)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= PER_IP_10MIN) {
    return json({ error: "Thanks! Please wait a few minutes before posting again." }, 429);
  }

  const pending = await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE status = 'pending'").first<{ n: number }>();
  if ((pending?.n ?? 0) >= PENDING_CAP) {
    return json({ error: "Comments are paused for a moment. Please try again later." }, 503);
  }

  await env.DB.prepare("INSERT INTO comments (name, email, body, ip_hash) VALUES (?, ?, ?, ?)")
    .bind(name, email || null, body, ipHash).run();

  // Email the owner after responding; a failed alert never loses the comment.
  if (env.NOTIFY) {
    waitUntil(
      env.NOTIFY.fetch("https://notify/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email: email || null, body }),
      }).catch(() => undefined),
    );
  }
  return json({ ok: true }, 201);
};
