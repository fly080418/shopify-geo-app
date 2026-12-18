import { markOnce } from "../services/merchant-metrics";
import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, resolveHighestPlanFromSubs } from "../shopify.server";
import prisma from "../db.server";

const ACTIVE_SUBS_QUERY = `#graphql
  query CheckActiveSubsOnWebhook {
    currentAppInstallation {
      activeSubscriptions {
        name
        status
        test
      }
    }
  }
`;

/**
 * 订阅状态变更实时同步 Webhook (app_subscriptions/update)
 * 收到订阅事件时重查 Shopify GraphQL 取最高档；若 GraphQL 报错或返回不完整，绝不覆盖 DB，返回 500 触发重试。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin, topic } = await authenticate.webhook(request);
  if (topic !== "APP_SUBSCRIPTIONS_UPDATE") return new Response(null, { status: 400 });

  try {
    if (!admin) {
      console.warn(`app_subscriptions/update missing offline admin client for ${shop}, returning 500 for retry`);
      return new Response("Missing offline admin client, retry later", { status: 500 });
    }

    const res = await admin.graphql(ACTIVE_SUBS_QUERY);
    const data = (await res.json()) as {
      data?: {
        currentAppInstallation?: {
          activeSubscriptions?: Array<{ name: string; status: string; test: boolean }>;
        } | null;
      };
      errors?: Array<{ message: string }>;
    };

    if (
      (data.errors && data.errors.length > 0) ||
      !data.data?.currentAppInstallation?.activeSubscriptions
    ) {
      throw new Error(
        `Unreliable activeSubscriptions response: ${data.errors?.map((e) => e.message).join("; ") || "missing installation"}`
      );
    }

    const existingShop = await prisma.shopSettings.findUnique({
      where: { shop },
      select: { plan: true },
    });
    const bestPlan = resolveHighestPlanFromSubs(
      data.data.currentAppInstallation.activeSubscriptions,
      existingShop?.plan || "FREE"
    );

    await prisma.shopSettings.upsert({
      where: { shop },
      update: { plan: bestPlan },
      create: { shop, plan: bestPlan },
    });
    const live = data.data.currentAppInstallation.activeSubscriptions.filter(sub => sub.test === false);
    if (resolveHighestPlanFromSubs(live) !== "FREE") await markOnce(prisma, shop, "firstSubscriptionAt");
    console.log(`Synced activeSubscriptions webhook for ${shop} -> ${bestPlan}`);
  } catch (err) {
    console.error("app_subscriptions/update webhook error:", err);
    return new Response("Retryable subscription sync error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
