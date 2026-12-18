import { reserveRequest } from "../app/services/usage-policy.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  cancelProductJobs,
  enqueue,
  claimJob,
  reserve,
  settle,
  owned,
  maxAttempts,
} from "../app/services/product-queue.ts";

const url = new URL(process.env.DATABASE_URL || "file:///");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.searchParams.get("schema") !== "rp_test")
  throw new Error("Requires an isolated local PostgreSQL database with schema=rp_test");

const db = new PrismaClient();
const shop = randomUUID() + ".myshopify.com";
const count = async () => (await db.shopSettings.findUniqueOrThrow({ where: { shop } })).optimizedCount;
const due = (id) => db.productJob.update({ where: { id }, data: { runAt: new Date(0) } });

test("concurrent deliveries, replay, lease expiry and quota settlement", async (t) => {
  t.after(async () => {
    await db.productJob.deleteMany({ where: { shop } });
    await db.shopSettings.deleteMany({ where: { shop } });
    await db.$disconnect();
  });
  const { quotaResetAt } = await db.shopSettings.create({ data: { shop, plan: "PRO", autoOptimize: true } });
  const keys = await Promise.all(
    Array.from({ length: 12 }, () => enqueue(db, shop, "A", "create", "event1"))
  );
  assert.equal(await db.productJob.count({ where: { shop } }), 1);
  const claims = await Promise.all(keys.map((k) => claimJob(db, k)));
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims.find(Boolean);
  const next = await enqueue(db, shop, "A", "update", "event2");
  assert.equal(await claimJob(db, next), null);
  assert.equal(await reserve(db, first, quotaResetAt, 10), true);
  assert.equal(await count(), 1);
  await db.productJob.update({ where: owned(first), data: { output: "saved" } });
  await due(first.id);
  const replacement = await claimJob(db, keys[0]);
  assert.equal(replacement.output, "saved");
  await assert.rejects(settle(db, first));
  assert.equal(await reserve(db, replacement, quotaResetAt, 10), true);
  assert.equal(await count(), 1);
  await assert.rejects(
    settle(db, replacement, async () => {
      throw new Error("rollback");
    })
  );
  assert.equal(await settle(db, replacement, async () => {}), "done");
  assert.equal(await count(), 1);
  assert.equal(await claimJob(db, await enqueue(db, shop, "A", "create", "event1")), null);
  const update = await claimJob(db, next);
  assert.equal(update.attempts, 1);
  await settle(db, update);

  const failure = await enqueue(db, shop, "B", "create", "event3");
  for (let i = 1; i <= maxAttempts; i++) {
    const job = await claimJob(db, failure);
    assert.equal(job.attempts, i);
    assert.ok(await reserve(db, job, quotaResetAt, 10));
    assert.equal(await count(), 2);
    assert.equal(await settle(db, job, undefined, "provider"), i < maxAttempts ? "pending" : "failed");
    assert.equal(await claimJob(db, failure), null);
    await due(job.id);
  }
  assert.equal(await count(), 1);
  const key = await enqueue(db, shop, "C", "create", "event4");
  const old = await claimJob(db, key);
  await reserve(db, old, quotaResetAt, 10);
  await db.shopSettings.update({ where: { shop }, data: { quotaResetAt: new Date(0), optimizedCount: 4 } });
  await settle(db, old);
  assert.equal(await count(), 4);
  const cancelKey = await enqueue(db, shop, "D", "create", "event5");
  const running = await claimJob(db, cancelKey);
  await reserve(db, running, new Date(0), 10);
  assert.equal(await count(), 5);
  await cancelProductJobs(db, shop);
  assert.equal(await count(), 4);
  await assert.rejects(settle(db, running, async () => {}));
  assert.equal(await db.productJob.count({ where: { shop } }), 0);
});

test("daily cap serializes competing operations per shop and UTC day", async t => {
  const client = new PrismaClient();
  const stores = [randomUUID(), randomUUID()];
  t.after(async () => {
    const where = { shop: { in: stores } };
    await client.apiUsage.deleteMany({ where });
    await client.shopSettings.deleteMany({ where });
    await client.$disconnect();
  });
  await client.shopSettings.createMany({ data: stores.map(shop => ({ shop })) });
  const key = { shop: stores[0], day: "2026-12-01", operation: "rank", model: "mock" };
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    reserveRequest(client, { ...key, operation: i % 2 ? "audit" : "rank" }, 3)));
  assert.equal(results.filter(Boolean).length, 3);
  const sums = await client.apiUsage.aggregate({ where: { shop: key.shop }, _sum: { calls: true, unpriced: true } });
  assert.deepEqual(sums._sum, { calls: 3, unpriced: 3 });
  assert.equal(await reserveRequest(client, { ...key, shop: stores[1] }, 3), true);
  assert.equal(await reserveRequest(client, { ...key, day: "2026-12-02" }, 3), true);
});

