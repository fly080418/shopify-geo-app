import { markOnce, dashboardVisit } from "../services/merchant-metrics";
import { auditPriorities, auditSummary } from "../services/dashboard";
import { OrderAttribution } from "../components/OrderAttribution";
import { useEffect, useMemo, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
  useFetcher,
} from "@remix-run/react";
import { Banner, BlockStack, Box, Divider, Modal, Text } from "@shopify/polaris";
import {
  UI_LOCALE_OPTIONS,
  UI_TRANSLATIONS,
  type UiLocale,
} from "../utils/i18n";
import { authenticate, getMonthlyShopSettings, PLAN_LIMITS } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import {
  fetchShopifyProductById,
  fetchShopifyProducts,
  fetchShopifyProductsPage,
  fetchShopPrimaryDomain,
  saveGeoSchemaMetafield,
  updateProductImageAltText,
} from "../services/shopify-sync.server";
import { generateGeoOptimization } from "../services/llm-optimizer.server";

interface ProductRow {
  id: string;
  title: string;
  handle: string;
  geoScore: number;
  issues: string[];
  isOptimized: boolean;
  aiSummary: string;
  imageUrl: string;
  imageAltText: string;
  faqs: Array<{ question: string; answer: string }>;
  schemaJsonLd: string;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  let settings = await getMonthlyShopSettings(shop);
  await dashboardVisit(prisma, settings);
  const detectedDomain = await fetchShopPrimaryDomain(admin);
  if (detectedDomain && detectedDomain !== settings.primaryDomain) {
    // 拿到真实主域名且发生变化时更新缓存，同时清空旧域名的 llmsTxtContent 缓存以便重建
    settings = await prisma.shopSettings.update({
      where: { shop },
      data: { primaryDomain: detectedDomain, llmsTxtContent: "" },
    });
  }
  const primaryDomain = settings.primaryDomain || shop;

  const url = new URL(request.url);
  const afterCursor = url.searchParams.get("after");
  let shopifyProducts: Awaited<ReturnType<typeof fetchShopifyProducts>> = [];
  let catalogFailed = false;
  let hasNextPage = false;
  let endCursor: string | null = null;
  try {
    const page = await fetchShopifyProductsPage(admin, 50, afterCursor);
    shopifyProducts = page.products;
    hasNextPage = page.hasNextPage;
    endCursor = page.endCursor;
  } catch (err) {
    catalogFailed = true;
    console.error("Failed to fetch Shopify products:", err);
  }

  const records = await Promise.all(
    shopifyProducts.map(async (p) => {
      const audit = auditProductGeo(p);
      return prisma.productGeoRecord.upsert({
        where: { shop_productId: { shop, productId: p.id } },
        update: {
          title: p.title,
          handle: p.handle,
          geoScore: audit.score,
          issuesJson: JSON.stringify(audit.issues),
          isOptimized: p.hasGeoMetafield,
        },
        create: {
          shop,
          productId: p.id,
          title: p.title,
          handle: p.handle,
          geoScore: audit.score,
          issuesJson: JSON.stringify(audit.issues),
          isOptimized: p.hasGeoMetafield,
        },
      });
    })
  );

  if (records.length && !settings.firstAuditAt) await markOnce(prisma, shop, "firstAuditAt");

  // 全店聚合统计，避免翻页时 avgScore / optimizedTotal / totalProducts 随当前页漂移
  const [storeAgg, storeOptimizedTotal] = await Promise.all([
    prisma.productGeoRecord.aggregate({
      where: { shop },
      _avg: { geoScore: true },
      _count: { _all: true },
    }),
    prisma.productGeoRecord.count({
      where: { shop, isOptimized: true },
    }),
  ]);
  const avgScore = Math.round(storeAgg._avg.geoScore ?? 0);
  const optimizedTotal = storeOptimizedTotal;
  const totalProducts = storeAgg._count._all;
  const planLimit = PLAN_LIMITS[settings.plan] ?? 5;

  // 统计最近 30 天 AI 引擎引流页面事件与爬虫抓取（数据库层 groupBy 聚合，绝不把 30 天明细拉进内存）
  const trafficMap = new Map<string, number>();
  try {
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const grouped = await prisma.aiTrafficEvent.groupBy({
      by: ["source"],
      where: { shop, createdAt: { gte: since30d } },
      _count: { _all: true },
    });
    for (const row of grouped) {
      trafficMap.set(row.source, row._count._all);
    }
  } catch (trafficErr) {
    console.error("aiTrafficEvent query skipped:", trafficErr);
  }
  const chatgptCount = trafficMap.get("chatgpt") ?? 0;
  const perplexityCount = trafficMap.get("perplexity") ?? 0;
  const claudeCount = trafficMap.get("claude") ?? 0;
  const geminiCount = trafficMap.get("gemini") ?? 0;
  const botOpenai = trafficMap.get("bot_openai") ?? 0;
  const botPerplexity = trafficMap.get("bot_perplexity") ?? 0;
  const botClaude = trafficMap.get("bot_claude") ?? 0;
  const botGoogle = trafficMap.get("bot_google") ?? 0;
  const aiTraffic = {
    total: chatgptCount + perplexityCount + claudeCount + geminiCount,
    chatgpt: chatgptCount,
    perplexity: perplexityCount,
    claude: claudeCount,
    gemini: geminiCount,
    botTotal: botOpenai + botPerplexity + botClaude + botGoogle,
    botOpenai,
    botPerplexity,
    botClaude,
    botGoogle,
  };

  let openPriceAlertsCount = 0;
  let openPriceAlerts: Array<{
    id: string;
    productTitle: string;
    engine: string;
    aiClaimedValue: string;
    verifiedValue: string;
  }> = [];
  try {
    const [cnt, rows] = await Promise.all([
      prisma.hallucinationAlert.count({ where: { shop, fixed: false } }),
      prisma.hallucinationAlert.findMany({
        where: { shop, fixed: false },
        orderBy: { createdAt: "desc" },
        take: 3,
        select: {
          id: true,
          productTitle: true,
          engine: true,
          aiClaimedValue: true,
          verifiedValue: true,
        },
      }),
    ]);
    openPriceAlertsCount = cnt;
    openPriceAlerts = rows;
  } catch {
    // ignore if table not ready
  }

