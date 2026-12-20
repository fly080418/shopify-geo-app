import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate, IMAGE_PACKS } from "../shopify.server";
import { verifiedPack, type Purchase } from "../services/credit-policy";
import prisma from "../db.server";


/**
 * 一次性图片加油包 Webhook 兜底 (app_purchases_one_time/update)
 * 防止商家付款后关闭页面或断网导致漏发积分；通过 ProcessedCharge 主键严格幂等防重复入账。
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, payload, admin } = await authenticate.webhook(request);

  try {
    const purchase = (payload as { app_purchase_one_time?: { admin_graphql_api_id?: string; id?: string | number; name?: string; status?: string } })?.app_purchase_one_time;
    const status = String(purchase?.status || "").toUpperCase();
    const rawId = String(purchase?.admin_graphql_api_id || purchase?.id || "").trim();
    const chargeId = rawId.includes("/") ? rawId.split("/").pop() || rawId : rawId;
    if (status !== "ACTIVE" || !/^\d+$/.test(chargeId)) return new Response(null, { status: 200 });
    if (!admin) return new Response(null, { status: 503 });
    const response = await admin.graphql(`#graphql
      query VerifyPack($id: ID!) {
        node(id: $id) { ... on AppPurchaseOneTime { status test price { amount currencyCode } } }
      }`, { variables: { id: "gid://shopify/AppPurchaseOneTime/" + chargeId } });
    const body = await response.json() as { data?: { node?: Purchase }; errors?: unknown[] };
    if (body.errors?.length || !body.data?.node) throw new Error("Purchase verification unavailable");
    const pack = verifiedPack(body.data.node, Object.values(IMAGE_PACKS), process.env.SHOPIFY_BILLING_TEST === "true");
    if (!pack) return new Response(null, { status: 200 });
    const credits = pack.credits;

    const credited = await prisma.$transaction(async (tx) => {
      const inserted = await tx.processedCharge.createMany({
        data: [{ chargeId, shop, credits }], skipDuplicates: true,
      });
      if (!inserted.count) return false;
      await tx.shopSettings.upsert({
        where: { shop },
        update: { extraImageCredits: { increment: credits } },
        create: { shop, extraImageCredits: credits },
      });
      return true;
    });

    if (credited) console.log(`[webhook] app_purchases_one_time/update credited ${credits} to ${shop} (charge=${chargeId})`);
  } catch (err) {
    console.error("app_purchases_one_time/update webhook error:", err);
    return new Response("Retryable one-time purchase sync error", { status: 500 });
  }

  return new Response(null, { status: 200 });
};
