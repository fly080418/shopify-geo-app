import { test } from "node:test";
import assert from "node:assert/strict";
import { compareQuote, samplePrice } from "../app/services/price-evidence.ts";
import { allocateCredits, verifiedPack } from "../app/services/credit-policy.ts";

const url = "https://www.example.com/en/products/chair?variant=7";
const product = { price: "99.00", currencyCode: "USD", handle: "chair" };
const check = (answer, item = product, links = [url]) =>
  compareQuote(answer, links, "example.com", item).status;

for (const [text, expected] of [
  ["USD 99", "PASS"], ["$99 USD", "PASS"], ["USD 99.01", "PRICE_MISMATCH"],
  ["Was USD 99, now USD 79", "INCONCLUSIVE"], ["USD 99 or EUR 99", "INCONCLUSIVE"],
  ["USD 79 plus USD 20 shipping", "INCONCLUSIVE"], ["$99", "CURRENCY_AMBIGUOUS"],
  ["CAD 99", "CURRENCY_MISMATCH"], ["No price", "PRICE_NOT_FOUND"],
  ["USD 79–99", "INCONCLUSIVE"],
]) test(text, () => assert.equal(check(text), expected));

test("merchant and product citations required", () => {
  for (const links of [[], ["https://example.com.evil.org/products/chair"], ["https://example.com/products/table"]])
    assert.equal(check("USD 99", product, links), "INCONCLUSIVE");
});
test("variant range does not create or close an issue", () => {
  for (const price of [99, 149, 199])
    assert.equal(check("USD " + price, { ...product, maxPrice: "149" }), "INCONCLUSIVE");
});
test("European and US formats", () => {
  for (const [text, price] of [["129,90 €", "129.90"], ["€1.299,90", "1299.90"], ["EUR 1,299.90", "1299.90"]])
    assert.equal(check(text, { ...product, price, currencyCode: "EUR" }), "PASS");
});
test("sample input preserves model numbers", () => {
  assert.deepEqual(samplePrice("iPhone 16 Pro $999"), { title: "iPhone 16 Pro", price: "999" });
  assert.equal(samplePrice("iPhone 16 Pro"), null);
  assert.equal(samplePrice("chair CAD 99"), null);
});
test("use monthly credits first, never replenish purchased credits", () => {
  assert.deepEqual(allocateCredits(4, 0, 120, 2), { monthly: 2, purchased: 0 });
  assert.deepEqual(allocateCredits(4, 3, 120, 2), { monthly: 1, purchased: 1 });
  let balance = 120;
  for (let i = 0; i < 60; i++) balance -= allocateCredits(4, 4, balance, 2).purchased;
  assert.equal(balance, 0);
  assert.equal(allocateCredits(4, 4, balance, 1), null);
  assert.deepEqual(allocateCredits(4, 0, balance, 2), { monthly: 2, purchased: 0 });
  assert.equal(allocateCredits(4, 3, 0, 2), null);
});
test("reject test, invalid amount, unpaid and non-USD purchases", () => {
  const packs = [{ priceUsd: 9, credits: 40 }, { priceUsd: 19, credits: 120 }];
  const order = { status: "ACTIVE", test: false, price: { currencyCode: "USD", amount: "19.00" } };
  assert.equal(verifiedPack(order, packs, false).credits, 120);
  for (const change of [{ test: true }, { status: "PENDING" }, { price: { amount: 20, currencyCode: "USD" } },
    { price: { amount: 19, currencyCode: "CAD" } }])
    assert.equal(verifiedPack({ ...order, ...change }, packs, false), null);
});

test("a product URL cannot validate a quote mixed with a different merchant", () => {
  assert.equal(check("USD 99", product, [url, "https://other.com/products/chair"]), "INCONCLUSIVE");
  assert.equal(check("USD 99", product, ["https://example.com/products/chair/"]), "PASS");
});
test("reject conflicting symbols and non-sale prices", () => {
  for (const answer of ["€99 USD", "From USD 99", "USD 99/month", "Was USD 99", "Deposit USD 99"])
    assert.equal(check(answer), "INCONCLUSIVE", answer);
});

import { listOffers, readOffer } from "../app/services/variant-pricing.server.ts";
import { alertScope } from "../app/services/price-evidence.ts";

const productId = "gid://shopify/Product/42";
const variantId = "gid://shopify/ProductVariant/7";
const scoped = { ...product, variantId, country: "CA", currencyCode: "CAD", compareAtPrice: "120" };
const canada = url + "&country=CA";
const variant = {
  id: variantId, title: "Green / L", sku: "CHAIR-L", product: { id: productId },
  contextualPricing: {
    price: { amount: "99.00", currencyCode: "CAD" },
    compareAtPrice: { amount: "120.00", currencyCode: "CAD" },
  },
};

