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
 * 仅在明确货币上下文中按数值相等替换价格，避免误伤 "5 stars" / "9.99mm" / 句末标点，
 * 同时兼容 "10" / "10.0" / "10.00" / "1,000.00" 等格式。
 */
function replaceCurrencyPriceInText(
  text: string,
  oldAmount: number,
  newAmount: number,
  oldCurrency: string,
  newCurrency: string
): string {
  if (!text || !Number.isFinite(oldAmount) || !Number.isFinite(newAmount)) return text;
  const formattedNew = newAmount.toFixed(2);
  const escCur = oldCurrency.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // 匹配前缀货币符号/代码（如 $9.99 / USD 9.99）或后缀币种代码（如 9.99 USD）
  const currencyNumRe = new RegExp(
    `((?:\\$|€|£|¥|(?:USD|EUR|GBP|CAD|AUD|JPY|${escCur})\\s*))(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)(?!\\d)|(?<![\\d.])(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)(\\s*(?:${escCur}))\\b`,
    "gi"
  );
  return text.replace(
    currencyNumRe,
    (match, preSymbol, preNum, postNum, postCur) => {
      const rawNum = preNum || postNum;
      if (!rawNum) return match;
      const val = parseFloat(String(rawNum).replace(/,/g, ""));
      if (!Number.isFinite(val) || Math.abs(val - oldAmount) >= 0.005) {
        return match;
      }
      if (preNum) {
        const updatedPrefix =
          oldCurrency !== newCurrency &&
          String(preSymbol).trim().toUpperCase() === oldCurrency.toUpperCase()
            ? String(preSymbol).replace(new RegExp(escCur, "i"), newCurrency)
            : String(preSymbol);
        return `${updatedPrefix}${formattedNew}`;
      }
      const updatedSuffix =
        oldCurrency !== newCurrency
          ? String(postCur).replace(new RegExp(escCur, "i"), newCurrency)
          : String(postCur);
      return `${formattedNew}${updatedSuffix}`;
    }
  );
}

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
      // 仅对已优化商品执行带货币上下文与数值相等的精准价格同步（覆盖单 Offer 与 AggregateOffer 的 lowPrice/highPrice 及币种变更）
      let oldLowPrice = NaN;
      let oldHighPrice = NaN;
      let oldCurrency = updatedProduct.currencyCode || "USD";
      if (existing.schemaJsonLd) {
        try {
          const parsed = JSON.parse(existing.schemaJsonLd) as {
            "@graph"?: Array<{
              offers?: {
                price?: string | number;
                lowPrice?: string | number;
                highPrice?: string | number;
                priceCurrency?: string;
              };
            }>;
          };
          const offers = parsed["@graph"]?.[0]?.offers;
          if (offers?.priceCurrency) oldCurrency = String(offers.priceCurrency);
          if (offers?.price !== undefined) oldLowPrice = parseFloat(String(offers.price));
          else if (offers?.lowPrice !== undefined) oldLowPrice = parseFloat(String(offers.lowPrice));
          if (offers?.highPrice !== undefined) oldHighPrice = parseFloat(String(offers.highPrice));
        } catch {
          // ignore
        }
      }

      const newLowPrice = parseFloat(updatedProduct.price);
      const newHighPrice = updatedProduct.maxPrice ? parseFloat(updatedProduct.maxPrice) : NaN;
      const newCurrency = updatedProduct.currencyCode || oldCurrency;

      if (
        Number.isFinite(oldLowPrice) &&
        Number.isFinite(newLowPrice) &&
        (Math.abs(oldLowPrice - newLowPrice) >= 0.005 || oldCurrency !== newCurrency)
      ) {
        syncedSummary = replaceCurrencyPriceInText(
          syncedSummary,
          oldLowPrice,
          newLowPrice,
          oldCurrency,
          newCurrency
        );
        syncedFaqJson = replaceCurrencyPriceInText(
          syncedFaqJson,
          oldLowPrice,
          newLowPrice,
          oldCurrency,
          newCurrency
        );
      }

      if (
        Number.isFinite(oldHighPrice) &&
        Number.isFinite(newHighPrice) &&
        (Math.abs(oldHighPrice - newHighPrice) >= 0.005 || oldCurrency !== newCurrency)
      ) {
        syncedSummary = replaceCurrencyPriceInText(
          syncedSummary,
          oldHighPrice,
          newHighPrice,
          oldCurrency,
          newCurrency
        );
        syncedFaqJson = replaceCurrencyPriceInText(
          syncedFaqJson,
          oldHighPrice,
          newHighPrice,
          oldCurrency,
          newCurrency
        );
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