  return json({
    shop,
    aiTraffic,
    watched: await prisma.watchTarget.count({ where: { shop, enabled: true } }),
    digestNextAt: settings.digestNextAt,
    openPriceAlertsCount,
    openPriceAlerts,
    hasLlmsTxt: Boolean(settings.llmsTxtContent),
    plan: settings.plan,
    planLimit,
    optimizedCount: settings.optimizedCount,
    targetLanguage: settings.targetLanguage,
    brandVoice: settings.brandVoice,
    autoOptimize: settings.autoOptimize,
    avgScore,
    optimizedTotal,
    totalProducts,
    hasNextPage,
    endCursor,
    catalogFailed,
    isPaginated: Boolean(afterCursor),
    products: records.map((r) => {
      const liveProd = shopifyProducts.find((sp) => sp.id === r.productId);
      let fallbackAlt = "";
      if (!liveProd?.imageAltText && r.schemaJsonLd) {
        try {
          const parsed = JSON.parse(r.schemaJsonLd) as {
            "@graph"?: Array<{ image?: Array<{ caption?: string }> }>;
          };
          fallbackAlt = parsed["@graph"]?.[0]?.image?.[0]?.caption || "";
        } catch {
          fallbackAlt = "";
        }
      }
      let parsedIssues: string[] = [];
      try {
        const rawIssues = JSON.parse(r.issuesJson || "[]");
        parsedIssues = Array.isArray(rawIssues)
          ? rawIssues.filter((i): i is string => typeof i === "string")
          : [];
      } catch {
        parsedIssues = [];
      }
      let displayScore = r.geoScore;
      if (r.priceStale) {
        const staleMsg = "Price changed in Shopify — re-run Auto-Fix to refresh AI summary & FAQs.";
        if (!parsedIssues.some((i) => typeof i === "string" && i.startsWith("Price changed"))) {
          parsedIssues = [staleMsg, ...parsedIssues];
        }
        displayScore = Math.max(0, displayScore - 10);
      }
      let parsedFaqs: Array<{ question: string; answer: string }> = [];
      try {
        parsedFaqs = JSON.parse(r.faqJson || "[]") as Array<{
          question: string;
          answer: string;
        }>;
      } catch {
        parsedFaqs = [];
      }
      return {
        id: r.productId,
        title: r.title,
        handle: r.handle,
        geoScore: displayScore,
        schemaScoreBefore: r.schemaScoreBefore,
        schemaScoreAfter: r.schemaScoreAfter,
        lastOptimizedAt: r.lastOptimizedAt,
        priceStale: r.priceStale,
        issues: parsedIssues,
        isOptimized: r.isOptimized,
        aiSummary: r.aiSummary,
        imageUrl: liveProd?.imageUrl || "",
        imageAltText: liveProd?.imageAltText || r.imageAltText || fallbackAlt,
        faqs: parsedFaqs,
        schemaJsonLd: r.schemaJsonLd,
      };
    }),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "single");

  let settings = await getMonthlyShopSettings(shop);
  const detectedDomain = await fetchShopPrimaryDomain(admin);
  if (detectedDomain && detectedDomain !== settings.primaryDomain) {
    // 拿到真实主域名且发生变化时更新缓存，同时清空旧域名的 llmsTxtContent 缓存以便重建
    settings = await prisma.shopSettings.update({
      where: { shop },
      data: { primaryDomain: detectedDomain, llmsTxtContent: "" },
    });
  }
  const primaryDomain = settings.primaryDomain || shop;

  if (intent === "settings") {
    const targetLanguage = String(formData.get("targetLanguage") || "English");
    const brandVoice = String(formData.get("brandVoice") || "Professional");
    const autoOptimize = ["PRO", "SCALE"].includes(settings.plan) && formData.get("autoOptimize") === "true";

    await prisma.shopSettings.update({
      where: { shop },
      data: { targetLanguage, brandVoice, autoOptimize },
    });

    return json({
      success: true,
      message: `Saved AI preferences (${targetLanguage} • ${brandVoice}${autoOptimize ? " • Auto-Pilot ON" : ""}).`,
    });
  }

  if (intent === "batch_fix_image") {
    const limit = PLAN_LIMITS[settings.plan] ?? 5;
    const remaining = Math.max(0, limit - settings.optimizedCount);
    if (remaining <= 0) {
      return json(
        {
          error: `You have reached your ${settings.plan} plan limit (${limit} monthly optimizations). Upgrade to Starter or Pro.`,
          success: false,
        },
        { status: 403 }
      );
    }
    const afterCursor = String(formData.get("after") || "") || null;
    const { products: allProducts } = await fetchShopifyProductsPage(admin, 50, afterCursor);
    const existingRecords = await prisma.productGeoRecord.findMany({
      where: { shop, productId: { in: allProducts.map((p) => p.id) } },
    });
    const recordMap = new Map(existingRecords.map((r) => [r.productId, r]));
    const missingAlt = allProducts
      .filter((p) => !p.imageAltText && !recordMap.get(p.id)?.imageAltText)
      .slice(0, Math.min(5, remaining));

    if (missingAlt.length === 0) {
      return json({
        success: true,
        message: "All visible products already have Visual Search Image Alt-Text!",
      });
    }

    let fixed = 0;
    let failed = 0;
    let lastError = "";
    for (const target of missingAlt) {
      const slot = await prisma.shopSettings.updateMany({
        where: { shop, optimizedCount: { lt: limit } },
        data: { optimizedCount: { increment: 1 } },
      });
      if (slot.count === 0) break;
      try {
        const llmOutput = await generateGeoOptimization(target, {
          usageShop: shop,
          targetLanguage: settings.targetLanguage,
          brandVoice: settings.brandVoice,
        });
        await updateProductImageAltText(
          admin,
          target.id,
          target.imageId,
          llmOutput.imageAltText
        );
        const existing = recordMap.get(target.id);
        let updatedSchema = existing?.schemaJsonLd || "";
        if (existing?.isOptimized) {
          let faqs: Array<{ question: string; answer: string }> = [];
          try {
            faqs = JSON.parse(existing.faqJson || "[]") as Array<{
              question: string;
              answer: string;
            }>;
          } catch {
            faqs = [];
          }
          updatedSchema = buildProductJsonLd({
            shopDomain: settings.primaryDomain || shop,
            product: { ...target, imageAltText: llmOutput.imageAltText },
            aiSummary: existing.aiSummary,
            imageAltText: llmOutput.imageAltText,
            faqs,
          });
          await saveGeoSchemaMetafield(admin, target.id, updatedSchema, faqs);
        }
        const audit = auditProductGeo(target);
        await prisma.productGeoRecord.upsert({
          where: { shop_productId: { shop, productId: target.id } },
          update: {
            imageAltText: llmOutput.imageAltText,
            ...(updatedSchema ? { schemaJsonLd: updatedSchema, rankBaselineId: updatedSchema !== existing?.schemaJsonLd ? null : undefined } : {}),
          },
          create: {
            shop,
            productId: target.id,
            title: target.title,
            handle: target.handle,
            geoScore: audit.score,
            issuesJson: JSON.stringify(audit.issues),
            imageAltText: llmOutput.imageAltText,
            isOptimized: target.hasGeoMetafield,
          },
        });
        fixed += 1;
      } catch (err) {
        await prisma.shopSettings
          .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
          .catch(() => {});
        failed += 1;
        lastError = err instanceof Error ? err.message : "AI engine error";
        console.error(`batch_fix_image failed for ${target.id}:`, err);
      }
    }

    if (fixed === 0 && failed === 0) {
      return json(
        {
          success: false,
          error: `Monthly optimization quota reached (${limit}). Upgrade to Starter, Pro, or Scale to continue.`,
        },
        { status: 403 }
      );
    }

    if (fixed === 0 && failed > 0) {
      return json(
        {
          success: false,
          error: `Batch Alt-Text failed for all ${failed} items (no quota deducted): ${lastError}`,
        },
        { status: 502 }
      );
    }

    return json({
      success: true,
      message:
        failed > 0
          ? `Batch fixed Alt-Text on current page for ${fixed} products (${failed} failed, quota only charged for ${fixed}).`
          : `Batch fixed Visual Search Image Alt-Text & ImageObject on current page for ${fixed} products!`,
    });
  }

  if (intent === "fix_image") {
    const limit = PLAN_LIMITS[settings.plan] ?? 5;
    const claimed = await prisma.shopSettings.updateMany({
      where: { shop, optimizedCount: { lt: limit } },
      data: { optimizedCount: { increment: 1 } },
    });
    if (claimed.count === 0) {
      return json(
        {
          error: `You have reached your ${settings.plan} plan limit (${limit} monthly optimizations). Upgrade to Starter, Pro, or Scale.`,
          success: false,
        },
        { status: 403 }
      );
    }
    const productId = String(formData.get("productId") || "");
    try {
      const target = productId ? await fetchShopifyProductById(admin, productId) : null;
      if (!target) {
        await prisma.shopSettings
          .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
          .catch(() => {});
        return json({ error: "Product not found", success: false }, { status: 404 });
      }
      const llmOutput = await generateGeoOptimization(target, {
        usageShop: shop,
        targetLanguage: settings.targetLanguage,
        brandVoice: settings.brandVoice,
      });
      await updateProductImageAltText(
        admin,
        target.id,
        target.imageId,
        llmOutput.imageAltText
      );
      const existing = await prisma.productGeoRecord.findUnique({
        where: { shop_productId: { shop, productId: target.id } },
      });
      let updatedSchema = existing?.schemaJsonLd || "";
      if (existing?.isOptimized) {
        let faqs: Array<{ question: string; answer: string }> = [];
        try {
          faqs = JSON.parse(existing.faqJson || "[]") as Array<{
            question: string;
            answer: string;
          }>;
        } catch {
          faqs = [];
        }
        updatedSchema = buildProductJsonLd({
          shopDomain: settings.primaryDomain || shop,
          product: { ...target, imageAltText: llmOutput.imageAltText },
          aiSummary: existing.aiSummary,
          imageAltText: llmOutput.imageAltText,
          faqs,
        });
        await saveGeoSchemaMetafield(admin, target.id, updatedSchema, faqs);
      }
      const audit = auditProductGeo(target);
      await prisma.productGeoRecord.upsert({
        where: { shop_productId: { shop, productId: target.id } },
        update: {
          imageAltText: llmOutput.imageAltText,
          ...(updatedSchema ? { schemaJsonLd: updatedSchema, rankBaselineId: updatedSchema !== existing?.schemaJsonLd ? null : undefined } : {}),
        },
        create: {
          shop,
          productId: target.id,
          title: target.title,
          handle: target.handle,
          geoScore: audit.score,
          issuesJson: JSON.stringify(audit.issues),
          imageAltText: llmOutput.imageAltText,
          isOptimized: target.hasGeoMetafield,
        },
      });
      return json({
        success: true,
        message: `Optimized visual search Alt-Text & ImageObject for "${target.title}"!`,
      });
    } catch (err) {
      await prisma.shopSettings
        .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
        .catch(() => {});
      console.error(`fix_image failed for ${productId}:`, err);
      return json(
        {
          success: false,
          error: `AI Alt-Text generation failed (quota refunded): ${err instanceof Error ? err.message : "Unknown error"}`,
        },
        { status: 502 }
      );
    }
  }

  const limit = PLAN_LIMITS[settings.plan] ?? 5;
  const remaining = Math.max(0, limit - settings.optimizedCount);

  if (remaining <= 0) {
    return json(
      {
        error: `You have reached your ${settings.plan} plan limit (${limit} products). Upgrade to Starter ($19/mo) or Pro ($49/mo).`,
        success: false,
      },
      { status: 403 }
    );
  }

  if (intent === "batch" || intent === "batch_reoptimize") {
    const afterCursor = String(formData.get("after") || "") || null;
    const { products: allProducts } = await fetchShopifyProductsPage(admin, 50, afterCursor);
    const isReopt = intent === "batch_reoptimize";
    const candidates = isReopt
      ? allProducts.filter((p) => p.hasGeoMetafield).slice(0, Math.min(5, remaining))
      : allProducts.filter((p) => !p.hasGeoMetafield).slice(0, Math.min(5, remaining));

    if (candidates.length === 0) {
      return json({
        success: true,
        message: isReopt
          ? "No optimized products to refresh yet."
          : "All visible products are already AI-optimized!",
      });
    }

    let count = 0;
    let failed = 0;
    let lastError = "";
    for (const target of candidates) {
      const slot = await prisma.shopSettings.updateMany({
        where: { shop, optimizedCount: { lt: limit } },
        data: { optimizedCount: { increment: 1 } },
      });
      if (slot.count === 0) break;
      try {
        const llmOutput = await generateGeoOptimization(target, {
          usageShop: shop,
          targetLanguage: settings.targetLanguage,
          brandVoice: settings.brandVoice,
        });
        const schemaJsonLd = buildProductJsonLd({
          shopDomain: settings.primaryDomain || shop,
          product: target,
          aiSummary: llmOutput.aiSummary,
          imageAltText: llmOutput.imageAltText,
          faqs: llmOutput.faqs,
        });
        await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd, llmOutput.faqs);
        try {
          await updateProductImageAltText(
            admin,
            target.id,
            target.imageId,
            llmOutput.imageAltText
          );
        } catch (altErr) {
          console.warn(`batch updateProductImageAltText skipped for ${target.id}:`, altErr);
        }
        const newAudit = auditProductGeo({ ...target, hasGeoMetafield: true });

        await prisma.productGeoRecord.upsert({
          where: { shop_productId: { shop, productId: target.id } },
          update: {
            schemaScoreBefore: auditProductGeo(target).score,
            schemaScoreAfter: newAudit.score,
            geoScore: newAudit.score,
            issuesJson: JSON.stringify(newAudit.issues),
            aiSummary: llmOutput.aiSummary,
            imageAltText: llmOutput.imageAltText,
            faqJson: JSON.stringify(llmOutput.faqs),
            schemaJsonLd,
            isOptimized: true,
            priceStale: false,
            rankBaselineId: null,
            lastOptimizedAt: new Date(),
          },
          create: {
            shop,
            productId: target.id,
            title: target.title,
            handle: target.handle,
            schemaScoreBefore: auditProductGeo(target).score,
            schemaScoreAfter: newAudit.score,
            geoScore: newAudit.score,
            issuesJson: JSON.stringify(newAudit.issues),
            aiSummary: llmOutput.aiSummary,
            imageAltText: llmOutput.imageAltText,
            faqJson: JSON.stringify(llmOutput.faqs),
            schemaJsonLd,
            isOptimized: true,
            priceStale: false,
            rankBaselineId: null,
            lastOptimizedAt: new Date(),
          },
        });
        if (!count) await markOnce(prisma, shop, "firstManualAt");
        count += 1;
      } catch (err) {
        await prisma.shopSettings
          .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
          .catch(() => {});
        failed += 1;
        lastError = err instanceof Error ? err.message : "AI engine error";
        console.error(`batch optimize failed for ${target.id}:`, err);
      }
    }

    if (count === 0 && failed === 0) {
      return json(
        {
          success: false,
          error: `Monthly optimization quota reached (${limit}). Upgrade to Starter, Pro, or Scale to continue.`,
        },
        { status: 403 }
      );
    }

    if (count === 0 && failed > 0) {
      return json(
        {
          success: false,
          error: `Batch optimization failed for all ${failed} products (no quota deducted): ${lastError}`,
        },
        { status: 502 }
      );
    }

    return json({
      success: true,
      message:
        failed > 0
          ? `Batch optimized ${count} products on current page (${failed} failed, quota only charged for ${count}).`
          : `Batch optimized ${count} products on current page and injected JSON-LD Schema!`,
    });
  }

