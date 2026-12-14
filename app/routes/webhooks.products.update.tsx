import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildLlmsTxt,
  buildProductJsonLd,
  type ShopifyProductInput,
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

    // 统一从 Admin GraphQL 读取 priceRangeV2.minVariantPrice 与真实 currencyCode，与首页 100% 同源
    const liveProduct = await fetchShopifyProductById(admin, productId);
    const variants = (p.variants as Array<{ price?: string }> | undefined) || [];
    const image = p.image as { src?: string } | undefined;
    const tagsStr = String(p.tags || "");

    const updatedProduct: ShopifyProductInput = liveProduct || {
      id: productId,
      title: String(p.title || existing.title),
      handle: String(p.handle || existing.handle),
      description: String(p.body_html || "").replace(/<[^>]+>/g, " ").trim(),
      vendor: String(p.vendor || ""),
      productType: String(p.product_type || ""),
      tags: tagsStr
        ? tagsStr.split(",").map((t) => t.trim()).filter(Boolean)
        : [],
      price: variants[0]?.price || "0.00",
      currencyCode: "USD",
      imageUrl: image?.src,
      hasGeoMetafield: existing.isOptimized,
    };

    const audit = auditProductGeo(updatedProduct);
    let schemaJsonLd = existing.schemaJsonLd;

    if (existing.isOptimized) {
      const faqs = JSON.parse(existing.faqJson || "[]") as Array<{
        question: string;
        answer: string;
      }>;
      schemaJsonLd = buildProductJsonLd({
        shopDomain: shop,
        product: updatedProduct,
        aiSummary: existing.aiSummary,
        faqs,
      });
      await saveGeoSchemaMetafield(admin, productId, schemaJsonLd);
    }

    await prisma.productGeoRecord.update({
      where: { shop_productId: { shop, productId } },
      data: {
        title: updatedProduct.title,
        handle: updatedProduct.handle,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        schemaJsonLd,
      },
    });

    // 同步刷新 llms.txt 缓存中的商品标题与链接
    const settings = await prisma.shopSettings.findUnique({ where: { shop } });
    if (settings?.llmsTxtContent) {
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
        data: { llmsTxtContent },
      });
    }
  } catch (err) {
    console.error("products/update sync error:", err);
  }

  return new Response(null, { status: 200 });
};
