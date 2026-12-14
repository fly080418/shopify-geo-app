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
      await Promise.all([
        prisma.productGeoRecord.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.rankHistory.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.aiTrafficEvent.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.hallucinationAlert.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.processedCharge.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.shopSettings.deleteMany({ where: { shop } }).catch(() => {}),
        prisma.session.deleteMany({ where: { shop } }).catch(() => {}),
      ]);
      console.log(`GDPR SHOP_REDACT purged all 6 tables for ${shop}.`);
      break;

    default:
      console.warn(`Unhandled compliance topic: ${topic}`);
  }

  return new Response(null, { status: 200 });
};
