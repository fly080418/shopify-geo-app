export const channels = ["landing", "linkedin", "reddit", "producthunt", "x", "youtube", "community", "sample_report", "scorecard", "other"] as const;
export function channel(source: string | null) {
  return channels.find(name => name === source) ?? "other";
}

export function listingUrl(value?: string) {
  if (!value?.trim()) return "https://apps.shopify.com/ai-search-optimizer-geo";
  if (value.trim() === "off") return null;
  try {
    const url = new URL(value.trim());
    if (url.origin !== "https://apps.shopify.com" || url.username || url.password ||
      !/^\/[a-z0-9][a-z0-9-]*\/?$/i.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

export function publicTotals(rows: { day: string; count: number }[]) {
  return channels.map(source => {
    const count = (name: string) => rows.filter(row => row.day.endsWith(":" + source + ":" + name))
      .reduce((total, row) => total + row.count, 0);
    return { source, landing: count("landing"), checker: count("checker"), report: count("report"),
      completed: count("completed"), leads: count("lead"), storeClicks: count("store") };
  });
}
