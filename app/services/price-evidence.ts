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

export function compareQuote(answer: string, citations: string[], domain: string,
  product: { price: string; maxPrice?: string; currencyCode: string; handle?: string }) {
  const tokens = answer.replace(/https?:\/\/[^\s)]+/gi, "").match(money) ?? [];
  const price = tokens.join(" / ") || "No price observed";
  const result = <T extends string>(status: T) => ({ status, aiClaimedPrice: price });
  if (!tokens.length) return result("PRICE_NOT_FOUND");
  const source = citations.length > 0 && citations.every(link => {
    try {
      const url = new URL(link);
      return /^https?:$/.test(url.protocol) &&
        url.hostname.replace(/^www\./, "") === domain.toLowerCase().replace(/^www\./, "") &&
        (product.handle ? url.pathname.replace(/\/$/, "").endsWith("/products/" + product.handle) : url.pathname.includes("/products/"));
    } catch { return false; }
  });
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
