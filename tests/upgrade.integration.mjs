import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/rankpulse_ci");
assert.equal(url.searchParams.get("schema"), "rp_test");
const run = (...args) => execFileSync(process.execPath, args, {stdio:"inherit"});
const push = (...args) => run("node_modules/prisma/build/index.js", "db", "push", "--skip-generate", ...args);
for (const mode of ["push", "fallback"]) {
  url.searchParams.set("schema", "upgrade_" + mode + "_" + Date.now());
  process.env.DATABASE_URL = url.href;
  push("--schema", "tests/fixtures/main-5daaf19.prisma");
  const db = new PrismaClient();
  try {
    await db.$executeRaw`INSERT INTO "Session" (id,shop,state,"accessToken") VALUES ('s','demo','ok','fixture')`;
    await db.$executeRaw`INSERT INTO "ShopSettings" (id,shop,plan,"optimizedCount","updatedAt") VALUES ('a','demo','PRO',37,now())`;
    await db.$executeRaw`INSERT INTO "ProductGeoRecord" (id,shop,"productId",title,handle,"aiSummary","updatedAt") VALUES ('p','demo','123','Bag','bag','Original',now())`;
    run("scripts/wait-db.mjs");
    if (mode === "push") push();
    run("scripts/init-db.mjs");
    run("scripts/init-db.mjs");
    run("node_modules/prisma/build/index.js", "migrate", "diff", "--from-schema-datasource", "prisma/schema.prisma", "--to-schema-datamodel", "prisma/schema.prisma", "--exit-code");
    assert.equal((await db.session.findUniqueOrThrow({where:{id:"s"}})).accessToken,"fixture");
    const settings = await db.shopSettings.findUniqueOrThrow({where:{id:"a"}});
    assert.equal(settings.plan,"PRO");
    assert.equal(settings.optimizedCount,37);
    assert.equal(settings.aiQueryCount,0);
    const product = await db.productGeoRecord.findUniqueOrThrow({where:{id:"p"}});
    assert.equal(product.aiSummary,"Original");
    assert.equal(product.priceStale,false);
    await db.$executeRaw`UPDATE "ShopSettings" SET "optimizedCount" = 38 WHERE id = 'a'`;
    assert.equal((await db.shopSettings.findUniqueOrThrow({where:{id:"a"}})).optimizedCount,38);
    console.log("Upgrade verified",mode);
  } finally {
    await db.$disconnect();
  }
}