  const productId = String(formData.get("productId") || "");
  if (!productId) {
    return json({ error: "Missing productId", success: false }, { status: 400 });
  }

  const singleClaimed = await prisma.shopSettings.updateMany({
    where: { shop, optimizedCount: { lt: limit } },
    data: { optimizedCount: { increment: 1 } },
  });
  if (singleClaimed.count === 0) {
    return json(
      {
        error: `You have reached your ${settings.plan} plan limit (${limit} monthly optimizations). Upgrade to Starter, Pro, or Scale.`,
        success: false,
      },
      { status: 403 }
    );
  }

  try {
    const target = await fetchShopifyProductById(admin, productId);
    if (!target) {
      await prisma.shopSettings
        .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
        .catch(() => {});
      return json(
        { error: "Product not found in store", success: false },
        { status: 404 }
      );
    }

    const llmOutput = await generateGeoOptimization(target, {
      usageShop: shop,
      targetLanguage: settings.targetLanguage,
      brandVoice: settings.brandVoice,
    });
    const schemaJsonLd = buildProductJsonLd({
      shopDomain: settings.primaryDomain || shop,
      product: target,
      aiSummary: llmOutput.aiSummary,
      imageAltText: llmOutput.imageAltText,
      faqs: llmOutput.faqs,
    });

    await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd, llmOutput.faqs);
    await updateProductImageAltText(
      admin,
      target.id,
      target.imageId,
      llmOutput.imageAltText
    );

