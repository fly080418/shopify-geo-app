import type { PrismaClient, ShopSettings } from "@prisma/client";

type Milestone = "firstDashboardAt" | "firstAuditAt" | "firstManualAt" | "firstSubscriptionAt" | "returnedD7At" | "returnedD30At";
type Store = Pick<ShopSettings, Milestone | "shop" | "plan">;
const utcDay = (date: Date) => Math.floor(date.getTime() / 86400000);

export async function markOnce(db: PrismaClient, shop: string, field: Milestone, at = new Date()) {
  try {
    await db.shopSettings.updateMany({ where: { shop, [field]: null }, data: { [field]: at } });
  } catch {
    // Analytics must never trigger quota refunds or retries of completed writes.
    console.warn("Could not record merchant milestone", field);
  }
}

export async function dashboardVisit(db: PrismaClient, store: Store, now = new Date()) {
  if (!store.firstDashboardAt) return markOnce(db, store.shop, "firstDashboardAt", now);
  const age = utcDay(now) - utcDay(store.firstDashboardAt);
  if (age === 7 && !store.returnedD7At) await markOnce(db, store.shop, "returnedD7At", now);
  if (age === 30 && !store.returnedD30At) await markOnce(db, store.shop, "returnedD30At", now);
}

export function merchantFunnel(stores: Store[], now = new Date()) {
  const visits = stores.filter(s => s.firstDashboardAt && s.firstDashboardAt <= now);
  const audits = visits.filter(s => s.firstAuditAt && s.firstAuditAt >= s.firstDashboardAt! && s.firstAuditAt <= now);
  const manual = audits.filter(s => s.firstManualAt && s.firstManualAt >= s.firstAuditAt! && s.firstManualAt <= now);
  const subscriptions = manual.filter(s => s.firstSubscriptionAt && s.firstSubscriptionAt >= s.firstManualAt! && s.firstSubscriptionAt <= now);
  const retention = ([7, 30] as const).map(day => {
    // Wait for the entire return day to finish before adding it to the denominator.
    const eligible = visits.filter(s => utcDay(now) - utcDay(s.firstDashboardAt!) > day);
    const returned = eligible.filter(s => {
      const at = day === 7 ? s.returnedD7At : s.returnedD30At;
      return at && utcDay(at) - utcDay(s.firstDashboardAt!) === day;
    });
    return { day, eligible: eligible.length, returned: returned.length };
  });
  return { visits: visits.length, audits: audits.length, manual: manual.length, subscriptions: subscriptions.length, retention };
}

export const monthlyUSD = { FREE: 0, STARTER: 19, PRO: 49, SCALE: 99 };

export function planCosts(stores: Pick<Store, "shop" | "plan">[],
  usage: Map<string, { costMicros: bigint | null; unpriced: number | null }>) {
  return Object.entries(monthlyUSD).map(([plan, price]) => {
    const members = stores.filter(s => s.plan === plan);
    const cost = members.reduce((n, s) => n + Number(usage.get(s.shop)?.costMicros ?? 0), 0) / 1e6;
    const unpriced = members.reduce((n, s) => n + (usage.get(s.shop)?.unpriced ?? 0), 0);
    return { plan, count: members.length, list: price * members.length, cost, unpriced };
  });
}
