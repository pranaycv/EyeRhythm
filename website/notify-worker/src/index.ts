/**
 * POST { id, name, email, body } → emails a "new comment" alert to NOTIFY_TO.
 * Only callable through the Pages service binding (no route, no workers.dev).
 */
import { EmailMessage } from "cloudflare:email";

interface Env {
  EMAIL: { send(message: EmailMessage): Promise<void> };
  NOTIFY_TO?: string;
}

const FROM = "comments@eyesrhythm.com";
const ADMIN_URL = "https://eyesrhythm.com/admin/comments";

/** Strip anything that could break out of a header line. */
const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const encodeHeader = (s: string) => `=?UTF-8?B?${b64(oneLine(s))}?=`;
const wrap76 = (s: string) => s.replace(/.{1,76}/g, "$&\r\n");

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!env.NOTIFY_TO) return new Response("NOTIFY_TO is not set", { status: 500 });

    const c = (await request.json()) as { id?: number; name?: string; email?: string | null; body?: string };
    const name = oneLine(String(c.name ?? "Someone")).slice(0, 60);
    const email = c.email ? oneLine(String(c.email)).slice(0, 254) : "";
    const replyTo = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]{2,}$/.test(email) ? email : "";

    const text = [
      `${name} left a comment on eyesrhythm.com. It is waiting for your review.`,
      "",
      `Name:  ${name}`,
      `Email: ${email || "(none given)"}`,
      "",
      String(c.body ?? ""),
      "",
      `Approve or delete it: ${ADMIN_URL}`,
      replyTo ? "Reply to this email to write back to them." : "They did not leave an email, so you cannot reply to them.",
    ].join("\n");

    const host = FROM.split("@")[1];
    const headers = [
      `From: EyesRhythm comments <${FROM}>`,
      `To: <${env.NOTIFY_TO}>`,
      ...(replyTo ? [`Reply-To: ${encodeHeader(name)} <${replyTo}>`] : []),
      `Subject: ${encodeHeader(`New comment from ${name} awaiting review`)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@${host}>`,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
    ];
    const raw = `${headers.join("\r\n")}\r\n\r\n${wrap76(b64(text))}`;

    await env.EMAIL.send(new EmailMessage(FROM, env.NOTIFY_TO, raw));
    return new Response("sent");
  },
};
