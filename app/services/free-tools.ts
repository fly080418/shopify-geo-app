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
  { slug: "shopify-tax-threshold-checker", title: "Shopify Tax & VAT Threshold Checker", mode: "tax",
    detail: "Check US state economic nexus, UK VAT, and EU IOSS thresholds before enabling Shopify tax collection—prevent surprise checkout drop-offs." },
] as const;

export function evaluateTaxThreshold(region: string, annualSales: number, annualOrders: number) {
  const rules: Record<string, { name: string; check: () => boolean; ruleText: string; ddp: string }> = {
    "us-standard": {
      name: "US Standard States (e.g. GA, IL, NC, WA)",
      check: () => annualSales >= 100000 || annualOrders >= 200,
      ruleText: "$100,000 sales OR 200 orders/year",
      ddp: "Below threshold: keep tax collection OFF in Shopify Settings → Taxes to avoid scaring buyers at checkout.",
    },
    "us-ca": {
      name: "California (US-CA)",
      check: () => annualSales >= 500000,
      ruleText: "$500,000 sales/year",
      ddp: "Below $500k: do not collect CA sales tax yet. Keep checkout clean.",
    },
    "us-tx": {
      name: "Texas (US-TX)",
      check: () => annualSales >= 500000,
      ruleText: "$500,000 sales/year",
      ddp: "Below $500k: do not enable TX tax collection prematurely.",
    },
    "us-ny": {
      name: "New York (US-NY)",
      check: () => annualSales >= 500000 && annualOrders >= 100,
      ruleText: "$500,000 sales AND 100 orders/year",
      ddp: "Both conditions must be met; below threshold, keep NY tax collection OFF.",
    },
    "us-fl": {
      name: "Florida (US-FL)",
      check: () => annualSales >= 100000,
      ruleText: "$100,000 sales/year (no order count trigger)",
      ddp: "Below $100k: no FL nexus yet.",
    },
    "uk-vat": {
      name: "United Kingdom (UK VAT)",
      check: () => annualSales >= 90000,
      ruleText: "£135 consignment rule for overseas sellers / £90k domestic threshold",
      ddp: "For cross-border orders ≤ £135, consider DDP (Taxes & Duties Included) and state it clearly on your shipping policy.",
    },
    "eu-ioss": {
      name: "European Union (EU IOSS)",
      check: () => annualSales >= 10000,
      ruleText: "€150 IOSS consignment rule (€10k EU-wide cross-border threshold)",
      ddp: "Recommend DDP pricing with 'Taxes & Duties Included' in /policies/shipping-policy so AI search quotes match checkout.",
    },
  };
  const r = rules[region] || rules["us-standard"];
  const reached = r.check();
  return {
    reached,
    headline: reached
      ? `Threshold Reached (${r.name}) — Tax registration & collection likely required (${r.ruleText}).`
      : `Below Threshold (${r.name}) — No economic nexus yet (${r.ruleText}).`,
    action: reached
      ? "Enable collection in Shopify Settings → Taxes and duties, and display tax-inclusive or clear tax rules before checkout."
      : "Keep tax collection OFF for this region to prevent surprise checkout fees and cart abandonment.",
    ddpTip: r.ddp,
  };
}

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
