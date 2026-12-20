import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adminSessionToken,
  checkBypassToken,
  agencySessionToken,
  agencyApiKeyHash,
  safeEqualText,
  readCookie,
  isAdminAuthorized,
  isCheckBypassAuthorized,
  isAgencySuperAdmin,
} from "../app/services/auth-tokens.server.ts";
import {
  publicPageHeaders,
  privatePageHeaders,
  hardenHeaders,
  PUBLIC_CSP,
} from "../app/services/security-headers.server.ts";
import { MemoryRateLimiter } from "../app/services/rate-limit.server.ts";
import { TtlCache } from "../app/services/ttl-cache.server.ts";
import { parseSentryDsn, buildSentryEnvelope } from "../app/services/logger.server.ts";
import { samplePrice, compareQuote } from "../app/services/price-evidence.ts";

const req = (headers) => new Request("https://example.com/admin", { headers });

test("auth tokens are deterministic per purpose and secret", () => {
  const secret = "unit-test-secret-123";
  const token = adminSessionToken(secret);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(adminSessionToken(secret), token);
  assert.notEqual(adminSessionToken("other-secret-456"), token);
  assert.notEqual(checkBypassToken(secret), token);
  assert.notEqual(agencySessionToken(secret), token);
  assert.match(agencyApiKeyHash("rpa_x"), /^[0-9a-f]{64}$/);
  assert.equal(safeEqualText("abc", "abc"), true);
  assert.equal(safeEqualText("abc", "abd"), false);
  assert.equal(safeEqualText("abc", "abcd"), false);
});

test("readCookie parses encoded values and ignores missing cookies", () => {
  assert.equal(readCookie("a=1; rp_agency_token=abc%2Fdef; z=2", "rp_agency_token"), "abc/def");
  assert.equal(readCookie("rp_admin_token=abc", "rp_agency_token"), "");
  assert.equal(readCookie(null, "rp_admin_token"), "");
  assert.equal(readCookie("xrp_admin_token=no; rp_admin_token=yes", "rp_admin_token"), "yes");
});

test("admin authorization accepts header or cookie token only for configured secrets", () => {
  const secret = "unit-test-secret-123";
  assert.equal(isAdminAuthorized(req({ "x-admin-secret": secret }), secret), true);
  assert.equal(isAdminAuthorized(req({ cookie: `rp_admin_token=${adminSessionToken(secret)}` }), secret), true);
  assert.equal(isAdminAuthorized(req({ "x-admin-secret": "wrong-secret" }), secret), false);
  assert.equal(isAdminAuthorized(req({ cookie: "rp_admin_token=wrong" }), secret), false);
  assert.equal(isAdminAuthorized(req({ "x-admin-secret": secret }), ""), false);
});

test("check bypass and agency super-admin cookies are scoped to their purpose", () => {
  const secret = "unit-test-secret-123";
  const bypass = checkBypassToken(secret);
  assert.equal(isCheckBypassAuthorized(req({ cookie: `rp_check_bypass=${bypass}` }), secret), true);
  assert.equal(isCheckBypassAuthorized(req({ cookie: `rp_check_bypass=${adminSessionToken(secret)}` }), secret), false);
  assert.equal(isCheckBypassAuthorized(req({ cookie: `rp_check_bypass=${bypass}` }), ""), false);

  const agency = agencySessionToken(secret);
  assert.equal(isAgencySuperAdmin(req({ cookie: `rp_agency_token=${agency}` }), secret), true);
  assert.equal(isAgencySuperAdmin(req({ cookie: `rp_agency_token=${bypass}` }), secret), false);
});

