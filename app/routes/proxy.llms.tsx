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
  const shop = session?.shop || url.searchParams.get("shop") || "";

  if (!shop) {
    return new Response("# Store not found\n", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  // 真实 AI 引擎引流归因上报（ChatGPT / Perplexity / Claude / Gemini）
  if (url.searchParams.get("track") === "1") {
    const src = String(url.searchParams.get("src") || "").toLowerCase();
    const path = String(url.searchParams.get("path") || "/").slice(0, 200);
    if (["chatgpt", "perplexity", "claude", "gemini"].includes(src)) {
      await prisma.aiTrafficEvent.create({
        data: { shop, source: src, path },
      });
    }
    return new Response("ok", { status: 204 });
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
    orderBy: { geoScore: "desc" },
    take: 100,
  });

  const content = buildLlmsTxt({
    shopDomain: shop,
    brandSummary: settings?.brandSummary || "",
    shippingPolicyText: settings?.shippingPolicyText || "",
    returnPolicyText: settings?.returnPolicyText || "",
    products: products.map((p) => ({
      title: p.title,
      handle: p.handle,
      aiSummary: p.aiSummary,
      faqs: JSON.parse(p.faqJson || "[]") as Array<{
        question: string;
        answer: string;
      }>,
    })),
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
