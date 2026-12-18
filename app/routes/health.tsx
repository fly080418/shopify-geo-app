import { schemaProbe } from "../../scripts/schema-check.mjs";
import { json } from "@remix-run/node";
import prisma from "../db.server";

/**
 * Cloud Run 健康检查与就绪探针端点：GET /health
 */
export const loader = async () => {
  try {
    await prisma.$queryRawUnsafe(schemaProbe(process.env.DATABASE_URL || ""));
    return json(
      { status: "ok", db: "connected", schema: "verified", timestamp: new Date().toISOString() },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("Health check DB/schema error", err instanceof Error ? err.name : "unknown");
    return json(
      { status: "degraded", db: "error", schema: "mismatch_or_unreachable" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
};
