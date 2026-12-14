import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildLlmsTxt,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import {
  fetchShopifyProductById,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";

/**
 * 商品更新实时同步 Webhook (products/update)
 * 当商家在 Shopify 后台修改商品标题、描述、价格、handle、品牌等信息时，
 * 自动将最新数据同步回 JSON-LD Metafield、数据库与 llms.txt，确保 100% 一致。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, payload } = await authenticate.webhook(request);

  try {
    if (!admin) return new Response(null, { status: 200 });

    const p = payload as Record<string, unknown>;
    const productId = String(p.admin_graphql_api_id || "");
    if (!productId) return new Response(null, { status: 200 });

    const existing = await prisma.productGeoRecord.findUnique({
      where: { shop_productId: { shop, productId } },
    });

    if (!existing) {
      return new Response(null, { status: 200 });
    }

    // 统一从 Admin GraphQL 读取 priceRangeV2.minVariantPrice 与真实 currencyCode；商品已删返回 null 时直接跳过
    const updatedProduct = await fetchShopifyProductById(admin, productId);
    if (!updatedProduct) {
      return new Response(null, { status: 200 });
    }

    const audit = auditProductGeo(updatedProduct);
    let schemaJsonLd = existing.schemaJsonLd;
    let syncedSummary = existing.aiSummary;
    let syncedFaqJson = existing.faqJson || "[]";

    const settings = await prisma.shopSettings.findUnique({ where: { shop } });
    const primaryDomain = settings?.primaryDomain || shop;
    let priceStale = existing.priceStale;
    if (existing.isOptimized) {
      // 检测最低价或最高价是否发生变更，持久化 priceStale 标记直到商家重新运行 Auto-Fix
      let oldLow = NaN;
      let oldHigh = NaN;
      if (existing.schemaJsonLd) {
        try {
          const parsed = JSON.parse(existing.schemaJsonLd) as {
            "@graph"?: Array<{ offers?: { price?: string | number; lowPrice?: string | number; highPrice?: string | number } }>;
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
      const newHigh = updatedProduct.maxPrice ? parseFloat(updatedProduct.maxPrice) : NaN;
      const lowChanged = Number.isFinite(oldLow) && Number.isFinite(newLow) && Math.abs(oldLow - newLow) >= 0.005;
      const highChanged = Number.isFinite(oldHigh) && Number.isFinite(newHigh) && Math.abs(oldHigh - newHigh) >= 0.005;
      if (lowChanged || highChanged) {
        priceStale = true;
      }
      if (priceStale) {
        audit.issues.unshift(
          `Price changed in Shopify (${updatedProduct.price} ${updatedProduct.currencyCode}) — re-run Auto-Fix to refresh AI summary & FAQs.`
        );
        audit.score = Math.max(10, audit.score - 10);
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
      await saveGeoSchemaMetafield(admin, productId, schemaJsonLd, faqs);
    }

    await prisma.productGeoRecord.update({
      where: { shop_productId: { shop, productId } },
      data: {
        title: updatedProduct.title,
        handle: updatedProduct.handle,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: syncedSummary,
        faqJson: syncedFaqJson,
        schemaJsonLd,
        priceStale,
      },
    });

    // 同步刷新 llms.txt 缓存中的商品标题与链接
    if (settings?.llmsTxtContent) {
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
        data: { llmsTxtContent },
      });
    }
  } catch (err) {
    console.error("products/update sync error:", err);
    return new Response("Retryable webhook error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
