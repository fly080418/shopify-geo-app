import { schemaName, schemaProbe } from "./schema-check.mjs";
import { PrismaClient } from "@prisma/client";

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const schema = schemaName(dbUrl);
  const s = '"' + schema.replaceAll('"', '""') + '"';

  const prisma = new PrismaClient();
  try {
    if (schema && schema !== "public") {
      await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS ${s}`);
      console.log(`Ensured PostgreSQL schema ${s} exists.`);
    }

    // 幂等补齐新增字段与新表（绕过 PgBouncer 下 prisma db push 偶尔挂起的问题）
    const ddlStatements = [
      `CREATE TABLE IF NOT EXISTS ${s}."RankWatch" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "keyword" TEXT NOT NULL,
    "brandOrDomain" TEXT NOT NULL,
    "engine" TEXT NOT NULL,
    "nextCheckAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3),
    "rank" INTEGER,
    "previousRank" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'SAVED',
    "notifyEmail" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankWatch_pkey" PRIMARY KEY ("id")
)`,
      `CREATE INDEX IF NOT EXISTS "RankWatch_nextCheckAt_idx" ON ${s}."RankWatch"("nextCheckAt")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "RankWatch_shop_keyword_brandOrDomain_engine_key" ON ${s}."RankWatch"("shop", "keyword", "brandOrDomain", "engine")`,
      `CREATE TABLE IF NOT EXISTS ${s}."WatchTarget" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "variantId" TEXT NOT NULL DEFAULT '',
    "variantLabel" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT '',
    "engine" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastCheckAt" TIMESTAMP(3),
    "lastStatus" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WatchTarget_pkey" PRIMARY KEY ("id")
)`,
      `CREATE INDEX IF NOT EXISTS "WatchTarget_shop_enabled_lastCheckAt_idx" ON ${s}."WatchTarget"("shop", "enabled", "lastCheckAt")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "WatchTarget_shop_productId_variantId_country_engine_key" ON ${s}."WatchTarget"("shop", "productId", "variantId", "country", "engine")`,
      `CREATE TABLE IF NOT EXISTS ${s}."ProductJob" (
    "id" BIGSERIAL NOT NULL,
    "eventKey" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease" TEXT NOT NULL DEFAULT '',
    "reservedAt" TIMESTAMP(3),
    "output" TEXT NOT NULL DEFAULT '',
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductJob_pkey" PRIMARY KEY ("id")
)`,
      `CREATE TABLE IF NOT EXISTS ${s}."ApiUsage" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "costMicros" BIGINT NOT NULL DEFAULT 0,
    "unpriced" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ApiUsage_pkey" PRIMARY KEY ("id")
)`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "ProductJob_eventKey_key" ON ${s}."ProductJob"("eventKey")`,
      `CREATE INDEX IF NOT EXISTS "ProductJob_state_runAt_idx" ON ${s}."ProductJob"("state", "runAt")`,
      `CREATE INDEX IF NOT EXISTS "ProductJob_shop_productId_id_idx" ON ${s}."ProductJob"("shop", "productId", "id")`,
      `CREATE INDEX IF NOT EXISTS "ApiUsage_day_idx" ON ${s}."ApiUsage"("day")`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "ApiUsage_shop_day_operation_model_key" ON ${s}."ApiUsage"("shop", "day", "operation", "model")`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "primaryDomain" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "imageGenCount" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "aiQueryCount" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "extraImageCredits" INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "quotaResetAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "collectionsJson" TEXT NOT NULL DEFAULT '[]'`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "digestEmail" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "digestNextAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "digestRetryAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "firstDashboardAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "firstAuditAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "firstManualAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "firstSubscriptionAt" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "returnedD7At" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "returnedD30At" TIMESTAMP(3)`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "weeklyReportEmail" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE IF EXISTS ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "weeklyReportEnabled" BOOLEAN NOT NULL DEFAULT false`,
      `ALTER TABLE IF EXISTS ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "imageAltText" TEXT NOT NULL DEFAULT ''`,
      `CREATE TABLE IF NOT EXISTS ${s}."AnswerSample" (
        "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "question" TEXT NOT NULL,
        "target" TEXT NOT NULL, "engine" TEXT NOT NULL, "model" TEXT NOT NULL,
        "answer" TEXT NOT NULL, "evidence" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE INDEX IF NOT EXISTS "AnswerSample_shop_createdAt_idx" ON ${s}."AnswerSample"("shop","createdAt")`,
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
      `ALTER TABLE ${s}."RankHistory" ADD COLUMN IF NOT EXISTS "recommendationsJson" TEXT`,
      `ALTER TABLE ${s}."RankHistory" ADD COLUMN IF NOT EXISTS "storeCited" BOOLEAN`,
      `CREATE INDEX IF NOT EXISTS "RankHistory_shop_createdAt_idx" ON ${s}."RankHistory"("shop", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."AiTrafficEvent" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "shop" TEXT NOT NULL,
        "source" TEXT NOT NULL,
        "path" TEXT NOT NULL DEFAULT '/',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `CREATE INDEX IF NOT EXISTS "AiTrafficEvent_shop_createdAt_idx" ON ${s}."AiTrafficEvent"("shop", "createdAt")`,
      `CREATE TABLE IF NOT EXISTS ${s}."PriceObservation" (
        "id" TEXT PRIMARY KEY, "shop" TEXT NOT NULL, "engine" TEXT NOT NULL,
        "status" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
      `CREATE INDEX IF NOT EXISTS "PriceObservation_shop_createdAt_idx" ON ${s}."PriceObservation"("shop","createdAt")`,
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
      `CREATE UNIQUE INDEX IF NOT EXISTS "WaitlistLead_email_storeDomain_key" ON ${s}."WaitlistLead"("email", "storeDomain")`,
      `CREATE TABLE IF NOT EXISTS ${s}."PublicCheckDay" (
        "day" TEXT NOT NULL PRIMARY KEY,
        "count" INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS ${s}."AgencyAccount" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "name" TEXT NOT NULL DEFAULT 'RankPulse Partner Agency',
        "brandLogoUrl" TEXT NOT NULL DEFAULT '',
        "apiKey" TEXT NOT NULL UNIQUE,
        "tier" TEXT NOT NULL DEFAULT 'STARTER',
        "maxStores" INTEGER NOT NULL DEFAULT 5,
        "shopsJson" TEXT NOT NULL DEFAULT '[]',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `ALTER TABLE ${s}."AgencyAccount" ADD COLUMN IF NOT EXISTS "tier" TEXT NOT NULL DEFAULT 'STARTER'`,
      `ALTER TABLE ${s}."AgencyAccount" ADD COLUMN IF NOT EXISTS "maxStores" INTEGER NOT NULL DEFAULT 5`,
      `UPDATE ${s}."AgencyAccount" SET "maxStores" = json_array_length("shopsJson"::json) WHERE "shopsJson" LIKE '[%' AND "maxStores" < json_array_length("shopsJson"::json)`,
      `CREATE TABLE IF NOT EXISTS ${s}."PublicReport" (
        "id" TEXT NOT NULL PRIMARY KEY,
        "storeDomain" TEXT NOT NULL,
        "keyword" TEXT NOT NULL,
        "rank" INTEGER,
        "engineLabel" TEXT NOT NULL DEFAULT 'Perplexity Sonar',
        "summary" TEXT NOT NULL DEFAULT '',
        "rawAnswer" TEXT NOT NULL DEFAULT '',
        "top3Json" TEXT NOT NULL DEFAULT '[]',
        "citationsJson" TEXT NOT NULL DEFAULT '[]',
        "gapPreview" TEXT NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "resolvedAt" TIMESTAMP(3)`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "checkedAt" TIMESTAMP(3)`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "recheckAt" TIMESTAMP(3)`,
      `ALTER TABLE ${s}."PublicReport" ADD COLUMN IF NOT EXISTS "listedCount" INTEGER`,
      `ALTER TABLE ${s}."PublicReport" ADD COLUMN IF NOT EXISTS "priceJson" TEXT`,
      `ALTER TABLE ${s}."RankHistory" ADD COLUMN IF NOT EXISTS "evidence" TEXT`,
      `ALTER TABLE ${s}."PriceObservation" ADD COLUMN IF NOT EXISTS "evidence" TEXT`,
      `ALTER TABLE ${s}."RankHistory" ADD COLUMN IF NOT EXISTS "sourcesJson" TEXT`,
      `CREATE INDEX IF NOT EXISTS "PublicReport_createdAt_idx" ON ${s}."PublicReport"("createdAt")`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "productId" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "variantId" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "country" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "variantLabel" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "rawAnswer" TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE ${s}."HallucinationAlert" ADD COLUMN IF NOT EXISTS "citationsJson" TEXT NOT NULL DEFAULT '[]'`,
    `ALTER TABLE ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "lastPriceCheckAt" TIMESTAMP(3)`,
    `ALTER TABLE ${s}."ShopSettings" ADD COLUMN IF NOT EXISTS "monitorCursor" TEXT NOT NULL DEFAULT ''`,
    `CREATE INDEX IF NOT EXISTS "ShopSettings_lastPriceCheckAt_shop_idx" ON ${s}."ShopSettings"("lastPriceCheckAt","shop")`,
      `ALTER TABLE ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "priceStale" BOOLEAN NOT NULL DEFAULT false`,
      `ALTER TABLE ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "rankBaselineId" TEXT`,
      `ALTER TABLE ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "schemaScoreBefore" INTEGER`,
      `ALTER TABLE ${s}."ProductGeoRecord" ADD COLUMN IF NOT EXISTS "schemaScoreAfter" INTEGER`,
      `CREATE INDEX IF NOT EXISTS "ProductGeoRecord_shop_isOptimized_updatedAt_idx" ON ${s}."ProductGeoRecord"("shop", "isOptimized", "updatedAt")`,
    ];

    for (const sql of ddlStatements) {
      if (
        sql.includes("WaitlistLead_email_storeDomain_key") ||
        sql.includes(`UPDATE ${s}."AgencyAccount"`)
      ) {
        try {
          await prisma.$executeRawUnsafe(sql);
        } catch (softErr) {
          console.warn("Non-fatal migration step skipped:", softErr instanceof Error ? softErr.message : softErr);
        }
      } else {
        await prisma.$executeRawUnsafe(sql);
      }
    }

    // 开启全表 Row Level Security（防 Supabase Data API / anon key 未授权扫库；Prisma 服务端直连不受影响）
    const rlsTables = [
      "RankWatch",
      "ProductJob",
      "ApiUsage",
      "WatchTarget",
      "Session",
      "AnswerSample",
      "PriceObservation",
      "ShopSettings",
      "ProductGeoRecord",
      "RankHistory",
      "AiTrafficEvent",
      "HallucinationAlert",
      "ProcessedCharge",
      "WaitlistLead",
      "PublicCheckDay",
      "AgencyAccount",
      "PublicReport",
    ];
    for (const table of rlsTables) {
      try {
        await prisma.$executeRawUnsafe(`ALTER TABLE IF EXISTS ${s}."${table}" ENABLE ROW LEVEL SECURITY`);
      } catch (rlsErr) {
        console.warn(`Non-fatal RLS enable skipped for ${table}:`, rlsErr instanceof Error ? rlsErr.message : rlsErr);
      }
    }
    await prisma.$queryRawUnsafe(schemaProbe(dbUrl));
    console.log("Verified all Prisma tables and scalar column names.");
  } catch (err) {
    console.error("init-db fatal error:", err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main();
