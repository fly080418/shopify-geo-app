import type { LoaderFunctionArgs } from "@remix-run/node";
import { siteUrl } from "../services/site-url";
import { listingUrl } from "../services/acquisition";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const origin = siteUrl(request);
  const appStore = listingUrl(process.env.SHOPIFY_APP_STORE_URL);
  const body = `# RankPulse — AI Search Visibility & Price Error Guard for Shopify

> RankPulse is a Shopify app and free web audit tool that checks whether ChatGPT, Perplexity, and Google AI recommend your store, quote your live prices accurately, and read your Product JSON-LD and policies.

## Free Tools (No Login Required)
- [Free AI Search & Price Checker](${origin}/check): Run a 15-second live Perplexity or ChatGPT audit for any Shopify store domain.
- [Free AI Price Error Check](${origin}/check?mode=price): Compare what AI engines quote against your live USD store price.
- [Sample Scorecard Report](${origin}/sample-report): View an example AI visibility and citation scorecard.
- [AI Price Error Index](${origin}/ai-price-error-index): Track common AI pricing hallucinations across ecommerce categories.

## Shopify App Plans
- **Free ($0/month)**: 5 product optimizations, 5 AI queries, 4 image credits.
- **Starter ($19/month)**: 200 product optimizations, 50 AI queries, 60 image credits.
- **Pro ($49/month)**: Unlimited product optimizations, 300 AI queries, Auto-Pilot enabled.
- **Scale ($99/month)**: Unlimited product optimizations, 1,000 AI queries, Auto-Pilot enabled.

## Official Links
- [RankPulse Home](${origin}/)
- [Shopify App Store Listing](${appStore})
- [Privacy Policy](${origin}/privacy)
`;

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
