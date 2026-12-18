type Product = {
  productId: string; title: string; handle: string; geoScore: number;
  priceStale: boolean; issuesJson: string;
};
type Check = {
  keyword: string; engine: string; brandOrDomain: string; rank: number | null; createdAt: Date;
};

const common = new Set("the and for from with best top most affordable cheap buy online shop product products under over near where what which how are can does this that your you good great new price review reviews compare category in should alternatives is suitable its limitations option specifications check before buying consider choosing of".split(" "));

function terms(value: string) {
  return new Set((value.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter(word => word.length >= 2 && !common.has(word) && /\p{L}/u.test(word)));
}

function firstIssue(raw: string) {
  try {
    const issues: unknown = JSON.parse(raw);
    return Array.isArray(issues) ? issues.find((v): v is string => typeof v === "string" && !!v.trim()) ?? "" : "";
  } catch { return ""; }
}

export function searchOpportunities(groups: { checks: Check[] }[], products: Product[], now = new Date()) {
  const cutoff = +now - 30 * 86400000;
  const catalog = products.map(p => ({ p, terms: terms(p.title + " " + p.handle), issue: firstIssue(p.issuesJson) }));
  const results = [];
  for (const { checks } of groups) {
    const [latest, older] = checks;
    if (!latest || +latest.createdAt < cutoff || +latest.createdAt > +now) continue;
    const previous = older && +older.createdAt >= cutoff ? older.rank : null;
    const drop = latest.rank !== null && previous !== null ? latest.rank - previous : 0;
    if (latest.rank !== null && latest.rank <= 3 && drop <= 0) continue;
    const words = [...terms(latest.keyword)];
    let best = null;
    for (const item of catalog) {
      const matched = words.filter(word => item.terms.has(word));
      if (!matched.length || (words.length >= 2 && matched.length < 2)) continue;
      if (!best || matched.length > best.matched.length) best = { ...item, matched, tied: false };
      else if (matched.length === best.matched.length) best.tied = true;
    }
    if (!best || best.tied || (!best.issue && !best.p.priceStale)) continue;
    const { productId, title, geoScore, priceStale } = best.p;
    results.push({
      keyword: latest.keyword, engine: latest.engine, brandOrDomain: latest.brandOrDomain,
      rank: latest.rank, previous, drop, checked: latest.createdAt.toISOString().slice(0, 10),
      productId, title, geoScore, priceStale, issue: best.issue, matched: best.matched,
    });
  }
  return results.sort((a, b) => Number(b.drop > 0) - Number(a.drop > 0) ||
    Number(b.priceStale) - Number(a.priceStale) || b.matched.length - a.matched.length ||
    a.geoScore - b.geoScore).slice(0, 3);
}
