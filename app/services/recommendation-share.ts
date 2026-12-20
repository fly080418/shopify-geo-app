type Result = { brand: string; domain: string };
type History = {
  keyword: string; brandOrDomain: string; engine: string;
  createdAt: Date; recommendationsJson: string | null;
};
type Brand = { name: string; tracked: boolean };
const week = 7 * 86400000;
const clean = (text: string) => text.normalize("NFKC").replace(/[\p{C}\s]+/gu, " ").trim();

function hostname(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : "https://" + value);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch { return ""; }
}

// Only recommendation lists qualify. Google Overview reference titles are not brands.
export function captureBrands(engine: string, target: string, results: Result[]) {
  if (engine === "google_aio" || !results.length) return null;
  const label = clean(target);
  if (!label) return null;
  const domain = hostname(label);
  const byDomain = domain.includes(".");
  const brands = new Map<string, Brand>();
  for (const result of results.slice(0, 10)) {
    const name = clean(result.brand);
    if (!name || name.length > 120 || /^(unknown|n\/a|none|null|undefined|not specified|\[object object\]|-+)$/i.test(name))
      return null;
    const source = hostname(result.domain);
    if (byDomain && !source.includes(".")) return null;
    const key = name.toLowerCase();
    const tracked = byDomain ? source === domain || source.endsWith("." + domain) : key === label.toLowerCase();
    const prior = brands.get(key);
    brands.set(key, { name: prior?.name ?? name, tracked: tracked || !!prior?.tracked });
  }
  return JSON.stringify([...brands.values()]);
}

function readBrands(raw: string | null): Brand[] | null {
  if (!raw) return null;
  try {
    const rows = JSON.parse(raw);
    if (!Array.isArray(rows) || !rows.length || rows.length > 10 ||
        rows.some(b => typeof b?.name !== "string" || !b.name.trim() || typeof b.tracked !== "boolean"))
      return null;
    return rows;
  } catch { return null; }
}

function totals(lists: Brand[][]) {
  const counts = new Map<string, { name: string; count: number }>();
  let total = 0;
  for (const brands of lists) {
    const seen = new Set<string>();
    for (const brand of brands) {
      const key = brand.tracked ? "target" : "brand:" + clean(brand.name).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const item = counts.get(key) ?? { name: brand.name, count: 0 };
      item.count++;
      counts.set(key, item);
      total++;
    }
  }
  return { counts, total };
}

type Pair = { current?: Brand[] | null; previous?: Brand[] | null };

// A wording check, not a claim about buyer intent or brand awareness.
export function namesTarget(question: string, target: string) {
  const normalize = (s: string) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const host = hostname(target);
  const label = host.includes(".") ? host.split(".")[0] : target;
  if (host.includes(".") && clean(question).toLowerCase().includes(host)) {
    const domains = clean(question).toLowerCase().split(/[^a-z0-9.-]+/);
    if (domains.some(d => d === host || d.endsWith("." + host))) return true;
  }
  const phrase = normalize(label);
  if (!phrase) return false;
  const text = normalize(question);
  if (/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(phrase)) return text.includes(phrase);
  return (" " + text.replace(/([\p{Script=Han}])/gu, " $1 ") + " ").replace(/ +/g, " ").includes(" " + phrase + " ");
}

export function recommendationShare(history: History[], now = new Date()) {
  const groups = new Map<string, { target: string; engine: string; named: boolean; queries: Map<string, Pair> }>();
  for (const row of [...history].sort((a, b) => +b.createdAt - +a.createdAt)) {
    const age = +now - +row.createdAt;
    if (age < 0 || age >= 2 * week || row.engine === "google_aio") continue;
    const named = namesTarget(row.keyword, row.brandOrDomain);
    const key = JSON.stringify([row.brandOrDomain, row.engine, named]);
    const group = groups.get(key) ?? { target: row.brandOrDomain, engine: row.engine, named, queries: new Map<string, Pair>() };
    const pair = group.queries.get(row.keyword) ?? {};
    const window = age < week ? "current" : "previous";
    // A newer incomplete result must not silently fall back to an older favorable result.
    if (!(window in pair)) pair[window] = readBrands(row.recommendationsJson);
    group.queries.set(row.keyword, pair);
    groups.set(key, group);
  }
  return [...groups.entries()].flatMap(([key, group]) => {
    const latest = [...group.queries.entries()].filter(([, p]) => "current" in p);
    if (!latest.length) return [];
    const usable = latest.filter(([, p]) => p.current);
    const matched = usable.filter(([, p]) => p.previous);
    const all = totals(usable.map(([, p]) => p.current!));
    const current = totals(matched.map(([, p]) => p.current!));
    const prior = totals(matched.map(([, p]) => p.previous!));
    const share = (data: typeof all, id: string) => (data.counts.get(id)?.count ?? 0) / data.total * 100;
    const leaders = [...all.counts].filter(([id]) => id !== "target")
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0])).slice(0, 5);
    const rows = all.total ? ["target", ...leaders.map(([id]) => id)].map(id => ({
      name: id === "target" ? group.target : all.counts.get(id)!.name,
      tracked: id === "target", count: all.counts.get(id)?.count ?? 0,
      share: share(all, id),
      delta: matched.length && (id === "target" || current.counts.has(id) || prior.counts.has(id))
        ? share(current, id) - share(prior, id) : null,
    })) : [];
    return [{ key, target: group.target, engine: group.engine, named: group.named, rows, total: all.total,
      answered: usable.length, excluded: latest.length - usable.length, matched: matched.length,
      gaps: usable.filter(([, p]) => !p.current!.some(b => b.tracked)).slice(0, 3)
        .map(([keyword, p]) => ({ keyword, first: p.current![0].name })),
    }];
  });
}

// Co-occurrence is evidence about an answer, not attribution to a specific brand.
export function citationGaps(rows: (History & { sourcesJson: string | null; storeCited: boolean | null })[]) {
  const groups = new Map<string, { host: string; url: string; count: number; query: string; engine: string; target: string; brands: string[] }>();
  for (const row of rows) {
    if (row.storeCited !== false || !row.sourcesJson) continue;
    const brands = readBrands(row.recommendationsJson)?.filter(b => !b.tracked).map(b => b.name);
    if (!brands?.length) continue;
    const seen = new Set<string>();
    try {
      const links = JSON.parse(row.sourcesJson);
      if (!Array.isArray(links)) continue;
      for (const link of links) {
        if (typeof link !== "string" || !/^https?:\/\//i.test(link)) continue;
        const host = hostname(link);
        if (!host || seen.has(host)) continue;
        seen.add(host);
        const group = groups.get(host) ?? { host, url: link, count: 0, query: row.keyword, engine: row.engine, target: row.brandOrDomain, brands: brands.slice(0, 3) };
        group.count++;
        groups.set(host, group);
      }
    } catch { continue; }
  }
  return [...groups.values()].sort((a,b) => b.count - a.count).slice(0, 8);
}
