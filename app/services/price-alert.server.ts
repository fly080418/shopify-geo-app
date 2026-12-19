import { alertScope } from "./price-evidence";
import prisma from "../db.server";
import type { CitationEngine, HallucinationAuditResult } from "./llm-optimizer.server";

export async function recordPriceAudit(shop: string, productId: string, engine: CitationEngine,
  audit: HallucinationAuditResult) {
  return prisma.$transaction(async tx => {
    // Serialize manual and scheduled checks for the same store, including the first insert.
    await tx.$queryRaw`SELECT "id" FROM "ShopSettings" WHERE "shop" = ${shop} FOR UPDATE`;
    await tx.priceObservation.create({ data: { shop, engine, status: audit.status,
      evidence: JSON.stringify({ ...alertScope(shop, productId, engine, audit), title: audit.productTitle,
        variant: audit.variantLabel, actual: audit.actualPrice, quote: audit.aiClaimedPrice,
        provider: audit.engineLabel, answer: audit.rawAiAnswer.slice(0, 4000), links: audit.citations, version: 1 }) } });
    if (audit.status !== "PASS" && audit.status !== "PRICE_MISMATCH" && audit.status !== "CURRENCY_MISMATCH")
      return "unverified";
    const scope = alertScope(shop, productId, engine, audit);
    const where = { ...scope, fixed: false,
      errorType: { in: ["currency_discrepancy", "currency_mismatch", "price_discrepancy", "price_or_spec_discrepancy"] } };
    if (audit.status === "PASS") {
      const closed = await tx.hallucinationAlert.updateMany({ where, data: { fixed: true, resolvedAt: new Date(), checkedAt: new Date(), recheckAt: null } });
      return closed.count ? "resolved" : "clear";
    }
    const existing = await tx.hallucinationAlert.findFirst({ where, orderBy: { createdAt: "desc" } });
    const data = {
      ...scope, checkedAt: new Date(), recheckAt: null, variantLabel: audit.variantLabel ?? "", productTitle: audit.productTitle,
      errorType: audit.status === "CURRENCY_MISMATCH" ? "currency_mismatch" : "price_discrepancy",
      aiClaimedValue: audit.aiClaimedPrice, verifiedValue: audit.actualPrice,
      rawAnswer: audit.rawAiAnswer.slice(0, 2000), citationsJson: JSON.stringify(audit.citations),
    };
    if (existing) {
      await tx.hallucinationAlert.update({ where: { id: existing.id }, data });
      return "ongoing";
    }
    await tx.hallucinationAlert.create({ data });
    return "opened";
  });
}
