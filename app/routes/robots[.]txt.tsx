import type { LoaderFunctionArgs } from "@remix-run/node";

function siteOrigin(request: Request) {
  const env = (process.env.SHOPIFY_APP_URL || "").replace(/\/$/, "");
  if (env) return env;
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const origin = siteOrigin(request);
  const body = `User-agent: *
Allow: /
Allow: /check
Allow: /sample-report
Allow: /ai-price-error-index
Allow: /privacy
Disallow: /app
Disallow: /admin
Disallow: /report/
Disallow: /agency
Disallow: /auth/
Disallow: /cron/
Disallow: /apps/
Disallow: /proxy/
Disallow: /webhooks/

Sitemap: ${origin}/sitemap.xml
`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
