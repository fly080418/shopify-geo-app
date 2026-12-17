import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

/**
 * Shopify 强制 GDPR 合规 Webhook：
 * - CUSTOMERS_DATA_REQUEST: 本应用不存储任何买家个人隐私数据（PII），返回 200 确认
 * - CUSTOMERS_REDACT: 本应用不存储任何买家个人隐私数据（PII），返回 200 确认
 * - SHOP_REDACT: 商家卸载 48 小时后，彻底清空该店铺在全部 6 张表中的所有数据
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received compliance webhook ${topic} for ${shop}`);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // RankPulse 仅存储店铺级商品 GEO 数据，不存储任何客户 PII
      console.log(`GDPR CUSTOMERS_DATA_REQUEST acknowledged for ${shop} (no customer PII stored).`);
      break;

    case "CUSTOMERS_REDACT":
      // 无客户 PII 需要删除，记录审计日志并返回 200
      console.log(`GDPR CUSTOMERS_REDACT acknowledged for ${shop} (no customer PII stored).`);
      break;

    case "SHOP_REDACT":
      try {
        const settingsRow = await prisma.shopSettings.findUnique({
          where: { shop },
          select: { primaryDomain: true },
        });
        const baseDomains = [shop.toLowerCase(), (settingsRow?.primaryDomain || "").toLowerCase()]
          .map((d) => d.replace(/^www\./, "").trim())
          .filter(Boolean);
        const domainsToPurge = Array.from(
          new Set(baseDomains.flatMap((d) => [d, `www.${d}`]))
        );
        await Promise.all([
          prisma.watchTarget.deleteMany({ where: { shop } }),
          prisma.productJob.deleteMany({ where: { shop } }),
          prisma.apiUsage.deleteMany({ where: { shop } }),
          prisma.productGeoRecord.deleteMany({ where: { shop } }),
          prisma.rankHistory.deleteMany({ where: { shop } }),
          prisma.aiTrafficEvent.deleteMany({ where: { shop } }),
          prisma.hallucinationAlert.deleteMany({ where: { shop } }),
          prisma.processedCharge.deleteMany({ where: { shop } }),
          prisma.waitlistLead.deleteMany({ where: { storeDomain: { in: domainsToPurge } } }),
          prisma.publicReport.deleteMany({ where: { storeDomain: { in: domainsToPurge } } }),
          prisma.publicCheckDay.deleteMany({ where: { day: { startsWith: `track:${shop}:` } } }),
          prisma.shopSettings.deleteMany({ where: { shop } }),
          prisma.session.deleteMany({ where: { shop } }),
        ]);
        console.log(`GDPR SHOP_REDACT purged shop data for ${shop}.`);
      } catch (err) {
        console.error(`GDPR SHOP_REDACT failed for ${shop}:`, err);
        return new Response("Redaction failed, please retry", { status: 500 });
      }
      break;

    default:
      console.warn(`Unhandled compliance topic: ${topic}`);
  }

  return new Response(null, { status: 200 });
};
