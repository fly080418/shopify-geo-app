import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const url = new URL(process.env.DATABASE_URL || "file:///");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.searchParams.get("schema") !== "rp_test")
  throw new Error("Use an isolated local PostgreSQL instance with schema=rp_test");
Object.assign(process.env, {
  SHOPIFY_API_KEY: "local-app",
  SHOPIFY_API_SECRET: randomUUID(),
  SHOPIFY_APP_URL: "https://test.invalid",
  ADMIN_SECRET: randomUUID(),
  CRON_SECRET: randomUUID(),
  PRODUCT_QUEUE_ASYNC: "true",
  LLM_API_BASE_URL: "https://ai.invalid/v1",
  LLM_API_KEY: "mock-only",
  PERPLEXITY_API_KEY: "local-model",
  RP_DAILY_AI_REQUESTS: "1",
  RP_USD_OPTIMIZATION: "0.0125",
});
const db = new PrismaClient();
const shop = "test-" + randomUUID() + ".myshopify.com";
const productId = "gid://shopify/Product/101";
const body = JSON.stringify({ admin_graphql_api_id: productId });
const hmac = createHmac("sha256", process.env.SHOPIFY_API_SECRET).update(body).digest("base64");
const price = { amount: "79.00", currencyCode: "USD" };
let modelCalls = 0,
  writes = 0;
const variantId = "gid://shopify/ProductVariant/700";
let quote = "CAD 90";
let audits = 0;
let rankCalls = 0;
let rankMode = "drop";
let subscriptions = [];
const agencyKey = randomUUID();
const emails = [];
let failDelivery = false;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const host = new URL(request.url).hostname;
  if (host === "api.resend.com") {
    emails.push({ key: request.headers.get("Idempotency-Key"), ...await request.json() });
    return Response.json({}, { status: failDelivery ? 503 : 200 });
  }
  if (host === "ai.invalid") {
    modelCalls++;
    const content = JSON.stringify({
      aiSummary: "Oak chair",
      faqs: [{ question: "Material?", answer: "Oak" }],
    });
    return Response.json({ choices: [{ message: { content } }] });
  }
  if (host === "api.perplexity.ai") {
    const prompt = JSON.stringify(await request.json());
    if (prompt.includes("live shopping search engine")) {
      rankCalls++;
      if (rankMode === "fail") return Response.json({}, { status: 503 });
      const topResults = [{ brand: "Elm" }, { brand: "Maple" }];
      if (rankMode === "drop") topResults.push({ brand: "Oak" });
      return Response.json({ choices: [{ message: { content: JSON.stringify({ topResults }) } }] });
    }
    audits++;
    if (!prompt.includes("variant=700")) {
      return Response.json({ choices: [{ message: { content: "USD 89" } }],
        citations: ["https://" + shop + "/products/oak-chair"] });
    }
    assert.match(prompt, /variant=700/);
    assert.match(prompt, /country=CA/);
    assert.doesNotMatch(prompt, /129.00/);
    return Response.json({
      choices: [{ message: { content: quote } }],
      citations: ["https://" + shop + "/products/oak-chair?variant=700&country=CA"],
    });
  }
  assert.equal(host, shop);
  if (new URL(request.url).pathname === "/admin/oauth/access_token") {
    const grant = await request.json();
    assert.equal(grant.grant_type, "urn:ietf:params:oauth:grant-type:token-exchange");
    assert.equal(grant.expiring, "1");
    return Response.json({ access_token: "local-token", scope: "read_products,write_products,write_app_proxy,read_metaobjects",
      expires_in: 3600, refresh_token: "local-refresh", refresh_token_expires_in: 86400 });
  }
  const { query, variables } = await request.json();
  if (query.includes("VerifyPack")) {
    assert.match(variables.id, /^gid:\/\/shopify\/AppPurchaseOneTime\/\d+$/);
    return Response.json({ data: { node: { status: "ACTIVE", test: false, price: { amount: "9.00", currencyCode: "USD" } } } });
  }
  if (query.includes("CheckActiveSubsOnWebhook"))
    return Response.json({ data: { currentAppInstallation: { activeSubscriptions: subscriptions } } });
  if (query.includes("CurrentOffer")) {
    assert.equal(variables.context.country, "CA");
    assert.equal(variables.id, variantId);
    return Response.json({
      data: {
        productVariant: {
          id: variantId,
          product: { id: productId },
          title: "Oak",
          sku: "CH-7",
          contextualPricing: {
            price: { amount: "129.00", currencyCode: "CAD" },
            compareAtPrice: null,
          },
        },
      },
    });
  }
  if (query.includes("metafieldsSet")) {
    writes++;
    return Response.json({
      data: { metafieldsSet: { userErrors: writes === 1 ? [{ message: "retry" }] : [] } },
    });
  }
  return Response.json({
    data: {
      product: {
        id: productId,
        handle: "oak-chair",
        title: "Chair",
        options: [],
        tags: [],
        variants: { edges: [] },
        priceRangeV2: { minVariantPrice: price, maxVariantPrice: price },
        metafield: writes >= 2 ? { value: "{}" } : null,
      },
    },
  });
};

