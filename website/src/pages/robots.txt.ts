import type { APIRoute } from "astro";

export const GET: APIRoute = ({ site }) => {
  const sitemap = new URL("sitemap-index.xml", site ?? "https://eyesrhythm.com");
  const body = `User-agent: *
Allow: /

# Installer binaries are linked, not stored on this site.
Disallow: /downloads/
Disallow: /admin/
Disallow: /api/

Sitemap: ${sitemap.href}
`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
};
