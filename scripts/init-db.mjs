import { PrismaClient } from "@prisma/client";

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const match = dbUrl.match(/[?&]schema=([a-zA-Z0-9_]+)/);
  const schema = match ? match[1] : "public";
  const s = `"${schema}"`;

  const prisma = new PrismaClient();
  try {
    if (schema && schema !== "public") {
      await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS ${s}`);
      console.log(`Ensured PostgreSQL schema ${s} exists.`);
    }

    // 幂等补齐新增字段与新表（绕过 PgBouncer 下 prisma db push 偶尔挂起的问题）
    const ddlStatements = [
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "primaryDomain" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "imageGenCount" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "aiQueryCount" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "extraImageCredits" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "quotaResetAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "collectionsJson" TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "weeklyReportEmail" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "weeklyReportEnabled" BOOLEAN NOT NULL DEFAULT false`,
      `ALTER TABLE IF EXISTS ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "imageAltText" TEXT NOT NULL DEFAULT ''`,
      `CREATE TABLE IF NOT EXISTS ${s}."RankHistory" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "shop" TEXT NOT NULL,
        "keyword" TEXT NOT NULL,
        "brandOrDomain" TEXT NOT NULL,
        "engine" TEXT NOT NULL,
        "rank" INTEGER,
        "topCompetitor" TEXT NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "RankHistory_shop_createdAt_idx" ON ${s}."RankHistory"("shop", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."AiTrafficEvent" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "shop" TEXT NOT NULL,
        "source" TEXT NOT NULL,
        "path" TEXT NOT NULL DEFAULT '/',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "AiTrafficEvent_shop_createdAt_idx" ON ${s}."AiTrafficEvent"("shop", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."HallucinationAlert" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "shop" TEXT NOT NULL,
        "productTitle" TEXT NOT NULL,
        "engine" TEXT NOT NULL,
        "errorType" TEXT NOT NULL DEFAULT 'price_or_spec_discrepancy',
        "aiClaimedValue" TEXT NOT NULL DEFAULT '',
        "verifiedValue" TEXT NOT NULL DEFAULT '',
        "fixed" BOOLEAN NOT NULL DEFAULT false,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "HallucinationAlert_shop_createdAt_idx" ON ${s}."HallucinationAlert"("shop", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."ProcessedCharge" (
        "chargeId" TEXT NOT NULL PRIMARY KEY,
        "shop" TEXT NOT NULL,
        "credits" INTEGER NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "ProcessedCharge_shop_idx" ON ${s}."ProcessedCharge"("shop")`,
      `CREATE TABLE IF NOT EXISTS ${s}."WaitlistLead" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "email" TEXT NOT NULL,
        "storeDomain" TEXT NOT NULL,
        "keyword" TEXT NOT NULL DEFAULT '',
        "lastRank" INTEGER,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "WaitlistLead_createdAt_idx" ON ${s}."WaitlistLead"("createdAt")`,
      `DELETE FROM ${s}."WaitlistLead" a USING ${s}."WaitlistLead" b WHERE a."email" = b."email" AND a."storeDomain" = b."storeDomain" AND (a."createdAt" < b."createdAt" OR (a."createdAt" = b."createdAt" AND a."id" < b."id"))`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistLead_email_storeDomain_key" ON ${s}."WaitlistLead"("email", "storeDomain")`,
      `CREATE TABLE IF NOT EXISTS ${s}."PublicCheckLog" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "ip" TEXT NOT NULL,
        "day" TEXT NOT NULL,
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "PublicCheckLog_day_idx" ON ${s}."PublicCheckLog"("day")`,
      `CREATE INDEX IF NOT EXISTS "PublicCheckLog_ip_createdAt_idx" ON ${s}."PublicCheckLog"("ip", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."PublicCheckDay" (
        "day" TEXT NOT NULL PRIMARY KEY,
        "count" INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX IF NOT EXISTS "ProductGeoRecord_shop_isOptimized_updatedAt_idx" ON ${s}."ProductGeoRecord"("shop", "isOptimized", "updatedAt")`,
    ];

    for (const sql of ddlStatements) {
      try {
        await prisma.$executeRawUnsafe(sql);
      } catch (e) {
        console.warn("DDL step skipped:", e instanceof Error ? e.message : e);
      }
    }
    console.log(`Ensured all columns and tables in schema ${s}.`);
  } catch (err) {
    console.error("init-db error:", err);
  } finally {
    await prisma.$disconnect();
  }
}

main();