test("signed Shopify delivery → durable queue → retry → single AI charge → price update", async (t) => {
  t.after(async () => {
    globalThis.fetch = originalFetch;
    await db.agencyAccount.deleteMany({ where: { apiKey: agencyKey } });
    for (const model of [
      db.priceObservation,
      db.processedCharge,
      db.watchTarget,
      db.hallucinationAlert,
      db.rankHistory,
      db.rankWatch,
      db.productJob,
      db.productGeoRecord,
      db.apiUsage,
      db.session,
      db.shopSettings,
    ])
      await model.deleteMany({ where: { shop } });
    await db.$disconnect();
    await globalThis.prisma?.$disconnect();
  });
  assert.equal(await db.productJob.count(), 0, "Use an empty test queue");
  assert.equal(await db.shopSettings.count(), 0, "Use an empty test database");
  const { routes } = await import("../build/server/index.js");
  assert.equal(typeof routes["routes/webhooks.app.purchases_one_time"].module.action, "function");
  const { createRequestHandler } = await import("@remix-run/node");
  const handle = createRequestHandler(await import("../build/server/index.js"), "production");
  const previousListing = process.env.SHOPIFY_APP_STORE_URL;
  try {
    const paths = ["/check", "/tools/ai-price-checker", "/tools/chatgpt-product-visibility",
      "/tools/shopify-ai-search-audit", "/tools/ai-brand-mention-checker", "/tools/shopify-knowledge-base-checker"];
    for (const [value, expected] of [
      ["off", null],
      ["https://apps.shopify.com.invalid/demo", null],
      ["https://apps.shopify.com/demo", "https://apps.shopify.com/demo"],
      ["", "https://apps.shopify.com/ai-search-optimizer-geo"],
    ]) {
      process.env.SHOPIFY_APP_STORE_URL = value;
      for (const path of paths) {
        const response = await handle(new Request("https://test.invalid" + path));
        const html = await response.text();
        assert.equal(response.status, 200, path);
        const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>View on Shopify App Store/g)];
        assert.deepEqual(links.map(match => match[1]), expected ? [expected] : [], path);
      }
    }
  } finally {
    if (previousListing === undefined) delete process.env.SHOPIFY_APP_STORE_URL;
    else process.env.SHOPIFY_APP_STORE_URL = previousListing;
  }
  const alternate = new Request("https://alternate.invalid/");
  for (const name of ["_index", "sample-report", "check", "ai-price-error-index"]) {
    const page = routes["routes/" + name].module;
    const result = await page.loader({ request: alternate });
    const data = result instanceof Response ? await result.json() : result;
    const canonical = page.meta({ data }).find(tag => tag.rel === "canonical");
    assert.equal(new URL(canonical.href).origin, "https://rankpulsegeo.com", name);
  }
  for (const path of ["app.price-guard", "app.competitors", "app.optimizer", "app.reports"]) {
    const page = routes["routes/" + path].module;
    assert.equal(typeof page.loader, "function");
    assert.equal(typeof page.default, "function");
    if (path !== "app.reports") assert.equal(typeof page.action, "function");
  }
  const sendPublicEvent = name => routes["routes/public-event"].module.action({
    request: new Request("https://test.invalid/public-event?utm_source=landing&event=" + name, {
      method: "POST", headers: { origin: "https://test.invalid", "x-real-ip": "192.0.2.4" },
    }),
  });
  assert.equal((await sendPublicEvent("landing")).status, 204);
  assert.equal((await sendPublicEvent("lead")).status, 400);
  const health = routes["routes/health"].module.loader;
  const healthy = await health();
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get("cache-control"), "no-store");
  const originalUrl = process.env.DATABASE_URL;
  try {
    const missing = new URL(originalUrl);
    missing.searchParams.set("schema", "missing_" + randomUUID().replaceAll("-", ""));
    process.env.DATABASE_URL = missing.toString();
    const degraded = await health();
    assert.equal(degraded.status, 503);
    assert.equal((await degraded.json()).status, "degraded");
  } finally {
    process.env.DATABASE_URL = originalUrl;
  }
  assert.equal((await health()).status, 200);
  const deliver = (kind, event, signature = hmac) =>
    routes["routes/webhooks.products." + kind].module.action({
      request: new Request("https://test.invalid/webhooks/products/" + kind, {
        method: "POST",
        body,
        headers: {
          "x-shopify-shop-domain": shop,
          "x-shopify-hmac-sha256": signature,
          "x-shopify-webhook-id": randomUUID(),
          "x-shopify-event-id": event,
          "x-shopify-api-version": "2026-10",
          "x-shopify-topic": "products/" + kind,
        },
      }),
    });
  const worker = (secret = process.env.CRON_SECRET) =>
    routes["routes/cron.products"].module.action({
      request: new Request("https://test.invalid/cron/products", {
        method: "POST",
        headers: { "x-cron-secret": secret },
      }),
    });
  await t.test("embedded entry uses App Bridge and exchanges a test session without cookies", async () => {
    const params = new URLSearchParams({ shop, embedded: "1", host: Buffer.from(shop + "/admin").toString("base64") });
    const launch = await routes["routes/_index"].module.loader({
      request: new Request("https://test.invalid/?" + params),
    }).catch(error => error);
    assert.equal(launch.headers.get("location"), "/app?" + params);
    assert.match(launch.headers.get("cache-control"), /no-store/);
    const load = () => routes["routes/app"].module.loader({
      request: new Request("https://test.invalid/app?" + params),
    });
    const bounce = await load().catch(error => error);
    assert.match(bounce.headers.get("location"), /^\/auth\/session-token\?/);
    const { SignJWT } = await import("jose");
    const token = await new SignJWT({ dest: "https://" + shop, sid: randomUUID() })
      .setProtectedHeader({ alg: "HS256" }).setIssuer("https://" + shop + "/admin")
      .setAudience("local-app").setSubject("123").setIssuedAt().setExpirationTime("1m")
      .sign(new TextEncoder().encode(process.env.SHOPIFY_API_SECRET));
    params.set("id_token", token);
    assert.equal((await load()).status, 200);
    const session = await db.session.findUniqueOrThrow({ where: { id: "offline_" + shop } });
    assert.equal(session.refreshToken, "local-refresh");
    assert.match(session.scope, /read_metaobjects/);
    assert.equal((await load()).status, 200);
  });
  await db.shopSettings.create({ data: { shop, plan: "PRO", autoOptimize: true } });
  const chargeId = String(Date.now());
  const purchaseBody = JSON.stringify({ app_purchase_one_time: { status: "ACTIVE", id: chargeId } });
  const purchaseSignature = createHmac("sha256", process.env.SHOPIFY_API_SECRET).update(purchaseBody).digest("base64");
  const purchaseDelivery = (signature = purchaseSignature) => routes["routes/webhooks.app.purchases_one_time"].module.action({
    request: new Request("https://test.invalid/webhooks/app/purchases_one_time", {
      method: "POST", body: purchaseBody, headers: {
        "x-shopify-shop-domain": shop, "x-shopify-hmac-sha256": signature,
        "x-shopify-webhook-id": randomUUID(), "x-shopify-event-id": randomUUID(),
        "x-shopify-api-version": "2026-10", "x-shopify-topic": "app_purchases_one_time/update",
      },
    }),
  });
  const denied = await purchaseDelivery(hmac).catch(error => error);
  assert.equal(denied.status, 401);
  assert.equal(await db.processedCharge.count({ where: { chargeId } }), 0);
  for (const delivery of await Promise.all([purchaseDelivery(), purchaseDelivery()])) assert.equal(delivery.status, 200);
  assert.equal((await purchaseDelivery()).status, 200);
  assert.equal(await db.processedCharge.count({ where: { chargeId } }), 1);
  assert.equal((await db.shopSettings.findUniqueOrThrow({ where: { shop } })).extraImageCredits, 40);
  assert.equal((await worker("wrong")).status, 401);
  await assert.rejects(deliver("create", "bad", "invalid"), (err) => err.status === 401);
  assert.equal(await db.productJob.count(), 0);
  const event = randomUUID();
  for (const response of await Promise.all([deliver("create", event), deliver("create", event)]))
    assert.equal(response.status, 200);
  assert.equal(modelCalls, 0);
  assert.equal(await db.productJob.count({ where: { shop } }), 1);
  assert.equal((await (await worker()).json()).pending, 1);
  assert.equal(modelCalls, 1);
  assert.equal(writes, 1);
  assert.equal(await db.productGeoRecord.count({ where: { shop } }), 0);
  await db.productJob.updateMany({ where: { shop }, data: { runAt: new Date(0) } });
  assert.equal((await (await worker()).json()).done, 1);
  assert.equal(writes, 2);
  assert.equal(modelCalls, 1);
  assert.equal((await db.shopSettings.findUnique({ where: { shop } })).optimizedCount, 1);
  const snapshot = await db.productGeoRecord.findFirstOrThrow({ where: { shop } });
  assert.equal(snapshot.schemaScoreAfter, snapshot.geoScore);
  assert.equal(snapshot.schemaScoreAfter - snapshot.schemaScoreBefore, 10);
  const usage = await db.apiUsage.findFirstOrThrow({ where: { shop } });
  assert.equal(usage.calls, 1);
  assert.equal(usage.costMicros, 12500n);
  assert.equal(usage.unpriced, 0);
  assert.equal((await deliver("create", event)).status, 200);
  assert.equal((await (await worker()).json()).done, 0);
  price.amount = "89.00";
  await deliver("update", randomUUID());
  assert.equal((await (await worker()).json()).done, 1);
  const record = await db.productGeoRecord.findFirstOrThrow({ where: { shop } });
  assert.equal(record.priceStale, true);
  assert.equal(record.schemaScoreBefore, snapshot.schemaScoreBefore);
  assert.equal(record.schemaScoreAfter, snapshot.schemaScoreAfter);
  assert.match(record.schemaJsonLd, /89\.00/);
  assert.equal(writes, 3);
  process.env.PRODUCT_QUEUE_ASYNC = "false";
  assert.equal((await deliver("update", randomUUID())).status, 200);
  assert.equal(writes, 3);
  assert.equal(modelCalls, 1);
  const admin = routes["routes/admin"].module;
  const login = await admin.action({
    request: new Request("https://test.invalid/admin", {
      method: "POST",
      body: new URLSearchParams({ intent: "login", secret: process.env.ADMIN_SECRET }),
    }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const report = await admin.loader({
    request: new Request("https://test.invalid/admin", { headers: { cookie } }),
  });
  const data = await report.json();
  const row = data.shops.find((item) => item.shop === shop);
  assert.equal(row.apiCalls, 1);
  assert.equal(row.todayCalls, 1);
  assert.equal(data.summary.optimizedPaid, 1);
  assert.equal(data.summary.checked, 1);
  assert.equal(data.summary.optimized, 1);
  assert.equal(row.apiCost, 0.0125);
  assert.equal(row.backlog, 0);
  assert.equal(row.failedJobs, 0);

  const monitor = async () => {
    const result = await routes["routes/cron.monitor"].module.action({
      request: new Request("https://test.invalid/cron/monitor", {
        method: "POST",
        headers: { "x-cron-secret": process.env.CRON_SECRET },
      }),
    });
    return result.json();
  };
  const reset = () => db.shopSettings.update({ where: { shop }, data: { lastPriceCheckAt: null } });
  const dataTarget = { shop, productId, title: "Chair", variantId, country: "CA", engine: "perplexity" };
  const target = await db.watchTarget.create({ data: dataTarget });
  await assert.rejects(db.watchTarget.create({ data: dataTarget }), (err) => err.code === "P2002");
  await monitor();
  assert.equal(audits, 0);
  assert.equal((await db.apiUsage.findFirstOrThrow({ where: { shop } })).calls, 1);
  process.env.RP_DAILY_AI_REQUESTS = "";
  await reset();
  const runs = await Promise.all([monitor(), monitor()]);
  assert.equal(
    runs.reduce((n, run) => n + run.priceAudited, 0),
    1
  );
  assert.equal(audits, 1);
  const alert = await db.hallucinationAlert.findFirstOrThrow({ where: { shop } });
  assert.equal(alert.variantId, variantId);
  assert.equal(alert.country, "CA");
  assert.equal(alert.verifiedValue, "129.00 CAD");
  assert.equal(alert.fixed, false);
  assert.equal((await db.watchTarget.findUnique({ where: { id: target.id } })).lastStatus, "PRICE_MISMATCH");
  await db.watchTarget.update({ where: { id: target.id }, data: { enabled: false } });
  await reset();
  assert.equal((await monitor()).priceAudited, 0);
  assert.equal(audits, 1);
  await db.watchTarget.update({ where: { id: target.id }, data: { enabled: true } });
  quote = "CAD 129 to 159";
  await reset();
  assert.equal((await monitor()).priceResults[0].status, "INCONCLUSIVE");
  const pending = await db.hallucinationAlert.findUniqueOrThrow({ where: { id: alert.id } });
  assert.equal(pending.fixed, false);
  assert.equal(pending.aiClaimedValue, alert.aiClaimedValue);
  await db.hallucinationAlert.update({ where: { id: alert.id }, data: { recheckAt: new Date(0) } });
  await db.watchTarget.update({ where: { id: target.id }, data: { enabled: false } });
  quote = "CAD 129";
  await reset();
  assert.equal((await monitor()).priceResults[0].status, "PASS");
  assert.equal((await db.hallucinationAlert.findUnique({ where: { id: alert.id } })).fixed, true);
  const closedAlert = await db.hallucinationAlert.findUniqueOrThrow({ where: { id: alert.id } });
  assert.ok(closedAlert.resolvedAt);
  assert.equal(closedAlert.recheckAt, null);
  assert.equal(audits, 3);
  await db.watchTarget.update({ where: { id: target.id }, data: { enabled: true } });
  const whole = await db.watchTarget.create({ data: { shop, productId, title: "Chair", engine: "perplexity" } });
  await reset();
  assert.equal((await monitor()).priceResults[0].product, "Chair");
  assert.equal((await db.watchTarget.findUnique({ where: { id: whole.id } })).lastStatus, "PASS");
  await reset();
  assert.match((await monitor()).priceResults[0].product, /CH-7/);
  await db.watchTarget.deleteMany({ where: { shop } });
  await reset();
  assert.equal((await monitor()).priceResults[0].product, "Chair");
  await db.shopSettings.update({ where: { shop }, data: { plan: "FREE", lastPriceCheckAt: null } });
  assert.equal((await monitor()).priceAudited, 0);
  assert.equal(audits, 6);

  process.env.RESEND_API_KEY = "local-only";
  const runWeekly = (secret = process.env.CRON_SECRET) =>
    routes["routes/cron.weekly"].module.action({
      request: new Request("https://test.invalid/cron/weekly", {
        method: "POST", headers: { "x-cron-secret": secret },
      }),
    });
  const change = data => db.shopSettings.update({ where: { shop }, data });
  await change({ weeklyReportEmail: "instant@example.org", weeklyReportEnabled: true });
  assert.equal((await runWeekly("wrong")).status, 401);
  await runWeekly();
  assert.equal(emails.length, 0);
  const digestNextAt = new Date(Date.now() - 1000);
  const week = 7 * 86400000;
  const entry = { shop, keyword: "oak <chair>", brandOrDomain: "oak", engine: "chatgpt", topCompetitor: "Maple" };
  await db.rankHistory.createMany({ data: [
    { ...entry, rank: 9, createdAt: new Date(+digestNextAt - week * 2 - 1) },
    { ...entry, rank: 2, createdAt: new Date(+digestNextAt - week * 2) },
    { ...entry, rank: 3, createdAt: new Date(+digestNextAt - week) },
    { ...entry, rank: 5, createdAt: new Date(+digestNextAt - 1) },
    { ...entry, rank: 1, createdAt: digestNextAt },
  ] });
  await change({ digestNextAt, digestEmail: "digest@example.org" });
  failDelivery = true;
  assert.equal((await runWeekly()).status, 503);
  await runWeekly();
  assert.equal(emails.length, 1);
  assert.ok(emails[0].key);
  failDelivery = false;
  await change({ digestRetryAt: null });
  await Promise.all([runWeekly(), runWeekly()]);
  await runWeekly();
  assert.equal(emails.length, 2);
  assert.deepEqual(emails[1].to, ["digest@example.org"]);
  assert.equal(emails[0].key, emails[1].key);
  assert.match(emails[1].text, /Open price alerts/);
  assert.match(emails[1].text, /Rank history entries recorded: 2/);
  assert.match(emails[1].text, /#2 → #5/);
  assert.match(emails[1].text, /First result: Maple/);
  assert.match(emails[1].html, /oak &lt;chair&gt;/);
  assert.doesNotMatch(emails[1].html, /<chair>/);
  assert.equal(+(await db.shopSettings.findUniqueOrThrow({ where: { shop } })).digestNextAt,
    +digestNextAt + 7 * 86400000);
  await change({ digestNextAt, digestEmail: "" });
  await runWeekly();
  assert.equal(emails.length, 2);

  const watchKey = { shop, keyword: "oak chair", brandOrDomain: "Oak", engine: "perplexity" };
  const due = new Date(0);
  const watch = await db.rankWatch.create({ data: {
    ...watchKey, nextCheckAt: due, rank: 1, notifyEmail: "drop@example.org",
  } });
  const saved = await db.rankWatch.create({ data: { ...watchKey, brandOrDomain: "Elm" } });
  const readWatch = () => db.rankWatch.findUniqueOrThrow({ where: { id: watch.id } });
  const reschedule = () => db.rankWatch.update({ where: { id: watch.id }, data: { nextCheckAt: due } });
  const used = async () => (await db.shopSettings.findUniqueOrThrow({ where: { shop } })).aiQueryCount;
  assert.equal((await monitor()).rankChecked, 0);
  await change({ plan: "STARTER", aiQueryCount: 50, lastPriceCheckAt: new Date() });
  assert.equal((await monitor()).rankChecked, 0);
  assert.equal((await readWatch()).status, "QUOTA");
  assert.equal(rankCalls, 0);
  await change({ aiQueryCount: 0 });
  await reschedule();
  const runsByRank = await Promise.all([monitor(), monitor()]);
  assert.equal(runsByRank.reduce((n, run) => n + run.rankChecked, 0), 1);
  assert.equal(rankCalls, 1);
  assert.equal(await used(), 1);
  assert.equal((await readWatch()).status, "DROPPED");
  assert.equal((await readWatch()).rank, 3);
  assert.equal((await readWatch()).previousRank, 1);
  assert.equal(emails.length, 3);
  assert.deepEqual(emails[2].to, ["drop@example.org"]);
  assert.match(emails[2].text, /#1 to #3/);
  assert.equal((await monitor()).rankChecked, 0);
  assert.equal(await db.rankHistory.count({ where: watchKey }), 1);
  const snapshotBrands = (await db.rankHistory.findFirstOrThrow({ where: watchKey })).recommendationsJson;
  assert.deepEqual(JSON.parse(snapshotBrands), [
    { name: "Elm", tracked: false }, { name: "Maple", tracked: false }, { name: "Oak", tracked: true },
  ]);
  rankMode = "fail";
  await reschedule();
  await monitor();
  assert.equal(await used(), 1);
  assert.equal((await readWatch()).status, "FAILED");
  assert.equal((await readWatch()).rank, 3);
  rankMode = "missing";
  await reschedule();
  await monitor();
  assert.equal((await readWatch()).status, "UNCONFIRMED");
  assert.equal(emails.length, 3);
  assert.equal(await used(), 2);
  assert.equal((await db.rankWatch.findUniqueOrThrow({ where: { id: saved.id } })).checkedAt, null);
  await change({ plan: "FREE" });

  const notify = (route, topic, signature = hmac) =>
    routes["routes/webhooks." + route].module.action({
      request: new Request("https://test.invalid/webhooks/" + route.replaceAll(".", "/"), {
        method: "POST", body,
        headers: {
          "x-shopify-shop-domain": shop,
          "x-shopify-hmac-sha256": signature,
          "x-shopify-webhook-id": randomUUID(),
          "x-shopify-api-version": "2026-10",
          "x-shopify-topic": topic,
        },
      }),
    });
  const settings = () => db.shopSettings.findUniqueOrThrow({ where: { shop } });
  const sync = () => notify("app.subscriptions", "app_subscriptions/update");
  subscriptions = [{ name: "Product Trial", status: "ACTIVE" }];
  assert.equal((await sync()).status, 200);
  assert.equal((await settings()).plan, "FREE");
  subscriptions = ["Starter Plan", "Pro Plan"].map(name => ({ name, status: "ACTIVE" }));
  assert.equal((await sync()).status, 200);
  assert.equal((await settings()).plan, "PRO");
  assert.equal((await settings()).firstSubscriptionAt, null);
  subscriptions = [{ name: "Pro Plan", status: "ACTIVE", test: true }];
  assert.equal((await sync()).status, 200);
  assert.equal((await settings()).firstSubscriptionAt, null);
  subscriptions[0].test = false;
  assert.equal((await sync()).status, 200);
  const firstSubscription = (await settings()).firstSubscriptionAt;
  assert.ok(firstSubscription);
  assert.equal((await sync()).status, 200);
  assert.deepEqual((await settings()).firstSubscriptionAt, firstSubscription);
  subscriptions = null;
  assert.equal((await sync()).status, 500);
  assert.equal((await settings()).plan, "PRO");
  subscriptions = [];
  assert.equal((await sync()).status, 200);
  assert.equal((await settings()).plan, "FREE");

  const domain = randomUUID() + ".example.org";
  const other = "other-" + shop;
  await change({ primaryDomain: domain, plan: "PRO", autoOptimize: true, digestEmail: "weekly@example.org" });
  await db.agencyAccount.create({ data: {
    apiKey: agencyKey, shopsJson: JSON.stringify([shop, other, "www." + domain]),
  } });
  await db.session.deleteMany({ where: { shop } });
  await db.session.create({ data: {
    id: shop + "_123", shop, state: "", isOnline: true, accessToken: "online-only",
  } });
  assert.equal((await notify("app.uninstalled", "products/update")).status, 400);
  assert.equal((await settings()).plan, "PRO");
  for (let i = 0; i < 2; i++)
    assert.equal((await notify("app.uninstalled", "app/uninstalled")).status, 200);
  assert.equal(await db.session.count({ where: { shop } }), 0);
  assert.equal(await db.productJob.count({ where: { shop } }), 0);
  assert.equal(await db.rankWatch.count({ where: { shop } }), 0);
  const inactive = await settings();
  assert.equal(inactive.plan, "FREE");
  assert.equal(inactive.autoOptimize, false);
  assert.equal(inactive.digestNextAt, null);
  assert.equal(inactive.digestEmail, "");
  assert.equal(inactive.weeklyReportEnabled, false);
  await assert.rejects(notify("compliance", "shop/redact", "invalid"), err => err.status === 401);
  for (const topic of ["customers/data_request", "customers/redact"])
    assert.equal((await notify("compliance", topic)).status, 200);
  assert.equal(await db.productGeoRecord.count({ where: { shop } }), 1);
  for (let i = 0; i < 2; i++)
    assert.equal((await notify("compliance", "shop/redact")).status, 200);
  const agency = await db.agencyAccount.findUniqueOrThrow({ where: { apiKey: agencyKey } });
  assert.deepEqual(JSON.parse(agency.shopsJson), [other]);
  for (const model of [db.priceObservation, db.productGeoRecord, db.apiUsage, db.hallucinationAlert, db.shopSettings])
    assert.equal(await model.count({ where: { shop } }), 0);

  await t.test("public checks reuse the original observation and notify only on new leads", async sub => {
    const storeDomain = randomUUID() + ".invalid";
    const keyword = "Oak desk";
    const email = "test@" + storeDomain;
    const day = "daily:" + new Date().toISOString().slice(0, 10);
    const prior = await db.publicCheckDay.findUnique({ where: { day } });
    process.env.PUBLIC_CHECK_DAILY_LIMIT = String((prior?.count ?? 0) + 1);
    sub.after(async () => {
      await db.publicReport.deleteMany({ where: { storeDomain } });
      await db.waitlistLead.deleteMany({ where: { storeDomain } });
      if (prior) await db.publicCheckDay.update({ where: { day }, data: { count: prior.count } });
      else await db.publicCheckDay.deleteMany({ where: { day } });
    });
    const post = async fields => {
      const response = await routes["routes/check"].module.action({
        request: new Request("https://test.invalid/check", {
          method: "POST", headers: { "X-Real-IP": "192.0.2.5" },
          body: new URLSearchParams({ storeDomain, keyword, ...fields }),
        }),
      });
      return response.json();
    };
    const before = rankCalls;
    for (const sampleProduct of ["", "Headphones", "Headphones €129"]) {
      const invalid = await post({ intent: "check_rank", mode: "price", sampleProduct });
      assert.equal(invalid.ok, false);
      assert.match(invalid.error, /USD price/);
    }
    assert.equal(rankCalls, before);
    const first = await post({ intent: "check_rank" });
    assert.equal(first.priceRequested, false);
    assert.equal(first.ok, true, first.error);
    assert.equal(first.cached, false);
    assert.ok(first.reportId);
    const repeat = await post({ intent: "check_rank", keyword: "OAK DESK" });
    assert.equal(repeat.cached, true);
    assert.equal(repeat.checkedAt, first.checkedAt);
    assert.equal(repeat.keyword, keyword);
    assert.equal(repeat.reportId, first.reportId);
    assert.equal(rankCalls, before + 1);
    assert.equal((await post({ intent: "check_rank", keyword: "New query" })).ok, false);
    assert.equal((await db.publicCheckDay.findUniqueOrThrow({ where: { day } })).count, (prior?.count ?? 0) + 1);
    const report = await db.publicReport.findUniqueOrThrow({ where: { id: first.reportId } });
    assert.equal(report.createdAt.toISOString(), first.checkedAt);
    const chat = await db.publicReport.create({ data: { storeDomain, keyword, engineLabel: "ChatGPT", rank: 2 } });
    const publicPage = routes["routes/report.$id"].module;
    const reportUrl = "https://rankpulsegeo.com/report/" + chat.id;
    const shared = await (await publicPage.loader({ params: { id: chat.id },
      request: new Request(reportUrl.replace("test.invalid", "alternate.invalid") + "?utm_source=scorecard&_data=routes%2Freport") })).json();
    assert.equal(shared.shareUrl, reportUrl);
    const meta = publicPage.meta({ data: shared });
    assert.match(meta.find(tag => tag.name === "description").content, /ChatGPT/);
    assert.doesNotMatch(JSON.stringify(meta), /Perplexity/);
    const join = { intent: "join_waitlist", consent: "on", email, reportId: chat.id, lastRank: "42" };
    const offset = emails.length;
    const leads = await Promise.all([post(join), post(join)]);
    assert.ok(leads.every(lead => lead.emailSent && lead.actionChecklist[0].includes("ChatGPT") &&
      lead.actionChecklist[0].includes("#2")));
    assert.equal(emails.slice(offset).filter(mail => mail.subject.includes("New /check lead")).length, 1);
    assert.equal(await db.waitlistLead.count({ where: { email, storeDomain } }), 1);
    failDelivery = true;
    const failed = await post({ ...join, keyword: "Different query" });
    failDelivery = false;
    assert.equal(failed.emailSent, false);
    assert.ok(failed.actionChecklist.length);
    assert.doesNotMatch(failed.actionChecklist.join(" "), /ChatGPT|Perplexity|#42/);
  });
});
