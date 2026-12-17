import prisma from "../db.server";
import { getMonthlyShopSettings, IMAGE_GEN_LIMITS } from "../shopify.server";
import { allocateCredits } from "./credit-policy";

export async function claimImageCredits(shop: string, cost: number) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { plan, quotaResetAt, imageGenCount, extraImageCredits } = await getMonthlyShopSettings(shop);
    const split = allocateCredits(IMAGE_GEN_LIMITS[plan] ?? 4, imageGenCount, extraImageCredits, cost);
    if (!split) return null;
    const claim = await prisma.shopSettings.updateMany({
      where: { shop, plan, quotaResetAt, imageGenCount, extraImageCredits },
      data: {
        imageGenCount: { increment: split.monthly },
        extraImageCredits: { decrement: split.purchased },
      },
    });
    if (claim.count) return { ...split, quotaResetAt };
  }
  return null;
}

export async function refundImageCredits(shop: string, claim: NonNullable<Awaited<ReturnType<typeof claimImageCredits>>>) {
  await prisma.$transaction(async tx => {
    // A refund must never reduce a new month's usage.
    if (claim.monthly) await tx.shopSettings.updateMany({
      where: { shop, quotaResetAt: claim.quotaResetAt, imageGenCount: { gte: claim.monthly } },
      data: { imageGenCount: { decrement: claim.monthly } },
    });
    if (claim.purchased) await tx.shopSettings.update({
      where: { shop }, data: { extraImageCredits: { increment: claim.purchased } },
    });
  });
}