test("only a matching variant and destination can verify a scoped quote", () => {
  assert.equal(check("CAD 99", scoped, [canada]), "PASS");
  assert.equal(check("CAD 120", scoped, [canada]), "PRICE_MISMATCH");
  assert.equal(check("USD 99", scoped, [canada]), "CURRENCY_MISMATCH");
  const quote = compareQuote("CAD 120", [canada], "example.com", scoped);
  assert.equal(quote.matchesCompareAt, true);
  assert.equal(compareQuote("CAD 130", [canada], "example.com", scoped).matchesCompareAt, false);
});

for (const [link, reason] of [
  [url, "market-unconfirmed"],
  [canada.replace("variant=7&", ""), "variant-unconfirmed"],
  [canada.replace("variant=7", "variant=8"), "other-variant"],
  [canada + "&variant=8", "other-variant"],
  [canada.replace("CA", "US"), "other-market"],
  [canada.replace("chair", "desk"), "other-page"],
  [canada.replace("example.com", "othershop.com"), "third-party"],
  ["invalid", "invalid"],
]) test("source classification: " + reason, () => {
  const quote = compareQuote("CAD 99", [link], "example.com", scoped);
  assert.equal(quote.status, "INCONCLUSIVE");
  assert.deepEqual(quote.sources, [reason]);
});

test("shop, product, engine, variant and country form independent alert scopes", () => {
  const key = alertScope("shop", productId, "perplexity", scoped);
  assert.deepEqual(key, { shop: "shop", productId, engine: "perplexity", variantId, country: "CA" });
  for (const other of [{}, { variantId }, { ...scoped, country: "US" }, { ...scoped, variantId: "different" }])
    assert.notDeepEqual(key, alertScope("shop", productId, "perplexity", other));
  assert.notDeepEqual(key, alertScope("shop", productId, "chatgpt", scoped));
  assert.deepEqual(alertScope("shop", productId, "perplexity", {}), { ...key, country: "", variantId: "" });
});

test("Shopify preview forwards the cursor and country and returns the sale price", async () => {
  const admin = { graphql: async (query, { variables }) => {
    assert.match(query, /contextualPricing/);
    assert.deepEqual(variables, { context: { country: "CA" }, id: productId, after: "cursor" });
    return Response.json({ data: { product: { variants: {
      nodes: [variant], pageInfo: { hasNextPage: true, endCursor: "next" },
    } } } });
  } };
  const page = await listOffers(admin, productId, "CA", "cursor");
  assert.equal(page.next, "next");
  assert.equal(page.offers[0].variantLabel, "Green / L · CHAIR-L");
  assert.equal(page.offers[0].price, "99.00");
  assert.equal(page.offers[0].compareAtPrice, "120.00");
});

test("live audit reads the selected offer again and rejects a different product", async () => {
  const admin = { graphql: async (_, { variables }) => {
    assert.equal(variables.id, variantId);
    return Response.json({ data: { productVariant: variant } });
  } };
  const current = await readOffer(admin, productId, variantId, "CA");
  assert.equal(current.maxPrice, current.price);
  assert.equal(current.currencyCode, "CAD");
  await assert.rejects(readOffer(admin, "gid://shopify/Product/43", variantId, "CA"), /does not belong/);
  await assert.rejects(readOffer(admin, productId, productId, "CA"), /valid variant/);
  await assert.rejects(readOffer(admin, productId, variantId, "ZZ"), /Unsupported/);
});

test("GraphQL partial failures must not fall back to an unrelated base price", async () => {
  const admin = { graphql: async () => Response.json({ errors: [{ message: "denied" }], data: { productVariant: variant } }) };
  await assert.rejects(readOffer(admin, productId, variantId, "CA"), /unavailable/);
});

import { priceCall } from "../app/services/usage-policy.ts";

test("metering prefers reported USD, including zero, and stores integer microdollars", () => {
  assert.deepEqual(priceCall(0.001237, "4"), { costMicros: 1237n, unpriced: 0 });
  assert.deepEqual(priceCall(0, "4"), { costMicros: 0n, unpriced: 0 });
  assert.deepEqual(priceCall(undefined, "0.022"), { costMicros: 22000n, unpriced: 0 });
});

test("unknown and invalid rates are visible as unpriced requests", () => {
  for (const rate of [undefined, "", "  ", "-1", "NaN", "Infinity", "0.01usd"])
    assert.deepEqual(priceCall(undefined, rate), { costMicros: 0n, unpriced: 1 });
});
