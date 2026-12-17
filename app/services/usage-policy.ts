export function priceCall(reported: unknown, configured: string | undefined) {
  const price = typeof reported === "number" ? reported : configured?.trim() ? Number(configured) : NaN;
  if (!Number.isFinite(price) || price < 0 || !Number.isSafeInteger(Math.round(price * 1e6)))
    return { costMicros: 0n, unpriced: 1 };
  return { costMicros: BigInt(Math.round(price * 1e6)), unpriced: 0 };
}
