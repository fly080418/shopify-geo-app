import { publicSiteUrl } from "../services/site-url";
export const loader = async () => {
  const origin = publicSiteUrl();
  const body = `User-agent: *
Allow: /
Allow: /check
Allow: /sample-report
Allow: /ai-price-error-index
Allow: /privacy
Disallow: /app
Disallow: /admin
Disallow: /builder
Disallow: /growth-os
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
