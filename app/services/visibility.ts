// A brand mention is not proof that the store was cited.
export function storeCitation(sources: string[], domain: string) {
  const host = (raw: string) => {
    try {
      const url = new URL(raw);
      return ["https:", "http:"].includes(url.protocol) ? url.hostname.toLowerCase().replace(/^www\./, "") : "";
    } catch { return ""; }
  };
  const target = host(domain.includes("://") ? domain : "https://" + domain);
  if (!target || !sources.some(host)) return null;
  const found = sources.some(source => {
    const name = host(source);
    return name === target || name.endsWith("." + target);
  });
  return found || (sources.every(host) ? false : null);
}

export function weeklyActivity(rows: { createdAt: Date; storeCited: boolean | null }[],
  incidents: { createdAt: Date }[], now = new Date()) {
  const week = 7 * 86400000;
  return Array.from({ length: 4 }, (_, i) => {
    const start = +now - (4 - i) * week;
    const inWindow = (item: { createdAt: Date }) => +item.createdAt > start && +item.createdAt <= start + week;
    const eligible = rows.filter(r => inWindow(r) && r.storeCited !== null);
    const hits = eligible.filter(r => r.storeCited).length;
    return { start: new Date(start).toISOString().slice(5, 10), hits, total: eligible.length,
      rate: eligible.length ? Math.round(hits * 100 / eligible.length) : null,
      alerts: incidents.filter(inWindow).length };
  });
}

// Only compare a single unambiguous ISO currency and amount per side.
export function priceDifference(verified: string, quoted: string) {
  function parse(value: string) {
    const parts = value.trim().match(/^(?:([A-Z]{3})\s*([0-9]+(?:\.[0-9]{1,2})?)|([0-9]+(?:\.[0-9]{1,2})?)\s*([A-Z]{3}))$/);
    if (!parts) return null;
    const cents = Math.round(Number(parts[2] || parts[3]) * 100);
    return Number.isSafeInteger(cents) ? { cents, code: parts[1] || parts[4] } : null;
  }
  const a = parse(verified), b = parse(quoted);
  if (!a || !b || a.code !== b.code || b.cents === a.cents) return null;
  return (b.cents > a.cents ? "+" : "−") + (Math.abs(b.cents - a.cents) / 100).toFixed(2) + " " + a.code;
}

export function priceImpact(rows: { status: string; createdAt: Date; engine: string }[], now: Date) {
  const period = (offset: number) => {
    const end = +now - offset * 14 * 86400000;
    const sample = rows.filter(row => +row.createdAt > end - 14 * 86400000 && +row.createdAt <= end);
    const measured = sample.filter(row => ["PASS", "PRICE_MISMATCH", "CURRENCY_MISMATCH"].includes(row.status));
    const matches = measured.filter(row => row.status === "PASS").length;
    return { matches, total: measured.length, unknown: sample.length - measured.length,
      engines: [...new Set(sample.map(row => row.engine))].sort(),
      percent: measured.length ? Math.round(matches * 100 / measured.length) : null };
  };
  return [period(1), period(0)];
}

export function priceWeek(rows: { createdAt: Date; status: string }[], now: Date) {
  const day = 86400000;
  const today = Math.floor(now.getTime() / day) * day;
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(today - (6 - i) * day).toISOString().slice(5, 10), match: 0, mismatch: 0, unknown: 0,
  }));
  for (const row of rows) {
    const bucket = days[6 + Math.floor((+row.createdAt - today) / day)];
    if (!bucket || row.createdAt > now) continue;
    if (row.status === "PASS") bucket.match++;
    else if (row.status === "PRICE_MISMATCH" || row.status === "CURRENCY_MISMATCH") bucket.mismatch++;
    else bucket.unknown++;
  }
  const count = (d: typeof days[number]) => d.match + d.mismatch + d.unknown;
  return { days, peak: Math.max(1, ...days.map(count)), total: days.reduce((sum, d) => sum + count(d), 0) };
}
