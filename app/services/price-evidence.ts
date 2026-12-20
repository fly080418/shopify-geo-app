const code = "USD|CAD|AUD|EUR|GBP|JPY|CNY|RMB|NZD|SGD|CHF|INR|HKD|MXN|BRL|SEK|NOK|DKK|PLN|AED|ZAR|KRW";
const symbols = "[$€£¥￥₹₩]";
const amountPattern = String.raw`\d+(?:[.,]\d+|[ '’\u00a0\u202f]\d{3}(?!\d))*`;
const money = new RegExp(
  String.raw`(?:\b(?:` + code + String.raw`)\s*` + symbols + "?|" + symbols + String.raw`)\s*` +
  amountPattern + String.raw`(?:\s*(?:` + code + String.raw`)\b)?|` +
  amountPattern + String.raw`\s*(?:(?:` + code + String.raw`)\b|[€£¥￥₹₩])`, "gi"
);

function normalizeQuote(text: string) {
  return text.replace(/https?:\/\/[^\s)]+/gi, "")
    .replace(/\b(US|CA|AU|NZ|HK|SG)\$/gi, (_, prefix: string) =>
      ({ US: "USD", CA: "CAD", AU: "AUD", NZ: "NZD", HK: "HKD", SG: "SGD" } as Record<string, string>)[prefix.toUpperCase()] + " $");
}

function parseAmount(token: string) {
  const number = token.replace(/[^\d., '’\u00a0\u202f]/g, "").trim();
  const decimal = /[.,]\d{1,2}$/.test(number);
  const whole = decimal ? number.slice(0, number.search(/[.,]\d{1,2}$/)) : number;
  if (!/^\d+$|^\d{1,3}([., '’\u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(whole)) return NaN;
  if (decimal && whole.includes(number[whole.length])) return NaN;
  return Number(whole.replace(/\D/g, "") + (decimal ? "." + number.slice(whole.length + 1) : ""));
}

export function samplePrice(input: string) {
  input = normalizeQuote(input);
  const matches = input.match(money) ?? [];
  const token = matches.length === 1 ? matches[0] : "";
  const amount = parseAmount(token);
  const title = token ? input.replace(token, "").trim() : "";
  if (token.replace(/USD/gi, "").match(/[a-z₹₩]/i)) return null;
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
  const text = normalizeQuote(answer);
  const tokens = text.match(money) ?? [];
  const price = tokens.join(" / ") || "No price observed";
  const sources = citations.map(link => sourceStatus(link, domain, product));
  const result = <T extends string>(status: T, reason = "") => ({
    reason,
    status, aiClaimedPrice: price, sources,
    matchesCompareAt: status === "PRICE_MISMATCH" && !!product.compareAtPrice &&
      Number(product.compareAtPrice) === parseAmount(tokens[0] ?? ""),
  });
  if (!tokens.length) return result("PRICE_NOT_FOUND");
  const source = sources.length > 0 && sources.every(value => value === "matched");
  const expected = Number(product.price);
  if (!source) return result("INCONCLUSIVE", sources.length ? "source" : "missing");
  if (!product.price.trim() || !Number.isFinite(expected) || expected < 0)
    return result("INCONCLUSIVE", "catalog");
  if (product.maxPrice && Number(product.maxPrice) !== expected) return result("INCONCLUSIVE", "variant");
  if (tokens.length !== 1) return result("INCONCLUSIVE", "multiple");
  const context = text.replace(money, " @ ");
  if (/\b(?:was|formerly|starting at|from|shipping|save|msrp|rrp|list price|regular price|up to|discount)\s*[:\s]*@|@\s*(?:off\b|with (?:a )?(?:coupon|code)|(?:to|or|through|[-–—])\s*\d|\d)|\d\s*(?:to|or|[-–—])\s*@|\b(?:was|now)\s*:?\s*\d|\b(?:monthly|per month|per week|per year|deposit|down payment|installments?)\b|\/\s*(?:mo|month|week|year|yr)\b/i.test(context))
    return result("INCONCLUSIVE", "terms");
  const token = tokens[0].toUpperCase();
  const amount = parseAmount(token);
  if (!Number.isFinite(amount)) return result("INCONCLUSIVE", "amount");
  const codes = token.match(new RegExp(code, "g")) ?? [];
  if (new Set(codes).size > 1) return result("INCONCLUSIVE", "currency");
  const currency = codes[0]?.replace("RMB", "CNY") || (token.includes("€") ? "EUR" : token.includes("£") ? "GBP" : token.includes("₹") ? "INR" : token.includes("₩") ? "KRW" : "");
  if ((token.includes("€") && currency !== "EUR") || (token.includes("£") && currency !== "GBP") ||
      (token.includes("$") && currency && !["USD", "AUD", "CAD", "NZD", "HKD", "SGD", "MXN"].includes(currency)) ||
      (token.includes("₹") && currency !== "INR") || (token.includes("₩") && currency !== "KRW") ||
      (/[¥￥]/.test(token) && currency && !["CNY", "JPY"].includes(currency))) return result("INCONCLUSIVE", "currency");
  if (!currency) return result("CURRENCY_AMBIGUOUS");
  if (currency !== product.currencyCode.toUpperCase()) return result("CURRENCY_MISMATCH");
  return amount === expected ? result("PASS") : result("PRICE_MISMATCH");
}
