import type { LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { buildLlmsTxt } from "../services/geo-analyzer.server";

/**
 * Shopify App Proxy 路由：
 * 商家店铺访问 https://<shop-domain>/apps/geo 时，Shopify 会将请求转发到此路由，
 * 返回标准纯文本 llms.txt 供 ChatGPT / Perplexity / Claude 爬虫抓取。
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.public.appProxy(request);
  const url = new URL(request.url);
  // 安全加固：仅信任通过 Shopify App Proxy HMAC 验签后的 session.shop，拒绝外部伪造 ?shop= 参数
  const shop = session?.shop || "";

  if (!shop) {
    return new Response("# Store not found\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const ua = (request.headers.get("user-agent") || "").toLowerCase();

  // 1. 真实人类 AI 引擎引流归因上报（过滤 bot/headless UA，确保可信度）
  if (url.searchParams.get("track") === "1") {
    const isBot = /bot|crawler|spider|headless|curl|wget|python/i.test(ua);
    const src = String(url.searchParams.get("src") || "").toLowerCase();
    const path = String(url.searchParams.get("path") || "/").slice(0, 200);
    if (!isBot && ["chatgpt", "perplexity", "claude", "gemini"].includes(src)) {
      const hourBucket = new Date().toISOString().slice(0, 13);
      const trackKey = `track:${shop}:${hourBucket}`;
      try {
        await prisma.publicCheckDay.createMany({
          data: [{ day: trackKey, count: 0 }],
          skipDuplicates: true,
        });
        const claimed = await prisma.publicCheckDay.updateMany({
          where: { day: trackKey, count: { lt: 200 } },
          data: { count: { increment: 1 } },
        });
        if (claimed.count > 0) {
          await prisma.aiTrafficEvent.create({ data: { shop, source: src, path } });
        }
      } catch {
        // ignore
      }
      if (Math.random() < 0.01) {
        const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
        const cutoff7dIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        prisma.aiTrafficEvent
          .deleteMany({ where: { shop, createdAt: { lt: cutoff } } })
          .catch(() => {});
        // 清理 7 天前的旧计数桶（daily:YYYY-MM-DD / track:.../YYYY-MM-DDTHH / ip:.../YYYY-MM-DDTHH），防止 PublicCheckDay 无限膨胀
        prisma.publicCheckDay
          .deleteMany({
            where: {
              OR: [
                { day: { startsWith: "daily:", lt: `daily:${cutoff7dIso}` } },
                { day: { startsWith: "track:", lt: `track:${shop}:${cutoff7dIso}` } },
              ],
            },
          })
          .catch(() => {});
      }
    }
    return new Response(null, { status: 204 });
  }

  // 2. 识别并记录真实 AI 爬虫抓取 llms.txt 的频次
  let botSource = "";
  if (ua.includes("oai-searchbot") || ua.includes("gptbot") || ua.includes("chatgpt-user")) {
    botSource = "bot_openai";
  } else if (ua.includes("perplexitybot")) {
    botSource = "bot_perplexity";
  } else if (ua.includes("claudebot") || ua.includes("anthropic")) {
    botSource = "bot_claude";
  } else if (ua.includes("google-extended") || ua.includes("googlebot")) {
    botSource = "bot_google";
  }
  if (botSource) {
    const hourBucket = new Date().toISOString().slice(0, 13);
    const botKey = `bot:${shop}:${hourBucket}`;
    try {
      await prisma.publicCheckDay.createMany({
        data: [{ day: botKey, count: 0 }],
        skipDuplicates: true,
      });
      const claimed = await prisma.publicCheckDay.updateMany({
        where: { day: botKey, count: { lt: 200 } },
        data: { count: { increment: 1 } },
      });
      if (claimed.count > 0) {
        await prisma.aiTrafficEvent.create({ data: { shop, source: botSource, path: "/apps/geo" } });
      }
    } catch {
      // ignore
    }
    // 1% 抽样按 shop 清理 90 天前的旧流量日志（命中 (shop, createdAt) 复合索引）
    if (Math.random() < 0.01) {
      const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      prisma.aiTrafficEvent
        .deleteMany({ where: { shop, createdAt: { lt: cutoff } } })
        .catch(() => {});
    }
  }

  const isFull = url.searchParams.get("full") === "1";

  const settings = await prisma.shopSettings.findUnique({ where: { shop } });
  if (!isFull && settings?.llmsTxtContent) {
    return new Response(settings.llmsTxtContent, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  const products = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: [{ isOptimized: "desc" }, { updatedAt: "desc" }],
    take: 100,
  });

  let savedCollections: Array<{ title: string; handle: string }> = [];
  try {
    savedCollections = JSON.parse(settings?.collectionsJson || "[]") as Array<{
      title: string;
      handle: string;
    }>;
  } catch {
    savedCollections = [];
  }

  const content = buildLlmsTxt({
    shopDomain: settings?.primaryDomain || shop,
    brandSummary: settings?.brandSummary || "",
    shippingPolicyText: settings?.shippingPolicyText || "",
    returnPolicyText: settings?.returnPolicyText || "",
    collections: savedCollections,
    products: products.map((p) => {
      let parsedFaqs: Array<{ question: string; answer: string }> = [];
      try {
        parsedFaqs = JSON.parse(p.faqJson || "[]") as Array<{
          question: string;
          answer: string;
        }>;
      } catch {
        parsedFaqs = [];
      }
      return {
        title: p.title,
        handle: p.handle,
        aiSummary: p.aiSummary,
        faqs: parsedFaqs,
      };
    }),
    full: isFull,
  });

  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
};
