import { answerSignals, pricePairs } from "../services/answer-evidence";
import { priceDifference, priceWeek } from "../services/visibility";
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

  const overviewTime = new Date();
  const weekStart = new Date(overviewTime);
  weekStart.setUTCHours(0, 0, 0, 0);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const range = { gte: weekStart, lte: overviewTime };
  const [activity, closedWeek] = url.pathname.endsWith("/optimizer") ? [[], 0] as const : await Promise.all([
    prisma.priceObservation.findMany({ where: { shop, createdAt: range }, select: { createdAt: true, status: true } }),
    prisma.hallucinationAlert.count({ where: { shop, fixed: true, resolvedAt: range } }),
  ]);
  let alertsUnavailable = false;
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
        take: 1,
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
    alertsUnavailable = true;
  }

  const [ranks, answers, observations] = url.pathname.endsWith("/optimizer") ? [[], [], []] as const : await Promise.all([
    prisma.rankHistory.findMany({ where: { shop, createdAt: range, engine: { not: "google_aio" }, evidence: { not: null } },
      select: { rank: true, storeCited: true } }),
    prisma.answerSample.findMany({ where: { shop, createdAt: range }, select: { answer: true, target: true } }),
    prisma.priceObservation.findMany({ where: { shop, evidence: { not: null } }, orderBy: { createdAt: "desc" },
      take: 100, select: { evidence: true, createdAt: true, status: true } }),
  ]);
  const signals = answers.map(s => answerSignals(s.answer,s.target));
  return json({
    pairs: pricePairs([...observations]),
    metrics: [
      [ranks.filter(r => r.rank !== null).length,ranks.length],
      [signals.filter(s => s.mentioned).length,signals.length],
      [signals.filter(s => s.recommendationCue).length,signals.length],
      [ranks.filter(r => r.storeCited).length,ranks.filter(r => r.storeCited !== null).length],
    ],
    alertsUnavailable,
    shop,
    optimizer: url.pathname.endsWith("/optimizer"),
    startGuide: !settings.firstManualAt && !settings.firstSubscriptionAt,
    reviewUrl: (process.env.SHOPIFY_APP_REVIEW_URL || "").trim(),
    aiTraffic,
    watched: await prisma.watchTarget.count({ where: { shop, enabled: true } }),
    digestNextAt: settings.digestNextAt,
    closedWeek, week: priceWeek([...activity], overviewTime),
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
  const [guideProduct, chooseGuideProduct] = useState("");
  const [dismissed, dismiss] = useState(false);
  const guideKey = "rp_guide:" + data.shop;
  useEffect(() => {
    try { dismiss(localStorage.getItem(guideKey) === "done"); } catch { /* optional preference */ }
  }, [guideKey]);
  function toggleGuide(hide: boolean) {
    dismiss(hide);
    try { localStorage.setItem(guideKey, hide ? "done" : "show"); } catch { /* private browsing */ }
  }
  const selected = data.products.find(p => p.id === guideProduct) ?? data.products[0];
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [targetLanguage, setTargetLanguage] = useState(data.targetLanguage);
  const [brandVoice, setBrandVoice] = useState(data.brandVoice);
  const [autoOptimize, setAutoOptimize] = useState(data.autoOptimize);
  const [quickPrompt, setQuickPrompt] = useState(
    "best affordable snowboard for beginners"
  );
  const [uiLocale, setUiLocale] = useState<UiLocale>("en");
  const [reviewPromptDismissed, setReviewPromptDismissed] = useState(true);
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

  useEffect(() => {
    document.documentElement.lang = uiLocale === "zh" ? "zh-CN" : "en";
  }, [uiLocale]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("rp_review_prompt_dismissed");
      const dismissedRecently = Boolean(raw) && Date.now() - Number(raw) < 60 * 24 * 3600 * 1000;
      setReviewPromptDismissed(dismissedRecently);
    } catch {
      setReviewPromptDismissed(false);
    }
  }, []);

  const dismissReviewPrompt = () => {
    setReviewPromptDismissed(true);
    try {
      window.localStorage.setItem("rp_review_prompt_dismissed", String(Date.now()));
    } catch {
      // ignore storage failures
    }
  };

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
  const bands = [
    { label: zh ? "资料完善" : "High", range: "80–100", count: highCount, color: "#059669" },
    { label: zh ? "有待补充" : "Moderate", range: "50–79", count: midCount, color: "#d97706" },
    { label: zh ? "优先复查" : "Low", range: "0–49", count: lowCount, color: "#dc2626" },
  ];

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
          <svg className="rp-logo-mark" viewBox="0 0 40 40" aria-hidden="true">
            <path d="M9 28V12h11a6 6 0 0 1 0 12h-3l8 7M15 19h6" fill="none" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"/>
            <circle cx="30" cy="10" r="3" fill="#a4f4d7"/>
          </svg>
          <div>
            <div className="rp-identity">
              <h1>{data.optimizer ? (zh ? "商品优化" : "Product Optimizer") : t.appTitle}</h1>
              <Link to="/app/billing">{data.plan} →</Link>
            </div>
            <small>{data.shop}</small>
          </div>
        </div>
        <div className="rp-tools">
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
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <rect x="2" y="2" width="16" height="16" rx="4"/><circle cx="7" cy="7" r="1.4"/><path d="m3 16 5-5 3 3 4-5 3 4"/>
            </svg>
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

      <nav className="rp-shortcuts" aria-label={zh ? "常用功能" : "Quick access"}>
        {[
          ["/app/price-guard", zh ? "报价监控" : "Price Guard", "M12 3 4 6v6q0 5 8 9 8-4 8-9V6z M9 12l2 2 4-5"],
          ["/app/citation", zh ? "AI 可见度" : "AI Visibility", "M2 12Q12-3 22 12 12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
          ["/app/competitors", zh ? "竞品分析" : "Competitors", "M4 19V9h4v10zM10 19V4h4v15zM16 19v-7h4v7z"],
          data.optimizer ? ["/app", zh ? "返回总览" : "Overview", "M4 12h16M11 5l-7 7 7 7"] :
            ["/app/optimizer", zh ? "商品优化" : "Optimizer", "M12 3l9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M7 6l9 5"],
          ["/app/reports", zh ? "报告中心" : "Reports", "M4 4v16h16M7 15l4-5 3 2 6-7M16 5h4v4"],
          ["/app/billing", zh ? "设置与订阅" : "Settings & billing", "M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0"],
        ].map(([to,label,path]) => <Link key={to} to={to}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d={path}/></svg>{label}
        </Link>)}
      </nav>

      {!data.optimizer && <>
      <section className="rp-radar">
        <svg className="rp-radar-art" viewBox="0 0 780 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {Array.from({length: 24}, (_,i) => <ellipse key={i} cx="500" cy="142" rx={124+i*11} ry={60+i*6} transform={"rotate(" + (-38+i*1.45) + " 500 142)"}/>)}
        </svg>
        <div className="rp-radar-copy">
          <span className="rp-eyebrow">{zh ? "AI 报价监控" : "Price Guard"}</span>
          <h2>{data.alertsUnavailable ? (zh ? "无法读取报价提醒" : "Price alerts unavailable") :
            data.openPriceAlertsCount ? (zh ? data.openPriceAlertsCount + " 条报价待复查" :
            data.openPriceAlertsCount + (data.openPriceAlertsCount === 1 ? " price needs review" : " prices need review")) :
            data.watched ? (zh ? "暂无待处理的错价" : "No open price alerts") : (zh ? "AI 报对了你的商品价格吗？" : "Is AI quoting the right price?")}</h2>
          <p>{data.openPriceAlertsCount ? (zh ? "核对原始回答和引用来源，修正后安排复测。" : "Inspect the original quote and its sources, then schedule a recheck.") :
            (zh ? "核对相同商品规格和市场下的店铺售价与 AI 报价。" : "Compare your Shopify offer with an AI quote for the same variant and market.")}</p>
          <div className="rp-radar-actions">
            <Link to={data.openPriceAlertsCount ? "/app/price-guard#open-offers" : "/app/price-guard"}>
              {data.openPriceAlertsCount ? (zh ? "复查报价" : "Review prices") : (zh ? "核对报价" : "Check a price")} →</Link>
            <Link to="/app/reports">{zh ? "查看效果报告" : "View impact"} ↗</Link>
          </div>
        </div>
        {data.openPriceAlerts.map(alert => <div key={alert.id} className="rp-quote">
          <div><b>{zh ? "最近的未解决提醒" : "Latest open alert"}</b><span>{alert.engine}</span></div>
          <h3>{alert.productTitle}</h3>
          <div className="rp-compare">
            <div>Shopify<strong>{alert.verifiedValue}</strong></div>
            <div>{zh ? "AI 报价" : "AI quote"}<strong>{alert.aiClaimedValue}</strong></div>
          </div>
          <p>{zh ? "报价差异" : "Difference"} <b>{priceDifference(alert.verifiedValue, alert.aiClaimedValue) ?? (zh ? "需核对" : "Review required")}</b></p>
        </div>)}
        {!data.openPriceAlerts.length && <div className="rp-quote">
          <div><b>{zh ? "监控范围" : "Monitoring coverage"}</b><span>Shopify</span></div>
          <h3>{data.watched} {zh ? "个监控中的报价" : data.watched === 1 ? "monitored offer" : "monitored offers"}</h3>
          <p>{zh ? "近 7 天复查关闭" : "Verified closed · 7 days"} <b>{data.closedWeek}</b></p>
        </div>}
      </section>
      <section className="rp-proof">
        <header><strong>{zh ? "买家问题表现 · 近 7 天" : "Buyer questions · Last 7 days"}</strong>
          <Link to="/app/citation">{zh ? "检测问题" : "Test a question"} →</Link></header>
        <div>{data.metrics.map(([hits,total],i) => <Link key={i} to={i === 3 ? "/app/reports" : "/app/citation"}>
          <span>{(zh ? ["前十入选","自然回答提及","自然回答推荐措辞","榜单引用官网"] :
            ["Top 10 inclusion","Natural mentions","Recommendation wording","Shortlist citations"])[i]}</span>
          <strong>{total ? Math.round(100*hits/total)+"%" : "—"}</strong>
          <small>{total ? hits+" / "+total : zh ? "暂无有效样本" : "No samples"}</small>
          <i><b style={{width:(total ? 100*hits/total : 0)+"%"}}/></i>
        </Link>)}</div>
        <small>{zh ? "按检测次数统计。推荐措辞只识别部分中英文句式，引用率排除证据不足的榜单。" :
          "Per check. Wording uses English and Chinese phrase matching. Citation rates exclude missing evidence."}</small>
      </section>
      {data.pairs.length > 0 && <section className="rp-proof">
        <header><strong>{zh ? "复测时价格一致" : "Price matched on recheck"}</strong><Link to="/app/price-guard">Price Guard →</Link></header>
        {data.pairs.map((p,i) => <details key={i}><summary>{p.title} · {p.variant} · {p.country} · {p.provider} · {p.before.quote} → {p.current.quote}</summary>
          {[p.before,p.current].map((x,j) => <article key={j}>
            <strong>{x.date.slice(0,16)} UTC · Shopify {x.actual} · AI {x.quote}</strong>
            <p>{x.answer}</p>
            {x.links.filter(url => /^https?:\/\//i.test(url)).map(link => <a key={link} href={link} target="_blank" rel="noreferrer">{link} </a>)}
          </article>)}</details>)}
      </section>}
      {data.startGuide && !dismissed && selected && <section className="rp-guide">
        <div className="rp-row">
          <h2 className="rp-heading">{zh ? "第一次核价" : "Check your first product"}</h2>
          <button className="rp-btn-secondary rp-btn-sm" onClick={() => toggleGuide(true)}>{zh ? "稍后再说" : "Dismiss"}</button>
        </div>
        <p>{zh ? "1 选择商品 → 2 确认规格并运行检测 → 3 核对回答与来源" :
          "1 Choose a product → 2 Confirm the offer and run a check → 3 Review the answer and sources"}</p>
        <div className="rp-row">
          <select className="rp-search-input" aria-label={zh ? "选择首件商品" : "First product"} value={selected.id}
            onChange={e => chooseGuideProduct(e.target.value)}>
            {data.products.map(product => <option key={product.id} value={product.id}>{product.title}</option>)}
          </select>
          <Link className="rp-btn-primary" to={"/app/price-guard?product=" + encodeURIComponent(selected.id)}>
            {zh ? "下一步 · 核对规格" : "Next · Review offer"} →
          </Link>
        </div>
        <small>{zh ? "此步骤免费。手动运行单次 AI 核价消耗 1 次查询，不会自动修改商品。" :
          "Choosing a product is free. Running a single AI check uses one query and does not edit your product."}</small>
      </section>}
      {data.startGuide && dismissed && <button className="rp-btn-secondary rp-btn-sm" onClick={() => toggleGuide(false)}>
        {zh ? "显示首次核价引导" : "Show first check guide"}</button>}
      {Boolean(data.reviewUrl) &&
        data.optimizedCount > 0 &&
        !data.catalogFailed &&
        !reviewPromptDismissed && (
          <div className="rp-review-prompt">
            <div>
              <strong>{zh ? "RankPulse 帮到你了？" : "Finding RankPulse useful?"}</strong>
              <span>
                {zh
                  ? "留一条真实评价，帮更多独立站卖家发现 AI 搜索与价格错误问题。"
                  : "A short review helps other merchants find AI visibility and price issues sooner."}
              </span>
            </div>
            <div className="rp-review-actions">
              <a
                className="rp-btn-primary rp-btn-sm"
                href={data.reviewUrl}
                target="_blank"
                rel="noreferrer"
              >
                {zh ? "去写评价" : "Leave a review"}
              </a>
              <button
                type="button"
                className="rp-btn-secondary rp-btn-sm"
                onClick={dismissReviewPrompt}
              >
                {zh ? "稍后" : "Later"}
              </button>
            </div>
          </div>
        )}

      <div className="rp-overview">
        <div className="rp-pulse-stats">
          <a href="#product-audit" onClick={() => { setSelectedTab("all"); setSearchQuery(""); }}>
            <span>{zh ? "本页资料完整度" : "Page completeness"}</span>
            <strong>{data.catalogFailed ? "—" : summary.average ?? "—"}<small> / 100</small></strong>
            {summary.average !== null && !data.catalogFailed && <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle cx="24" cy="24" r="19" stroke="#e8e9f5"/><circle cx="24" cy="24" r="19" stroke="#6652e8"
                pathLength="100" strokeDasharray={summary.average + " 100"} transform="rotate(-90 24 24)"/>
            </svg>}
          </a>
          <a href="#product-audit" onClick={() => { setSelectedTab("all"); setSearchQuery(""); }}>
            <span>{zh ? "本页需复查商品" : "Review on this page"}</span>
            <strong>{data.catalogFailed ? "—" : priorities.length}<small> / {data.products.length}</small></strong>
          </a>
          <Link to="/app/price-guard"><span>{zh ? "监控中的报价" : "Monitored offers"}</span><strong>{data.watched}</strong></Link>
          <Link to="/app/reports"><span>{zh ? "近 7 天复查关闭" : "Verified closed · 7d"}</span><strong>{data.closedWeek}</strong></Link>
        </div>
        <div className="rp-worklist">
          <section>
            <h2>{zh ? "优先处理" : "Review first"}</h2>
            {priorities.slice(0, 3).map(product => (
              <a className="rp-task" key={product.id} href="#product-audit" onClick={() => {
                setSelectedTab("all"); setSearchQuery(product.title);
              }}>
                <b>{product.geoScore}</b>
                <span>{product.title}<small>{product.priceStale ? (zh ? "价格待更新" : "Price needs a refresh") : product.issues[0]}</small></span>
                <span aria-hidden="true">→</span>
              </a>
            ))}
            {!priorities.length && <p>{data.catalogFailed || !data.products.length ?
              (zh ? "暂无诊断数据" : "No audit data available") : (zh ? "本页未发现待处理问题" : "No issues detected on this page")}</p>}
            {summary.issues.length > 0 && <details>
              <summary>{zh ? "常见问题及影响商品数" : "Top issues by affected products"}</summary>
              <ul>{summary.issues.map(([issue, count]) => <li key={issue}>{count} × {issue}</li>)}</ul>
            </details>}
          </section>
          <section className="rp-week">
            <div className="rp-row"><h2>{zh ? "报价检测" : "Price checks"} · {data.week.total}</h2>
              <Link to="/app/reports">{zh ? "报告" : "Reports"} ↗</Link></div>
            <p>{zh ? "近 7 天 · UTC" : "Last 7 days · UTC"}</p>
            {data.week.total > 0 ? <>
              <div className="rp-week-bars">
                {data.week.days.map(d => <div key={d.date} tabIndex={0} role="img"
                  aria-label={d.date + " · " + (zh ? "一致 " : "Matched ") + d.match + (zh ? " · 异常 " : " · Mismatch ") + d.mismatch + (zh ? " · 未确认 " : " · Unknown ") + d.unknown}>
                  <span className="rp-week-tip" aria-hidden="true">{d.date} · {zh ? "一致" : "Matched"} {d.match} · {zh ? "异常" : "Mismatch"} {d.mismatch} · {zh ? "未确认" : "Unknown"} {d.unknown}</span>
                  <b>{d.match + d.mismatch + d.unknown}</b>
                  <div>{[d.match,d.mismatch,d.unknown].map((value,i) => <i key={i} style={{ height: (100 * value / data.week.peak) + "%" }}/>)}</div>
                  <small>{d.date}</small>
                </div>)}
              </div>
              <div className="rp-week-key"><span>{zh ? "一致" : "Matched"}</span><span>{zh ? "异常" : "Mismatch"}</span><span>{zh ? "未确认" : "Unknown"}</span></div>
            </> : <div className="rp-week-empty">
              <p>{zh ? "近 7 天还没有报价检测。完成检测后，这里将按天显示结果。" : "No checks in the last seven days. Run a price check to start tracking matches and discrepancies."}</p>
              <Link to="/app/price-guard">{zh ? "核对报价" : "Check a price"} →</Link>
            </div>}
          </section>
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
      </div>

      </>}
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
      {!data.optimizer && <>
      <div className="rp-attribution">
        <div className="rp-attribution-main">
          <span className="rp-pill rp-pill-green">
            {uiLocale === "zh" ? "AI 引流页面事件 (30天)" : "AI-Referred Page Events (30d)"}:{" "}
            {data.aiTraffic.total}
          </span>
          <span className="rp-pill rp-pill-blue">
            {uiLocale === "zh" ? "AI 爬虫抓取 (30天)" : "AI Crawler Hits (30d)"}:{" "}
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
            {uiLocale === "zh" ? "主题支持 GA4 和 AI 来源标记" : "GA4 & cart tagging via theme embed"}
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
            {uiLocale === "zh" ? "解锁分渠道统计 →" : "Unlock breakdown →"}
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
            <span style={{ fontSize: 13, color: "#64748b" }}>/ 100</span>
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
            <span style={{ fontSize: 13, color: "#64748b" }}>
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

      {/* 双栏数据可视化 */}
      <div className="rp-analytics-grid">
        <section className="rp-panel">
          <h2 className="rp-heading">{t.distTitle}</h2>
          <p className="rp-hint">{zh ? "按当前页商品的资料完整度分组" : "Product data completeness on this page"}</p>
          <div className="rp-distribution">
            <div className="rp-donut">
              <svg viewBox="0 0 120 120" fill="none" strokeWidth="13" aria-hidden="true">
                <circle cx="60" cy="60" r="50" stroke="#eeeef7" />
                {bands.map((band, i) => band.count > 0 && (
                  <circle key={band.range} cx="60" cy="60" r="50" pathLength="100" stroke={band.color}
                    strokeDasharray={100 * band.count / data.products.length + " 100"}
                    strokeDashoffset={-100 * bands.slice(0, i).reduce((n, b) => n + b.count, 0) / data.products.length}
                    transform="rotate(-90 60 60)" />
                ))}
              </svg>
              <strong>{data.products.length}</strong>{zh ? "件商品" : "Products"}
            </div>
            <ul>{bands.map(band => (
              <li key={band.range}>
                <i style={{ background: band.color }} />{band.label} <small>{band.range}</small>
                <b>{band.count}</b>
              </li>
            ))}</ul>
          </div>
        </section>

        <div className="rp-panel">
          <h2 className="rp-heading">{t.engineTitle}</h2>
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
                  color: "#059669",
                },
                {
                  name: uiLocale === "zh" ? "买家 FAQPage 覆盖率" : "Buyer FAQPage Coverage",
                  pct: faqPct,
                  color: "#2563eb",
                },
                {
                  name: uiLocale === "zh" ? "图片视觉 Alt-Text 覆盖率" : "Image Alt-Text Coverage",
                  pct: altPct,
                  color: "#5142c5",
                },
                {
                  name: uiLocale === "zh" ? "llms.txt 目录发布状态" : "Hosted llms.txt Endpoint",
                  pct: data.hasLlmsTxt ? 100 : 0,
                  color: data.hasLlmsTxt ? "#059669" : "#64748b",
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
            className="rp-dark-cta"
          >
            {t.citationBtn}
          </Link>
        </div>
      </div>

      </>}
      <div id="preferences" />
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
      <div className="rp-table-card" id="product-audit">
        <div className="rp-row rp-inventory">
          <h2 className="rp-heading">{zh ? "商品诊断" : "Product audit"}</h2>
          <span>{filteredProducts.length} / {data.products.length} {zh ? "件商品" : "products on this page"}</span>
        </div>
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
              className="rp-search-input" aria-label={t.searchPlaceholder}
              placeholder={t.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="rp-table" aria-label={zh ? "商品诊断" : "Product audit"}>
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
                      <td data-label={t.colProduct}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                          {item.imageUrl ? (
                            <img className="rp-thumbnail" src={item.imageUrl} alt="" loading="lazy" width="42" height="42" />
                          ) : <span className={`rp-prod-avatar ${item.isOptimized ? "ready" : ""}`}>
                            {(item.title || "P").slice(0, 1).toUpperCase()}
                          </span>}
                          <div>
                            <div style={{ fontWeight: 600, color: "#0f172a" }}>
                              {item.title}
                            </div>
                            <div style={{ fontSize: 11, color: "#64748b" }}>
                              /products/{item.handle}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td data-label={t.colScore}>
                        <div style={{ width: 110 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                            <span>{item.geoScore}</span>
                            <span style={{ color: "#64748b", fontWeight: 400 }}>/100</span>
                          </div>
                          <div style={{ height: 5, background: "#f1f5f9", borderRadius: 99, overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${item.geoScore}%`,
                                height: "100%",
                                background:
                                  item.geoScore >= 80
                                    ? "#059669"
                                    : item.geoScore >= 50
                                      ? "#d97706"
                                      : "#dc2626",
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

                      <td data-label={t.colSchema}>
                        {item.isOptimized ? (
                          <span className="rp-pill rp-pill-green">{t.schemaActive}</span>
                        ) : (
                          <span className="rp-pill rp-pill-amber">{t.notOptimized}</span>
                        )}
                      </td>

                      <td data-label={t.colImageSeo}>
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
                            {uiLocale === "zh" ? "图片工作室" : "Studio →"}
                          </Link>
                        </div>
                      </td>

                      <td data-label={t.colDiagnosis} style={{ maxWidth: 260, color: "#64748b", fontSize: 12 }}>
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

                      <td data-label={t.colActions} style={{ textAlign: "right" }}>
                        <div style={{ display: "inline-flex", flexWrap: "wrap", gap: 8 }}>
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
                <Link to={data.optimizer ? "/app/optimizer" : "/app"} className="rp-btn-secondary rp-btn-sm" style={{ textDecoration: "none" }}>
                  {uiLocale === "zh" ? "← 返回第 1 页" : "← First Page"}
                </Link>
              )}
              {data.hasNextPage && data.endCursor && (
                <Link
                  to={(data.optimizer ? "/app/optimizer" : "/app") + "?after=" + encodeURIComponent(data.endCursor)}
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
                          color: "#64748b",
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