    const newAudit = auditProductGeo({ ...target, hasGeoMetafield: true });
    await prisma.productGeoRecord.upsert({
      where: { shop_productId: { shop, productId: target.id } },
      update: {
        schemaScoreBefore: auditProductGeo(target).score,
        schemaScoreAfter: newAudit.score,
        geoScore: newAudit.score,
        issuesJson: JSON.stringify(newAudit.issues),
        aiSummary: llmOutput.aiSummary,
        imageAltText: llmOutput.imageAltText,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        rankBaselineId: null,
        lastOptimizedAt: new Date(),
      },
      create: {
        shop,
        productId: target.id,
        title: target.title,
        handle: target.handle,
        schemaScoreBefore: auditProductGeo(target).score,
        schemaScoreAfter: newAudit.score,
        geoScore: newAudit.score,
        issuesJson: JSON.stringify(newAudit.issues),
        aiSummary: llmOutput.aiSummary,
        imageAltText: llmOutput.imageAltText,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        rankBaselineId: null,
        lastOptimizedAt: new Date(),
      },
    });

    await markOnce(prisma, shop, "firstManualAt");
    return json({
      success: true,
      message: `Optimized "${target.title}" and injected JSON-LD Schema!`,
    });
  } catch (err) {
    await prisma.shopSettings
      .updateMany({ where: { shop, optimizedCount: { gt: 0 } }, data: { optimizedCount: { decrement: 1 } } })
      .catch(() => {});
    console.error(`single optimize failed for ${productId}:`, err);
    return json(
      {
        success: false,
        error: `AI optimization failed (quota refunded): ${err instanceof Error ? err.message : "Unknown error"}`,
      },
      { status: 502 }
    );
  }
};

