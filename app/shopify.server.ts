import "@shopify/shopify-app-remix/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  shopifyApp,
} from "@shopify/shopify-app-remix/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";

export const STARTER_PLAN = "Starter Plan";
export const PRO_PLAN = "Pro Plan";
export const SCALE_PLAN = "Scale Plan";

export const PLAN_LIMITS: Record<string, number> = {
  FREE: 5,
  STARTER: 200,
  PRO: 999999,
  SCALE: 999999,
};

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: "2026-10" as ApiVersion,
  scopes: process.env.SCOPES?.split(",") || [
    "read_products",
    "write_products",
    "write_app_proxy",
    "read_metaobjects",
  ],
  appUrl:
    process.env.SHOPIFY_APP_URL ||
    "https://rankpulse-geo-585472031705.europe-west1.run.app",
  authPathPrefix: "/auth",
  sessionStorage: new PrismaSessionStorage(prisma, {
    connectionRetries: 15,
    connectionRetryIntervalMs: 2000,
  }),
  distribution: AppDistribution.AppStore,
  billing: {
    [STARTER_PLAN]: {
      lineItems: [
        {
          amount: 19,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [PRO_PLAN]: {
      lineItems: [
        {
          amount: 49,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [SCALE_PLAN]: {
      lineItems: [
        {
          amount: 99,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
  },
  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = "2026-10" as ApiVersion;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;

// AI Image Studio 独立硬性图片积分上限（1K 标清 = 1 积分，2K 高清 = 2 积分）
export const IMAGE_GEN_LIMITS: Record<string, number> = {
  FREE: 4,
  STARTER: 60,
  PRO: 200,
  SCALE: 500,
};

// 关键词历史排名追踪可见条数限制（按套餐分层）
export const RANK_HISTORY_LIMITS: Record<string, number> = {
  FREE: 3,
  STARTER: 25,
  PRO: 200,
  SCALE: 500,
};

// AI 联网查询与幻觉检测硬性次数上限（严格锁死 OpenRouter / Perplexity 成本）
export const AI_QUERY_LIMITS: Record<string, number> = {
  FREE: 5,
  STARTER: 50,
  PRO: 300,
  SCALE: 1000,
};

// 双档加购图片积分包（一次性购买，永不过期）
export const IMAGE_PACKS = {
  lite: { credits: 40, priceUsd: 9.0, label: "40 Credits ($9)" },
  value: { credits: 120, priceUsd: 19.0, label: "120 Credits ($19)" },
} as const;
export const IMAGE_PACK_CREDITS = 120;
export const IMAGE_PACK_PRICE_USD = 19.0;

/**
 * 严格校验是否为白名单内的 Staging 自测店（防止非白名单店铺使用 Staging 快捷开关）
 */
export function isWhitelistedStagingShop(shop: string): boolean {
  if (!(process.env.SHOPIFY_APP_URL || "").includes("staging")) return false;
  const allowlist = (
    process.env.STAGING_TEST_SHOPS || "geo-test-store-o6uhbqrb.myshopify.com"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return allowlist.includes(shop);
}

const PLAN_RANK: Record<string, number> = { FREE: 0, STARTER: 1, PRO: 2, SCALE: 3 };

const EXACT_PLAN_MAP: Record<string, "STARTER" | "PRO" | "SCALE"> = {
  [STARTER_PLAN.toLowerCase()]: "STARTER",
  starter: "STARTER",
  "starter plan": "STARTER",
  [PRO_PLAN.toLowerCase()]: "PRO",
  pro: "PRO",
  "pro plan": "PRO",
  "pro unlimited": "PRO",
  [SCALE_PLAN.toLowerCase()]: "SCALE",
  scale: "SCALE",
  "scale plan": "SCALE",
  "ai shelf scale": "SCALE",
  agency: "SCALE",
};

/**
 * 统一从 Shopify activeSubscriptions 中按精确映射取最高档有效套餐（SCALE > PRO > STARTER > FREE）。
 * 若存在 ACTIVE 订阅但名称未命中映射表，打错误告警并保持商家当前档位（绝不静默降级为 FREE）。
 */
export function resolveHighestPlanFromSubs(
  subs: Array<{ name: string; status: string }>,
  currentPlan: string = "FREE"
): "FREE" | "STARTER" | "PRO" | "SCALE" {
  const safeCurrent = (
    currentPlan === "SCALE" || currentPlan === "PRO" || currentPlan === "STARTER"
      ? currentPlan
      : "FREE"
  ) as "FREE" | "STARTER" | "PRO" | "SCALE";

  let best: "FREE" | "STARTER" | "PRO" | "SCALE" = "FREE";
  let hasActiveUnknown = false;

  for (const s of subs) {
    if (s.status !== "ACTIVE") continue;
    const normalized = s.name.trim().toLowerCase();
    const mapped =
      EXACT_PLAN_MAP[normalized] ||
      (normalized.startsWith("scale")
        ? "SCALE"
        : normalized.startsWith("pro")
          ? "PRO"
          : normalized.startsWith("starter")
            ? "STARTER"
            : null);

    if (!mapped) {
      hasActiveUnknown = true;
      console.error(
        `[Billing Alert] Unrecognized ACTIVE subscription name "${s.name}". Preserving current plan "${safeCurrent}" instead of downgrading.`
      );
      continue;
    }
    if ((PLAN_RANK[mapped] ?? 0) > (PLAN_RANK[best] ?? 0)) {
      best = mapped;
    }
  }

  if (hasActiveUnknown && (PLAN_RANK[safeCurrent] ?? 0) > (PLAN_RANK[best] ?? 0)) {
    return safeCurrent;
  }
  return best;
}

/**
 * 获取店铺配置，并在跨月（>=30天）时自动重置月度用量计数器（保留永不过期的 extraImageCredits）
 */
export async function getMonthlyShopSettings(shop: string) {
  await prisma.shopSettings.createMany({
    data: [{ shop }],
    skipDuplicates: true,
  });
  let settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  if (Date.now() - settings.quotaResetAt.getTime() >= thirtyDaysMs) {
    const resetRes = await prisma.shopSettings.updateMany({
      where: { shop, quotaResetAt: settings.quotaResetAt },
      data: {
        optimizedCount: 0,
        imageGenCount: 0,
        aiQueryCount: 0,
        quotaResetAt: new Date(),
      },
    });
    if (resetRes.count > 0) {
      settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });
    }
  }
  return settings;
}
