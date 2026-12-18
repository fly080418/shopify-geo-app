export function allocateCredits(limit: number, used: number, balance: number, cost: number) {
  if (!Number.isSafeInteger(cost) || cost <= 0) return null;
  const monthly = Math.min(cost, Math.max(0, limit - used));
  const purchased = cost - monthly;
  return purchased > balance ? null : { monthly, purchased };
}

export type Purchase = {
  status?: string;
  test?: boolean;
  price?: { amount?: string | number; currencyCode?: string };
};

export function verifiedPack<T extends { priceUsd: number; credits: number }>(
  purchase: Purchase | null | undefined, packs: T[], allowTest: boolean
) {
  if (purchase?.status !== "ACTIVE" || (purchase.test !== false && !allowTest) ||
      purchase.price?.currencyCode !== "USD") return null;
  return packs.find(pack => Number(purchase.price?.amount) === pack.priceUsd) ?? null;
}

export function imageCost(quality: "1K" | "2K", count = 1) {
  return (quality === "2K" ? 2 : 1) * count;
}
