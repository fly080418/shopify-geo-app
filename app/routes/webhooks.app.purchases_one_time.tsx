import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

function resolveCreditsFromPackName(name: string): number {
  const low = (name || "").toLowerCase();
  if (low.includes("120")) return 120;
  if (low.includes("40")) return 40;
  const m = low.match(/(\d+)\s*(?:credit|image)/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isInteger(n) && n > 0 && n <= 1000) return n;
  }
  return 0;
}

/**
 * 一次性图片加油包 Webhook 兜底 (app_purchases_one_time/update)
 * 防止商家付款后关闭页面或断网导致漏发积分；通过 ProcessedCharge 主键严格幂等防重复入账。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload } = await authenticate.webhook(request);

  try {
    const purchase = (payload as { app_purchase_one_time?: { admin_graphql_api_id?: string; id?: string | number; name?: string; status?: string } })?.app_purchase_one_time;
    const status = String(purchase?.status || "").toUpperCase();
    const rawId = String(purchase?.admin_graphql_api_id || purchase?.id || "").trim();
    const chargeId = rawId.includes("/") ? rawId.split("/").pop() || rawId : rawId;
    const credits = resolveCreditsFromPackName(String(purchase?.name || ""));

    if (status !== "ACTIVE" || !chargeId || credits <= 0) {
      return new Response(null, { status: 200 });
    }

    await prisma.$transaction(async (tx) => {
      const existing = await tx.processedCharge.findUnique({ where: { chargeId } });
      if (existing) return;
      await tx.processedCharge.create({ data: { chargeId, shop, credits } });
      await tx.shopSettings.upsert({
        where: { shop },
        update: { extraImageCredits: { increment: credits } },
        create: { shop, extraImageCredits: credits },
      });
    });

    console.log(`[webhook] app_purchases_one_time/update credited ${credits} to ${shop} (charge=${chargeId})`);
  } catch (err) {
    console.error("app_purchases_one_time/update webhook error:", err);
    return new Response("Retryable one-time purchase sync error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
