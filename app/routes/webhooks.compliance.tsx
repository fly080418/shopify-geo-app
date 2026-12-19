import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

/**
 * Shopify 强制 GDPR 合规 Webhook：
 * - CUSTOMERS_DATA_REQUEST: 本应用不存储任何买家个人隐私数据（PII），返回 200 确认
 * - CUSTOMERS_REDACT: 本应用不存储任何买家个人隐私数据（PII），返回 200 确认
 * - SHOP_REDACT: 商家卸载 48 小时后，彻底清空该店铺在业务表中的数据以及代理账户绑定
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
        await prisma.$transaction(async tx => {
          const settingsRow = await tx.shopSettings.findUnique({
            where: { shop },
            select: { primaryDomain: true },
          });
          const baseDomains = [shop.toLowerCase(), (settingsRow?.primaryDomain || "").toLowerCase()]
            .map((d) => d.replace(/^www\./, "").trim())
            .filter(Boolean);
          const domainsToPurge = Array.from(
            new Set(baseDomains.flatMap((d) => [d, `www.${d}`]))
          );
          const agencies = await tx.agencyAccount.findMany({
            where: { OR: domainsToPurge.map(domain => ({ shopsJson: { contains: domain, mode: "insensitive" as const } })) },
            select: { id: true, shopsJson: true },
          });
          for (const agency of agencies) {
            const bound: string[] = JSON.parse(agency.shopsJson);
            const retained = bound.filter(domain => !domainsToPurge.includes(domain.trim().toLowerCase()));
            if (retained.length !== bound.length) {
              await tx.agencyAccount.update({
                where: { id: agency.id, shopsJson: agency.shopsJson },
                data: { shopsJson: JSON.stringify(retained) },
              });
            }
          }
          await Promise.all([
            tx.rankWatch.deleteMany({ where: { shop } }),
            tx.watchTarget.deleteMany({ where: { shop } }),
            tx.productJob.deleteMany({ where: { shop } }),
            tx.apiUsage.deleteMany({ where: { shop } }),
            tx.productGeoRecord.deleteMany({ where: { shop } }),
            tx.answerSample.deleteMany({ where: { shop } }),
            tx.rankHistory.deleteMany({ where: { shop } }),
            tx.aiTrafficEvent.deleteMany({ where: { shop } }),
            tx.priceObservation.deleteMany({ where: { shop } }),
            tx.hallucinationAlert.deleteMany({ where: { shop } }),
            tx.processedCharge.deleteMany({ where: { shop } }),
            tx.waitlistLead.deleteMany({ where: { storeDomain: { in: domainsToPurge } } }),
            tx.publicReport.deleteMany({ where: { storeDomain: { in: domainsToPurge } } }),
            tx.publicCheckDay.deleteMany({ where: { day: { startsWith: `track:${shop}:` } } }),
            tx.shopSettings.deleteMany({ where: { shop } }),
            tx.session.deleteMany({ where: { shop } }),
          ]);
        });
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
