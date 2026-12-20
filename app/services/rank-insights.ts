type Entry = { rank: number; brand: string; product: string; domain: string };

function host(value: string) {
  const input = value.trim().toLowerCase();
  if (!input || /\s/.test(input)) return "";
  try {
    return new URL(/^https?:\/\//.test(input) ? input : "https://" + input).hostname.replace(/^www\./, "");
  } catch { return ""; }
}

// Domain tracking requires a matching host. A passing mention in prose has no position.
export function observedPosition(target: string, results: Entry[]) {
  const name = target.trim().toLowerCase();
  if (!name) return null;
  const domain = host(name);
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const phrase = words(name);
  const hit = results.find(item => {
    if (domain.includes(".")) {
      const source = host(item.domain);
      return source === domain || source.endsWith("." + domain);
    }
    return !!phrase && [item.brand, item.product].some(value =>
      (" " + words(value) + " ").includes(" " + phrase + " "));
  });
  return hit?.rank ?? null;
}

export type WeeklyCheck = {
  keyword: string; brandOrDomain: string; engine: string;
  rank: number | null; topCompetitor: string;
};

const label = (value: string) => value.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 80);
const position = (rank: number | null) => rank === null ? "unconfirmed" : "#" + rank;

// Each input is newest first, with one record per query, target and engine.
export function weeklyInsights(rows: WeeklyCheck[], previous: WeeklyCheck[]) {
  const key = (row: WeeklyCheck) => JSON.stringify([row.keyword, row.brandOrDomain, row.engine]);
  const prior = new Map(previous.map(row => [key(row), row]));
  const pairs = rows.flatMap(row => {
    const old = prior.get(key(row));
    return old ? [{ old, row }] : [];
  });
  if (!pairs.length) return ["No comparable weekly checks. Repeat the same query, target and engine next week."];
  const lines = ["Showing " + Math.min(3, pairs.length) + " of " + pairs.length +
    " repeated checks (previous week → this week). Positions reflect the answer or citation order."];
  const delta = ({ old, row }: typeof pairs[number]) =>
    old.rank === null || row.rank === null ? null : row.rank - old.rank;
  const priority = (pair: typeof pairs[number]) => delta(pair) ?? (pair.old.rank && !pair.row.rank ? 11 : 0);
  pairs.sort((a, b) => priority(b) - priority(a));
  for (const pair of pairs.slice(0, 3)) {
    const { old, row } = pair;
    const change = delta(pair);
    const leader = row.topCompetitor && row.rank !== 1 ? " First result: " + label(row.topCompetitor) + "." : "";
    const advice = change === null ? "Repeat the check and review its sources." :
      change > 0 ? "Compare the leading listing’s specs with your product page." :
      change < 0 ? "Repeat this query to see if the improvement holds." : "No change in position.";
    lines.push(label(row.keyword) + " · " + label(row.brandOrDomain) + " · " + label(row.engine) +
      " — " + position(old.rank) + " → " + position(row.rank) + "." + leader + " " + advice);
  }
  return lines;
}

type TimedCheck = WeeklyCheck & { id: string; createdAt: Date };
type Update = { title: string; productId: string; rankBaselineId: string | null; lastOptimizedAt: Date | null };

// Input is the shop's plan-limited history, newest first. Never substitute an unrelated baseline.
export function rankOutcomes(history: TimedCheck[], updates: Update[]) {
  const sample = (checks: TimedCheck[]) => ({
    hits: checks.filter(c => c.rank !== null).length, total: checks.length,
  });
  return updates.flatMap(update => {
    const base = history.find(c => c.id === update.rankBaselineId);
    const at = update.lastOptimizedAt;
    if (!base || !at || base.createdAt >= at) return [];
    const series = history.filter(c => c.keyword === base.keyword &&
      c.engine === base.engine && c.brandOrDomain === base.brandOrDomain);
    const before = series.filter(c => c.createdAt < at);
    const after = series.filter(c => c.createdAt > at);
    return [{
      productId: update.productId, title: update.title, at: at.toISOString(),
      keyword: base.keyword, engine: base.engine, brandOrDomain: base.brandOrDomain,
      latestAt: after[0]?.createdAt.toISOString() ?? null, baseline: base.rank, latest: after[0]?.rank ?? null,
      before: sample(before), after: sample(after),
    }];
  });
}

export function weeklyOutcomes(history: TimedCheck[], updates: Update[], start: Date, end: Date) {
  const rows = rankOutcomes(history.filter(c => c.createdAt < end),
    updates.filter(u => u.lastOptimizedAt && u.lastOptimizedAt < end))
    .filter(r => r.at >= start.toISOString() || (r.latestAt && r.latestAt >= start.toISOString())).slice(0, 5);
  if (!rows.length) return [];
  return [
    "Product updates · original position → latest recheck. Hits/checks use retained plan history before and after the update. Brand/domain matches do not prove product attribution.",
    ...rows.map(r => [
      label(r.title), label(r.keyword), label(r.brandOrDomain), label(r.engine),
      position(r.baseline) + " → " + (r.after.total ? position(r.latest) : "awaiting recheck"),
      r.before.hits + "/" + r.before.total + " → " + (r.after.total ? r.after.hits + "/" + r.after.total : "—"),
    ].join(" · ")),
  ];
}

export function rankLabel(rank: number | null, listed: number | null, answer: string, target: string) {
  if (rank) return "Position #" + rank;
  if (!listed) return "Position unconfirmed";
  const domain = target.trim().toLowerCase().replace(/^www\./, "");
  const mention = domain && answer.toLowerCase().split(/[^a-z0-9.-]+/).some(word => {
    const host = word.replace(/\.$/, "");
    return host === domain || host.endsWith("." + domain);
  });
  if (mention) return "Domain mentioned · no confirmed position";
  return "No domain match in the top " + listed;
}
