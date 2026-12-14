import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, getMonthlyShopSettings, PLAN_LIMITS } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildLlmsTxt,
  buildProductJsonLd,
  type ShopifyProductInput,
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

  try {
    const settings = await getMonthlyShopSettings(shop);
    if (!settings || !settings.autoOptimize || !admin) {
      return new Response(null, { status: 200 });
    }

    const limit = PLAN_LIMITS[settings.plan] ?? 5;
    if (settings.optimizedCount >= limit) {
      return new Response(null, { status: 200 });
    }

    const p = payload as Record<string, unknown>;
    const rawId = String(p.admin_graphql_api_id || "");
    if (!rawId) return new Response(null, { status: 200 });

    const product = await fetchShopifyProductById(admin, rawId);
    if (!product) {
      return new Response(null, { status: 200 });
    }

    const llmOutput = await generateGeoOptimization(product, {
      targetLanguage: settings.targetLanguage,
      brandVoice: settings.brandVoice,
    });
    const schemaJsonLd = buildProductJsonLd({
      shopDomain: shop,
      product,
      aiSummary: llmOutput.aiSummary,
      faqs: llmOutput.faqs,
    });

    await saveGeoSchemaMetafield(admin, product.id, schemaJsonLd);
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
        lastOptimizedAt: new Date(),
      },
    });

    // 自动刷新 llms.txt 缓存
    const topProducts = await prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: { geoScore: "desc" },
      take: 100,
    });
    const llmsTxtContent = buildLlmsTxt({
      shopDomain: shop,
      brandSummary: settings.brandSummary,
      shippingPolicyText: settings.shippingPolicyText,
      returnPolicyText: settings.returnPolicyText,
      products: topProducts.map((item) => ({
        title: item.title,
        handle: item.handle,
        aiSummary: item.aiSummary,
      })),
    });

    await prisma.shopSettings.update({
      where: { shop },
      data: {
        optimizedCount: { increment: 1 },
        llmsTxtContent,
      },
    });
  } catch (err) {
    console.error("products/create auto-optimize error:", err);
    const msg = err instanceof Error ? err.message : String(err);
    if (/throttl|429|timeout|502|503|504|ECONNRESET/i.test(msg)) {
      return new Response("Retryable error", { status: 500 });
    }
  }

  return new Response(null, { status: 200 });
};
