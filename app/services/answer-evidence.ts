export function answerSignals(answer: string, target: string) {
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase();
  const name = normalize(target.trim()).replace(/^https?:\/\/(www\.)?|^www\./, "").split("/")[0];
  const text = normalize(answer.replace(/https?:\/\/[^\s)]+/gi, ""));
  const escaped = name.replace(/[.*+?^$()|[\]\\]/g, "\\$&");
  const match = new RegExp(/[\u3400-\u9fff]/.test(name) ? escaped : "(?<![\\p{L}\\p{N}_])" + escaped + "(?![\\p{L}\\p{N}_])", "u");
  const sentences = text.split(/(?<=[.!?])\s+|[。！？\n]/).filter(s => name && match.test(s));
  return { mentioned: !!sentences.length, recommendationCue: sentences.some(s =>
    /^(?:i |we )?(?:highly )?recommend\s|^(?:我|我们)?(?:强烈)?推荐/.test(s.trim()) &&
    !/\b(?:not|avoid|except|but|never)\b|不|除|但/.test(s)) };
}

export function sourceKind(link: string, official: string, competitors: string[]) {
  try {
    const host = new URL(link).hostname.toLowerCase().replace(/^www\./, "");
    const owns = (domain: string) => {
      const d = domain.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
      return d.includes(".") && (host === d || host.endsWith("." + d));
    };
    if (owns(official)) return "Official";
    if (["amazon.com","ebay.com","etsy.com","walmart.com"].some(owns)) return "Marketplace";
    if (["reddit.com","quora.com"].some(owns)) return "Community";
    if (["nytimes.com","rtings.com","theverge.com"].some(owns)) return "Editorial";
    return competitors.some(owns) ? "Candidate site" : "Other";
  } catch { return "Other"; }
}

export function pricePairs(rows: { evidence: string | null; status: string; createdAt: Date }[]) {
  const last = new Map<string, { actual: string; quote: string; date: Date; answer: string; links: string[] }>();
  const pairs = [];
  for (const row of rows.slice().reverse()) {
    if (!row.evidence) continue;
    const a = JSON.parse(row.evidence);
    const currency = a.actual?.match(/\b[A-Z]{3}$/)?.[0];
    if (!currency || !a.productId || !a.variantId) continue;
    const key = JSON.stringify([a.shop,a.productId,a.variantId,a.country,currency,a.engine,a.provider,a.version]);
    const before = last.get(key);
    const current = { actual: String(a.actual), quote: String(a.quote), date: row.createdAt, answer: String(a.answer), links: a.links as string[] };
    if (row.status === "PASS") {
      if (before) pairs.push({ before, current, title: String(a.title), variant: String(a.variant || a.variantId),
        country: String(a.country || "Default"), provider: String(a.provider) });
      last.delete(key);
    } else if (["PRICE_MISMATCH","CURRENCY_MISMATCH"].includes(row.status)) last.set(key,current);
  }
  return pairs.reverse().slice(0,3);
}
