/**
 * Moderation API for /admin/comments. Every call needs
 *   Authorization: Bearer <ADMIN_TOKEN>
 * where ADMIN_TOKEN is a Cloudflare Pages secret.
 *
 * GET  ?status=pending|approved → list
 * POST { id, action: "approve" | "unapprove" | "delete" }
 */

interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta?: { changes?: number } }>;
}
interface Env {
  DB?: { prepare(sql: string): D1Stmt };
  ADMIN_TOKEN?: string;
}
interface Ctx {
  request: Request;
  env: Env;
}

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function authorized(request: Request, token: string | undefined): Promise<boolean> {
  if (!token || token.length < 16) return false;
  const given = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  // Compare digests so the check takes the same time whatever was sent.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(token)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function guard({ request, env }: Ctx): Promise<Response | null> {
  if (!env.DB) return json({ error: "No D1 database is bound as DB." }, 503);
  if (!(await authorized(request, env.ADMIN_TOKEN))) return json({ error: "Wrong or missing admin token." }, 401);
  return null;
}

export const onRequestGet = async (ctx: Ctx) => {
  const denied = await guard(ctx);
  if (denied) return denied;
  const status = new URL(ctx.request.url).searchParams.get("status") === "approved" ? "approved" : "pending";
  const { results } = await ctx.env
    .DB!.prepare("SELECT id, name, email, body, status, created_at FROM comments WHERE status = ? ORDER BY created_at DESC LIMIT 500")
    .bind(status)
    .all();
  return json({ comments: results });
};

export const onRequestPost = async (ctx: Ctx) => {
  const denied = await guard(ctx);
  if (denied) return denied;
  let data: { id?: unknown; action?: unknown };
  try {
    data = await ctx.request.json();
  } catch {
    return json({ error: "Bad request." }, 400);
  }
  const id = Number(data.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: "Bad id." }, 400);

  const db = ctx.env.DB!;
  let stmt: D1Stmt;
  if (data.action === "approve") stmt = db.prepare("UPDATE comments SET status = 'approved' WHERE id = ?");
  else if (data.action === "unapprove") stmt = db.prepare("UPDATE comments SET status = 'pending' WHERE id = ?");
  else if (data.action === "delete") stmt = db.prepare("DELETE FROM comments WHERE id = ?");
  else return json({ error: "Unknown action." }, 400);

  const r = await stmt.bind(id).run();
  if (!r.meta?.changes) return json({ error: "No such comment." }, 404);
  return json({ ok: true });
};
