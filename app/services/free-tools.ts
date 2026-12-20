export const freeTools = [
  { slug: "ai-price-checker", title: "AI Price Checker", mode: "price",
    detail: "Compare a public USD price with one live AI quote. Review the currency and sources before changing your listing." },
  { slug: "chatgpt-product-visibility", title: "ChatGPT Product Visibility Checker", mode: "chatgpt",
    detail: "Start with ChatGPT. Enter a buyer question to see which products are listed and whether your domain appears." },
  { slug: "shopify-ai-search-audit", title: "Shopify AI Search Audit", mode: "rank",
    detail: "Review store crawl readiness alongside a live shopping answer. Look for missing product information and competing brands." },
  { slug: "ai-brand-mention-checker", title: "AI Brand Mention Checker", mode: "mention",
    detail: "Count exact brand mentions in a saved AI answer. A mention alone does not establish a recommendation or rank." },
  { slug: "shopify-knowledge-base-checker", title: "Shopify Knowledge Base Checker", mode: "policy",
    detail: "Compare the return window on your policy page with a published fact from Sales channels → Agentic → Knowledge base." },
] as const;

export function compareWindows(policy: string, fact: string) {
  const days = (text: string) => [...new Set(Array.from(text.matchAll(/\b(\d{1,3})[\s-]*days?\b/gi), m => Number(m[1])))];
  const a = days(policy), b = days(fact);
  if (a.length !== 1 || b.length !== 1) return "Inconclusive. Paste one return window per field, such as 30 days.";
  return (a[0] === b[0] ? "Same day count" : "Different day counts") + " · Policy " + a[0] + " days / fact " + b[0] +
    " days. Check exceptions and business days in Shopify. No changes were published.";
}

export function mentionCount(brand: string, answer: string) {
  const normalized = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const term = normalized(brand);
  if (!term) return 0;
  const text = normalized(answer);
  let total = 0;
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length)) {
    if (!/[\p{L}\p{N}]/u.test(text[i - 1] || "") && !/[\p{L}\p{N}]/u.test(text[i + term.length] || "")) total++;
  }
  return total;
}
