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
    if (existing.isOptimized) {
      // 仅对已优化商品执行带严格数字边界的价格替换（绝不误伤 19.99、尺寸或年份）
      let oldPrice = "";
      if (existing.schemaJsonLd) {
        try {
          const parsed = JSON.parse(existing.schemaJsonLd) as {
            "@graph"?: Array<{ offers?: { price?: string | number; lowPrice?: string | number } }>;
          };
          const offers = parsed["@graph"]?.[0]?.offers;
          if (offers?.price !== undefined) oldPrice = String(offers.price);
          else if (offers?.lowPrice !== undefined) oldPrice = String(offers.lowPrice);
        } catch {
          // ignore
        }
      }
      if (oldPrice && oldPrice !== updatedProduct.price) {
        const escapedOld = oldPrice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const priceRegex = new RegExp(`(?<![\\d.,])${escapedOld}(?![\\d.,])`, "g");
        syncedSummary = syncedSummary.replace(priceRegex, updatedProduct.price);
        syncedFaqJson = syncedFaqJson.replace(priceRegex, updatedProduct.price);
      }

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
      },
    });

    // 同步刷新 llms.txt 缓存中的商品标题与链接
    if (settings?.llmsTxtContent) {
      const topProducts = await prisma.productGeoRecord.findMany({
        where: { shop },
        orderBy: { geoScore: "desc" },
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
