import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, PRO_PLAN, STARTER_PLAN } from "../shopify.server";
import prisma from "../db.server";

/**
 * 订阅状态变更实时同步 Webhook (app_subscriptions/update)
 * 当商家在 Shopify 后台升级、降级或取消订阅时，立刻同步 ShopSettings.plan，
 * 防止客户取消订阅后不访问 Billing 页而永久保留 Pro 权益。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  try {
    const sub = (payload as Record<string, unknown>)?.app_subscription as
      | { name?: string; status?: string }
      | undefined;

    if (sub) {
      const status = String(sub.status || "").toUpperCase();
      const name = String(sub.name || "");
      const lower = name.toLowerCase();

      let nextPlan = "FREE";
      if (status === "ACTIVE") {
        if (lower.includes("pro") || name === PRO_PLAN) {
          nextPlan = "PRO";
        } else if (lower.includes("starter") || name === STARTER_PLAN) {
          nextPlan = "STARTER";
        } else {
          nextPlan = "FREE";
        }
      }

      await prisma.shopSettings.upsert({
        where: { shop },
        update: { plan: nextPlan },
        create: { shop, plan: nextPlan },
      });
      console.log(`Synced subscription webhook for ${shop}: ${status} (${name}) -> ${nextPlan}`);
    }
  } catch (err) {
    console.error("app_subscriptions/update webhook error:", err);
  }

  return new Response(null, { status: 200 });
};
