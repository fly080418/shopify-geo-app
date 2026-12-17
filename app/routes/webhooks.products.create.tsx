import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, getMonthlyShopSettings, PLAN_LIMITS } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildLlmsTxt,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import { generateGeoOptimization } from "../services/llm-optimizer.server";
import {
  fetchShopifyProductById,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";

/**
 * 新品上架自动优化 Webhook (products/create)
 * 当商家开启 Auto-Pilot 且额度充足时，自动完成 AI 优化、写入 JSON-LD Metafield 并刷新 llms.txt
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);

  let quotaClaimed = false;
  try {
    const settings = await getMonthlyShopSettings(shop);
    if (!settings.autoOptimize || !["PRO", "SCALE"].includes(settings.plan) || !admin) {
      return new Response(null, { status: 200 });
    }

    const p = payload as Record<string, unknown>;
    const rawId = String(p.admin_graphql_api_id || "");
    if (!rawId) return new Response(null, { status: 200 });

    // 幂等保护：若该商品已优化过（如 Shopify 重试投递），直接跳过不重复消耗 LLM 与额度
    const existingRecord = await prisma.productGeoRecord.findUnique({
      where: { shop_productId: { shop, productId: rawId } },
      select: { isOptimized: true },
    });
    if (existingRecord?.isOptimized) {
      return new Response(null, { status: 200 });
    }

    const product = await fetchShopifyProductById(admin, rawId);
    if (!product) {
      return new Response(null, { status: 200 });
    }

    const limit = PLAN_LIMITS[settings.plan] ?? 5;
    const claimed = await prisma.shopSettings.updateMany({
      where: { shop, optimizedCount: { lte: limit - 1 } },
      data: { optimizedCount: { increment: 1 } },
    });
    if (claimed.count === 0) {
      return new Response(null, { status: 200 });
    }
    quotaClaimed = true;

    const primaryDomain = settings.primaryDomain || shop;
    const llmOutput = await generateGeoOptimization(product, {
      targetLanguage: settings.targetLanguage,
      brandVoice: settings.brandVoice,
    });
    const schemaJsonLd = buildProductJsonLd({
      shopDomain: primaryDomain,
      product,
      aiSummary: llmOutput.aiSummary,
      faqs: llmOutput.faqs,
    });

    await saveGeoSchemaMetafield(admin, product.id, schemaJsonLd, llmOutput.faqs);
    const audit = auditProductGeo({ ...product, hasGeoMetafield: true });

    await prisma.productGeoRecord.upsert({
      where: { shop_productId: { shop, productId: product.id } },
      update: {
        title: product.title,
        handle: product.handle,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: llmOutput.aiSummary,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        lastOptimizedAt: new Date(),
      },
      create: {
        shop,
        productId: product.id,
        title: product.title,
        handle: product.handle,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: llmOutput.aiSummary,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        lastOptimizedAt: new Date(),
      },
    });

    // 自动刷新 llms.txt 缓存
    const topProducts = await prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: [{ isOptimized: "desc" }, { updatedAt: "desc" }],
      take: 100,
    });
    let savedCollections: Array<{ title: string; handle: string }> = [];
    try {
      savedCollections = JSON.parse(settings.collectionsJson || "[]") as Array<{
        title: string;
        handle: string;
      }>;
    } catch {
      savedCollections = [];
    }
    const llmsTxtContent = buildLlmsTxt({
      shopDomain: primaryDomain,
      brandSummary: settings.brandSummary,
      shippingPolicyText: settings.shippingPolicyText,
      returnPolicyText: settings.returnPolicyText,
      collections: savedCollections,
      products: topProducts.map((item) => ({
        title: item.title,
        handle: item.handle,
        aiSummary: item.aiSummary,
      })),
    });

    await prisma.shopSettings.update({
      where: { shop },
      data: {
        llmsTxtContent,
      },
    });
  } catch (err) {
    console.error("products/create auto-optimize error:", err);
    if (quotaClaimed) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { optimizedCount: { decrement: 1 } } })
        .catch(() => {});
    }
    return new Response("Retryable webhook error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
