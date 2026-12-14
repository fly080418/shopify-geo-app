import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, PRO_PLAN, STARTER_PLAN } from "../shopify.server";
import prisma from "../db.server";

const ACTIVE_SUBS_QUERY = `#graphql
  query CheckActiveSubsOnWebhook {
    currentAppInstallation {
      activeSubscriptions {
        name
        status
      }
    }
  }
`;

const PLAN_RANK: Record<string, number> = { FREE: 0, STARTER: 1, PRO: 2 };

/**
 * 订阅状态变更实时同步 Webhook (app_subscriptions/update)
 * 收到任意订阅事件时，直接向 Shopify GraphQL 重查全部 activeSubscriptions 并取最高档，
 * 彻底避免升级时旧订阅 CANCELLED 乱序到达导致已付费客户被误降级为 FREE。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin } = await authenticate.webhook(request);

  try {
    if (!admin) return new Response(null, { status: 200 });

    const res = await admin.graphql(ACTIVE_SUBS_QUERY);
    const data = (await res.json()) as {
      data?: {
        currentAppInstallation?: {
          activeSubscriptions?: Array<{ name: string; status: string }>;
        };
      };
    };

    const subs = (data.data?.currentAppInstallation?.activeSubscriptions || []).filter(
      (s) => s.status === "ACTIVE"
    );

    let bestPlan = "FREE";
    for (const s of subs) {
      const lower = s.name.toLowerCase();
      const candidate =
        lower.includes("pro") || s.name === PRO_PLAN
          ? "PRO"
          : lower.includes("starter") || s.name === STARTER_PLAN
            ? "STARTER"
            : "FREE";
      if ((PLAN_RANK[candidate] ?? 0) > (PLAN_RANK[bestPlan] ?? 0)) {
        bestPlan = candidate;
      }
    }

    await prisma.shopSettings.upsert({
      where: { shop },
      update: { plan: bestPlan },
      create: { shop, plan: bestPlan },
    });
    console.log(`Synced activeSubscriptions webhook for ${shop} -> ${bestPlan}`);
  } catch (err) {
    console.error("app_subscriptions/update webhook error:", err);
    return new Response("Retryable subscription sync error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
