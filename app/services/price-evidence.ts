const money = /(?:(?:USD|CAD|AUD|EUR|GBP|JPY|CNY|RMB)\s*[$€£¥￥]?|[$€£¥￥])\s*\d+(?:[.,]\d+)*(?:\s*(?:USD|CAD|AUD|EUR|GBP|JPY|CNY|RMB)\b)?|\d+(?:[.,]\d+)*\s*(?:USD|CAD|AUD|EUR|GBP|JPY|CNY|RMB|€|£|¥|￥)/gi;

function parseAmount(token: string) {
  const number = token.replace(/[^\d.,]/g, "");
  const decimal = /[.,]\d{1,2}$/.test(number);
  const whole = decimal ? number.replace(/[.,]\d{1,2}$/, "") : number;
  if (!/^\d+(?:[.,]\d{3})*$/.test(whole)) return NaN;
  return Number(whole.replace(/[.,]/g, "") + (decimal ? "." + number.slice(whole.length + 1) : ""));
}

export function samplePrice(input: string) {
  const matches = input.match(money) ?? [];
  const token = matches.length === 1 ? matches[0] : "";
  const amount = parseAmount(token);
  const title = token ? input.replace(token, "").trim() : "";
  if (!title || !(amount > 0) || !/USD|\$/i.test(token) || /CAD|AUD|€|£|¥|￥/i.test(token)) return null;
  return { title, price: String(amount) };
}

export type QuoteTarget = {
  price: string; maxPrice?: string; currencyCode: string; handle?: string;
  variantId?: string; variantLabel?: string; country?: string; compareAtPrice?: string;
};

export function alertScope(shop: string, productId: string, engine: string, offer: { variantId?: string; country?: string }) {
  return { shop, productId, engine, variantId: offer.variantId ?? "", country: offer.country ?? "" };
}

function sourceStatus(link: string, domain: string, product: QuoteTarget) {
  try {
    const url = new URL(link);
    if (!/^https?:$/.test(url.protocol)) return "invalid";
    if (url.hostname.replace(/^www\./, "") !== domain.toLowerCase().replace(/^www\./, "")) return "third-party";
    const path = url.pathname.replace(/\/$/, "");
    if (product.handle ? !path.endsWith("/products/" + product.handle) : !path.includes("/products/")) return "other-page";
    const variants = url.searchParams.getAll("variant");
    const countries = url.searchParams.getAll("country");
    if (product.variantId && variants.some(id => id !== product.variantId?.split("/").pop())) return "other-variant";
    if (countries.some(value => value.toUpperCase() !== product.country)) return "other-market";
    if (product.country && !countries.length) return "market-unconfirmed";
    if (product.variantId && !variants.length) return "variant-unconfirmed";
    return "matched";
  } catch { return "invalid"; }
}

export function compareQuote(answer: string, citations: string[], domain: string, product: QuoteTarget) {
  const tokens = answer.replace(/https?:\/\/[^\s)]+/gi, "").match(money) ?? [];
  const price = tokens.join(" / ") || "No price observed";
  const sources = citations.map(link => sourceStatus(link, domain, product));
  const result = <T extends string>(status: T) => ({
    status, aiClaimedPrice: price, sources,
    matchesCompareAt: status === "PRICE_MISMATCH" && !!product.compareAtPrice &&
      Number(product.compareAtPrice) === parseAmount(tokens[0] ?? ""),
  });
  if (!tokens.length) return result("PRICE_NOT_FOUND");
  const source = sources.length > 0 && sources.every(value => value === "matched");
  const expected = Number(product.price);
  if (!source || !product.price.trim() || !Number.isFinite(expected) || tokens.length !== 1 ||
      (product.maxPrice && Number(product.maxPrice) !== expected) ||
      /\b(?:was|formerly|starting at|from|shipping|per month|installments?)\s*[:\s]*(?:[A-Z]{3}\s*)?[$€£¥￥\d]|(?:\d|[$€£])\s*[-–—]\s*\d|\b(?:monthly|per month|per week|deposit|down payment)\b|\/(?:mo|month|week)\b/i.test(answer))
    return result("INCONCLUSIVE");
  const token = tokens[0].toUpperCase();
  const amount = parseAmount(token);
  if (!Number.isFinite(amount)) return result("INCONCLUSIVE");
  const codes = token.match(/USD|CAD|AUD|EUR|GBP|JPY|CNY|RMB/g) ?? [];
  if (new Set(codes).size > 1) return result("INCONCLUSIVE");
  const currency = codes[0]?.replace("RMB", "CNY") || (token.includes("€") ? "EUR" : token.includes("£") ? "GBP" : "");
  if ((token.includes("€") && currency !== "EUR") || (token.includes("£") && currency !== "GBP") ||
      (token.includes("$") && currency && !["USD", "AUD", "CAD"].includes(currency)) ||
      (/[¥￥]/.test(token) && currency && !["CNY", "JPY"].includes(currency))) return result("INCONCLUSIVE");
  if (!currency) return result("CURRENCY_AMBIGUOUS");
  if (currency !== product.currencyCode.toUpperCase()) return result("CURRENCY_MISMATCH");
  return amount === expected ? result("PASS") : result("PRICE_MISMATCH");
}
