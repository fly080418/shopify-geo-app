import { json } from "@remix-run/node";
import prisma from "../db.server";

/**
 * Cloud Run 健康检查与就绪探针端点：GET /health
 */
export const loader = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return json(
      { status: "ok", db: "connected", timestamp: new Date().toISOString() },
      { status: 200 }
    );
  } catch (err) {
    console.error("Health check DB error:", err);
    return json(
      { status: "degraded", db: "error" },
      { status: 503 }
    );
  }
};
