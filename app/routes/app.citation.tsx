import { citationGaps } from "../services/recommendation-share";
import { SettingsBar } from "../components/SettingsBar";
import { answerSignals, sourceKind } from "../services/answer-evidence";
import { priceDifference, storeCitation } from "../services/visibility";
import { rankOutcomes } from "../services/rank-insights";
import type { loader as gapLoader } from "./app.catalog-gaps";
import { CatalogGaps } from "../components/CatalogGaps";
import { rankWritingFocus } from "../services/catalog-gaps";
import { RecommendationShare } from "../components/RecommendationShare";
import { captureBrands, namesTarget, recommendationShare } from "../services/recommendation-share";
import { saveQuery } from "../services/saved-search";
import { rankEngines, rankIntervalHours } from "../services/rank-watch.server";
import { BuyerQuestions } from "../components/BuyerQuestions";
import { searchOpportunities } from "../services/search-opportunities";
import { markOnce } from "../services/merchant-metrics";
import { rankSeries } from "../services/dashboard";
import { useAppBridge } from "@shopify/app-bridge-react";
import { OfferCheck, citationLabel } from "../components/OfferCheck";
import { readOffer } from "../services/variant-pricing.server";
import { recordPriceAudit } from "../services/price-alert.server";
import { useEffect, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useFetcher,
  useSubmit,
} from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  Page,
  Select,
  ProgressBar,
  Text,
  TextField,
} from "@shopify/polaris";
import { AI_QUERY_LIMITS, authenticate, getMonthlyShopSettings, PLAN_LIMITS, RANK_HISTORY_LIMITS } from "../shopify.server";
import prisma from "../db.server";
import {
  auditAiHallucination,
  checkLiveAiRank,
  generateGeoOptimization,
  simulateAiCitation,
  type CitationEngine,
  type CitationSimulationResult,
  type HallucinationAuditResult,
  type LiveAiRankResult,
} from "../services/llm-optimizer.server";
import {
  auditProductGeo,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import {
  fetchShopifyProductById,
  fetchShopifyProductsPage,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";

function alertLinks(raw?: string): string[] {
  try {
    const links: unknown = JSON.parse(raw || "[]");
    return Array.isArray(links) ? links.filter(x => typeof x === "string" && /^https?:\/\//i.test(x)).slice(0, 8) : [];
  } catch { return []; }
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const view = url.pathname.endsWith("/price-guard") ? "price" :
    url.pathname.endsWith("/competitors") ? "competitors" : "rank";
  const requestedProduct = url.searchParams.get("product");
  const requestedQuery = url.searchParams.get("q")?.trim();
  const count = await prisma.productGeoRecord.count({ where: { shop } });
  const optimizedCount = await prisma.productGeoRecord.count({
    where: { shop, isOptimized: true },
  });
  const settings = await getMonthlyShopSettings(shop);
  const searches = await prisma.rankWatch.findMany({
    where: { shop }, orderBy: { createdAt: "desc" },
    select: { id: true, keyword: true, brandOrDomain: true, engine: true, nextCheckAt: true,
      rank: true, previousRank: true, checkedAt: true, status: true, notifyEmail: true },
  });
  const watchlist = await prisma.watchTarget.findMany({
    where: { shop }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const historyLimit = RANK_HISTORY_LIMITS[settings.plan] ?? 3;
  let rankHistory: Array<{
    id: string;
    keyword: string;
    brandOrDomain: string;
    engine: string;
    rank: number | null;
    topCompetitor: string;
    sourcesJson: string | null; storeCited: boolean | null;
    recommendationsJson: string | null;
    createdAt: Date;
  }> = [];
  try {
    rankHistory = await prisma.rankHistory.findMany({
      where: { shop },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: historyLimit,
      select: { id: true, keyword: true, brandOrDomain: true, engine: true, rank: true, topCompetitor: true,
        sourcesJson: true, storeCited: true, recommendationsJson: true, createdAt: true },
    });
  } catch (histErr) {
    console.error("rankHistory query skipped:", histErr);
  }

  const candidates = rankHistory.length ? await prisma.productGeoRecord.findMany({
    where: { shop }, orderBy: [{ updatedAt: "desc" }, { productId: "asc" }], take: 250,
    select: { productId: true, title: true, handle: true, priceStale: true, issuesJson: true, geoScore: true },
  }) : [];
  const updates = rankHistory.length ? await prisma.productGeoRecord.findMany({
    where: { shop, isOptimized: true, rankBaselineId: { in: rankHistory.map(row => row.id) } },
    orderBy: { lastOptimizedAt: "desc" }, take: 5,
    select: { title: true, productId: true, rankBaselineId: true, lastOptimizedAt: true },
  }) : [];
  const opportunities = searchOpportunities(rankSeries(rankHistory), candidates);

  const storeProducts = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: { geoScore: "desc" },
    take: 30,
    select: { productId: true, title: true },
  });

  if (view === "price" && requestedProduct && !storeProducts.some(p => p.productId === requestedProduct)) {
    const requested = await prisma.productGeoRecord.findFirst({
      where: { shop, productId: requestedProduct }, select: { productId: true, title: true },
    });
    if (requested) storeProducts.unshift(requested);
  }
  let recentAlerts: Array<{
    id: string;
    productId: string;
    variantId?: string;
    country?: string;
    variantLabel?: string;
    productTitle: string;
    engine: string;
    errorType: string;
    recheckAt?: Date | null; resolvedAt?: Date | null; checkedAt?: Date | null;
    rawAnswer?: string; citationsJson?: string;
    aiClaimedValue: string;
    verifiedValue: string;
    fixed: boolean;
    createdAt: Date;
  }> = [];
  try {
    if (view === "price") recentAlerts = await prisma.hallucinationAlert.findMany({
      where: { shop },
      orderBy: [{ fixed: "asc" }, { createdAt: "desc" }],
      take: 12,
      select: {
        id: true,
        productId: true,
        variantId: true, country: true, variantLabel: true,
        productTitle: true,
        engine: true,
        errorType: true,
        rawAnswer: true, citationsJson: true, recheckAt: true, resolvedAt: true, checkedAt: true,
        aiClaimedValue: true,
        verifiedValue: true,
        fixed: true,
        createdAt: true,
      },
    });
  } catch {
    try {
      const legacy = await prisma.hallucinationAlert.findMany({
        where: { shop },
        orderBy: [{ fixed: "asc" }, { createdAt: "desc" }],
        take: 12,
        select: {
          id: true,
          productTitle: true,
          engine: true,
          errorType: true,
          aiClaimedValue: true,
          verifiedValue: true,
          fixed: true,
          createdAt: true,
        },
      });
      recentAlerts = legacy.map((a) => ({ ...a, productId: "" }));
    } catch (alertErr) {
      console.error("hallucinationAlert query skipped:", alertErr);
    }
  }

  // 轻量检测并解析 Shopify Spring '26 Agentic Storefronts UCP Manifest (/.well-known/ucp)
  let ucpReady = false;
  try {
    if (view === "price") {
    const ucpRes = await fetch(`https://${shop}/.well-known/ucp`, {
      method: "GET",
      signal: AbortSignal.timeout(1500),
    });
    if (ucpRes.ok) {
      const parsedUcp = (await ucpRes.json()) as Record<string, unknown>;
      ucpReady = Boolean(parsedUcp && typeof parsedUcp === "object" && Object.keys(parsedUcp).length > 0);
    }
    }
  } catch {
    ucpReady = false;
  }

  return json({
    shop,
    view,
    official: settings.primaryDomain || shop,
    samples: await prisma.answerSample.findMany({ where: { shop }, orderBy: { createdAt: "desc" }, take: Math.min(historyLimit, 10) }),
    selectedProduct: storeProducts.find(p => p.productId === requestedProduct)?.productId,
    plan: settings.plan,
    watchlist,
    searches: searches.map(({ notifyEmail, ...row }) => ({ ...row, emailEnabled: Boolean(notifyEmail) })),
    intervalHours: rankIntervalHours(),
    remainingQueries: Math.max(0, (AI_QUERY_LIMITS[settings.plan] ?? 5) - settings.aiQueryCount),
    weeklyReportEmail: settings.weeklyReportEmail,
    weeklyReportEnabled: settings.weeklyReportEnabled,
    historyLimit,
    count,
    optimizedCount,
    initialQuery: requestedQuery || opportunities[0]?.keyword || rankHistory[0]?.keyword || storeProducts[0]?.title || "",
    opportunities,
    outcomes: rankOutcomes(rankHistory, updates),
    gaps: view === "competitors" ? citationGaps(rankHistory) : [],
    shares: view === "competitors" ? recommendationShare(rankHistory) : [],
    storeProducts,
    ucpReady,
    recentAlerts: recentAlerts.map((a) => ({
      ...a,
      citations: alertLinks(a.citationsJson),
      createdAt: a.createdAt.toISOString(),
    })),
    hasOpenAi: Boolean(process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY),
    hasPerplexity: Boolean(process.env.PERPLEXITY_API_KEY || process.env.OPENROUTER_API_KEY),
    hasGemini: Boolean(process.env.OPENROUTER_API_KEY),
    hasClaude: Boolean(process.env.OPENROUTER_API_KEY),
    hasGoogleAio: Boolean(process.env.SERPAPI_API_KEY),
    rankHistory: rankHistory.map((h) => ({
      id: h.id,
      keyword: h.keyword,
      brandOrDomain: h.brandOrDomain,
      engine: h.engine,
      rank: h.rank,
      topCompetitor: h.topCompetitor,
      createdAt: h.createdAt.toISOString(),
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "simulate");
  const query = String(formData.get("query") || "").trim();
  const actionSettings = await getMonthlyShopSettings(shop);
  const primaryDomain = actionSettings.primaryDomain || shop;
  const engineRaw = String(formData.get("engine") || "chatgpt");
  const engine = (rankEngines as string[]).includes(engineRaw)
    ? (engineRaw as CitationEngine)
    : "chatgpt";

  const providers = {
      perplexity: process.env.PERPLEXITY_API_KEY || process.env.OPENROUTER_API_KEY,
      chatgpt: process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY,
      google_aio: process.env.SERPAPI_API_KEY, gemini: process.env.OPENROUTER_API_KEY,
      claude: process.env.OPENROUTER_API_KEY,
    };
  if (intent === "schedule_recheck" || intent === "cancel_recheck") {
    const id = String(formData.get("alertId") || "");
    const schedule = intent === "schedule_recheck";
    if (schedule && actionSettings.plan === "FREE") return json({ error: "Scheduled checks require a paid plan." }, 403);
    const alert = await prisma.hallucinationAlert.findFirst({ where: { id, shop, fixed: false, productId: { not: "" } } });
    if (!alert || (schedule && !providers[alert.engine as keyof typeof providers]))
      return json({ error: "Check the alert and engine availability." }, 400);
    const saved = await prisma.hallucinationAlert.updateMany({
      where: { id, shop, fixed: false, recheckAt: schedule ? null : { not: null } },
      data: { recheckAt: schedule ? new Date(Date.now() + 86400000) : null },
    });
    if (!saved.count) return json({ error: "Alert changed. Refresh and retry." }, 409);
    return json({ recheckScheduled: schedule });
  }
  if (intent === "search_save" || intent === "search_schedule") {
    const target = String(formData.get("brandOrDomain") || "").trim();
    if (!query || query.length > 400 || !target || target.length > 150 || engineRaw !== engine)
      return json({ error: "Enter a query (up to 400 characters), target (up to 150) and valid engine." }, 400);
    const schedule = intent === "search_schedule";
    if (schedule && actionSettings.plan === "FREE")
      return json({ error: "Scheduled checks require a paid plan." }, 403);
    if (schedule && (!providers[engine] || (process.env.CRON_SECRET?.trim().length ?? 0) < 8))
      return json({ error: "Scheduled checks are unavailable for this engine." }, 422);
    if (!await saveQuery(prisma, shop, query, target, engine, schedule ? rankIntervalHours() : undefined))
      return json({ error: "Remove a saved search before adding more (50 maximum)." }, 409);
    return json({ searchSaved: true });
  }
  if (intent.startsWith("search_")) {
    const where = { shop, id: String(formData.get("id") || "") };
    const item = await prisma.rankWatch.findFirst({ where });
    if (!item) return json({ error: "Saved search not found." }, 404);
    if (intent === "search_remove") await prisma.rankWatch.deleteMany({ where });
    else if (intent === "search_pause") await prisma.rankWatch.updateMany({
      where, data: { nextCheckAt: null, status: "SAVED", notifyEmail: "" },
    });
    else if (intent === "search_start") {
      if (actionSettings.plan === "FREE") return json({ error: "Scheduled checks require a paid plan." }, 403);
      if (!providers[item.engine as CitationEngine] || (process.env.CRON_SECRET?.trim().length ?? 0) < 8)
        return json({ error: "Scheduled checks are unavailable for this engine." }, 422);
      const next = item.checkedAt ? +item.checkedAt + rankIntervalHours() * 3600000 : Date.now();
      await prisma.rankWatch.updateMany({ where: { ...where, nextCheckAt: null },
        data: { nextCheckAt: new Date(Math.max(Date.now(), next)), status: "SCHEDULED" } });
    } else if (intent === "search_email_off") {
      await prisma.rankWatch.updateMany({ where, data: { notifyEmail: "" } });
    } else if (intent === "search_email_on") {
      if (actionSettings.plan === "FREE" || !item.nextCheckAt || !process.env.RESEND_API_KEY?.trim())
        return json({ error: "Email alerts require an active schedule and mail configuration." }, 422);
      const response = await admin.graphql("query RankRecipient { shop { email } }");
      const result = await response.json() as { data?: { shop?: { email?: string } }, errors?: unknown[] };
      const email = result.data?.shop?.email?.trim();
      if (result.errors?.length || !email || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))
        return json({ error: "Unable to verify the Shopify store email." }, 422);
      await prisma.rankWatch.updateMany({ where: { ...where, nextCheckAt: { not: null } }, data: { notifyEmail: email } });
    } else return json({ error: "Unknown saved search action." }, 400);
    return json({ searchChanged: true });
  }

  if (intent === "watch_add") {
    if (actionSettings.plan === "FREE") return json({ error: "Scheduled checks require a paid plan." }, { status: 403 });
    if (!providers[engine]) return json({ error: "Select a configured search engine for scheduled checks." }, { status: 422 });
    const productId = String(formData.get("productId") || "");
    const variantId = String(formData.get("variantId") || "");
    const country = String(formData.get("country") || "");
    if (!/^gid:\/\/shopify\/Product\/\d+$/.test(productId) || (country && !variantId) || engineRaw !== engine)
      return json({ error: "Select a valid product, market and engine." }, { status: 400 });
    try {
      const product = await fetchShopifyProductById(admin, productId);
      if (!product) return json({ error: "Product unavailable." }, { status: 404 });
      const offer = variantId ? await readOffer(admin, productId, variantId, country) : null;
      const key = { shop, productId, variantId, country, engine };
      const labels = { title: product.title, variantLabel: offer?.variantLabel ?? "" };
      await prisma.watchTarget.upsert({
        where: { shop_productId_variantId_country_engine: key },
        create: { ...key, ...labels }, update: { ...labels, enabled: true },
      });
      return json({ watchSaved: true });
    } catch (err) {
      if (err instanceof Response) throw err;
      return json({ error: "Could not save this offer. Refresh the selection and retry." }, { status: 422 });
    }
  }
  if (["watch_pause", "watch_resume", "watch_remove"].includes(intent)) {
    const where = { shop, id: String(formData.get("id") || "") };
    if (intent === "watch_resume" && actionSettings.plan === "FREE")
      return json({ error: "Scheduled checks require a paid plan." }, { status: 403 });
    if (intent === "watch_remove") await prisma.watchTarget.deleteMany({ where });
    else await prisma.watchTarget.updateMany({ where, data: { enabled: intent === "watch_resume" } });
    return json({ watchSaved: true });
  }

  if (intent === "alerts") {
    const enabled = formData.get("enabled") === "true";
    const email = String(formData.get("email") || "").trim();
    if (enabled && actionSettings.plan === "FREE") return json({ error: "Price alerts require a paid plan." }, { status: 403 });
    if (enabled && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      return json({ error: "Enter a valid email address." }, { status: 400 });
    await prisma.shopSettings.update({ where: { shop }, data: {
      weeklyReportEnabled: enabled, weeklyReportEmail: enabled ? email : "",
    } });
    return json({ alertsSaved: true });
  }

  const targets: Awaited<ReturnType<typeof fetchShopifyProductsPage>>["products"] = [];
  if (intent === "batch_hallucination_audit") {
    const page1 = await fetchShopifyProductsPage(admin, 50, null);
    let allProducts = [...page1.products];
    if (page1.hasNextPage && page1.endCursor) {
      const page2 = await fetchShopifyProductsPage(admin, 50, page1.endCursor);
      allProducts = [...allProducts, ...page2.products];
    }
    targets.push(...allProducts.sort((a,b) => Number(b.price) - Number(a.price)).slice(0, 3));
    if (!targets.length) return json({ error: "No products found." }, { status: 404 });
  }
  let selectedOffer: Awaited<ReturnType<typeof readOffer>> | undefined;
  if (intent === "hallucination_audit") {
    const variantId = String(formData.get("variantId") || "");
    const country = String(formData.get("country") || "");
    if (variantId || country) {
      try {
        selectedOffer = await readOffer(admin, String(formData.get("productId") || ""), variantId, country);
      } catch (err) {
        if (err instanceof Response) throw err;
        return json({ error: "Refresh the selected variant and price. No query used." }, { status: 422 });
      }
    }
  }
  const natural = intent === "live_rank" && formData.get("mode") === "natural";
  const runs = natural && formData.get("runs") === "3" ? 3 : 1;
  if (intent === "live_rank" && (query.length > 400 || String(formData.get("brandOrDomain") || "").length > 150 ||
    (natural && engine === "google_aio") || !query || !String(formData.get("brandOrDomain") || "").trim() || engine !== engineRaw))
    return json({ error: "Choose an engine and enter a query and tracking target. No query used." }, { status: 400 });
  const queryIntents = ["live_rank", "hallucination_audit", "batch_hallucination_audit", "simulate"];
  if (queryIntents.includes(intent)) {
    const maxQueries = AI_QUERY_LIMITS[actionSettings.plan] ?? 5;
    const costUnits = intent === "batch_hallucination_audit" ? targets.length : runs;
    const claimed = await prisma.shopSettings.updateMany({
      where: { shop, plan: actionSettings.plan, quotaResetAt: actionSettings.quotaResetAt, aiQueryCount: { lte: maxQueries - costUnits } },
      data: { aiQueryCount: { increment: costUnits } },
    });
    if (claimed.count === 0) {
      return json(
        {
          error: `You have reached your ${actionSettings.plan} plan AI query limit (${actionSettings.aiQueryCount}/${maxQueries}). Upgrade to Starter (50) or Pro (300) for more live checks.`,
        },
        { status: 403 }
      );
    }
  }

  if (intent === "batch_hallucination_audit") {
    const batchAudits: HallucinationAuditResult[] = [];
    let failedCount = 0;
    for (const target of targets) {
      try {
        const res = await auditAiHallucination({
          usageShop: shop,
          shopDomain: primaryDomain,
          engine,
          product: target,
        });
        await recordPriceAudit(shop, target.id, engine, res);
        batchAudits.push(res);
      } catch (err) {
        console.error(`Batch audit failed for ${target.title}:`, err);
        failedCount += 1;
      }
    }
    // 若部分 SKU 检测失败，自动退还对应扣除的额度
    if (failedCount > 0) {
      await prisma.shopSettings
        .update({
          where: { shop, quotaResetAt: actionSettings.quotaResetAt },
          data: { aiQueryCount: { decrement: failedCount } },
        })
        .catch(() => {});
    }
    if (batchAudits.length === 0) {
      return json(
        { error: "Live AI audit failed for all selected SKUs. Your credits were refunded." },
        { status: 500 }
      );
    }
    return json({ batchAudits });
  }

  if (intent === "hallucination_audit") {
    const productId = String(formData.get("productId") || "");
    try {
      const target = productId
        ? await fetchShopifyProductById(admin, productId)
        : null;
      if (!target) {
        await prisma.shopSettings
          .update({ where: { shop, quotaResetAt: actionSettings.quotaResetAt }, data: { aiQueryCount: { decrement: 1 } } })
          .catch(() => {});
        return json({ error: "Selected product not found (credit refunded)." }, { status: 404 });
      }
      const hallucinationAudit = await auditAiHallucination({
        usageShop: shop,
        shopDomain: primaryDomain,
        engine,
        product: selectedOffer ? { ...target, ...selectedOffer } : target,
      });
      await recordPriceAudit(shop, target.id, engine, hallucinationAudit);
      return json({ hallucinationAudit });
    } catch (err) {
      await prisma.shopSettings
        .update({
          where: { shop, quotaResetAt: actionSettings.quotaResetAt },
          data: { aiQueryCount: { decrement: 1 } },
        })
        .catch(() => {});
      return json(
        { error: err instanceof Error ? err.message : "Live AI audit failed (credit refunded)." },
        { status: 500 }
      );
    }
  }

  if (intent === "live_rank") {
    if (!query) {
      await prisma.shopSettings
        .update({ where: { shop, quotaResetAt: actionSettings.quotaResetAt }, data: { aiQueryCount: { decrement: 1 } } })
        .catch(() => {});
      return json({ error: "Please enter a buyer search keyword." }, { status: 400 });
    }
    const brandOrDomain = String(formData.get("brandOrDomain") || shop).trim();
    if (natural) {
      const results = await Promise.allSettled(Array.from({ length: runs }, async () => {
        const result = await checkLiveAiRank({ natural, usageShop: shop, query, brandOrDomain, engine });
        if (!result.evidence) throw new Error("Missing answer evidence");
        const { answer, ...meta } = result.evidence;
        return prisma.answerSample.create({ data: { shop, question: query, target: brandOrDomain,
          engine, model: meta.model, answer, evidence: JSON.stringify({ ...meta, official: primaryDomain }) } });
      }));
      const saved = results.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
      if (saved.length < runs) {
        await prisma.shopSettings.updateMany({ where: { shop, quotaResetAt: actionSettings.quotaResetAt,
          aiQueryCount: { gte: runs - saved.length } }, data: { aiQueryCount: { decrement: runs - saved.length } } });
      }
      if (!saved.length) return json({ error: "No natural answers available. Please retry." }, { status: 502 });
      await prisma.answerSample.deleteMany({ where: { shop, createdAt: { lt: new Date(Date.now() - 180 * 86400000) } } }).catch(() => {});
      return json({ sampleId: saved[0].id, completed: saved.length, requested: runs,
        mentions: saved.filter(r => answerSignals(r.answer, r.target).mentioned).length });
    }
    try {
      const liveRank = await checkLiveAiRank({ usageShop: shop, query, brandOrDomain, engine });
      const savedCheck = await prisma.rankHistory.create({
        data: {
          shop,
          keyword: query,
          brandOrDomain,
          engine,
          rank: liveRank.yourRank,
          topCompetitor: liveRank.topResults[0]?.brand || "",
          sourcesJson: JSON.stringify(liveRank.citations),
          evidence: JSON.stringify(liveRank.evidence),
          storeCited: storeCitation(liveRank.evidence?.links ?? liveRank.citations, actionSettings.primaryDomain || shop),
          recommendationsJson: captureBrands(engine, brandOrDomain, liveRank.topResults),
        },
      });
      // 5% 抽样按 shop 清理 180 天前的旧排名历史（命中 (shop, createdAt) 复合索引）
      if (Math.random() < 0.05) {
        const cutoff = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000);
        prisma.rankHistory
          .deleteMany({ where: { shop, createdAt: { lt: cutoff } } })
          .catch(() => {});
      }
      return json({ query, liveRank, checkId: savedCheck.id, checkedEngine: engine });
    } catch (err) {
      await prisma.shopSettings
        .update({ where: { shop, quotaResetAt: actionSettings.quotaResetAt }, data: { aiQueryCount: { decrement: 1 } } })
        .catch(() => {});
      return json(
        { error: err instanceof Error ? err.message : String(err) },
        { status: 500 }
      );
    }
  }

  if (intent === "undo_fix") {
    const productId = String(formData.get("productId") || "").trim();
    const productTitle = String(formData.get("productTitle") || "").trim();
    const prevSummary = String(formData.get("aiSummary") || "");
    const prevFaqJson = String(formData.get("faqJson") || "[]");
    const prevSchemaJsonLd = String(formData.get("schemaJsonLd") || "");
    if (!productId || !prevSchemaJsonLd) {
      return json({ error: "Missing undo snapshot data." }, { status: 400 });
    }
    try {
      const parsedFaqs = JSON.parse(prevFaqJson || "[]") as Array<{ question: string; answer: string }>;
      await saveGeoSchemaMetafield(admin, productId, prevSchemaJsonLd, Array.isArray(parsedFaqs) ? parsedFaqs : []);
      await prisma.productGeoRecord.updateMany({
        where: { shop, productId },
        data: {
          aiSummary: prevSummary,
          faqJson: prevFaqJson,
          rankBaselineId: null,
          schemaJsonLd: prevSchemaJsonLd,
        },
      });
      return json({
        fixMessage: `Reverted "${productTitle || productId}" back to its previous JSON-LD & FAQ snapshot.`,
      });
    } catch (err) {
      return json(
        { error: `Undo failed: ${err instanceof Error ? err.message : "Unknown error"}` },
        { status: 500 }
      );
    }
  }

  if (intent === "apply_fix") {
    const productId = String(formData.get("productId") || "").trim();
    const productTitle = String(formData.get("productTitle") || "").trim();
    const missingSignals = String(formData.get("missingSignals") || "");
    const rankCheckId = String(formData.get("rankCheckId") || "");
    if (rankCheckId && (!productId || !await prisma.rankHistory.findFirst({
      where: { id: rankCheckId, shop, keyword: query, engine }, select: { id: true },
    }))) return json({ error: "Refresh the check and choose a product before updating." }, { status: 409 });

    const settings = await getMonthlyShopSettings(shop);
    const maxOpt = PLAN_LIMITS[settings.plan] ?? 5;
    const claimedOpt = await prisma.shopSettings.updateMany({
      where: { shop, optimizedCount: { lte: maxOpt - 1 } },
      data: { optimizedCount: { increment: 1 } },
    });
    if (claimedOpt.count === 0) {
      return json(
        {
          error: `You have reached your ${settings.plan} plan monthly optimization limit (${settings.optimizedCount}/${maxOpt}). Upgrade to continue.`,
        },
        { status: 403 }
      );
    }

    try {
      let target = productId
        ? await fetchShopifyProductById(admin, productId)
        : null;
      if (!productId && productTitle) {
        const matches = await prisma.productGeoRecord.findMany({
          take: 2,
          where: { shop, title: { equals: productTitle, mode: "insensitive" } },
          select: { productId: true },
        });
        if (matches.length === 1) {
          target = await fetchShopifyProductById(admin, matches[0].productId);
        }
      }

      if (!target) {
        await prisma.shopSettings
          .update({ where: { shop }, data: { optimizedCount: { decrement: 1 } } })
          .catch(() => {});
        return json(
          { error: "Target product could not be resolved; no metafield was modified." },
          { status: 404 }
        );
      }

    const existingRec = await prisma.productGeoRecord.findUnique({
      where: { shop_productId: { shop, productId: target.id } },
    });
    const preserveContext = existingRec?.aiSummary
      ? `\nExisting verified summary (PRESERVE all accurate price, specs, and strengths — ONLY enrich with missing signals, do NOT remove existing facts):\n${existingRec.aiSummary}\n`
      : "";

    const llmOutput = await generateGeoOptimization(target, {
      usageShop: shop,
      targetLanguage: settings.targetLanguage,
      brandVoice: settings.brandVoice,
      focusContext: rankCheckId ? rankWritingFocus(query) : `Verified Price: ${target.price} ${target.currencyCode}\nTarget Buyer Query: "${query}"\nMissing Signals to Add: ${missingSignals}${preserveContext}`,
    });

    const schemaJsonLd = buildProductJsonLd({
      shopDomain: primaryDomain,
      product: target,
      aiSummary: llmOutput.aiSummary,
      faqs: llmOutput.faqs,
    });

    await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd, llmOutput.faqs);
    const audit = auditProductGeo({ ...target, hasGeoMetafield: true });

    await prisma.productGeoRecord.upsert({
      where: { shop_productId: { shop, productId: target.id } },
      update: {
        schemaScoreBefore: auditProductGeo(target).score,
        schemaScoreAfter: audit.score,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: llmOutput.aiSummary,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        rankBaselineId: rankCheckId || null,
        lastOptimizedAt: new Date(),
      },
      create: {
        shop,
        productId: target.id,
        title: target.title,
        handle: target.handle,
        schemaScoreBefore: auditProductGeo(target).score,
        schemaScoreAfter: audit.score,
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: llmOutput.aiSummary,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        priceStale: false,
        rankBaselineId: rankCheckId || null,
        lastOptimizedAt: new Date(),
      },
    });

    await markOnce(prisma, shop, "firstManualAt");
    const undoSnapshot = existingRec?.schemaJsonLd
      ? {
          productId: target.id,
          productTitle: target.title,
          aiSummary: existingRec.aiSummary || "",
          faqJson: existingRec.faqJson || "[]",
          schemaJsonLd: existingRec.schemaJsonLd,
        }
      : null;

    // 诚实状态：此处仅应用了 Shopify Metafield 修复，不提前标为 fixed=true；需等待真实联网复查 PASS 后才自动标记已验证解决
    const skipSim = formData.get("skipSim") === "true";
    if (skipSim) {
      return json({
        fixMessage: rankCheckId ? "Updated JSON-LD and FAQs for " + target.title + ". Repeat the same check after the page is reindexed." : `Applied fix: synced verified price (${target.price} ${target.currencyCode}) & grounded JSON-LD/FAQs for "${target.title}". Run a live re-audit after search engines re-crawl to verify the external discrepancy is resolved.`,
        undoSnapshot,
      });
    }

    // 修复后自动重跑一次模拟，让老板立刻看到分数变化
    const products = await prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: { geoScore: "desc" },
      take: 25,
    });

    const updatedSim = await simulateAiCitation({
      usageShop: shop,
      query: query || `best ${target.title}`,
      shopDomain: primaryDomain,
      engine,
      products: products.map((p) => ({
        title: p.title,
        geoScore: p.geoScore,
        isOptimized: p.isOptimized,
        aiSummary: p.aiSummary,
        faqs: (() => {
          try {
            return JSON.parse(p.faqJson || "[]") as Array<{
              question: string;
              answer: string;
            }>;
          } catch {
            return [];
          }
        })(),
      })),
    });

      return json({
        query,
        result: updatedSim,
        fixMessage: `Applied targeted AI GEO fix to "${target.title}". Note: AI search caches typically take 48–72 hours to re-crawl and reflect updated prices/specs—we recommend re-checking after 48h.`,
        undoSnapshot,
      });
    } catch (fixErr) {
      await prisma.shopSettings
        .update({ where: { shop }, data: { optimizedCount: { decrement: 1 } } })
        .catch(() => {});
      return json(
        {
          error:
            fixErr instanceof Error
              ? `Auto-Fix failed (credit refunded): ${fixErr.message}`
              : "Auto-Fix failed (credit refunded).",
        },
        { status: 500 }
      );
    }
  }

  if (!query) {
    await prisma.shopSettings
      .update({ where: { shop, quotaResetAt: actionSettings.quotaResetAt }, data: { aiQueryCount: { decrement: 1 } } })
      .catch(() => {});
    return json({ error: "Please enter a buyer search query." }, { status: 400 });
  }

  const products = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: { geoScore: "desc" },
    take: 25,
  });

  try {
    const result = await simulateAiCitation({
      usageShop: shop,
      query,
      shopDomain: primaryDomain,
      engine,
      products: products.map((p) => ({
        title: p.title,
        geoScore: p.geoScore,
        isOptimized: p.isOptimized,
        aiSummary: p.aiSummary,
      })),
    });
    return json({ query, result });
  } catch (err) {
    await prisma.shopSettings
      .update({ where: { shop, quotaResetAt: actionSettings.quotaResetAt }, data: { aiQueryCount: { decrement: 1 } } })
      .catch(() => {});
    return json(
      { error: err instanceof Error ? err.message : "AI simulation failed (credit refunded)." },
      { status: 500 }
    );
  }
};

function auditLabel(audit: HallucinationAuditResult, zh: boolean) {
  const labels = {
    PASS: ["Price and currency match", "价格与币种一致"],
    PRICE_MISMATCH: ["Price mismatch", "价格不一致"],
    CURRENCY_MISMATCH: ["Currency mismatch", "币种不一致"],
    PRICE_NOT_FOUND: ["No price observed", "未找到报价"],
    CURRENCY_AMBIGUOUS: ["Currency unclear", "币种不明确"],
    INCONCLUSIVE: ["Needs verification", "证据不足，待核实"],
  };
  return labels[audit.status][zh ? 1 : 0];
}

function evidenceHint(audit: HallucinationAuditResult, zh: boolean) {
  const hints: Record<string, string[]> = {
    missing: ["No product page was cited. Repeat the check for a published product.", "未引用商品页，请确认商品已发布后复查。"],
    source: ["Check whether every citation matches the product, variant and market.", "请核对各条引用的商品、规格和市场。"],
    catalog: ["Verify the price in Shopify before retrying.", "请先确认 Shopify 中的价格有效。"],
    variant: ["Shopify lists a price range. Select a specific variant.", "Shopify 返回的是价格区间，请选择具体规格。"],
    multiple: ["The answer contains multiple prices. Check one offer at a time.", "回答包含多个价格，请逐个核对报价。"],
    terms: ["Check for a range, discount or payment terms before comparing.", "请先排查区间价、优惠条件或分期金额。"],
    amount: ["The amount format is unclear. Inspect the original answer.", "金额格式不明确，请核对原文。"],
    currency: ["Currency indicators conflict. Check the currency code on the product page.", "币种标记冲突，请核对商品页的币种代码。"],
    CURRENCY_AMBIGUOUS: ["The symbol alone cannot identify the currency.", "仅凭货币符号无法确定币种。"],
    PRICE_NOT_FOUND: ["Check that the product page displays a selling price.", "请确认商品页展示了实际售价。"],
  };
  return hints[audit.reason || audit.status]?.[zh ? 1 : 0] ?? "";
}

export default function CitationLabPage() {
  const data = useLoaderData<typeof loader>();
  const pricePage = data.view === "price";
  const competitors = data.view === "competitors";
  const engineChoices = [
    ["perplexity", "Perplexity", data.hasPerplexity, ""],
    ["chatgpt", "ChatGPT", data.hasOpenAi, ""],
    ["gemini", "Gemini", data.hasGemini, "OpenRouter"],
    ["claude", "Claude", data.hasClaude, "OpenRouter"],
    ["google_aio", "Google AI Overview", data.hasGoogleAio, "SerpApi"],
  ] as const;
  const [seriesKey, setSeriesKey] = useState("");
  const series = rankSeries(data.rankHistory);
  const current = series.find(group => group.key === seriesKey) ?? series[0];
  const checks = current?.checks ?? [];
  const rankLabel = (rank: number | null) => rank === null ? "—" : "#" + rank;
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const [alertEmail, setAlertEmail] = useState(data.weeklyReportEmail);
  const [alertsEnabled, setAlertsEnabled] = useState(data.weeklyReportEnabled);
  const [query, setQuery] = useState(data.initialQuery);
  const initialCheck = [...data.opportunities, ...data.rankHistory].find(row => row.keyword === data.initialQuery);
  const [brandOrDomain, setBrandOrDomain] = useState(initialCheck?.brandOrDomain || data.shop.replace(".myshopify.com", ""));
  const [answerMode, setAnswerMode] = useState<"quick" | "natural">("quick");
  const [sampleCount, setSampleCount] = useState(1);
  const [reviewName, setReviewName] = useState("");
  const [engine, setEngine] = useState<CitationEngine>((initialCheck?.engine as CitationEngine) || "perplexity");
  const namedQuestion = namesTarget(query, brandOrDomain);
  function reviewQuestion(keyword: string, target: string, provider: string) {
    setQuery(keyword);
    setBrandOrDomain(target);
    setEngine(provider as CitationEngine);
    document.getElementById("rank-check")?.scrollIntoView({ block: "center" });
  }
  const bridge = useAppBridge();
  const [picked, setPicked] = useState<{productId: string; title: string} | null>(null);
  const [rankPick, setRankPick] = useState<{ checkId: string; productId: string; title: string } | null>(null);
  const [rankPickerError, setRankPickerError] = useState(false);
  const [pickerError, setPickerError] = useState(false);
  const [auditProductId, setAuditProductId] = useState(
    data.selectedProduct || data.storeProducts[0]?.productId || ""
  );
  const [isZh, setIsZh] = useState(false);

  useEffect(() => {
    setIsZh(window.localStorage.getItem("rp_ui_locale") === "zh");
  }, []);
  const isSubmitting = navigation.state !== "idle";
  const activeIntent = navigation.formData?.get("intent");

  const handleRun = () => {
    const fd = new FormData();
    fd.append("intent", "simulate");
    fd.append("query", query);
    fd.append("engine", engine);
    submit(fd, { method: "post" });
  };

  const naturalSelected = engine !== "google_aio" && answerMode === "natural";
  const queryCost = naturalSelected ? sampleCount : 1;
  const handleCheckLiveRank = () => {
    const natural = naturalSelected;
    const runs = queryCost;
    if (natural) setReviewName("");
    const fd = new FormData();
    fd.append("intent", "live_rank");
    fd.append("runs", String(runs));
    if (natural) fd.append("mode", "natural");
    fd.append("query", query);
    fd.append("brandOrDomain", brandOrDomain);
    fd.append("engine", engine);
    submit(fd, { method: "post" });
  };

  const sim: CitationSimulationResult | null =
    actionData && "result" in actionData ? actionData.result : null;
  const liveRank: LiveAiRankResult | null =
    actionData && "liveRank" in actionData && actionData.checkedEngine === engine &&
    actionData.liveRank.query === query.trim() && actionData.liveRank.brandOrDomain === brandOrDomain.trim()
      ? actionData.liveRank : null;
  const resultCheck = actionData && "checkId" in actionData ? actionData : null;
  const selectedRankProduct = rankPick && resultCheck && rankPick.checkId === resultCheck.checkId ? rankPick : null;
  const gap = useFetcher<typeof gapLoader>();
  const pendingGap = gap.state !== "idle";
  const signals = !pendingGap && selectedRankProduct && gap.data?.productId === selectedRankProduct.productId
    && gap.data.checkId === selectedRankProduct.checkId ? gap.data.signals : null;
  function reviewRankProduct(item: NonNullable<typeof rankPick>) {
    setRankPick(item);
    setRankPickerError(false);
    gap.load("/app/catalog-gaps?" + new URLSearchParams({ productId: item.productId, checkId: item.checkId }));
  }

  const suggested = data.opportunities.find(o => o.keyword === liveRank?.query &&
    o.brandOrDomain === liveRank.brandOrDomain && o.engine === resultCheck?.checkedEngine);
  const hallucinationAudit: HallucinationAuditResult | null =
    actionData && "hallucinationAudit" in actionData
      ? actionData.hallucinationAudit
      : null;
  const batchAudits: HallucinationAuditResult[] | null =
    actionData && "batchAudits" in actionData ? actionData.batchAudits : null;

  const handleRunHallucinationAudit = (variantId = "", country = "") => {
    const fd = new FormData();
    fd.append("intent", "hallucination_audit");
    fd.append("productId", auditProductId);
    fd.append("variantId", variantId);
    fd.append("country", country);
    fd.append("engine", engine);
    submit(fd, { method: "post" });
  };

  const watch = (variantId = "", country = "") => submit({
    intent: "watch_add", productId: auditProductId, variantId, country, engine,
  }, { method: "post" });

  const handleRunBatchHallucinationAudit = () => {
    const fd = new FormData();
    fd.append("intent", "batch_hallucination_audit");
    fd.append("engine", engine);
    submit(fd, { method: "post" });
  };

  const handleApplyFixFromRank = () => {
    if (!liveRank || !selectedRankProduct || !resultCheck || !signals) return;
    const fd = new FormData();
    fd.append("intent", "apply_fix");
    fd.append("skipSim", "true");
    fd.append("rankCheckId", resultCheck.checkId);
    fd.append("query", liveRank.query);
    fd.append("engine", resultCheck.checkedEngine);
    fd.append("productId", selectedRankProduct.productId);
    fd.append("productTitle", "");
    submit(fd, { method: "post" });
  };

  const handleApplyFix = () => {
    if (!sim) return;
    const fd = new FormData();
    fd.append("intent", "apply_fix");
    fd.append("query", query);
    fd.append("engine", engine);
    fd.append("productTitle", sim.recommendedProduct);
    fd.append("missingSignals", sim.missingSignals.join("; "));
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title={pricePage ? (isZh ? "AI 错价监控" : "Price Guard") :
        competitors ? (isZh ? "竞品分析" : "Competitors") : (isZh ? "AI 推荐排名" : "AI Visibility")}
      subtitle={pricePage ? (isZh ? "核对售价、币种与引用来源，修改后复查。" : "Compare offers and sources, then recheck the same product.") :
        competitors ? (isZh ? "查看哪些品牌被推荐，对照商品资料找出缺口。" : "See who gets recommended and compare your product information.") :
          (isZh ? "按买家问题和引擎追踪推荐位置。" : "Track answer positions by buyer question and engine.")}
      backAction={{ content: isZh ? "返回仪表盘" : "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        {actionData && "watchSaved" in actionData && <Banner tone="success" title={isZh ? "监控列表已更新" : "Watchlist updated"} />}
        {actionData && "alertsSaved" in actionData && <Banner tone="success" title={isZh ? "告警设置已保存" : "Alert settings saved"} />}
        {actionData &&
          "fixMessage" in actionData &&
          typeof actionData.fixMessage === "string" && (
            <Banner tone="success" title={isZh ? "商品数据已更新，请复查" : "Product data updated · Recheck needed"}>
              <p>{actionData.fixMessage}</p>
              {"undoSnapshot" in actionData && Boolean(actionData.undoSnapshot) && (
                <div style={{ marginTop: 8 }}>
                  <Button
                    size="slim"
                    onClick={() => {
                      const snap = (actionData as { undoSnapshot: { productId: string; productTitle: string; aiSummary: string; faqJson: string; schemaJsonLd: string } }).undoSnapshot;
                      const fd = new FormData();
                      fd.append("intent", "undo_fix");
                      fd.append("productId", snap.productId);
                      fd.append("productTitle", snap.productTitle);
                      fd.append("aiSummary", snap.aiSummary);
                      fd.append("faqJson", snap.faqJson);
                      fd.append("schemaJsonLd", snap.schemaJsonLd);
                      submit(fd, { method: "post" });
                    }}
                  >
                    {isZh ? "↩ 一键撤销本次修改" : "↩ 1-Click Undo Last Fix"}
                  </Button>
                </div>
              )}
            </Banner>
          )}

        {actionData &&
          "error" in actionData &&
          typeof actionData.error === "string" && (
            <Banner tone="critical" title={isZh ? "请求失败" : "Error"}>
              <p>{actionData.error}</p>
            </Banner>
          )}

        <nav className="rp-shortcuts" aria-label={isZh ? "监控功能" : "Monitor tools"}>
          <Link to="/app/price-guard" aria-current={pricePage ? "page" : undefined}>{isZh ? "核对报价" : "Price Guard"}</Link>
          <Link to="/app/citation" aria-current={data.view === "rank" ? "page" : undefined}>{isZh ? "查排名" : "AI Visibility"}</Link>
          <Link to="/app/competitors" aria-current={competitors ? "page" : undefined}>{isZh ? "竞品分析" : "Competitors"}</Link>
          <Link to="/app/reports">{isZh ? "报告中心" : "Reports"}</Link>
        </nav>
        {pricePage && data.selectedProduct && <Banner tone="info" title={isZh ? "确认商品规格和市场" : "Confirm the offer and market"}>
          <p>{isZh ? "选择引擎后点击单次核价，消耗 1 次查询。查看结果中的价格、币种和引用来源。" :
            "Select an engine and run a single check for one query. Review the returned price, currency and cited sources."}</p>
        </Banner>}
        {pricePage ? <>
        <div id="price-check" className="rp-engines" role="group" aria-label={isZh ? "选择 AI 引擎" : "Select AI engine"}>
          {engineChoices.map(([id, name, live, provider]) => (
            <button key={id} type="button" aria-pressed={engine === id} onClick={() => setEngine(id)}>
              <strong>{name}</strong>
              <small data-live={Boolean(live)}>{live ? (isZh ? "联网可用" : "Live") :
                provider ? (isZh ? "需配置 " : "Needs ") + provider : (isZh ? "模拟兜底" : "Fallback")}</small>
            </button>
          ))}
        </div>
        {/* 🛡 潜在价格与规格不一致提醒 + Agentic UCP Manifest 就绪度 */}
        <Card>
          <BlockStack gap="300">
            <InlineStack align="space-between" blockAlign="center">
              <Text as="h3" variant="headingMd">
                {isZh
                  ? "🛡 商品报价核查"
                  : "🛡 Product price checks"}
              </Text>
              <InlineStack gap="200">
                <Badge tone={data.ucpReady ? "success" : "attention"}>
                  {data.ucpReady
                    ? "✓ /.well-known/ucp Active"
                    : "⚠ /.well-known/ucp Not Detected"}
                </Badge>
                <Badge tone="info">{isZh ? "数据一致性" : "Data Accuracy"}</Badge>
              </InlineStack>
            </InlineStack>
            <Text as="p" variant="bodySm" tone="subdued">
              {isZh
                ? "对照 Shopify 价格查看 AI 引用的商品页。多规格价格不同或证据不足时需要人工核实。"
                : "Compare AI quotes with Shopify. Review the source when variants have different prices or evidence is incomplete."}
            </Text>
            <InlineStack gap="300" blockAlign="end" wrap>
              <div style={{ flex: 1 }}>
                <select
                  value={auditProductId}
                  onChange={(e) => setAuditProductId(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    fontSize: 13,
                    background: "#fff",
                  }}
                >
                  {picked && !data.storeProducts.some(p => p.productId === picked.productId) &&
                    <option value={picked.productId}>{picked.title}</option>}
                  {data.storeProducts.map((p) => (
                    <option key={p.productId} value={p.productId}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="primary"
                loading={isSubmitting && activeIntent === "hallucination_audit"}
                disabled={isSubmitting || !auditProductId}
                onClick={() => handleRunHallucinationAudit()}
              >
                {isZh ? "🛡 检测该商品" : "🛡 Audit Selected"}
              </Button>
              <Button
                loading={isSubmitting && activeIntent === "batch_hallucination_audit"}
                disabled={isSubmitting}
                onClick={handleRunBatchHallucinationAudit}
              >
                  {isZh ? "扫描前 100 个商品中起价最高的 3 个" : "Check up to 3 highest starting prices (first 100 products)"}
              </Button>
            </InlineStack>

            <InlineStack gap="200" blockAlign="center">
              <Button disabled={isSubmitting} onClick={async () => {
                setPickerError(false);
                try {
                  const products = await bridge.resourcePicker({ type: "product", multiple: false, filter: { variants: false } });
                  const first = products?.[0];
                  if (first) {
                    setPicked({ productId: first.id, title: first.title });
                    setAuditProductId(first.id);
                  }
                } catch { setPickerError(true); }
              }}>{isZh ? "浏览全部商品" : "Browse all products"}</Button>
              {data.plan !== "FREE" && <Button disabled={isSubmitting || !auditProductId} onClick={() => watch()}>
                {isZh ? "监控整件商品" : "Watch product"}
              </Button>}
              {pickerError && <span role="alert">{isZh ? "请在 Shopify 后台打开商品选择器。" : "Open the picker inside Shopify Admin."}</span>}
            </InlineStack>
            {auditProductId && <OfferCheck key={auditProductId} productId={auditProductId} zh={isZh}
              busy={isSubmitting} onWatch={data.plan === "FREE" ? undefined : watch} onAudit={handleRunHallucinationAudit} />}
            {(data.plan !== "FREE" || data.watchlist.length > 0) && (
              <BlockStack gap="200">
                <Text as="h3" variant="headingMd">{isZh ? "自定义监控" : "Watchlist"} ({data.watchlist.length})</Text>
                <Text as="p" variant="bodySm" tone="subdued">
                  {data.plan === "FREE" ? (isZh ? "当前套餐已暂停巡检。" : "Scheduled checks are paused on this plan.") :
                    data.watchlist.length ? (isZh ? "每个巡检周期核查一个启用项。全部暂停会停止价格巡检，移除最后一项会恢复默认轮询。" :
                      "One active item per interval. Pause all to stop price checks. Removing the last item restores automatic rotation.") :
                      (isZh ? "默认轮询已优化商品。添加监控项后只检查列表内商品，使用添加时选中的引擎。" :
                       "Optimized products rotate by default. Add a product or variant to monitor only your list with the engine selected above.")}
                </Text>
                {data.watchlist.map(item => (
                  <div key={item.id} style={{ borderTop: "1px solid #e2e8f0", padding: "10px 0" }}>
                    <InlineStack align="space-between" blockAlign="center" gap="200">
                      <div>
                        <strong>{item.title}</strong> {item.variantLabel || (isZh ? "商品级" : "Product level")} {item.country}
                        <div style={{ color: "#475569", fontSize: 12 }}>
                          {item.engine} · {!item.enabled ? (isZh ? "已暂停" : "Paused") : item.lastStatus || (isZh ? "等待巡检" : "Pending")}
                          {item.lastCheckAt && " · " + new Date(item.lastCheckAt).toISOString().slice(0, 16).replace("T", " ") + " UTC"}
                        </div>
                      </div>
                      <InlineStack gap="200">
                        <Button disabled={isSubmitting || (!item.enabled && data.plan === "FREE")} onClick={() =>
                          submit({ intent: item.enabled ? "watch_pause" : "watch_resume", id: item.id }, { method: "post" })}>
                          {item.enabled ? (isZh ? "暂停" : "Pause") : (isZh ? "恢复" : "Resume")}
                        </Button>
                        <Button disabled={isSubmitting} onClick={() => submit({ intent: "watch_remove", id: item.id }, { method: "post" })}>
                          {isZh ? "移除" : "Remove"}
                        </Button>
                      </InlineStack>
                    </InlineStack>
                  </div>
                ))}
              </BlockStack>
            )}
            {batchAudits && batchAudits.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                  {isZh
                      ? `已检查 ${batchAudits.length} 个商品，明确匹配 ${batchAudits.filter(a => a.status === "PASS").length} 个`
                      : `Checked ${batchAudits.length} products · ${batchAudits.filter(a => a.status === "PASS").length} verified matches`}
                </div>
                {batchAudits.map((item, idx) => {
                  const isMismatch =
                    item.status === "PRICE_MISMATCH" || item.status === "CURRENCY_MISMATCH";
                  const isNotice =
                      !isMismatch && item.status !== "PASS";
                  return (
                  <div
                    key={`${item.productTitle}-${idx}`}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: isMismatch
                        ? "1px solid #fecaca"
                        : isNotice
                          ? "1px solid #fde68a"
                          : "1px solid #a7f3d0",
                      background: isMismatch ? "#fef2f2" : isNotice ? "#fffbeb" : "#ecfdf5",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>
                        {item.productTitle} · {auditLabel(item, isZh)}
                      </div>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
                        Shopify: <strong>{item.actualPrice}</strong> · AI:{" "}
                        <strong>{item.aiClaimedPrice}</strong>
                        {isNotice ? " — " + evidenceHint(item, isZh) : item.discrepancies[0] ? ` — ${item.discrepancies[0]}` : ""}
                      </div>
                    </div>
                    <Button
                      size="slim"
                      variant={isMismatch ? "primary" : "secondary"}
                      disabled={isSubmitting || !isMismatch || !item.productId}
                      onClick={() => {
                        const fd = new FormData();
                        fd.append("intent", "apply_fix");
                        fd.append("skipSim", "true");
                        fd.append("query", item.productTitle);
                        fd.append("engine", engine);
                        fd.append("productId", item.productId || "");
                        fd.append(
                          "missingSignals",
                          `Ensure verified price (${item.actualPrice}) and specs are explicitly grounded: ${item.discrepancies.join("; ")}`
                        );
                        submit(fd, { method: "post" });
                      }}
                    >
                      {isZh ? "✦ 一键纠偏" : "✦ 1-Click Fix"}
                    </Button>
                  </div>
                  );
                })}
              </div>
            )}

            {hallucinationAudit && (() => {
              const isMismatch =
                hallucinationAudit.status === "PRICE_MISMATCH" ||
                hallucinationAudit.status === "CURRENCY_MISMATCH";
              const isNotice =
                !isMismatch && hallucinationAudit.status !== "PASS";
              return (
              <div
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border: isMismatch
                    ? "1px solid #fecaca"
                    : isNotice
                      ? "1px solid #fde68a"
                      : "1px solid #a7f3d0",
                  background: isMismatch ? "#fef2f2" : isNotice ? "#fffbeb" : "#ecfdf5",
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                }}
              >
                <InlineStack align="space-between" blockAlign="center">
                  <strong>
                    {hallucinationAudit.productTitle}
                  </strong>
                  <Badge
                    tone={
                      isMismatch ? "critical" : isNotice ? "attention" : "success"
                    }
                  >
                    {auditLabel(hallucinationAudit, isZh)}
                  </Badge>
                </InlineStack>
                <div style={{ fontSize: 12, color: "#334155" }}>
                  {hallucinationAudit.variantId && <div style={{ marginBottom: 6 }}>
                    <strong>{hallucinationAudit.variantLabel}</strong> · {hallucinationAudit.country || (isZh ? "店铺默认" : "Shop default")}
                    {hallucinationAudit.compareAtPrice && <> · {isZh ? "划线价" : "Compare at"} <s>{hallucinationAudit.compareAtPrice}</s></>}
                  </div>}
                  <strong>{isZh ? "Shopify 真实价格：" : "Verified Shopify Price: "}</strong>
                  {hallucinationAudit.actualPrice} ·{" "}
                  <strong>{isZh ? "AI 盲测返回价格：" : "Live AI Answer Price: "}</strong>
                  {hallucinationAudit.aiClaimedPrice} ·{" "}
                  <span style={{ color: "#64748b" }}>{hallucinationAudit.engineLabel}</span>
                </div>
                {Array.isArray(hallucinationAudit.citations) && hallucinationAudit.citations.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {hallucinationAudit.citations.map((url: string, idx: number) => {
                      if (!/^https?:\/\//i.test(url)) return null;
                      let host = `Source #${idx + 1}`;
                      try {
                        host = new URL(url).hostname.replace(/^www\./, "");
                      } catch {
                        // ignore
                      }
                      return (
                        <a
                          key={idx}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontSize: 11,
                            color: "#0369a1",
                            background: "#e0f2fe",
                            padding: "2px 8px",
                            borderRadius: 6,
                            textDecoration: "none",
                          }}
                        >
                          {host} · {citationLabel(hallucinationAudit.sources[idx], isZh)} ↗
                        </a>
                      );
                    })}
                  </div>
                )}
                {hallucinationAudit.rawAiAnswer && (
                  <div
                    style={{
                      fontSize: 12,
                      color: "#334155",
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 8,
                      padding: "8px 10px",
                    }}
                  >
                    <strong style={{ display: "block", marginBottom: 4, color: "#0f172a" }}>
                      {isZh ? "📄 AI 盲测原始回答（可复现证据）：" : "📄 Raw Live AI Web Answer (Verifiable Evidence):"}
                    </strong>
                    {hallucinationAudit.rawAiAnswer}
                  </div>
                )}
                {isNotice && <p role="status">
                  {evidenceHint(hallucinationAudit, isZh)}{" "}
                  {isZh ? "本次检查不会新增或关闭错价提醒。" : "This check leaves price alerts unchanged."}
                </p>}
                {!isNotice && hallucinationAudit.discrepancies.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#991b1b" }}>
                    {hallucinationAudit.discrepancies.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                )}
                {isMismatch && <div style={{ fontSize: 12, color: "#065f46" }}>
                  <strong>{isZh ? "纠偏建议：" : "Recommended Fix: "}</strong>
                  {hallucinationAudit.correctionSummary}
                </div>}
                {isMismatch && (hallucinationAudit.variantId ? (
                  <p>{isZh ? "请在 Shopify 中核对该规格的市场定价。全店商品标记不会自动修改。" :
                    "Review this variant in Shopify Markets. A product-wide schema edit cannot correct a market-specific offer."}</p>
                ) : (
                <div>
                  <Button
                    size="slim"
                    variant="primary"
                    loading={isSubmitting && activeIntent === "apply_fix"}
                    disabled={isSubmitting || !isMismatch || !hallucinationAudit.productId}
                    onClick={() => {
                      const fd = new FormData();
                      fd.append("intent", "apply_fix");
                      fd.append("skipSim", "true");
                      fd.append("query", hallucinationAudit.productTitle);
                      fd.append("engine", engine);
                      fd.append("productId", hallucinationAudit.productId || "");
                      fd.append(
                        "missingSignals",
                        `Ensure verified price (${hallucinationAudit.actualPrice}) and specs are explicitly grounded: ${hallucinationAudit.discrepancies.join("; ")}`
                      );
                      submit(fd, { method: "post" });
                    }}
                  >
                    {isZh
                      ? "✦ 一键纠偏写回标准 JSON-LD 与 FAQ"
                      : "✦ 1-Click Ground Specs & Price in JSON-LD"}
                  </Button>
                </div>
                ))}
              </div>
              );
            })()}

            {data.recentAlerts && data.recentAlerts.length > 0 && (
              <div id="open-offers" style={{ marginTop: 8, paddingTop: 12, borderTop: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", marginBottom: 8 }}>
                  {isZh
                    ? `📋 历史价格/币种告警记录（待处理优先 · 最近 ${data.recentAlerts.length} 条）`
                    : `📋 Recent Price & Currency Alerts (Open first · Last ${data.recentAlerts.length})`}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {data.recentAlerts.map((a) => (
                    <div
                      key={a.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 8,
                        background: a.fixed ? "#f8fafc" : "#fef2f2",
                        border: a.fixed ? "1px solid #e2e8f0" : "1px solid #fecaca",
                        fontSize: 12,
                      }}
                    >
                      <div>
                        <strong>{a.productTitle}</strong> {a.variantLabel} {a.country}{" "}
                        <span style={{ color: "#64748b" }}>
                          ({a.engine} · {a.errorType} · {a.createdAt.slice(0, 10)})
                        </span>{" "}
                        · Shopify: <strong>{a.verifiedValue}</strong> vs AI:{" "}
                        <strong>{a.aiClaimedValue}</strong>
                        {priceDifference(a.verifiedValue, a.aiClaimedValue) && <b> · Δ {priceDifference(a.verifiedValue, a.aiClaimedValue)}</b>}
                        {(a.rawAnswer || a.citations.length > 0) && <details className="rp-evidence">
                          <summary>{isZh ? "查看报价原文与来源" : "View quote and sources"} ({a.citations.length})</summary>
                          <p>{a.rawAnswer}</p>
                          {a.citations.map((url, i) => <a key={i} href={url} target="_blank" rel="noreferrer">{url}</a>)}
                        </details>}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        <Badge tone={a.fixed ? "success" : "critical"}>
                          {a.fixed
                            ? isZh
                              ? "✓ 已复查关闭"
                              : "✓ Verified Closed"
                            : isZh
                              ? "待修复复查"
                              : "Open · Needs Re-audit"}
                        </Badge>
                        {a.checkedAt && <small>{isZh ? "上次核对 " : "Last check "}{a.checkedAt.slice(0, 16).replace("T", " ")} UTC</small>}
                        {!a.fixed && a.productId && (data.plan !== "FREE" || a.recheckAt) && <div>
                          {!a.recheckAt && <p>{a.errorType.includes("currency")
                            ? (isZh ? "核对 Shopify Markets 的当地币种和页面币种标记。" : "Review the market currency and the currency in your offer markup.")
                            : (isZh ? "核对商品规格、划线价与促销日期，再检查引用页是否仍显示旧价。" : "Compare variant and sale prices, then check cited pages for an old offer.")}</p>}
                          <small>{a.recheckAt
                            ? (isZh ? "下次监控复测，最早 " : "Next monitoring slot after ") + a.recheckAt.slice(0,16).replace("T"," ") + " UTC"
                            : isZh ? "预约复测使用下一次可用的监控时段。" : "Uses the next available monitoring slot."}</small>
                          <Button size="slim" disabled={isSubmitting} onClick={() => submit({
                            intent: a.recheckAt ? "cancel_recheck" : "schedule_recheck", alertId: a.id,
                          }, { method: "post" })}>{a.recheckAt ? (isZh ? "取消复测" : "Cancel recheck") :
                            (isZh ? "已修复，24 小时后复测" : "Changes made · recheck after 24h")}</Button>
                        </div>}
                        {!a.fixed && (() => {
                          const matchedProd = data.storeProducts.find(
                            (p) =>
                              (a.productId && p.productId === a.productId) ||
                              p.title === a.productTitle
                          );
                          const targetId = a.productId || matchedProd?.productId || "";
                          if (!targetId) return null;
                          const isThisAuditing =
                            isSubmitting &&
                            activeIntent === "hallucination_audit" &&
                            String(navigation.formData?.get("productId") || "") === targetId;
                          return (
                            <Button
                              size="slim"
                              variant="secondary"
                              disabled={isSubmitting}
                              loading={isThisAuditing}
                              onClick={() => {
                                const fd = new FormData();
                                fd.append("intent", "hallucination_audit");
                                fd.append("engine", a.engine || engine);
                                fd.append("productId", targetId);
                                fd.append("variantId", a.variantId || "");
                                fd.append("country", a.country || "");
                                submit(fd, { method: "post" });
                              }}
                            >
                              {isZh ? "↻ 立即复查 (1 次查询)" : "↻ Re-audit (1 Query)"}
                            </Button>
                          );
                        })()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </BlockStack>
        </Card>
        <div id="price-alerts" />
        {data.plan === "FREE" && <p>{isZh ? "付费套餐支持错价邮件告警。" : "Price alert emails are available on paid plans."}</p>}
        {data.plan !== "FREE" && (
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">{isZh ? "价格告警" : "Price alerts"}</Text>
              <p>{isZh ? "发现新的价格或币种偏差时发邮件。" : "Get an email when a new price or currency mismatch is found."}</p>
              <label><input type="checkbox" checked={alertsEnabled} onChange={e => setAlertsEnabled(e.target.checked)} /> {isZh ? "接收邮件告警" : "Email me about new issues"}</label>
              {alertsEnabled && <TextField autoComplete="email" type="email" label={isZh ? "收件邮箱" : "Notification email"} value={alertEmail} onChange={setAlertEmail} />}
              <SettingsBar id="rp-alerts" zh={isZh} busy={isSubmitting}
                dirty={alertsEnabled !== data.weeklyReportEnabled || (alertsEnabled && alertEmail.trim() !== data.weeklyReportEmail)}
                save={() => submit({ intent: "alerts", enabled: String(alertsEnabled), email: alertEmail.trim() }, { method: "post" })}
                discard={() => { setAlertsEnabled(data.weeklyReportEnabled); setAlertEmail(data.weeklyReportEmail); }} />
            </BlockStack>
          </Card>
        )}
        </> : <>
        {competitors && <>
        {/* 历史排名追踪与趋势图（按套餐分层） */}
        <div id="ranking-history" />
        <RecommendationShare groups={data.shares} zh={isZh} busy={isSubmitting}
          onReview={reviewQuestion} />

        </>}
        <div className="rp-panel" id="rank-check">
          <BlockStack gap="300">
            <div className="rp-test-heading">
              <h2>{isZh ? "AI 会推荐你的品牌吗？" : "Does AI recommend your brand?"}</h2>
              <span>{isZh ? "剩余查询" : "Queries left"} · {data.remainingQueries}</span>
            </div>
            <Select label={isZh ? "当前引擎" : "Selected engine"} value={engine}
              options={engineChoices.map(([value, name, live, provider]) => ({
                value, label: live ? name : name + " · " + (provider ? (isZh ? "需配置 " : "Needs ") + provider :
                  (isZh ? "模拟兜底" : "Fallback")),
              }))} onChange={value => setEngine(value as CitationEngine)} />
            <InlineStack gap="300" blockAlign="end" wrap>
              <div style={{ flex: 2 }}>
                <TextField
                  label={isZh ? "买家搜索关键词" : "Buyer search keyword"}
                  value={query}
                  onChange={setQuery}
                  autoComplete="off"
                  placeholder={isZh ? "例如：best snowboard for beginners" : "e.g., best snowboard for beginners"}
                />
              </div>
              <div style={{ flex: 1 }}>
                <TextField
                  label={isZh ? "要追踪的品牌名或域名" : "Your brand or domain to track"}
                  value={brandOrDomain}
                  onChange={setBrandOrDomain}
                  autoComplete="off"
                  placeholder={isZh ? "例如：Burton 或 mystore.com" : "e.g., Burton or mystore.com"}
                />
              </div>
            </InlineStack>
            {query.trim() && brandOrDomain.trim() && engine !== "google_aio" && <div className="rp-question-note" data-named={namedQuestion} role="status">
              <b>{namedQuestion ? (isZh ? "点名提问" : "Named question") : (isZh ? "未点名提问" : "Unprompted discovery")}</b>
              <span>{namedQuestion ? (isZh ? "问题中含追踪目标。若要测试自然发现，试试只写品类、预算和使用场景。" :
                "Your target appears in the question. To test discovery, try only the category, budget and use case.") :
                (isZh ? "未识别到目标名。检查是否包含品牌别名或独有型号，以免提示答案。" :
                "No target name detected. Check for aliases or model names that could hint at the answer.")}</span>
            </div>}
            {engine === "google_aio" ? <p>{isZh ? "查看 Google AI 概览中引用的网站。" : "Review websites cited in Google AI Overviews."}</p> :
              <div className="rp-test-modes" role="group" aria-label={isZh ? "检测方式" : "Test mode"}>
                <button type="button" aria-pressed={!naturalSelected} onClick={() => setAnswerMode("quick")}>
                  <strong>{isZh ? "前十候选榜" : "Top 10 shortlist"}</strong>
                  <span>{isZh ? "要求模型列出最多十个候选，查看品牌位置。" : "Ask for up to ten options and see where your brand ranks."}</span>
                </button>
                <button type="button" aria-pressed={naturalSelected} onClick={() => setAnswerMode("natural")}>
                  <strong>{isZh ? "自然回答" : "Natural answer"}</strong>
                  <span>{isZh ? "直接问买家原题，核对品牌提及和官网引用。" : "Ask the original question and check mentions and citations."}</span>
                </button>
              </div>}
            {naturalSelected && <div className="rp-sampling">
              <Select label={isZh ? "回答次数" : "Answers"} value={String(sampleCount)}
                options={[{label:isZh ? "1 次" : "Once",value:"1"},{label:isZh ? "3 次" : "Three times",value:"3"}]}
                onChange={value => setSampleCount(Number(value))} />
              <span>{isZh ? "用品牌名跟踪正文。每条成功回答扣 1 次查询，重复检测可查看结果是否稳定。" :
                "Use a brand name for text mentions. Each successful answer costs one query. Repeat to check consistency."}</span>
            </div>}
            {queryCost > data.remainingQueries && <p role="status">{isZh ? "剩余次数不足，请减少回答次数或查看套餐。" :
              "Not enough queries. Reduce the sample count or review your plan."} <Link to="/app/billing">{isZh ? "查看套餐" : "View plans"}</Link></p>}
            <InlineStack gap="300">
              <Button variant="primary" loading={isSubmitting && activeIntent === "live_rank"}
                disabled={isSubmitting || !query.trim() || !brandOrDomain.trim() || queryCost > data.remainingQueries}
                onClick={handleCheckLiveRank}>
                {(engine === "google_aio" ? (isZh ? "查看概览来源" : "Check overview sources") :
                  naturalSelected ? (isZh ? "获取自然回答" : "Get natural answers") : (isZh ? "检测前十候选" : "Check shortlist")) +
                  (isZh ? " · " + queryCost + " 次查询" : " · " + queryCost + (queryCost === 1 ? " query" : " queries"))}
              </Button>

              <Button disabled={isSubmitting || !query.trim() || !brandOrDomain.trim() ||
                data.searches.some(s => s.keyword === query.trim() && s.brandOrDomain === brandOrDomain.trim() && s.engine === engine)}
                onClick={() => submit({ intent: "search_save", query, brandOrDomain, engine }, { method: "post" })}>
                {isZh ? "收藏搜索词（免费）" : "Save search (free)"}
              </Button>
              {actionData && "searchSaved" in actionData && <span role="status">{isZh ? "已收藏。付费套餐可开启监控。" : "Search saved. Paid plans can enable checks."}</span>}
              <Button
                loading={isSubmitting && activeIntent === "simulate"}
                disabled={isSubmitting || !query.trim()}
                onClick={handleRun}
              >
                {isZh ? "店铺体检（1 次查询）" : "Catalog audit (1 query)"}
              </Button>
            </InlineStack>
          </BlockStack>
        </div>

        {data.samples.length > 0 && <Card>
          <h3>{isZh ? "自然回答 · 原文证据" : "Natural answers · evidence"}</h3>
          {actionData && "sampleId" in actionData && <p role="status">{isZh ? "完成" : "Completed"} {actionData.completed}/{actionData.requested} · {isZh ? "提及" : "Mentions"} {actionData.mentions}/{actionData.completed}</p>}
          <TextField label={isZh ? "用其他品牌名重新分析历史回答（免费）" : "Recheck saved answers for another brand (free)"}
            value={reviewName} maxLength={100} onChange={setReviewName} autoComplete="off" clearButton onClearButtonClick={() => setReviewName("")} />
          {data.samples.map((s, i) => {
            const meta = JSON.parse(s.evidence) as { links: string[]; official: string; search: string; version: number };
            const signals = answerSignals(s.answer, reviewName.trim() || s.target);
            const cited = storeCitation(meta.links, meta.official);
            const comparable = data.samples.slice(i + 1).find(p => p.question === s.question && p.target === s.target &&
              p.engine === s.engine && p.model === s.model && JSON.parse(p.evidence).version === meta.version &&
              JSON.parse(p.evidence).search === meta.search);
            return <details key={s.id} open={!!actionData && "sampleId" in actionData && actionData.sampleId === s.id}
              style={{padding:"12px 0",borderBottom:"1px solid #dde4ef",overflowWrap:"anywhere"}}>
              <summary style={{cursor:"pointer"}}>{s.question} · {reviewName.trim() || s.target} · {signals.mentioned ? (isZh ? "有提及" : "Mentioned") : (isZh ? "未提及" : "No mention")} · {s.model}</summary>
              <p>{s.createdAt.slice(0,16)} UTC · {isZh ? "搜索" : "Search"} {meta.search} · {isZh ? "官网引用" : "Store citation"} {cited === null ? "—" : cited ? "✓" : "×"}</p>
              {signals.recommendationCue && <p>{isZh ? "检测到推荐措辞，请核对原文" : "Recommendation wording detected. Verify in context."}</p>}
              <p style={{whiteSpace:"pre-wrap",margin:"12px 0"}}>{s.answer}</p>
              {meta.links.slice(0,8).map(link => <p key={link}>{sourceKind(link,meta.official,[])} · <a href={link} target="_blank" rel="noreferrer">{link}</a></p>)}
              {comparable && <details><summary>{isZh ? "上次同条件回答" : "Previous matching answer"} · {comparable.createdAt.slice(0,16)} UTC</summary>{comparable.answer}</details>}
              <Button onClick={() => {setReviewName(""); setQuery(s.question); setBrandOrDomain(s.target); setEngine(s.engine as CitationEngine);}}>{isZh ? "载入原题" : "Load question"}</Button>
            </details>;
          })}
        </Card>}
        {liveRank && (
          <Card>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="100">
                  <Text as="h3" variant="headingMd">
                    {isZh
                      ? `“${liveRank.query}” 在本次回答中的位置`
                      : `Answer positions for “${liveRank.query}”`}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    {isZh ? "调用引擎：" : "Engine: "}
                    <strong>{liveRank.engineLabel}</strong> ·{" "}
                    {isZh ? "追踪品牌：" : "Tracking: "}
                    <strong>{liveRank.brandOrDomain}</strong>
                  </Text>
                </BlockStack>
                <Badge tone={liveRank.yourRank ? "success" : "attention"}>
                  {liveRank.yourRank
                    ? isZh
                      ? `本次结果第 #${liveRank.yourRank} 位`
                      : `Position #${liveRank.yourRank} in this result`
                    : isZh
                      ? "本次未确认位置"
                      : "No confirmed position"}
                </Badge>
              </InlineStack>

              {liveRank.evidence && <p>{liveRank.evidence.model} · {isZh ? "搜索状态" : "Search"} {liveRank.evidence.search}</p>}
              {liveRank.citations.map(link => <p key={link} style={{overflowWrap:"anywhere"}}>{sourceKind(link,data.official,liveRank.topResults.map(r => r.domain))} · <a href={link} target="_blank" rel="noreferrer">{link}</a></p>)}
              {liveRank.citations.length > 0 && (
                <div style={{ padding: "10px 12px", borderRadius: 8, background: "#F8FAFC", border: "1px dashed #CBD5E1" }}>
                  <Text as="p" variant="bodySm" fontWeight="bold">
                    {isZh ? "✉️ 第三方引用源联系模板（投稿 / 修正过期价格）" : "✉️ Off-Page Citation Outreach Template (Pitch / Fix Stale Price)"}
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    &ldquo;Hi team — we noticed AI search engines cite your guide for &lsquo;{liveRank.keyword}&rsquo;. Could we share updated specs &amp; live pricing for {data.shop} so readers get accurate info?&rdquo;
                  </Text>
                </div>
              )}
              {liveRank.summary && (
                <Text as="p" variant="bodyMd">
                  {liveRank.summary}
                </Text>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {liveRank.topResults.map((item) => {
                  const isYou = liveRank.yourRank === item.rank;
                  return (
                    <div
                      key={item.rank}
                      style={{
                        padding: "12px 14px",
                        borderRadius: 10,
                        border: isYou ? "2px solid #10b981" : "1px solid #e2e8f0",
                        background: isYou ? "#ecfdf5" : "#f8fafc",
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 12,
                      }}
                    >
                      <span
                        style={{
                          minWidth: 28,
                          height: 28,
                          borderRadius: 999,
                          background: isYou ? "#10b981" : "#0f172a",
                          color: "#fff",
                          fontSize: 13,
                          fontWeight: 800,
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        #{item.rank}
                      </span>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 14, color: "#0f172a" }}>
                            {item.brand}
                          </strong>
                          {item.product && (
                            <span style={{ fontSize: 13, color: "#334155" }}>
                              — {item.product}
                            </span>
                          )}
                          {item.domain && (
                            <span style={{ fontSize: 11, color: "#64748b" }}>
                              ({item.domain})
                            </span>
                          )}
                          {isYou && <Badge tone="success">Your Store</Badge>}
                        </div>
                        <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
                          {item.reason}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

                <div
                  style={{
                    marginTop: 6,
                    padding: 16,
                    borderRadius: 12,
                    background: "linear-gradient(135deg, #fffbeb 0%, #f0fdf4 100%)",
                    border: "1px solid #fde68a",
                    display: "flex",
                    flexDirection: "column",
                    gap: 12,
                  }}
                >
                  {liveRank.competitorGaps.length > 0 && (
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#92400e", marginBottom: 6 }}>
                        {isZh ? "🔍 AI 提及的特征（待核实）" : "🔍 AI-reported features to verify"}
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#334155", display: "flex", flexDirection: "column", gap: 4 }}>
                        {liveRank.competitorGaps.map((g, i) => (
                          <li key={i}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {liveRank.optimizationSteps.length > 0 && (
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "#065f46", marginBottom: 6 }}>
                        {isZh ? "🛠 AI 建议（请先核实）" : "🛠 AI suggestions to review"}
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#334155", display: "flex", flexDirection: "column", gap: 4 }}>
                        {liveRank.optimizationSteps.map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <BlockStack gap="200">
                    <InlineStack gap="200">
                      {suggested && resultCheck && <Button disabled={isSubmitting} onClick={() =>
                        reviewRankProduct({ checkId: resultCheck.checkId, productId: suggested.productId, title: suggested.title })}>
                        {isZh ? "选择建议商品" : "Select suggestion"} · {suggested.title}
                      </Button>}
                      <Button disabled={isSubmitting} onClick={async () => {
                        if (!resultCheck) return;
                        setRankPickerError(false);
                        try {
                          const rows = await bridge.resourcePicker({ type: "product", multiple: false, filter: { variants: false } });
                          const first = rows?.[0];
                          if (first) reviewRankProduct({ checkId: resultCheck.checkId, productId: first.id, title: first.title });
                        } catch { setRankPickerError(true); }
                      }}>{isZh ? "选择商品进行对比" : "Choose product to compare"}</Button>
                    </InlineStack>
                    {rankPickerError && <p role="alert">{isZh ? "请在 Shopify 后台选择商品。" : "Open the picker in Shopify Admin."}</p>}
                    {selectedRankProduct && <strong>{selectedRankProduct.title} · {selectedRankProduct.productId.split("/").pop()}</strong>}
                    {selectedRankProduct && (pendingGap ?
                      <p role="status">{isZh ? "正在读取商品资料…" : "Checking product details…"}</p> :
                      signals && resultCheck ?
                        <CatalogGaps signals={signals} items={liveRank.topResults} query={liveRank.query}
                          engine={resultCheck.checkedEngine} target={liveRank.brandOrDomain} zh={isZh}
                          editUrl={"https://admin.shopify.com/store/" + data.shop.replace(".myshopify.com", "") +
                            "/products/" + selectedRankProduct.productId.split("/").pop()}
                          retry={() => reviewRankProduct(selectedRankProduct)} /> :
                        <Button onClick={() => reviewRankProduct(selectedRankProduct)}>
                          {isZh ? "商品读取失败，重试" : "Product unavailable. Retry"}
                        </Button>)}
                    <Button
                      variant="primary"
                      loading={isSubmitting && activeIntent === "apply_fix"}
                      disabled={isSubmitting || !selectedRankProduct || !signals}
                      onClick={handleApplyFixFromRank}
                    >
                      {isZh
                        ? "更新所选商品的 JSON-LD 和 FAQ（1 次优化）"
                        : "Update selected JSON-LD and FAQs (1 optimization)"}
                    </Button>
                  </BlockStack>
                </div>
            </BlockStack>
          </Card>
        )}

        {sim && (
          <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h3" variant="headingMd">
                    Citation Match Score
                  </Text>
                  <Badge tone={sim.wouldRecommend ? "success" : "attention"}>
                    {sim.wouldRecommend ? "Likely Cited" : "Needs Stronger Signals"}
                  </Badge>
                </InlineStack>
                <Text as="p" variant="heading2xl">
                  {sim.matchScore} / 100
                </Text>
                {sim.engineLabel && (
                  <Text as="p" variant="bodySm" tone="subdued">
                    Engine: <strong>{sim.engineLabel}</strong>
                  </Text>
                )}
                <ProgressBar
                  progress={sim.matchScore}
                  tone={sim.matchScore >= 70 ? "success" : "highlight"}
                />
                <Text as="p" variant="bodySm">
                  <strong>Top Matched Product:</strong> {sim.recommendedProduct}
                </Text>
                <div
                  style={{
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: 14,
                    fontSize: 13,
                    lineHeight: 1.6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#64748b",
                      marginBottom: 4,
                    }}
                  >
                    SIMULATED AI ANSWER PREVIEW
                  </div>
                  {sim.aiAnswerPreview}
                </div>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <BlockStack gap="200">
                  <Text as="h3" variant="headingMd">
                    Missing AI Signals
                  </Text>
                  {sim.missingSignals.map((item, i) => (
                    <Text key={i} as="p" variant="bodySm" tone="critical">
                      • {item}
                    </Text>
                  ))}
                </BlockStack>

                <BlockStack gap="200">
                  <Text as="h3" variant="headingMd">
                    Recommended Actions
                  </Text>
                  {sim.actionTips.map((tip, i) => (
                    <Text key={i} as="p" variant="bodySm" tone="success">
                      ✓ {tip}
                    </Text>
                  ))}
                </BlockStack>

                <Button
                  variant="primary"
                  fullWidth
                  loading={isSubmitting && activeIntent === "apply_fix"}
                  disabled={isSubmitting}
                  onClick={handleApplyFix}
                >
                  ✦ Auto-Fix &amp; Re-Test
                </Button>
              </BlockStack>
            </Card>
          </InlineGrid>
        )}

        {sim?.categoryBenchmark && (
          <div className="rp-panel">
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingMd">
                  🏆 Top-Ranking Category Benchmark (How Best-Sellers Write JSON-LD)
                </Text>
                <Badge tone="success">Reference Example</Badge>
              </InlineStack>
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <BlockStack gap="200">
                  <Text as="p" variant="bodySm">
                    <strong>Benchmark Title Structure:</strong>{" "}
                    {sim.categoryBenchmark.benchmarkTitle}
                  </Text>
                  <Text as="p" variant="bodySm">
                    <strong>Benchmark JSON-LD Summary:</strong>{" "}
                    {sim.categoryBenchmark.benchmarkSummary}
                  </Text>
                  <BlockStack gap="100">
                    <Text as="p" variant="bodySm" fontWeight="semibold">
                      Key JSON-LD Practices Used by Top Sellers:
                    </Text>
                    {sim.categoryBenchmark.jsonLdHighlights.map((h, idx) => (
                      <Text key={idx} as="p" variant="bodySm" tone="subdued">
                        ✦ {h}
                      </Text>
                    ))}
                  </BlockStack>
                </BlockStack>
              </div>
            </BlockStack>
          </div>
        )}
        {competitors ? <>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">{isZh ? "竞品出现、店铺未获引用的回答" : "Citation gaps"}</Text>
            <p>{isZh ? "按回答次数统计来源。品牌与链接在同一回答出现，不代表该网站推荐了此品牌。" :
              "Sources in answers that listed competitors without citing your store. A shared answer does not prove a site endorsed a brand."}</p>
            {data.gaps.length === 0 && <p>{isZh ? "尚无符合条件的来源，请运行新检测。" : "No qualifying sources yet. Run a new check to collect evidence."}</p>}
            {data.gaps.map(g => <div key={g.host} className="rp-impact">
              <a href={g.url} target="_blank" rel="noreferrer">{g.host} ↗ · {g.count} {isZh ? "次回答" : "answers"}</a>
              <p>{g.target} · {g.engine} · {g.query}</p><small>{isZh ? "同一回答中的竞品示例" : "Competitors in this example"} · {g.brands.join(", ")}</small>
              <Button disabled={isSubmitting} onClick={() => reviewQuestion(g.query, g.target, g.engine)}>
                {isZh ? "填入原问题、目标和引擎" : "Load original question, target and engine"}
              </Button>
            </div>)}
          </BlockStack>
        </Card>
        <div id="buyer-questions">
        <BuyerQuestions products={data.storeProducts} zh={isZh} busy={isSubmitting} target={brandOrDomain}
          onLoad={question => {
            setQuery(question);
            document.getElementById("rank-check")?.scrollIntoView({ block: "center" });
          }} />
        </div>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">{isZh ? "值得复查的搜索词" : "Search opportunities"}</Text>
            <Text as="p" variant="bodySm" tone="subdued">
              {isZh ? "根据套餐可见的近 30 天检查和最近更新的 250 条商品记录匹配。优先展示位置下降的词，不代表搜索量。" :
                "Based on your plan’s visible checks from the last 30 days and up to 250 recently updated product records. Drops appear first. Search volume is unknown."}
            </Text>
            {!data.opportunities.length && <p>{isZh ?
              "暂无明确匹配。用商品名称和买家关心的特征检查一次，再用相同条件复查。" :
              "No clear matches yet. Try a product name with a feature buyers care about, then repeat the same check."}</p>}
            {data.opportunities.map(o => (
              <div key={JSON.stringify([o.keyword, o.brandOrDomain, o.engine])} style={{ borderTop: "1px solid #ddd", paddingTop: 12, overflowWrap: "anywhere" }}>
                <BlockStack gap="200">
                  <strong>{o.keyword} · {o.brandOrDomain} · {o.engine}</strong>
                  <p>{o.checked} UTC · {o.previous !== null && "#" + o.previous + " → "}
                    {o.rank === null ? (isZh ? "未确认位置" : "Position unconfirmed") : "#" + o.rank}</p>
                  <p>{o.title} · {o.geoScore}/100 · {isZh ? "匹配词" : "Matched terms"} · {o.matched.join(", ")}</p>
                  <p>{o.priceStale ? (isZh ? "价格已变动，请先核对 Shopify 售价和商品页。" : "Price changed. Check Shopify and the published offer first.") : o.issue}</p>
                  <InlineStack gap="200">
                    <Button url={"https://admin.shopify.com/store/" + data.shop.replace(".myshopify.com", "") +
                      "/products/" + o.productId.split("/").pop()} target="_blank">{isZh ? "查看商品" : "Review product"}</Button>
                    <Button disabled={isSubmitting} onClick={() => {
                      setQuery(o.keyword);
                      setBrandOrDomain(o.brandOrDomain);
                      setEngine(o.engine as CitationEngine);
                      document.getElementById("rank-check")?.scrollIntoView({ block: "center" });
                    }}>{isZh ? "填入复查条件（免费）" : "Load check settings (free)"}</Button>
                  </InlineStack>
                </BlockStack>
              </div>
            ))}
          </BlockStack>
        </Card>
        </> : <>
        <div id="saved-checks">
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">{isZh ? "已收藏搜索词" : "Saved searches"} · {data.searches.length}/50</Text>
            <p>{isZh ? "收藏免费。付费套餐可开启定时复查，每次成功检查消耗 1 次查询。暂停会同时关闭邮件。" :
              "Saving is free. Paid plans can schedule checks. Each successful check uses one query. Pausing turns off email."}</p>
            <p>{isZh ? "最短间隔（小时）" : "Minimum interval (hours)"} · {data.intervalHours} · {isZh ? "本期剩余" : "Queries left"} · {data.remainingQueries}</p>
            {data.searches.map(row => (
              <div key={row.id} style={{ borderTop: "1px solid #ddd", paddingTop: 10, overflowWrap: "anywhere" }}>
                <BlockStack gap="200">
                  <strong>{row.keyword} · {row.brandOrDomain} · {row.engine}</strong>
                  {row.checkedAt && <p>{row.checkedAt.slice(0, 16).replace("T", " ")} UTC · {row.previousRank !== null && "#" + row.previousRank + " → "}{rankLabel(row.rank)}</p>}
                  {row.status === "DROPPED" && <Badge tone="critical">{isZh ? "位置下降，请检查引用来源" : "Position dropped · Review sources"}</Badge>}
                  {row.status === "UNCONFIRMED" && <p>{isZh ? "本次未确认位置" : "No confirmed position"}</p>}
                  {row.status === "QUOTA" && <p>{isZh ? "查询额度已用完，等待重试" : "Query limit reached. Waiting to retry."}</p>}
                  {row.status === "FAILED" && <p>{isZh ? "检查失败，稍后重试" : "Check failed. Retry pending."}</p>}
                  {row.nextCheckAt && <p>{data.plan === "FREE" ? (isZh ? "免费套餐暂停执行" : "Inactive on Free") :
                    row.status === "RUNNING" ? (isZh ? "检查中" : "Checking") :
                    (isZh ? "下次检查最早时间 " : "Next eligible ") + row.nextCheckAt.slice(0, 16).replace("T", " ") + " UTC"}</p>}
                  <InlineStack gap="200">
                    <Button disabled={isSubmitting} onClick={() => {
                      setQuery(row.keyword);
                      setBrandOrDomain(row.brandOrDomain);
                      setEngine(row.engine as CitationEngine);
                      document.getElementById("rank-check")?.scrollIntoView({ block: "center" });
                    }}>{isZh ? "填入查询" : "Load search"}</Button>
                    <Button disabled={isSubmitting || (!row.nextCheckAt && data.plan === "FREE")}
                      onClick={() => submit({ id: row.id, intent: row.nextCheckAt ? "search_pause" : "search_start" }, { method: "post" })}>
                      {row.nextCheckAt ? (isZh ? "暂停监控" : "Pause checks") : (isZh ? "开启监控" : "Start checks")}
                    </Button>
                    {row.nextCheckAt && (row.emailEnabled || data.plan !== "FREE") && <Button disabled={isSubmitting}
                      onClick={() => submit({ id: row.id, intent: row.emailEnabled ? "search_email_off" : "search_email_on" }, { method: "post" })}>
                      {row.emailEnabled ? (isZh ? "关闭下降提醒邮件" : "Disable drop emails") :
                        (isZh ? "位置下降时通知店铺邮箱" : "Email store on position drops")}
                    </Button>}
                    <Button tone="critical" disabled={isSubmitting} onClick={() => submit({ id: row.id, intent: "search_remove" }, { method: "post" })}>{isZh ? "移除收藏" : "Remove"}</Button>
                  </InlineStack>
                </BlockStack>
              </div>
            ))}
          </BlockStack>
        </Card>
        </div>
        {data.outcomes.length > 0 && <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">{isZh ? "优化前后追踪" : "Visibility after updates"}</Text>
            <p>{isZh ? "仅统计套餐历史内相同问题、品牌或域名和引擎的检查。位置从原始检查对比到最新复查。命中次数不代表具体商品获推荐，也不能证明变化由优化引起。" :
              "Original check → latest recheck. Counts include matching checks in your plan history. A brand or domain hit does not prove this product was recommended or the update caused a change."}</p>
            {data.outcomes.map(row => {
              const watch = data.searches.find(item => item.keyword === row.keyword &&
                item.brandOrDomain === row.brandOrDomain && item.engine === row.engine);
              const position = (rank: number | null) => rank === null ? (isZh ? "未确认" : "Unconfirmed") : "#" + rank;
              const count = (sample: typeof row.before) => sample.total ?
                sample.hits + "/" + sample.total + " (" + Math.round(100 * sample.hits / sample.total) + "%)" : "—";
              return <BlockStack key={row.productId} gap="100">
                <strong>{row.title} · {row.at.slice(0, 16).replace("T", " ")} UTC</strong>
                <p>{row.keyword} · {row.brandOrDomain} · {row.engine}</p>
                <p>{row.engine === "google_aio" ? (isZh ? "引用位置" : "Citation position") :
                  (isZh ? "推荐位置" : "Recommendation position")} · {position(row.baseline)} → {row.after.total ?
                    position(row.latest) : (isZh ? "待复查" : "Awaiting recheck")}</p>
                <p>{isZh ? "命中次数 / 检查次数" : "Hits / checks"} · {count(row.before)} → {count(row.after)}</p>
                <p>{data.plan === "FREE" ? (isZh ? "自动复查需付费套餐。" : "Scheduled checks require a paid plan.") :
                  (isZh ? "同一搜索共用监控，每次成功复查消耗 1 次查询。最短间隔（小时）" :
                    "Shared across matching searches. One query per successful check. Minimum hours between checks") +
                    " · " + data.intervalHours}</p>
                {watch?.nextCheckAt && data.plan !== "FREE" && <p>
                  {isZh ? "下次计划时间" : "Next scheduled time"} · {watch.nextCheckAt.slice(0, 16).replace("T", " ")} UTC · {watch.status}
                </p>}
                <InlineStack gap="200">
                  {(data.plan !== "FREE" || watch?.nextCheckAt) && <Button disabled={isSubmitting}
                    onClick={() => submit(watch?.nextCheckAt ?
                      { intent: "search_pause", id: watch.id } :
                      { intent: "search_schedule", query: row.keyword, brandOrDomain: row.brandOrDomain, engine: row.engine },
                    { method: "post" })}>
                    {watch?.nextCheckAt ? (isZh ? "暂停共享监控和提醒" : "Pause shared checks and alerts") :
                      (isZh ? "开启定时复查" : "Schedule recurring checks")}
                  </Button>}
                  <Button disabled={isSubmitting} onClick={() => {
                    setQuery(row.keyword);
                    setBrandOrDomain(row.brandOrDomain);
                    setEngine(row.engine as CitationEngine);
                    document.getElementById("rank-check")?.scrollIntoView({ block: "center" });
                  }}>{isZh ? "填入复查条件（免费）" : "Load check settings (free)"}</Button>
                </InlineStack>
              </BlockStack>;
            })}
          </BlockStack>
        </Card>}
        {data.rankHistory.length > 0 && (
          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingMd">
                  {isZh
                    ? "📈 AI 关键词排名历史追踪"
                    : "📈 AI Keyword Rank History & Trend"}
                </Text>
                <Badge tone="info">
                  {isZh
                    ? `${data.plan} 套餐（保留最近 ${data.historyLimit} 条）`
                    : `${data.plan} Plan (Last ${data.historyLimit} checks)`}
                </Badge>
              </InlineStack>

              <label>
                {isZh ? "选择关键词、品牌及引擎 " : "Keyword, brand and engine "}
                <select style={{ maxWidth: "100%" }} value={current?.key}
                  onChange={event => setSeriesKey(event.target.value)}>
                  {series.map(({ key, checks: [first] }) => (
                    <option key={key} value={key}>
                      {first.keyword} · {first.brandOrDomain} · {first.engine}
                    </option>
                  ))}
                </select>
              </label>
              {checks.length < 2 && <p>{isZh
                ? "使用相同关键词、品牌和引擎再次检查，即可对比排名。"
                : "Repeat this check with the same keyword, brand and engine to compare rankings."}</p>}
              {checks.length >= 2 && (
                <div
                  style={{
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: "12px 16px",
                  }}
                >
                  <div style={{ fontSize: 11, color: "#64748b", marginBottom: 6 }}>
                    {isZh
                      ? "排名趋势（越靠上排名越高 · #1 为榜首 · 底部表示未确认）"
                      : "Rank Trend (Higher = Better · #1 at top · Bottom = Unconfirmed)"}
                  </div>
                  <p>{isZh ? "上次 → 最近一次" : "Previous → latest"} · {rankLabel(checks[1].rank)} → {rankLabel(checks[0].rank)}
                    {" · "}{isZh ? "未确认位置记为 —" : "— means no confirmed position"}</p>
                  <svg viewBox="0 0 420 90" style={{ width: "100%", height: 90 }}>
                    {(() => {
                      const pts = [...checks].reverse();
                      const coords = pts.map((p, i) => {
                        const x =
                          pts.length === 1
                            ? 210
                            : 20 + (i / (pts.length - 1)) * 380;
                        const y = p.rank ? 9 + (Math.min(p.rank, 10) - 1) * 6.5 : 78;
                        return { x, y, rank: p.rank };
                      });
                      const poly = coords.map((c) => `${c.x},${c.y}`).join(" ");
                      return (
                        <>
                          <polyline
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2.5"
                            points={poly}
                          />
                          {coords.map((c, idx) => (
                            <circle
                              key={idx}
                              cx={c.x}
                              cy={c.y}
                              r="4"
                              fill={c.rank ? "#10b981" : "#94a3b8"}
                            >
                              <title>{pts[idx].createdAt} · {rankLabel(c.rank)}</title>
                            </circle>
                          ))}
                        </>
                      );
                    })()}
                  </svg>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {data.rankHistory.slice(0, 10).map((h) => (
                  <div
                    key={h.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "#f8fafc",
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <strong>{h.keyword}</strong>{" "}
                      <span style={{ color: "#64748b" }}>
                        ({h.brandOrDomain} · {h.engine})
                      </span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {h.topCompetitor && (
                        <span style={{ color: "#64748b" }}>
                          #1: {h.topCompetitor}
                        </span>
                      )}
                      <Badge tone={h.rank ? "success" : "attention"}>
                        {h.rank ? `#${h.rank}` : isZh ? "未确认" : "Unconfirmed"}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </BlockStack>
          </Card>
        )}


        </>}
        </>}
      </BlockStack>
    </Page>
  );
}
