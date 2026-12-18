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
