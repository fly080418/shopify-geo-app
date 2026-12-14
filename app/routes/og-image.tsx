import type { LoaderFunctionArgs } from "@remix-run/node";

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * 动态 1200x630 OpenGraph 分享封面路由：GET /og-image?domain=allbirds.com&rank=2
 * 不依赖静态文件托管，确保社交平台抓取 100% 返回 200。
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const domain = escapeXml((url.searchParams.get("domain") || "Shopify Store").slice(0, 42));
  const rankParam = url.searchParams.get("rank") || "";
  const rankNum = Number(rankParam);
  const hasRank = Number.isInteger(rankNum) && rankNum >= 1 && rankNum <= 50;
  const badgeText = hasRank ? `POSITION #${rankNum} IN LIVE AI ANSWER` : "LIVE AI VISIBILITY SCORECARD";
  const badgeColor = hasRank ? "#10b981" : "#6366f1";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="55%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#38bdf8"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect x="64" y="64" width="1072" height="502" rx="28" fill="#0f172a" fill-opacity="0.72" stroke="#6366f1" stroke-opacity="0.45" stroke-width="2"/>
  <rect x="112" y="116" width="44" height="44" rx="10" fill="url(#accent)"/>
  <text x="134" y="146" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="900" text-anchor="middle">R</text>
  <text x="174" y="146" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="26" font-weight="800">RankPulse · Price Error Guard &amp; AI Visibility</text>
  <rect x="112" y="205" width="460" height="46" rx="23" fill="${badgeColor}" fill-opacity="0.2" stroke="${badgeColor}" stroke-width="1.5"/>
  <text x="138" y="235" fill="#e2e8f0" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="800">${badgeText}</text>
  <text x="112" y="340" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="60" font-weight="900">${domain}</text>
  <text x="112" y="405" fill="#cbd5e1" font-family="system-ui, -apple-system, sans-serif" font-size="26">Live Perplexity Shopping Observation · Verifiable Citations &amp; Top 5 Leaders</text>
  <rect x="112" y="458" width="360" height="54" rx="12" fill="url(#accent)"/>
  <text x="292" y="492" fill="#ffffff" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="800" text-anchor="middle">Check Your Shopify Store Free →</text>
</svg>`;

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
