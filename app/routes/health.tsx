import { json } from "@remix-run/node";
import prisma from "../db.server";

/**
 * Cloud Run 健康检查与就绪探针端点：GET /health
 */
export const loader = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    // 校验关键表与最新列是否已同步到数据库，防止 schema 缺失被静默掩盖
    await Promise.all([
      prisma.hallucinationAlert.findFirst({
        select: { id: true, productId: true, rawAnswer: true, citationsJson: true },
      }),
      prisma.productGeoRecord.findFirst({ select: { id: true, priceStale: true } }),
      prisma.publicCheckDay.findFirst({ select: { day: true } }),
      prisma.waitlistLead.findFirst({ select: { id: true } }),
    ]);
    return json(
      { status: "ok", db: "connected", schema: "verified", timestamp: new Date().toISOString() },
      { status: 200 }
    );
  } catch (err) {
    console.error("Health check DB/schema error:", err);
    return json(
      { status: "degraded", db: "error", schema: "mismatch_or_unreachable" },
      { status: 503 }
    );
  }
};