import { dashboardVisit, markOnce } from "../app/services/merchant-metrics.ts";

test("store milestones survive revalidation and concurrent writes", async t => {
  const client = new PrismaClient();
  const name = randomUUID();
  t.after(async () => {
    await client.shopSettings.deleteMany({ where: { shop: name } });
    await client.$disconnect();
  });
  const store = await client.shopSettings.create({ data: { shop: name } });
  const visit = new Date("2026-01-01T23:55:00Z");
  await dashboardVisit(client, store, visit);
  await dashboardVisit(client, store, new Date("2026-01-02T00:01:00Z"));
  const read = () => client.shopSettings.findUniqueOrThrow({ where: { shop: name } });
  assert.deepEqual((await read()).firstDashboardAt, visit);
  await dashboardVisit(client, await read(), new Date("2026-01-08T00:00:01Z"));
  assert.ok((await read()).returnedD7At);
  assert.equal((await read()).returnedD30At, null);
  await Promise.all([1, 2].map(n => markOnce(client, name, "firstManualAt", new Date(+visit + n))));
  const recorded = (await read()).firstManualAt;
  assert.ok(recorded);
  await markOnce(client, name, "firstManualAt");
  assert.deepEqual((await read()).firstManualAt, recorded);
});

import { schemaProbe } from "../scripts/schema-check.mjs";

test("schema probe catches missing columns even with no merchant rows", async t => {
  const client = new PrismaClient();
  t.after(() => client.$disconnect());
  const probe = schemaProbe(process.env.DATABASE_URL);
  assert.deepEqual(await client.$queryRawUnsafe(probe), []);
  await assert.rejects(client.$transaction(async tx => {
    await tx.$executeRawUnsafe('ALTER TABLE "rp_test"."ShopSettings" RENAME COLUMN "returnedD30At" TO "missing_test_column"');
    await tx.$queryRawUnsafe(probe);
    throw new Error("Probe missed column");
  }), err => err.code === "P2010" && err.meta?.code === "42703");
  assert.deepEqual(await client.$queryRawUnsafe(probe), []);
});

import { saveQuery } from "../app/services/saved-search.ts";

test("saved searches isolate brands and stores and enforce the cap under concurrent saves", async t => {
  const client = new PrismaClient();
  const stores = [randomUUID(), randomUUID()];
  t.after(async () => {
    const where = { shop: { in: stores } };
    await client.rankWatch.deleteMany({ where });
    await client.rankHistory.deleteMany({ where });
    await client.shopSettings.deleteMany({ where });
    await client.$disconnect();
  });
  await client.shopSettings.createMany({ data: stores.map(shop => ({ shop })) });
  const key = { shop: stores[0], keyword: "chair", brandOrDomain: "Oak", engine: "perplexity" };
  await client.rankHistory.create({ data: { ...key, rank: 4 } });
  const save = (brand, shop = stores[0]) => saveQuery(client, shop, key.keyword, brand, key.engine);
  await Promise.all([save("Oak"), save("Oak"), save("Maple"), save("Oak", stores[1])]);
  const rows = await client.rankWatch.findMany({ where: { shop: { in: stores } } });
  assert.equal(rows.length, 3);
  assert.equal(rows.filter(row => row.rank === 4).length, 1);
  assert.ok(rows.every(row => row.nextCheckAt === null && row.notifyEmail === ""));
  const schedule = brand => saveQuery(client, key.shop, key.keyword, brand, key.engine, 24);
  await Promise.all([schedule("Oak"), schedule("Oak"), schedule("Walnut"), schedule("Walnut")]);
  const scheduled = await client.rankWatch.findMany({ where: { shop: key.shop, nextCheckAt: { not: null } } });
  assert.equal(scheduled.length, 2);
  const oak = scheduled.find(row => row.brandOrDomain === "Oak");
  assert.equal(+oak.nextCheckAt, +oak.checkedAt + 86400000);
  assert.equal(oak.notifyEmail, "");
  await saveQuery(client, key.shop, key.keyword, "Oak", key.engine, 48);
  assert.equal(+(await client.rankWatch.findUnique({ where: { id: oak.id } })).nextCheckAt, +oak.nextCheckAt);
  await client.rankWatch.createMany({ data: Array.from({ length: 46 }, (_, i) => ({ ...key, keyword: "k" + i })) });
  const results = await Promise.all([save("Last A"), save("Last B")]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await save("Oak"), true);
  assert.equal(await client.rankWatch.count({ where: { shop: stores[0] } }), 50);
});