test("public and private headers include CSP, frame denial and no-store only when private", () => {
  const pub = publicPageHeaders();
  assert.equal(pub["X-Content-Type-Options"], "nosniff");
  assert.equal(pub["X-Frame-Options"], "DENY");
  assert.ok(pub["Content-Security-Policy"].includes("frame-ancestors 'none'"));
  assert.equal(pub["Cache-Control"], undefined);
  assert.equal(PUBLIC_CSP.includes("default-src 'self'"), true);

  const priv = privatePageHeaders();
  assert.match(priv["Cache-Control"], /no-store/);
  assert.equal(priv["Content-Security-Policy"], pub["Content-Security-Policy"]);

  const embedded = hardenHeaders(new Headers({ "Content-Security-Policy": "frame-ancestors https://admin.shopify.com" }));
  assert.equal(embedded.get("Content-Security-Policy"), "frame-ancestors https://admin.shopify.com");
  assert.equal(embedded.get("Cache-Control")?.includes("no-store"), true);
  assert.equal(embedded.get("X-Content-Type-Options"), "nosniff");
});

test("memory rate limiter blocks over limit then recovers after window", () => {
  const limiter = new MemoryRateLimiter(10);
  const t0 = 1_000_000;
  assert.equal(limiter.consume("k", 2, 1000, t0).allowed, true);
  assert.equal(limiter.consume("k", 2, 1000, t0 + 10).allowed, true);
  const blocked = limiter.consume("k", 2, 1000, t0 + 20);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 1);
  assert.equal(limiter.consume("k", 2, 1000, t0 + 1001).allowed, true);
  assert.equal(limiter.consume("other", 2, 1000, t0).allowed, true);
});

test("ttl cache expires entries, evicts oldest and counts size", () => {
  const cache = new TtlCache(2);
  cache.set("a", 1, 1000, 0);
  cache.set("b", 2, 1000, 0);
  assert.equal(cache.get("a", 100), 1);
  assert.equal(cache.get("a", 1000), undefined);
  cache.set("c", 3, 1000, 500);
  assert.equal(cache.size <= 2, true);
  cache.set("expired", 9, 1, 0);
  assert.equal(cache.get("expired", 5), undefined);
  assert.equal(cache.get("missing", 5), undefined);
});

test("sentry dsn parsing and envelope payload", () => {
  const dsn = parseSentryDsn("https://abc123@o1.ingest.sentry.io/456789");
  assert.deepEqual(dsn, { key: "abc123", projectId: "456789", host: "o1.ingest.sentry.io", protocol: "https:" });
  assert.equal(parseSentryDsn("not-a-dsn"), null);
  assert.equal(parseSentryDsn("https://sentry.io/123"), null);
  const envelope = buildSentryEnvelope(new Error("boom"), "test.scope", { shop: "a.myshopify.com" }, "evt1", 0);
  const lines = envelope.trim().split("\n");
  assert.equal(lines.length, 3);
  assert.equal(JSON.parse(lines[0]).event_id, "evt1");
  assert.equal(JSON.parse(lines[1]).type, "event");
  const event = JSON.parse(lines[2]);
  assert.equal(event.exception.values[0].value, "boom");
  assert.equal(event.tags.scope, "test.scope");
  assert.equal(event.extra.shop, "a.myshopify.com");
});

test("sample price parsing rejects non-USD and multi-currency inputs", () => {
  assert.deepEqual(samplePrice("Oak Chair USD 129"), { title: "Oak Chair", price: "129" });
  assert.deepEqual(samplePrice("Oak Chair $129.50"), { title: "Oak Chair", price: "129.5" });
  assert.equal(samplePrice("Oak Chair EUR 129"), null);
  assert.equal(samplePrice("Oak Chair $129 CAD"), null);
  assert.equal(samplePrice("Oak Chair"), null);
});

test("quote comparison still distinguishes mismatch, currency and ambiguity", () => {
  const product = { price: "99.00", currencyCode: "USD", handle: "chair" };
  const links = ["https://example.com/products/chair?variant=7"];
  assert.equal(compareQuote("USD 99", links, "example.com", product).status, "PASS");
  assert.equal(compareQuote("USD 79", links, "example.com", product).status, "PRICE_MISMATCH");
  assert.equal(compareQuote("CAD 99", links, "example.com", product).status, "CURRENCY_MISMATCH");
  assert.equal(compareQuote("$99", links, "example.com", product).status, "CURRENCY_AMBIGUOUS");
});
