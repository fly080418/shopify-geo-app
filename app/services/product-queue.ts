import { createHash, randomUUID } from "node:crypto";
import type { PrismaClient, Prisma, ProductJob } from "@prisma/client";

export const maxAttempts = 5;
const leaseMs = 180_000;
export type Persist = (tx: Prisma.TransactionClient) => Promise<void>;

export function eventKey(shop: string, kind: string, productId: string, event: string) {
  return createHash("sha256")
    .update(JSON.stringify([shop, kind, productId, event]))
    .digest("hex");
}

export async function enqueue(
  db: PrismaClient,
  shop: string,
  productId: string,
  kind: string,
  event: string
) {
  const key = eventKey(shop, kind, productId, event);
  await db.productJob.createMany({
    data: [{ shop, productId, kind, runAt: new Date(), eventKey: key }],
    skipDuplicates: true,
  });
  return key;
}

// Only the oldest unfinished event for a product can run, even on separate Cloud Run instances.
export async function claimJob(db: PrismaClient, key: string | null = null) {
  const lease = randomUUID();
  const now = new Date();
  const rows = await db.$queryRaw<ProductJob[]>`
    UPDATE "ProductJob" SET "state"='running', "lease"=${lease}, "attempts"="attempts"+1,
      "runAt"=(${new Date(
        now.getTime() + leaseMs
      )}::timestamptz AT TIME ZONE 'UTC'), "updatedAt"=(${now}::timestamptz AT TIME ZONE 'UTC')
    WHERE "id" = (
      SELECT j."id" FROM "ProductJob" j
      WHERE j."state" IN ('pending','running') AND j."runAt" <= (${now}::timestamptz AT TIME ZONE 'UTC')
        AND (${key}::text IS NULL OR j."eventKey"=${key})
        AND NOT EXISTS (
          SELECT 1 FROM "ProductJob" older WHERE older."shop"=j."shop"
            AND older."productId"=j."productId" AND older."id"<j."id"
            AND older."state" IN ('pending','running')
        )
      ORDER BY j."runAt", j."id" LIMIT 1 FOR UPDATE SKIP LOCKED
    ) RETURNING *`;
  return rows[0] ?? null;
}

export function owned(job: ProductJob) {
  return { id: job.id, state: "running", lease: job.lease };
}

export async function reserve(db: PrismaClient, job: ProductJob, reset: Date, limit: number) {
  if (job.reservedAt) return true;
  return db.$transaction(async (tx) => {
    const result = await tx.shopSettings.updateMany({
      where: {
        shop: job.shop,
        plan: { in: ["PRO", "SCALE"] },
        autoOptimize: true,
        quotaResetAt: reset,
        optimizedCount: { lt: limit },
      },
      data: { optimizedCount: { increment: 1 } },
    });
    if (!result.count) return false;
    await tx.productJob.update({ where: { ...owned(job), reservedAt: null }, data: { reservedAt: reset } });
    return true;
  });
}

// The product write, credit settlement and job transition commit together.
export async function settle(db: PrismaClient, job: ProductJob, persist?: Persist, failure?: string) {
  const retry = !!failure && job.attempts < maxAttempts;
  const state = retry ? "pending" : failure ? "failed" : "done";
  return db.$transaction(async (tx) => {
    const current = await tx.productJob.update({
      where: owned(job),
      data: {
        state,
        lease: "",
        lastError: failure || "",
        runAt: new Date(Date.now() + (retry ? 30_000 * 2 ** (job.attempts - 1) : 0)),
        ...(retry ? {} : { output: "" }),
      },
    });
    if (persist) await persist(tx);
    if (!retry && !persist && current.reservedAt) {
      await tx.shopSettings.updateMany({
        where: { shop: job.shop, quotaResetAt: current.reservedAt, optimizedCount: { gt: 0 } },
        data: { optimizedCount: { decrement: 1 } },
      });
    }
    return state;
  });
}

// Uninstall must cancel pending work without leaking reservations into a reinstall.
export async function cancelProductJobs(db: PrismaClient, shop: string) {
  await db.$transaction(tx => cancelShopJobs(tx, shop));
}

export async function cancelShopJobs(tx: Prisma.TransactionClient, shop: string) {
  // Delete and count only the reservations that were actually cancelled under this lock.
  await tx.$executeRaw`
    WITH removed AS (
      DELETE FROM "ProductJob" WHERE "shop"=${shop}
      RETURNING "reservedAt", "state"
    )
    UPDATE "ShopSettings" settings
    SET "optimizedCount" = GREATEST(0, settings."optimizedCount" - (
      SELECT COUNT(*)::integer FROM removed
      WHERE "reservedAt" = settings."quotaResetAt" AND "state" IN ('pending','running')
    ))
    WHERE settings."shop"=${shop}`;
}
