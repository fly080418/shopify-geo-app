type Check = { keyword: string; brandOrDomain: string; engine: string; rank: number | null };

// Loader returns newest first. Keep that order for the selector and comparison.
export function rankSeries<T extends Check>(history: T[]) {
  const groups = new Map<string, T[]>();
  for (const check of history) {
    const key = JSON.stringify([check.keyword, check.brandOrDomain, check.engine]);
    const group = groups.get(key) ?? [];
    if (group.length < 12) group.push(check);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, checks]) => ({ key, checks }));
}

export function auditPriorities<T extends { priceStale: boolean; geoScore: number; issues: string[] }>(products: T[]) {
  return products.filter(p => p.priceStale || p.issues.length > 0)
    .sort((a, b) => Number(b.priceStale) - Number(a.priceStale) || a.geoScore - b.geoScore);
}

export function auditSummary(products: { geoScore: number; issues: string[] }[]) {
  const counts = new Map<string, number>();
  let total = 0;
  for (const product of products) {
    total += product.geoScore;
    for (const issue of new Set(product.issues)) {
      counts.set(issue, (counts.get(issue) ?? 0) + 1);
    }
  }
  return {
    average: products.length ? Math.round(total / products.length) : null,
    issues: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3),
  };
}