export default function GeoDashboard() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const digest = useFetcher<{ ok: boolean }>();
  const submit = useSubmit();

  const [previewItem, setPreviewItem] = useState<ProductRow | null>(null);
  const [selectedTab, setSelectedTab] = useState<"all" | "pending" | "ready">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [targetLanguage, setTargetLanguage] = useState(data.targetLanguage);
  const [brandVoice, setBrandVoice] = useState(data.brandVoice);
  const [autoOptimize, setAutoOptimize] = useState(data.autoOptimize);
  const [quickPrompt, setQuickPrompt] = useState(
    "best affordable snowboard for beginners"
  );
  const [uiLocale, setUiLocale] = useState<UiLocale>("en");
  const [pendingAction, setPendingAction] = useState<{
    intent: string;
    productId?: string;
  } | null>(null);

  useEffect(() => {
    if (navigation.state === "idle") {
      setPendingAction(null);
    }
  }, [navigation.state]);

  useEffect(() => {
    const saved = window.localStorage.getItem("rp_ui_locale") as UiLocale | null;
    if (saved && saved in UI_TRANSLATIONS) {
      setUiLocale(saved);
    }
  }, []);

  const handleLocaleChange = (loc: UiLocale) => {
    setUiLocale(loc);
    window.localStorage.setItem("rp_ui_locale", loc);
  };

  const t = UI_TRANSLATIONS[uiLocale];
  const zh = uiLocale === "zh";

  const isSubmitting = navigation.state !== "idle";
  const activeIntent =
    (navigation.formData?.get("intent") as string) || pendingAction?.intent || "";
  const activeProductId =
    (navigation.formData?.get("productId") as string) ||
    pendingAction?.productId ||
    "";

  const summary = auditSummary(data.products);
  const priorities = auditPriorities(data.products);
  const remaining = Math.max(0, data.planLimit - data.optimizedCount);
  const unoptimizedCount = data.products.filter((p) => !p.isOptimized).length;
  const coveragePct =
    data.totalProducts > 0
      ? Math.round((data.optimizedTotal / data.totalProducts) * 100)
      : 0;

  const highCount = data.products.filter((p) => p.geoScore >= 80).length;
  const midCount = data.products.filter(
    (p) => p.geoScore >= 50 && p.geoScore < 80
  ).length;
  const lowCount = data.products.filter((p) => p.geoScore < 50).length;
  const maxBar = Math.max(1, highCount, midCount, lowCount);

  const filteredProducts = useMemo(() => {
    return data.products.filter((p) => {
      if (selectedTab === "pending" && p.isOptimized) return false;
      if (selectedTab === "ready" && !p.isOptimized) return false;
      if (
        searchQuery.trim() &&
        !p.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [data.products, selectedTab, searchQuery]);

  const handleOptimize = (productId: string) => {
    setPendingAction({ intent: "single", productId });
    const fd = new FormData();
    fd.append("intent", "single");
    fd.append("productId", productId);
    submit(fd, { method: "post" });
  };

  const currentAfter =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("after") || ""
      : "";

  const handleBatchOptimize = () => {
    setPendingAction({ intent: "batch" });
    const fd = new FormData();
    fd.append("intent", "batch");
    if (currentAfter) fd.append("after", currentAfter);
    submit(fd, { method: "post" });
  };

  const handleBatchFixImage = () => {
    setPendingAction({ intent: "batch_fix_image" });
    const fd = new FormData();
    fd.append("intent", "batch_fix_image");
    if (currentAfter) fd.append("after", currentAfter);
    submit(fd, { method: "post" });
  };

  const handleBatchReoptimize = () => {
    setPendingAction({ intent: "batch_reoptimize" });
    const fd = new FormData();
    fd.append("intent", "batch_reoptimize");
    if (currentAfter) fd.append("after", currentAfter);
    submit(fd, { method: "post" });
  };

  const handleFixImage = (productId: string) => {
    setPendingAction({ intent: "fix_image", productId });
    const fd = new FormData();
    fd.append("intent", "fix_image");
    fd.append("productId", productId);
    submit(fd, { method: "post" });
  };

  const handleSavePreferences = () => {
    const fd = new FormData();
    fd.append("intent", "settings");
    fd.append("targetLanguage", targetLanguage);
    fd.append("brandVoice", brandVoice);
    fd.append("autoOptimize", String(autoOptimize));
    submit(fd, { method: "post" });
  };

  const handleCopySchema = async () => {
    if (!previewItem?.schemaJsonLd) return;
    await navigator.clipboard.writeText(previewItem.schemaJsonLd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rp-shell">
      {/* 顶部现代品牌导航栏 */}
      <div className="rp-topbar">
        <div className="rp-brand">
          <div className="rp-logo-mark">R</div>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>
                {t.appTitle}
              </h1>
              <span className="rp-pill rp-pill-green">{t.liveBadge}</span>
              <Link
                to="/app/billing"
                style={{
                  textDecoration: "none",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "4px 11px",
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: "0.01em",
                  ...(data.plan === "SCALE"
                    ? {
                        background: "linear-gradient(135deg, #0f172a 0%, #b45309 100%)",
                        color: "#fef3c7",
                        border: "1px solid #f59e0b",
                        boxShadow: "0 2px 8px rgba(245,158,11,0.28)",
                      }
                    : data.plan === "PRO"
                      ? {
                          background: "linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)",
                          color: "#ffffff",
                          border: "1px solid #6366f1",
                          boxShadow: "0 2px 8px rgba(79,70,229,0.25)",
                        }
                      : data.plan === "STARTER"
                        ? {
                            background: "linear-gradient(135deg, #059669 0%, #10b981 100%)",
                            color: "#ffffff",
                            border: "1px solid #10b981",
                            boxShadow: "0 2px 8px rgba(16,185,129,0.22)",
                          }
                        : {
                            background: "#f1f5f9",
                            color: "#334155",
                            border: "1px solid #cbd5e1",
                          }),
                }}
              >
                <span>
                  {data.plan === "SCALE"
                    ? "💎"
                    : data.plan === "PRO"
                      ? "👑"
                      : data.plan === "STARTER"
                        ? "✦"
                        : "●"}
                </span>
                <span>
                  {uiLocale === "zh" ? "当前套餐：" : "Current Plan: "}
                  {data.plan === "SCALE"
                    ? "Scale"
                    : data.plan === "PRO"
                      ? "Pro"
                      : data.plan === "STARTER"
                        ? "Starter"
                        : "Free"}
                </span>
                <span
                  style={{
                    opacity: 0.85,
                    fontSize: 11,
                    fontWeight: 600,
                    paddingLeft: 4,
                    borderLeft:
                      data.plan === "FREE"
                        ? "1px solid #cbd5e1"
                        : "1px solid rgba(255,255,255,0.35)",
                  }}
                >
                  {data.plan === "SCALE" || data.plan === "PRO"
                    ? uiLocale === "zh"
                      ? "管理 ↗"
                      : "Manage ↗"
                    : uiLocale === "zh"
                      ? "升级 ↗"
                      : "Upgrade ↗"}
                </span>
              </Link>
            </div>
            <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
              {t.subtitlePrefix} {data.shop}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <select
            aria-label="Interface Language"
            value={uiLocale}
            onChange={(e) => handleLocaleChange(e.target.value as UiLocale)}
            className="rp-btn-secondary"
            style={{ padding: "8px 10px", fontWeight: 600 }}
          >
            {UI_LOCALE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Link
            to="/app/studio"
            className="rp-btn-secondary"
            style={{ textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <span>🎨</span>
            <span>{uiLocale === "zh" ? "AI 商品图" : "Image Studio"}</span>
          </Link>
          <button
            type="button"
            className="rp-btn-primary"
            disabled={!remaining || unoptimizedCount === 0 || isSubmitting}
            onClick={handleBatchOptimize}
          >
            {isSubmitting && activeIntent === "batch"
              ? t.optimizingBatch
              : `${t.batchOptimize} (${Math.min(5, remaining, unoptimizedCount)})`}
          </button>
        </div>
      </div>

      <div className="rp-overview">
        <div className="rp-row">
          <div>
            <h2>{data.openPriceAlertsCount
              ? (zh ? "待复查错价 " : "Price alerts to review · ") + data.openPriceAlertsCount
              : data.watched
                ? (zh ? "暂无待处理错价" : "No open price alerts")
                : (zh ? "从一件商品开始核价" : "Check your first product price")}</h2>
            <p>{zh ? "核对 Shopify 与 AI 报价，查看引用来源。没有提醒不代表已检查所有商品。" :
              "Compare AI quotes with Shopify and inspect sources. No alerts does not mean every product was checked."}</p>
          </div>
          <Link className="rp-btn-primary" to="/app/citation">
            {data.openPriceAlertsCount ? (zh ? "复查报价" : "Review alerts") : (zh ? "检查报价" : "Check prices")}
          </Link>
        </div>
        <div>
          {data.catalogFailed ? (
            <p role="alert">{zh ? "无法获取 Shopify 商品，请刷新后重试。" : "Could not load Shopify products. Refresh to retry."}</p>
          ) : summary.average === null ? (
            <p>{zh ? "本页没有商品可供诊断。" : "No products to audit on this page."}</p>
          ) : (
            <>
              <strong>{zh ? "本页商品诊断" : "Page audit"} · {summary.average}/100 · {priorities.length} / {data.products.length}
                {zh ? " 件需复查" : " need review"}</strong>
              <p>{zh ? "按商品资料完整度评分，不代表 AI 搜索排名。每页最多检查 50 件商品。" :
                "Scores measure product data completeness, not AI rankings. Up to 50 products per page."}</p>
              {summary.issues.length > 0 && <details>
                <summary>{zh ? "最常见问题及影响商品数" : "Top issues by affected products"}</summary>
                <ul>{summary.issues.map(([issue, count]) => <li key={issue}>{count} × {issue}</li>)}</ul>
              </details>}
            </>
          )}
          {priorities.slice(0, 3).map(product => (
            <div className="rp-row" key={product.id} style={{ paddingTop: 8 }}>
              <span style={{ overflowWrap: "anywhere" }}>{product.title} · {product.geoScore}/100 · {product.issues[0]}</span>
              <a href="#product-audit" onClick={() => {
                setSelectedTab("all");
                setSearchQuery(product.title);
              }}>{zh ? "定位商品" : "Find product"}</a>
            </div>
          ))}
        </div>
        {!remaining && <div role="status" className="rp-row">
          <span>{zh ? "本月商品优化额度已用完，仍可查看诊断和历史记录。" :
            "Monthly product optimizations used up. You can still review audits and history."}</span>
          <Link to="/app/billing">{zh ? "比较套餐额度" : "Compare plan limits"}</Link>
        </div>}
        <details>
          <summary>{zh ? "首次使用？设置店铺主题" : "First visit? Set up your storefront"}</summary>
          <ol style={{ paddingLeft: 20, listStyle: "decimal" }}>
            <li>{zh ? "先检查一件商品，核对描述和价格后再优化。" : "Review one product’s description and price before optimizing it."}</li>
            <li>{zh ? "在 Shopify 在线商店的主题编辑器中打开应用嵌入，启用 AI Search GEO Schema 并保存。" :
              "In Shopify, open Online Store → Themes. Edit the live theme, open App embeds, enable AI Search GEO Schema and save."}</li>
            <li>{zh ? "按需开启 GA4 和购物车标记。访客允许分析时才记录来源。" :
              "Review the GA4 and cart tagging switches. Referral tracking runs only when Shopify allows analytics."}</li>
            <li>{zh ? "打开商品页，检查页面源代码中的 JSON-LD，确认没有重复或过期报价。" :
              "Open the product page and check its JSON-LD for duplicate or outdated offers."}</li>
          </ol>
          <a href="/privacy" target="_blank" rel="noreferrer">{zh ? "隐私政策" : "Privacy policy"}</a>
        </details>
        <div className="rp-steps">
          <a href="#product-audit">{zh ? "1 · 查看商品诊断" : "1 · Review products"}
            <small>{zh ? "本页已优化 " : "Optimized on this page · "}{data.products.filter(p => p.isOptimized).length} / {data.products.length}</small>
          </a>
          <Link to="/app/citation">{zh ? "2 · 设置监控" : "2 · Set up monitoring"}
            <small>{zh ? "已启用的监控项 " : "Enabled targets · "}{data.watched}</small>
          </Link>
          <div>
            <strong>{zh ? "3 · 每周报告（可选）" : "3 · Weekly report (optional)"}</strong>
            <small>{data.digestNextAt
              ? (zh ? "下次计划发送 " : "Next scheduled · ") + data.digestNextAt.slice(0, 10) + " UTC"
              : (zh ? "每周向 Shopify 店铺邮箱发送排名和错价摘要" : "Email rank and price summaries to the Shopify store address.")}</small>
            <digest.Form action="/app/digest" method="post">
              <button disabled={digest.state !== "idle"} name="mode" value={data.digestNextAt ? "off" : "on"}>
                {data.digestNextAt ? (zh ? "取消周报" : "Unsubscribe") : (zh ? "开启周报" : "Enable weekly email")}
              </button>
            </digest.Form>
            {digest.data?.ok === false && <small role="alert">{zh ? "保存失败，请检查店铺邮箱或联系支持。" : "Could not save. Check the store email or contact support."}</small>}
          </div>
        </div>
        {data.openPriceAlerts.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {data.openPriceAlerts.map((al) => (
              <div
                key={al.id}
                style={{
                  background: "rgba(255,255,255,0.85)",
                  border: "1px solid #fecaca",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontSize: 12,
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span>
                  <strong>{al.productTitle}</strong> ({al.engine})
                </span>
                <span>
                  Shopify: <strong>{al.verifiedValue}</strong> vs AI:{" "}
                  <strong style={{ color: "#b91c1c" }}>{al.aiClaimedValue}</strong>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 操作反馈提示 */}
      {actionData && "error" in actionData && actionData.error && (
        <div style={{ marginBottom: 16 }}>
          <Banner tone="critical" title="Plan limit reached">
            <p>
              {actionData.error}{" "}
              <Link to="/app/billing">Upgrade your plan →</Link>
            </p>
          </Banner>
        </div>
      )}
      {actionData && "message" in actionData && actionData.message && (
        <div style={{ marginBottom: 16 }}>
          <Banner tone="success" title="Optimization complete">
            <p>{actionData.message}</p>
          </Banner>
        </div>
      )}

      {/* 真实 AI 引擎引流归因统计（最近 30 天，按套餐分层展示） */}
      <div
        className="rp-card"
        style={{
          marginBottom: 16,
          padding: "12px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          background: "linear-gradient(90deg, #f8fafc 0%, #f0fdf4 100%)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="rp-pill rp-pill-green">
            🚀 {uiLocale === "zh" ? "AI 引流页面事件 (30天)" : "AI-Referred Page Events (30d)"}:{" "}
            {data.aiTraffic.total}
          </span>
          <span className="rp-pill rp-pill-blue">
            🤖 {uiLocale === "zh" ? "AI 爬虫抓取 (30天)" : "AI Crawler Hits (30d)"}:{" "}
            {data.aiTraffic.botTotal}
          </span>
          <span
            className="rp-pill rp-pill-green"
            title={
              uiLocale === "zh"
                ? "主题嵌入支持可选 GA4 事件和购物车来源标记，需允许分析"
                : "Optional GA4 events and cart tags require analytics permission and the corresponding embed settings"
            }
          >
            📊 {uiLocale === "zh" ? "主题支持 GA4 和 AI 来源标记" : "GA4 & cart tagging via theme embed"}
          </span>
          {data.plan !== "FREE" ? (
            <span style={{ fontSize: 12, color: "#334155", fontWeight: 600 }}>
              {uiLocale === "zh" ? "真人" : "Human"}: ChatGPT {data.aiTraffic.chatgpt} · Perplexity{" "}
              {data.aiTraffic.perplexity} · Claude {data.aiTraffic.claude} · Gemini{" "}
              {data.aiTraffic.gemini} | {uiLocale === "zh" ? "爬虫" : "Bots"}: GPTBot{" "}
              {data.aiTraffic.botOpenai} · PerplexityBot {data.aiTraffic.botPerplexity} · ClaudeBot{" "}
              {data.aiTraffic.botClaude}
            </span>
          ) : (
            <span style={{ fontSize: 12, color: "#64748b" }}>
              {uiLocale === "zh"
                ? "已自动过滤机器误报 · 升级 Starter / Pro 解锁分渠道真人访客与爬虫明细"
                : "Bot-filtered attribution · Upgrade to Starter / Pro for per-engine human & crawler breakdown"}
            </span>
          )}
        </div>
        {data.plan === "FREE" && (
          <Link to="/app/billing" className="rp-btn-secondary rp-btn-sm" style={{ textDecoration: "none" }}>
            {uiLocale === "zh" ? "解锁分渠道统计 ↗" : "Unlock Breakdown ↗"}
          </Link>
        )}
      </div>

      <OrderAttribution zh={uiLocale === "zh"} />

      {/* 4 列 Stripe 风格极简 KPI 指标卡 */}
      <div className="rp-kpi-grid">
        <div className="rp-metric-card">
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>
            {t.kpiGeoScore}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}>
              {data.avgScore}
            </span>
            <span style={{ fontSize: 13, color: "#94a3b8" }}>/ 100</span>
            <span
              className={`rp-pill ${
                data.avgScore >= 80
                  ? "rp-pill-green"
                  : data.avgScore >= 50
                    ? "rp-pill-amber"
                    : "rp-pill-red"
              }`}
              style={{ marginLeft: "auto" }}
            >
              {data.avgScore >= 80
                ? t.statusHealthy
                : data.avgScore >= 50
                  ? t.statusNeedsWork
                  : t.statusCritical}
            </span>
          </div>
        </div>

        <div className="rp-metric-card">
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>
            {t.kpiJsonLd}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}>
              {coveragePct}%
            </span>
            <span style={{ fontSize: 12, color: "#64748b", marginLeft: "auto" }}>
              {data.optimizedTotal} / {data.totalProducts} SKUs
            </span>
          </div>
        </div>

        <div className="rp-metric-card">
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>
            {t.kpiLlms}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
            <span style={{ fontSize: 18, fontWeight: 700 }}>
              {data.hasLlmsTxt ? t.active : t.pending}
            </span>
            <Link
              to="/app/llms"
              style={{ fontSize: 12, fontWeight: 600, color: "#2563eb", textDecoration: "none" }}
            >
              {t.configure}
            </Link>
          </div>
        </div>

        <div className="rp-metric-card">
          <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>
            {t.kpiQuota}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginTop: 8 }}>
            <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em" }}>
              {data.optimizedCount}
            </span>
            <span style={{ fontSize: 13, color: "#94a3b8" }}>
              / {data.planLimit > 10000 ? "∞" : data.planLimit}
            </span>
            <Link
              to="/app/billing"
              style={{
                marginLeft: "auto",
                fontSize: 12,
                fontWeight: 600,
                color: "#2563eb",
                textDecoration: "none",
              }}
            >
              {t.upgrade}
            </Link>
          </div>
        </div>
      </div>

      {/* 2:1 黄金比例 Semrush 风格数据可视化大屏 */}
      <div className="rp-analytics-grid">
        {/* 左侧：商品 GEO 分数分布柱状图 */}
        <div className="rp-panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                {t.distTitle}
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                {t.distSubtitle}
              </div>
            </div>
            <span className="rp-pill rp-pill-blue">{t.realtimeAudit}</span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 24,
              alignItems: "end",
              height: 150,
              padding: "12px 16px 4px",
              background:
                "repeating-linear-gradient(to top, transparent, transparent 36px, #f1f5f9 36px, #f1f5f9 37px)",
              borderRadius: 12,
            }}
          >
            {[
              { label: "AI-Ready (80–100)", count: highCount, color: "linear-gradient(180deg, #10b981 0%, #059669 100%)" },
              { label: "Needs Work (50–79)", count: midCount, color: "linear-gradient(180deg, #f59e0b 0%, #d97706 100%)" },
              { label: "Critical (0–49)", count: lowCount, color: "linear-gradient(180deg, #ef4444 0%, #dc2626 100%)" },
            ].map((bar) => {
              const h = Math.max(16, Math.round((bar.count / maxBar) * 100));
              return (
                <div
                  key={bar.label}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "flex-end",
                    height: "100%",
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: 700 }}>{bar.count}</span>
                  <div
                    style={{
                      width: "100%",
                      maxWidth: 64,
                      height: `${h}%`,
                      background: bar.color,
                      borderRadius: "8px 8px 3px 3px",
                      boxShadow: "0 4px 10px rgba(15, 23, 42, 0.08)",
                    }}
                  />
                  <span style={{ fontSize: 11, color: "#475569", fontWeight: 500 }}>
                    {bar.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 右侧：4 大 AI 搜索引擎就绪度面板 */}
        <div className="rp-panel">
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
            {t.engineTitle}
          </div>
          <div style={{ fontSize: 12, color: "#64748b", marginBottom: 16 }}>
            {t.engineSubtitle}
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {(() => {
              const total = Math.max(1, data.products.length);
              const faqPct = Math.round(
                (data.products.filter((p) => p.faqs.length > 0).length / total) * 100
              );
              const altPct = Math.round(
                (data.products.filter((p) => Boolean(p.imageAltText)).length / total) * 100
              );
              return [
                {
                  name: uiLocale === "zh" ? "Product JSON-LD 覆盖率" : "Product JSON-LD Coverage",
                  pct: coveragePct,
                  color: "#10b981",
                },
                {
                  name: uiLocale === "zh" ? "买家 FAQPage 覆盖率" : "Buyer FAQPage Coverage",
                  pct: faqPct,
                  color: "#3b82f6",
                },
                {
                  name: uiLocale === "zh" ? "图片视觉 Alt-Text 覆盖率" : "Image Alt-Text Coverage",
                  pct: altPct,
                  color: "#6366f1",
                },
                {
                  name: uiLocale === "zh" ? "llms.txt 目录发布状态" : "Hosted llms.txt Endpoint",
                  pct: data.hasLlmsTxt ? 100 : 0,
                  color: "#f59e0b",
                },
              ];
            })().map((eng) => (
              <div key={eng.name}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}>
                  <span style={{ fontWeight: 600, color: "#1e293b" }}>{eng.name}</span>
                  <span style={{ fontWeight: 700, color: "#475569" }}>{eng.pct}%</span>
                </div>
                <div style={{ height: 6, background: "#f1f5f9", borderRadius: 99, overflow: "hidden" }}>
                  <div
                    style={{
                      width: `${eng.pct}%`,
                      height: "100%",
                      background: eng.color,
                      borderRadius: 99,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 醒目互动亮点条：直接从首页测试 ChatGPT / Perplexity 推荐 */}
      <div
        style={{
          marginBottom: 20,
          borderRadius: 16,
          padding: "20px 24px",
          background:
            "linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #064e3b 100%)",
          color: "#ffffff",
          boxShadow: "0 10px 26px rgba(15, 23, 42, 0.14)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div style={{ maxWidth: 460 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              color: "#6ee7b7",
              marginBottom: 6,
            }}
          >
            <span>{t.citationTag}</span>
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.3 }}>
            {t.citationTitle}
          </div>
          <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4 }}>
            {t.citationDesc}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 10,
            flex: "1 1 340px",
            justifyContent: "flex-end",
          }}
        >
          <input
            type="text"
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            placeholder={t.citationPlaceholder}
            style={{
              flex: "1 1 220px",
              maxWidth: 340,
              padding: "10px 14px",
              borderRadius: 10,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "rgba(255,255,255,0.1)",
              color: "#ffffff",
              fontSize: 13,
              outline: "none",
            }}
          />
          <Link
            to={`/app/citation?q=${encodeURIComponent(quickPrompt)}`}
            style={{
              padding: "10px 18px",
              borderRadius: 10,
              background: "#10b981",
              color: "#042f2e",
              fontWeight: 700,
              fontSize: 13,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            {t.citationBtn}
          </Link>
        </div>
      </div>

      {/* AI 生成偏好与 Auto-Pilot 快捷栏 */}
      <div
        className="rp-panel"
        style={{
          marginBottom: 20,
          padding: "14px 20px",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>
            {t.aiSettingsTitle}
          </div>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569" }}>
            <span>{t.outputLang}</span>
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "5px 8px",
                fontSize: 12,
                background: "#f8fafc",
              }}
            >
              <option value="English">English</option>
              <option value="Simplified Chinese">Chinese (简体中文)</option>
              <option value="Traditional Chinese">Chinese (繁體中文)</option>
              <option value="German">German (Deutsch)</option>
              <option value="French">French (Français)</option>
              <option value="Spanish">Spanish (Español)</option>
              <option value="Japanese">Japanese (日本語)</option>
            </select>
          </label>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569" }}>
            <span>{t.brandVoice}</span>
            <select
              value={brandVoice}
              onChange={(e) => setBrandVoice(e.target.value)}
              style={{
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "5px 8px",
                fontSize: 12,
                background: "#f8fafc",
              }}
            >
              <option value="Professional">Professional</option>
              <option value="Friendly">Friendly &amp; Casual</option>
              <option value="Luxury">Luxury &amp; Editorial</option>
              <option value="Technical">Technical &amp; Spec-Focused</option>
            </select>
          </label>

          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "#0f172a", fontWeight: 600, cursor: "pointer" }}>
            <input
              type="checkbox"
                  disabled={!["PRO", "SCALE"].includes(data.plan)}
                  checked={["PRO", "SCALE"].includes(data.plan) && autoOptimize}
              onChange={(e) => setAutoOptimize(e.target.checked)}
            />
            <span>{t.autoPilot}</span>
          </label>
        </div>

        <button
          type="button"
          className="rp-btn-secondary rp-btn-sm"
          disabled={isSubmitting && activeIntent === "settings"}
          onClick={handleSavePreferences}
        >
          {isSubmitting && activeIntent === "settings" ? t.saving : t.saveSettings}
        </button>
      </div>

      {/* 现代极简商品审计数据表 */}
      <div className="rp-table-card">
        <div className="rp-table-toolbar">
          <div className="rp-seg-tabs">
            <button
              type="button"
              className={`rp-seg-tab ${selectedTab === "all" ? "active" : ""}`}
              onClick={() => setSelectedTab("all")}
            >
              {t.tabAll} ({data.totalProducts})
            </button>
            <button
              type="button"
              className={`rp-seg-tab ${selectedTab === "pending" ? "active" : ""}`}
              onClick={() => setSelectedTab("pending")}
            >
              {t.tabNeedsWork} ({unoptimizedCount})
            </button>
            <button
              type="button"
              className={`rp-seg-tab ${selectedTab === "ready" ? "active" : ""}`}
              onClick={() => setSelectedTab("ready")}
            >
              {t.tabReady} ({data.optimizedTotal})
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="rp-btn-secondary rp-btn-sm"
              disabled={!remaining || isSubmitting}
              onClick={handleBatchFixImage}
            >
              {isSubmitting && activeIntent === "batch_fix_image"
                ? uiLocale === "zh"
                  ? "补齐中..."
                  : "Fixing..."
                : uiLocale === "zh"
                  ? "🖼 批量 Alt-Text"
                  : "🖼 Batch Alt-Text"}
            </button>
            <button
              type="button"
              className="rp-btn-secondary rp-btn-sm"
              disabled={!remaining || data.optimizedTotal === 0 || isSubmitting}
              onClick={handleBatchReoptimize}
            >
              {isSubmitting && activeIntent === "batch_reoptimize"
                ? uiLocale === "zh"
                  ? "重生成中..."
                  : "Refreshing..."
                : uiLocale === "zh"
                  ? "↻ 批量重生成"
                  : "↻ Batch Refresh"}
            </button>
            <input
              type="text"
              className="rp-search-input"
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table id="product-audit" className="rp-table">
            <thead>
              <tr>
                <th>{t.colProduct}</th>
                <th>{t.colScore}</th>
                <th>{t.colSchema}</th>
                <th>{t.colImageSeo}</th>
                <th>{t.colDiagnosis}</th>
                <th style={{ textAlign: "right" }}>{t.colActions}</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: "center", padding: "40px 20px", color: "#64748b" }}>
                    {t.noProducts}
                  </td>
                </tr>
              ) : (
                filteredProducts.map((item) => {
                  const loading =
                    isSubmitting &&
                    activeIntent === "single" &&
                    activeProductId === item.id;
                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          <span className={`rp-prod-avatar ${item.isOptimized ? "ready" : ""}`}>
                            {(item.title || "P").slice(0, 1).toUpperCase()}
                          </span>
                          <div>
                            <div style={{ fontWeight: 600, color: "#0f172a" }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: 11, color: "#94a3b8" }}>
                              /products/{item.handle}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div style={{ width: 110 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                            <span>{item.geoScore}</span>
                            <span style={{ color: "#94a3b8", fontWeight: 400 }}>/100</span>
                          </div>
                          <div style={{ height: 5, background: "#f1f5f9", borderRadius: 99, overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${item.geoScore}%`,
                                height: "100%",
                                background:
                                  item.geoScore >= 80
                                    ? "#10b981"
                                    : item.geoScore >= 50
                                      ? "#f59e0b"
                                      : "#ef4444",
                                borderRadius: 99,
                              }}
                            />
                          </div>
                        </div>
                        {item.schemaScoreBefore !== null && item.schemaScoreAfter !== null && item.lastOptimizedAt && (
                          <small style={{ display: "block", marginTop: 6 }}>
                            {zh ? "最近写入结构化数据前后" : "Last schema write"}<br />
                            {item.schemaScoreBefore} → {item.schemaScoreAfter} · {item.lastOptimizedAt.slice(0, 10)} UTC
                          </small>
                        )}
                      </td>

                      <td>
                        {item.isOptimized ? (
                          <span className="rp-pill rp-pill-green">{t.schemaActive}</span>
                        ) : (
                          <span className="rp-pill rp-pill-amber">{t.notOptimized}</span>
                        )}
                      </td>

                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          {item.imageAltText ? (
                            <span className="rp-pill rp-pill-green" title={item.imageAltText}>
                              {t.imageReady}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="rp-btn-secondary rp-btn-sm"
                              disabled={!remaining || isSubmitting}
                              onClick={() => handleFixImage(item.id)}
                            >
                              {isSubmitting &&
                              activeIntent === "fix_image" &&
                              activeProductId === item.id
                                ? t.fixing
                                : t.fixImage}
                            </button>
                          )}
                          <Link
                            to={`/app/studio?productId=${encodeURIComponent(item.id)}`}
                            className="rp-btn-secondary rp-btn-sm"
                            style={{ textDecoration: "none" }}
                          >
                            {uiLocale === "zh" ? "🎨 模板换图" : "🎨 Studio"}
                          </Link>
                        </div>
                      </td>

                      <td style={{ maxWidth: 260, color: "#64748b", fontSize: 12 }}>
                        {item.issues.length > 0 ? (
                          <span>
                            {item.issues[0]}
                            {item.issues.length > 1
                              ? ` (+${item.issues.length - 1})`
                              : ""}
                          </span>
                        ) : (
                          <span style={{ color: "#059669", fontWeight: 500 }}>
                            {t.readyForAi}
                          </span>
                        )}
                      </td>

                      <td style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 8 }}>
                          {item.isOptimized && item.schemaJsonLd && (
                            <button
                              type="button"
                              className="rp-btn-secondary rp-btn-sm"
                              onClick={() => setPreviewItem(item)}
                            >
                              {t.preview}
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${
                              item.isOptimized ? "rp-btn-secondary" : "rp-btn-primary"
                            } rp-btn-sm`}
                            disabled={!remaining || isSubmitting}
                            onClick={() => handleOptimize(item.id)}
                          >
                            {loading
                              ? t.running
                              : item.isOptimized
                                ? t.reOptimize
                                : t.optimize}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {(data.hasNextPage || data.isPaginated) && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "12px 16px",
              borderTop: "1px solid #e2e8f0",
              background: "#f8fafc",
            }}
          >
            <div style={{ fontSize: 12, color: "#64748b" }}>
              {uiLocale === "zh"
                ? `当前页展示 ${data.products.length} 个商品`
                : `Showing ${data.products.length} products on this page`}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {data.isPaginated && (
                <Link to="/app" className="rp-btn-secondary rp-btn-sm" style={{ textDecoration: "none" }}>
                  {uiLocale === "zh" ? "← 返回第 1 页" : "← First Page"}
                </Link>
              )}
              {data.hasNextPage && data.endCursor && (
                <Link
                  to={`/app?after=${encodeURIComponent(data.endCursor)}`}
                  className="rp-btn-primary rp-btn-sm"
                  style={{ textDecoration: "none" }}
                >
                  {uiLocale === "zh" ? "下一页 (50 个商品) →" : "Next 50 Products →"}
                </Link>
              )}
            </div>
          </div>
        )}
      </div>

      {/* AI 优化结果预览弹窗 */}
      <Modal
        size="large"
        open={Boolean(previewItem)}
        onClose={() => {
          setPreviewItem(null);
          setCopied(false);
        }}
        title={previewItem ? `AI GEO Preview: ${previewItem.title}` : ""}
        primaryAction={{
          content: copied ? "Copied!" : "Copy JSON-LD",
          onAction: handleCopySchema,
        }}
        secondaryActions={[
          {
            content: "Close",
            onAction: () => {
              setPreviewItem(null);
              setCopied(false);
            },
          },
        ]}
      >
        <Modal.Section>
          {previewItem && (
            <BlockStack gap="400">
              <BlockStack gap="100">
                <Text as="h3" variant="headingSm">
                  AI Shopping Summary
                </Text>
                <Box padding="300" background="bg-surface-secondary" borderRadius="200">
                  <Text as="p" variant="bodyMd">
                    {previewItem.aiSummary || "N/A"}
                  </Text>
                </Box>
              </BlockStack>

              <Divider />

              <BlockStack gap="100">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Text as="h3" variant="headingSm">
                    Visual Search Image Alt-Text
                  </Text>
                  <span className={`rp-pill ${previewItem.imageAltText ? "rp-pill-green" : "rp-pill-amber"}`}>
                    {previewItem.imageAltText ? "✓ Synced to Image" : "Pending"}
                  </span>
                </div>
                <Box padding="300" background="bg-surface-secondary" borderRadius="200">
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    {previewItem.imageUrl ? (
                      <img
                        src={previewItem.imageUrl}
                        alt={previewItem.imageAltText || previewItem.title}
                        style={{
                          width: 96,
                          height: 96,
                          objectFit: "contain",
                          borderRadius: 10,
                          border: "1px solid #e2e8f0",
                          background: "#ffffff",
                          flexShrink: 0,
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: 96,
                          height: 96,
                          borderRadius: 10,
                          border: "1px dashed #cbd5e1",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 11,
                          color: "#94a3b8",
                          flexShrink: 0,
                        }}
                      >
                        No Image
                      </div>
                    )}
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <Text as="p" variant="bodySm">
                        {previewItem.imageAltText || "Click Re-Optimize to generate AI image alt text."}
                      </Text>
                      <div style={{ marginTop: 8 }}>
                        <Link
                          to={`/app/studio?productId=${encodeURIComponent(previewItem.id)}`}
                          className="rp-btn-secondary rp-btn-sm"
                          style={{ textDecoration: "none", display: "inline-block" }}
                        >
                          {uiLocale === "zh" ? "🎨 打开 AI 商品图工作室优化主图 →" : "🎨 Open in AI Image Studio →"}
                        </Link>
                      </div>
                    </div>
                  </div>
                </Box>
              </BlockStack>

              <Divider />

              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">
                  Generated FAQs ({previewItem.faqs.length})
                </Text>
                {previewItem.faqs.map((faq, idx) => (
                  <Box key={idx} padding="300" background="bg-surface-secondary" borderRadius="200">
                    <BlockStack gap="100">
                      <Text as="p" variant="bodyMd" fontWeight="semibold">
                        Q: {faq.question}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        A: {faq.answer}
                      </Text>
                    </BlockStack>
                  </Box>
                ))}
              </BlockStack>

              <Divider />

              <BlockStack gap="100">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <Text as="h3" variant="headingSm">
                    Injected JSON-LD Schema
                  </Text>
                  {(() => {
                    let schemaErrors = 0;
                    try {
                      const p = JSON.parse(previewItem.schemaJsonLd || "{}");
                      if (!p["@context"]) schemaErrors += 1;
                      if (!Array.isArray(p["@graph"]) || p["@graph"].length === 0) schemaErrors += 1;
                      if (!p["@graph"]?.[0]?.offers?.price) schemaErrors += 1;
                    } catch {
                      schemaErrors = 1;
                    }
                    return (
                      <span className={`rp-pill ${schemaErrors === 0 ? "rp-pill-green" : "rp-pill-red"}`}>
                        {schemaErrors === 0
                          ? "✓ Valid Schema.org JSON-LD (0 Errors)"
                          : `⚠ Invalid Schema (${schemaErrors} Error${schemaErrors > 1 ? "s" : ""})`}
                      </span>
                    );
                  })()}
                </div>
                <pre
                  style={{
                    background: "#0d1117",
                    color: "#e6edf3",
                    padding: "14px",
                    borderRadius: "10px",
                    overflowX: "auto",
                    fontSize: "11px",
                    maxHeight: "240px",
                  }}
                >
                  {previewItem.schemaJsonLd}
                </pre>
              </BlockStack>
            </BlockStack>
          )}
        </Modal.Section>
      </Modal>
    </div>
  );
}
