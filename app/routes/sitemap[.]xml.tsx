import type { LoaderFunctionArgs } from "@remix-run/node";

function siteOrigin(request: Request) {
  const env = (process.env.SHOPIFY_APP_URL || "").replace(/\/$/, "");
  if (env) return env;
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const origin = siteOrigin(request);
  const today = new Date().toISOString().slice(0, 10);
  const pages: Array<{ path: string; priority: string; changefreq: string }> = [
    { path: "/", priority: "1.0", changefreq: "weekly" },
    { path: "/check", priority: "0.9", changefreq: "weekly" },
    { path: "/sample-report", priority: "0.8", changefreq: "monthly" },
    { path: "/ai-price-error-index", priority: "0.8", changefreq: "weekly" },
    { path: "/privacy", priority: "0.3", changefreq: "yearly" },
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages
  .map(
    (p) => `  <url>
    <loc>${origin}${p.path}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${p.changefreq}</changefreq>
    <priority>${p.priority}</priority>
  </url>`
  )
  .join("\n")}
</urlset>
`;
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
