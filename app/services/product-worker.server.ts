import { createHash } from "node:crypto";
import prisma from "../db.server";
import { auditProductGeo, buildProductJsonLd } from "../services/geo-analyzer.server";
import { generateGeoOptimization } from "../services/llm-optimizer.server";
import { fetchShopifyProductById, saveGeoSchemaMetafield } from "../services/shopify-sync.server";

import { unauthenticated, getMonthlyShopSettings, PLAN_LIMITS } from "../shopify.server";
import { claimJob, owned, reserve, settle, maxAttempts, type Persist } from "./product-queue";
import type { ProductJob } from "@prisma/client";
import type { LlmGeoOutput } from "./llm-optimizer.server";

async function renew(job: ProductJob) {
  await prisma.productJob.update({ where: owned(job), data: { runAt: new Date(Date.now() + 180_000) } });
}

async function processJob(job: ProductJob): Promise<Persist | undefined> {
  const { shop, productId } = job;
  const existing = await prisma.productGeoRecord.findUnique({
    where: { shop_productId: { shop, productId } },
  });
  const creating = job.kind === "create";
  if (creating ? existing?.isOptimized : !existing) return;
  const { admin } = await unauthenticated.admin(shop);
  const settings = await getMonthlyShopSettings(shop);
  const primaryDomain = settings.primaryDomain || shop;
  if (creating && (!settings.autoOptimize || !["PRO", "SCALE"].includes(settings.plan))) return;
  const product = await fetchShopifyProductById(admin, productId);
  if (!product) return;
  if (creating) {
    if (!(await reserve(prisma, job, settings.quotaResetAt, PLAN_LIMITS[settings.plan] ?? 0))) return;
    // Never reuse text from a failed write after a price or catalog change.
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          product.title,
          product.vendor,
          product.productType,
          product.price,
          product.currencyCode,
          product.tags,
          product.description,
          settings.targetLanguage,
          settings.brandVoice,
        ])
      )
      .digest("hex");
    const cached: { fingerprint: string; result: LlmGeoOutput } | null = job.output
      ? JSON.parse(job.output)
      : null;
    const reusable = cached?.fingerprint === fingerprint;
    const llmOutput = reusable
      ? cached.result
      : await generateGeoOptimization(product, {
          usageShop: shop,
          targetLanguage: settings.targetLanguage,
          brandVoice: settings.brandVoice,
        });
    if (!reusable)
      await prisma.productJob.update({
        where: owned(job),
        data: { output: JSON.stringify({ fingerprint, result: llmOutput }) },
      });
    const schemaJsonLd = buildProductJsonLd({
      shopDomain: primaryDomain,
      product,
      aiSummary: llmOutput.aiSummary,
      faqs: llmOutput.faqs,
    });

    await renew(job);
    await saveGeoSchemaMetafield(admin, product.id, schemaJsonLd, llmOutput.faqs);
    const audit = auditProductGeo({ ...product, hasGeoMetafield: true });

    const fields = {
      title: product.title,
      handle: product.handle,
      geoScore: audit.score,
      issuesJson: JSON.stringify(audit.issues),
      aiSummary: llmOutput.aiSummary,
      faqJson: JSON.stringify(llmOutput.faqs),
      schemaJsonLd,
      isOptimized: true,
      priceStale: false,
      schemaScoreBefore: auditProductGeo(product).score,
      schemaScoreAfter: audit.score,
      rankBaselineId: null,
      lastOptimizedAt: new Date(),
    };
    return async (tx) => {
      await tx.productGeoRecord.upsert({
        where: { shop_productId: { shop, productId } },
        update: fields,
        create: { shop, productId, ...fields },
      });
      await tx.shopSettings.update({ where: { shop }, data: { llmsTxtContent: "" } });
    };
  }
  if (!existing) return;
  const updatedProduct = product;
  const audit = auditProductGeo(updatedProduct);
  let schemaJsonLd = existing.schemaJsonLd;
  const syncedSummary = existing.aiSummary;
  const syncedFaqJson = existing.faqJson || "[]";

  let priceStale = existing.priceStale;
  if (existing.isOptimized) {
    // 检测最低价或最高价是否发生变更，持久化 priceStale 标记直到商家重新运行 Auto-Fix
    let oldLow = NaN;
    let oldHigh = NaN;
    if (existing.schemaJsonLd) {
      try {
        const parsed = JSON.parse(existing.schemaJsonLd) as {
          "@graph"?: Array<{
            offers?: { price?: string | number; lowPrice?: string | number; highPrice?: string | number };
          }>;
        };
        const offers = parsed["@graph"]?.[0]?.offers;
        if (offers?.price !== undefined) oldLow = parseFloat(String(offers.price));
        else if (offers?.lowPrice !== undefined) oldLow = parseFloat(String(offers.lowPrice));
        if (offers?.highPrice !== undefined) oldHigh = parseFloat(String(offers.highPrice));
      } catch {
        // ignore
      }
    }
    const newLow = parseFloat(updatedProduct.price);
    const newHigh = updatedProduct.maxPrice ? parseFloat(updatedProduct.maxPrice) : newLow;
    if (!Number.isFinite(oldHigh)) oldHigh = oldLow;
    const lowChanged =
      Number.isFinite(oldLow) && Number.isFinite(newLow) && Math.abs(oldLow - newLow) >= 0.005;
    const highChanged =
      Number.isFinite(oldHigh) && Number.isFinite(newHigh) && Math.abs(oldHigh - newHigh) >= 0.005;
    if (lowChanged || highChanged) {
      priceStale = true;
    }
    if (priceStale) {
      audit.issues.unshift(
        `Price changed in Shopify (${updatedProduct.price} ${updatedProduct.currencyCode}) — re-run Auto-Fix to refresh AI summary & FAQs.`
      );
      audit.score = Math.max(0, audit.score - 10);
    }

    // 仅使用 Shopify 最新实时价格/库存/币种重建结构化 JSON-LD Offer
    let faqs: Array<{ question: string; answer: string }> = [];
    try {
      faqs = JSON.parse(syncedFaqJson) as Array<{
        question: string;
        answer: string;
      }>;
    } catch {
      faqs = [];
    }
    schemaJsonLd = buildProductJsonLd({
      shopDomain: primaryDomain,
      product: updatedProduct,
      aiSummary: syncedSummary,
      imageAltText: existing.imageAltText || updatedProduct.imageAltText,
      faqs,
    });
    if (schemaJsonLd !== existing.schemaJsonLd || !updatedProduct.hasGeoMetafield) {
      await renew(job);
      await saveGeoSchemaMetafield(admin, productId, schemaJsonLd, faqs);
    }
  }

  return async (tx) => {
    await tx.productGeoRecord.update({
      where: { id: existing.id, updatedAt: existing.updatedAt },
      data: {
        title: updatedProduct.title,
        handle: updatedProduct.handle,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: syncedSummary,
        faqJson: syncedFaqJson,
        schemaJsonLd,
        rankBaselineId: schemaJsonLd !== existing.schemaJsonLd ? null : undefined,
        priceStale,
      },
    });
    await tx.shopSettings.update({ where: { shop }, data: { llmsTxtContent: "" } });
  };
}

export async function runProductJob(key: string | null = null) {
  const job = await claimJob(prisma, key);
  if (!job) return "idle";
  try {
    if (job.attempts > maxAttempts) return await settle(prisma, job, undefined, "lease_expired");
    const persist = await processJob(job);
    return await settle(prisma, job, persist);
  } catch (err) {
    const reason = err instanceof Error ? err.name : "WorkerError";
    console.error("Product job failed", String(job.id), job.attempts, reason);
    return settle(prisma, job, undefined, reason);
  }
}
